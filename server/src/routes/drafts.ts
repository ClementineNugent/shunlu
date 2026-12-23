import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import { AI_MOCK, analyzeImage, CATEGORIES, generateReport, type Analysis } from '../ai.js';
import { db } from '../db.js';
import { mapBoxToImage, normalize, pixelate, saveImage, toAiCanvas, UPLOAD_DIR } from '../image.js';
import { clientIp, GUEST_ANALYZE_HOURLY, now, rateLimit, readImage, uid } from '../lib/http.js';
import { removeUploadQuietly } from '../lib/media.js';
import { getUser } from '../lib/session.js';

export const draftRoutes = new Hono();

// ---------- AI 识别（生成私有草稿；支持访客限流体验与示例图试玩预览） ----------
draftRoutes.post('/api/analyze', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '请先登录或开启游客体验后再上传照片' }, 401);
  if (user.is_guest) {
    const okUser = rateLimit(`analyze:guest:u:${user.id}`, GUEST_ANALYZE_HOURLY, 3600_000);
    const okIp = rateLimit(`analyze:guest:ip:${clientIp(c)}`, 15, 3600_000);
    if (!okUser || !okIp) {
      return c.json({ error: `访客每小时最多可体验 ${GUEST_ANALYZE_HOURLY} 次 AI 识别，升级正式账号可享更高额度` }, 429);
    }
  } else if (!rateLimit(`analyze:${user.id}`, 30, 3600_000)) {
    return c.json({ error: '识别次数太多，请一小时后再试' }, 429);
  }
  try {
    const body = await c.req.parseBody();
    const isDemo = body.demo === '1' || body.demo === 'true' ? 1 : 0;
    const raw = await readImage(body.image);
    if (!raw) return c.json({ error: '请上传照片' }, 400);
    const img = await normalize(raw);
    const t = await toAiCanvas(img.buf, img.width, img.height);
    let analysis: Analysis;
    try {
      analysis = await analyzeImage(t.canvas);
    } catch (e) {
      console.error('[ai] analyze failed:', e);
      return c.json({ error: 'AI 识别暂时不可用，请稍后重试' }, 502);
    }
    if (!analysis.accept) {
      return c.json({ accept: false, reason: analysis.reject_reason || '没有识别到无障碍相关问题，换个角度再拍一张吧' });
    }

    const regions = analysis.privacy_boxes
      .map((b) => mapBoxToImage(b.bbox, t, img.width, img.height))
      .filter((r): r is NonNullable<typeof r> => !!r);
    const blurred = await pixelate(img.buf, regions);
    const photo = await saveImage(blurred, 'drafts');
    const id = uid();
    try {
      db.prepare('INSERT INTO drafts (id, user_id, analysis, photo, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id,
        user.id,
        JSON.stringify(analysis),
        photo,
        isDemo,
        now(),
      );
    } catch (err) {
      await removeUploadQuietly(photo);
      throw err;
    }
    return c.json({
      accept: true,
      draftId: id,
      aiMock: AI_MOCK,
      isDemo: !!isDemo,
      photo: `/api/drafts/${id}/photo`,
      blurredCount: regions.length,
      analysis: {
        category: analysis.category,
        severity: analysis.severity,
        title: analysis.title,
        description: analysis.description,
        department: analysis.department,
        channel: analysis.channel,
      },
    });
  } catch (e) {
    console.error('[analyze]', e);
    return c.json({ error: (e as Error).message || '照片处理失败' }, 400);
  }
});

draftRoutes.get('/api/drafts/:id/photo', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  const draft = db.prepare('SELECT photo, user_id FROM drafts WHERE id = ?').get(c.req.param('id')) as
    | { photo: string; user_id: string }
    | undefined;
  if (!draft) return c.json({ error: '草稿不存在' }, 404);
  if (draft.user_id !== user.id && user.role !== 'admin') return c.json({ error: '无权访问他人草稿' }, 403);
  const full = path.join(UPLOAD_DIR, draft.photo);
  try {
    const bytes = await fs.promises.readFile(full);
    return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=300' } });
  } catch {
    return c.json({ error: '文件不存在' }, 404);
  }
});

/** 丢弃未提交草稿（例如防重复弹窗中选择「我也遇到」合并支持后立即释放草稿文件） */
draftRoutes.delete('/api/drafts/:id', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  const draft = db.prepare('SELECT id, photo, user_id FROM drafts WHERE id = ?').get(c.req.param('id')) as
    | { id: string; photo: string; user_id: string }
    | undefined;
  if (!draft) return c.json({ ok: true });
  if (draft.user_id !== user.id && user.role !== 'admin') return c.json({ error: '无权操作他人草稿' }, 403);
  db.prepare('DELETE FROM drafts WHERE id = ?').run(draft.id);
  await removeUploadQuietly(draft.photo);
  return c.json({ ok: true });
});

draftRoutes.post('/api/drafts/:id/preview-report', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '请先登录' }, 401);
  if (!rateLimit(`preview:${user.id}`, user.is_guest ? 10 : 30, 3600_000)) {
    return c.json({ error: '生成预览太频繁，请稍后再试' }, 429);
  }
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(c.req.param('id')) as
    | { id: string; user_id: string; analysis: string; is_demo: number }
    | undefined;
  if (!draft) return c.json({ error: '草稿不存在或已过期' }, 404);
  if (draft.user_id !== user.id && user.role !== 'admin') return c.json({ error: '无权访问他人草稿' }, 403);
  const a = JSON.parse(draft.analysis) as Analysis;
  const body = await c.req.json().catch(() => ({}));
  const category = CATEGORIES.includes(body.category) ? String(body.category) : a.category;
  const severity = [1, 2, 3].includes(Number(body.severity)) ? Number(body.severity) : a.severity;
  const title = String(body.title || a.title).trim().slice(0, 20) || a.title;
  const description = String(body.description || a.description).trim().slice(0, 200);
  const address = String(body.address || '').trim().slice(0, 120) || '示范路段人行道盲道处';
  const reportText = await generateReport({
    category,
    title,
    description,
    address,
    department: a.department,
    channel: a.channel,
    severity,
    time: new Date(),
  });
  return c.json({ reportText, channel: a.channel, department: a.department, isDemo: !!draft.is_demo });
});
