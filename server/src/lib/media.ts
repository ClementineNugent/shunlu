import fs from 'node:fs';
import path from 'node:path';
import { AiUnavailableError, compareBeforeAfterImage, moderateRecheckImage } from '../ai.js';
import type { IssueRow } from '../db.js';
import { loadImageAsAiCanvas, mapBoxToImage, normalize, pixelate, saveImage, toAiCanvas, UPLOAD_DIR } from '../image.js';
import type { AiCompareResult } from './recheck.js';

/** 静默清理上传目录中的临时/失败照片文件 */
export async function removeUploadQuietly(relPath?: string | null): Promise<void> {
  if (!relPath) return;
  await fs.promises.rm(path.join(UPLOAD_DIR, relPath), { force: true }).catch(() => {});
}

/**
 * 执行 SQLite 事务并在返回 `{ ok: false }` 或抛出异常时自动清理已落盘的新照片，
 * 避免失败请求留下孤儿图片文件。
 */
export async function runTxWithPhotoCleanup<T extends { ok: boolean }>(
  photo: string | null,
  tx: () => T,
): Promise<T> {
  let result: T;
  try {
    result = tx();
  } catch (err) {
    await removeUploadQuietly(photo);
    throw err;
  }
  if (!result.ok) {
    await removeUploadQuietly(photo);
  }
  return result;
}

/** 规范化、隐私打码并保存现场进展/复查照片（用于 recheck / handle / admin 处置） */
export async function moderateAndBlurUpdatePhoto(
  raw: Buffer,
  opts: {
    enforceAccept?: boolean;
    rejectFallback?: string;
    moderateFn?: typeof moderateRecheckImage;
  } = {},
): Promise<
  | { ok: true; photo: string; privacyBoxes: AiCompareResult['privacyBoxes'] }
  | { ok: false; status: 400 | 503; error: string }
> {
  const { enforceAccept = true, rejectFallback = '请上传真实的现场环境照片', moderateFn = moderateRecheckImage } = opts;
  let img: Awaited<ReturnType<typeof normalize>>;
  let canvas: Awaited<ReturnType<typeof toAiCanvas>>;
  try {
    img = await normalize(raw);
    canvas = await toAiCanvas(img.buf, img.width, img.height);
  } catch {
    return { ok: false, status: 400, error: '图片格式无效或已损坏，请重新选择照片' };
  }
  let mod: Awaited<ReturnType<typeof moderateRecheckImage>>;
  try {
    mod = await moderateFn(canvas.canvas);
  } catch (e) {
    const msg = e instanceof AiUnavailableError ? e.message : 'AI 审核与隐私打码服务暂时繁忙，请稍后重试';
    return { ok: false, status: 503, error: msg };
  }
  if (enforceAccept && !mod.accept) {
    return { ok: false, status: 400, error: mod.reason || rejectFallback };
  }
  const regions = (mod.privacy_boxes || [])
    .map((b) => mapBoxToImage(b.bbox, canvas, img.width, img.height))
    .filter((r): r is NonNullable<typeof r> => !!r);
  const blurred = await pixelate(img.buf, regions);
  const photo = await saveImage(blurred, 'updates');
  return { ok: true, photo, privacyBoxes: mod.privacy_boxes || [] };
}

/** 规范化并对原图与整改复查照做 AI 前后对比，返回延迟落盘函数（待策略预检通过后再写入磁盘） */
export async function prepareCompareUpdatePhoto(
  raw: Buffer,
  issue: Pick<IssueRow, 'photo' | 'category' | 'title' | 'description'>,
  opts: { compareFn?: typeof compareBeforeAfterImage } = {},
): Promise<
  | { ok: true; aiCompare: AiCompareResult; saveBlurred: () => Promise<string> }
  | { ok: false; status: 400 | 503; error: string }
> {
  const { compareFn = compareBeforeAfterImage } = opts;
  let img: Awaited<ReturnType<typeof normalize>>;
  let canvas: Awaited<ReturnType<typeof toAiCanvas>>;
  try {
    img = await normalize(raw);
    canvas = await toAiCanvas(img.buf, img.width, img.height);
  } catch {
    return { ok: false, status: 400, error: '图片格式无效或已损坏，请重新选择照片' };
  }
  const originalCanvas = await loadImageAsAiCanvas(issue.photo);
  let aiCompare: AiCompareResult;
  try {
    aiCompare = await compareFn(originalCanvas, canvas.canvas, {
      category: issue.category,
      title: issue.title,
      description: issue.description,
    });
  } catch (e) {
    const msg = e instanceof AiUnavailableError ? e.message : 'AI 前后对比与隐私打码服务暂时繁忙，请稍后重试';
    return { ok: false, status: 503, error: msg };
  }

  return {
    ok: true,
    aiCompare,
    saveBlurred: async () => {
      const regions = (aiCompare.privacyBoxes || [])
        .map((b) => mapBoxToImage(b.bbox, canvas, img.width, img.height))
        .filter((r): r is NonNullable<typeof r> => !!r);
      const blurred = await pixelate(img.buf, regions);
      return saveImage(blurred, 'updates');
    },
  };
}
