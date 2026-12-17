import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeImage,
  CATEGORIES,
  compareBeforeAfterImage,
  generateReport,
  moderateRecheckImage,
  type Analysis,
} from '../ai.js';
import { db, type IssueRow } from '../db.js';
import { reverseGeocode } from '../geo.js';
import {
  loadImageAsAiCanvas,
  mapBoxToImage,
  moveImage,
  normalize,
  parseManualRegions,
  pixelate,
  readImageSize,
  saveImage,
  toAiCanvas,
  UPLOAD_DIR,
} from '../image.js';
import {
  clientIp,
  GUEST_ANALYZE_HOURLY,
  GUEST_DAILY_ISSUES,
  GUEST_RECHECK_HOURLY,
  now,
  rateLimit,
  readImage,
  uid,
} from '../lib/http.js';
import { findNearbyDuplicates, ISSUE_SELECT, publicIssue } from '../lib/issues.js';
import { decideRecheckOutcome, type AiCompareResult } from '../lib/recheck.js';
import { getUser, isAdmin } from '../lib/session.js';

export const issueRoutes = new Hono();

// ---------- AI 识别（生成私有草稿；支持访客限流体验与示例图试玩预览） ----------
issueRoutes.post('/api/analyze', async (c) => {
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
    db.prepare('INSERT INTO drafts (id, user_id, analysis, photo, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      user.id,
      JSON.stringify(analysis),
      photo,
      isDemo,
      now(),
    );
    return c.json({
      accept: true,
      draftId: id,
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

issueRoutes.get('/api/drafts/:id/photo', async (c) => {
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
issueRoutes.delete('/api/drafts/:id', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  const draft = db.prepare('SELECT id, photo, user_id FROM drafts WHERE id = ?').get(c.req.param('id')) as
    | { id: string; photo: string; user_id: string }
    | undefined;
  if (!draft) return c.json({ ok: true });
  if (draft.user_id !== user.id && user.role !== 'admin') return c.json({ error: '无权操作他人草稿' }, 403);
  db.prepare('DELETE FROM drafts WHERE id = ?').run(draft.id);
  await fs.promises.rm(path.join(UPLOAD_DIR, draft.photo), { force: true }).catch(() => {});
  return c.json({ ok: true });
});

issueRoutes.post('/api/drafts/:id/preview-report', async (c) => {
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

// ---------- 50 米内同位置自动防重复检测 ----------
issueRoutes.get('/api/issues/nearby', (c) => {
  if (!rateLimit(`nearby:${clientIp(c)}`, 120, 600_000)) return c.json({ error: '请求过于频繁' }, 429);
  const lat = Number(c.req.query('lat'));
  const lng = Number(c.req.query('lng'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return c.json({ error: '坐标无效' }, 400);
  const radius = Number(c.req.query('radius')) || 50;
  const category = c.req.query('category') || undefined;
  const user = getUser(c);
  const items = findNearbyDuplicates({
    lat,
    lng,
    radiusMeters: radius,
    category,
    userId: user?.id ?? null,
    limit: 5,
  });
  return c.json({ radius: Math.max(10, Math.min(200, Math.round(radius))), items });
});

// ---------- 问题点 CRUD ----------
issueRoutes.post('/api/issues', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '请先登录' }, 401);
  if (user.is_guest) {
    const todayCount = (
      db.prepare('SELECT COUNT(*) AS n FROM issues WHERE user_id = ? AND created_at > ?').get(user.id, now() - 86400_000) as {
        n: number;
      }
    ).n;
    if (todayCount >= GUEST_DAILY_ISSUES) {
      return c.json({ error: `访客每日最多可发布 ${GUEST_DAILY_ISSUES} 条路障标记，升级正式账号即可解除限制并入榜` }, 429);
    }
    if (!rateLimit(`issue:guest:ip:${clientIp(c)}`, 12, 86400_000)) {
      return c.json({ error: '当前网络今日访客发布已达上限，请注册或登录正式账号' }, 429);
    }
  } else if (!rateLimit(`issue:${user.id}`, 20, 3600_000)) {
    return c.json({ error: '提交过于频繁，请稍后再试' }, 429);
  }
  const body = await c.req.parseBody();
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ? AND user_id = ?').get(String(body.draftId), user.id) as
    | { id: string; analysis: string; photo: string; is_demo: number }
    | undefined;
  if (!draft) return c.json({ error: '草稿不存在、无权限或已提交' }, 400);
  if (draft.is_demo) return c.json({ error: '示例图试玩仅用于预览体验，不会写入公共地图' }, 400);
  const a = JSON.parse(draft.analysis) as Analysis;

  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return c.json({ error: '缺少位置信息' }, 400);

  let photo: string;
  const draftFull = path.join(UPLOAD_DIR, draft.photo);
  if (typeof body.manualRegions === 'string' && body.manualRegions.trim()) {
    const draftBuf = await fs.promises.readFile(draftFull);
    const { width, height } = await readImageSize(draftBuf);
    const manual = width > 0 && height > 0 ? parseManualRegions(body.manualRegions, width, height) : [];
    if (manual.length > 0) {
      const manualBlock = Math.max(10, Math.round(Math.max(width, height) / 40));
      const blurred = await pixelate(draftBuf, manual, manualBlock);
      photo = await saveImage(blurred, 'issues');
      await fs.promises.rm(draftFull, { force: true });
    } else {
      photo = await moveImage(draft.photo, 'issues');
    }
  } else {
    photo = await moveImage(draft.photo, 'issues');
  }

  const category = CATEGORIES.includes(body.category as any) ? String(body.category) : a.category;
  const severity = [1, 2, 3].includes(Number(body.severity)) ? Number(body.severity) : a.severity;
  const title = String(body.title || a.title).trim().slice(0, 20) || a.title;
  const description = String(body.description || a.description).trim().slice(0, 200);
  let geo = { address: String(body.address || ''), city: String(body.city || ''), district: String(body.district || '') };
  if (!geo.city) geo = { ...(await reverseGeocode(lat, lng)), ...(geo.address ? { address: geo.address } : {}) };

  const reportText = await generateReport({
    category,
    title,
    description,
    address: geo.address,
    department: a.department,
    channel: a.channel,
    severity,
    time: new Date(),
  });

  const id = uid();
  const t = now();
  db.prepare(
    `INSERT INTO issues (id, user_id, lat, lng, address, city, district, category, severity, title, description,
      department, channel, report_text, photo, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
  ).run(id, user.id, lat, lng, geo.address, geo.city, geo.district, category, severity, title, description, a.department, a.channel, reportText, photo, t, t);
  db.prepare('DELETE FROM drafts WHERE id = ?').run(draft.id);
  db.prepare('DELETE FROM report_cache').run();
  return c.json({ id });
});

issueRoutes.get('/api/issues', (c) => {
  const where = ['i.hidden = 0'];
  const params: unknown[] = [];
  const city = c.req.query('city');
  const category = c.req.query('category');
  const status = c.req.query('status');
  if (city) (where.push('i.city = ?'), params.push(city));
  if (category) (where.push('i.category = ?'), params.push(category));
  if (status) (where.push('i.status = ?'), params.push(status));
  const rows = db
    .prepare(`${ISSUE_SELECT} WHERE ${where.join(' AND ')} ORDER BY i.created_at DESC LIMIT 1000`)
    .all(...params) as IssueRow[];
  return c.json(rows.map(publicIssue));
});

issueRoutes.get('/api/issues/:id', (c) => {
  const user = getUser(c);
  const row = db.prepare(`${ISSUE_SELECT} WHERE i.id = ?`).get(c.req.param('id')) as IssueRow | undefined;
  if (!row || row.hidden) return c.json({ error: '问题点不存在或已下架' }, 404);
  const updates = db
    .prepare(
      `SELECT up.id, up.type, up.note, up.photo, up.ai_verdict AS aiVerdict, up.ai_confidence AS aiConfidence,
              up.ai_reason AS aiReason, up.created_at AS createdAt, u.nickname
       FROM updates up JOIN users u ON u.id = up.user_id WHERE up.issue_id = ? ORDER BY up.created_at ASC`,
    )
    .all(row.id)
    .map((u: any) => ({ ...u, photo: u.photo ? `/uploads/${u.photo}` : null }));
  const confirmed = user
    ? !!db.prepare('SELECT 1 FROM confirmations WHERE issue_id = ? AND user_id = ?').get(row.id, user.id)
    : false;
  const reportedByMe = user
    ? !!db.prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type = 'reported'").get(row.id, user.id)
    : false;
  const canManage = !!user && (user.id === row.user_id || user.role === 'admin');
  return c.json({ ...publicIssue(row), updates, confirmed, reportedByMe, mine: user?.id === row.user_id, canManage });
});

issueRoutes.patch('/api/issues/:id', async (c) => {
  const user = getUser(c);
  if (!user && !isAdmin(c)) return c.json({ error: '请先登录' }, 401);
  const issue = db.prepare('SELECT * FROM issues WHERE id = ? AND hidden = 0').get(c.req.param('id')) as IssueRow | undefined;
  if (!issue) return c.json({ error: '问题点不存在' }, 404);
  if (!isAdmin(c) && issue.user_id !== user?.id) return c.json({ error: '无权修改他人的标记' }, 403);
  const body = await c.req.json().catch(() => ({}));
  const title = body.title ? String(body.title).trim().slice(0, 20) : issue.title;
  const description = body.description !== undefined ? String(body.description).trim().slice(0, 200) : issue.description;
  const category = CATEGORIES.includes(body.category) ? String(body.category) : issue.category;
  const severity = [1, 2, 3].includes(Number(body.severity)) ? Number(body.severity) : issue.severity;
  const changed =
    title !== issue.title || description !== issue.description || category !== issue.category || severity !== issue.severity;
  const reportText = changed
    ? await generateReport({
        category,
        title,
        description,
        address: issue.address,
        department: issue.department,
        channel: issue.channel,
        severity,
        time: new Date(issue.created_at),
      })
    : issue.report_text;
  db.prepare(
    'UPDATE issues SET title = ?, description = ?, category = ?, severity = ?, report_text = ?, updated_at = ? WHERE id = ?',
  ).run(title, description, category, severity, reportText, now(), issue.id);
  if (changed) db.prepare('DELETE FROM report_cache').run();
  return c.json({ ok: true, reportText });
});

issueRoutes.delete('/api/issues/:id', (c) => {
  const user = getUser(c);
  if (!user && !isAdmin(c)) return c.json({ error: '请先登录' }, 401);
  const issue = db.prepare('SELECT id, user_id FROM issues WHERE id = ? AND hidden = 0').get(c.req.param('id')) as
    | { id: string; user_id: string }
    | undefined;
  if (!issue) return c.json({ error: '问题点不存在' }, 404);
  if (!isAdmin(c) && issue.user_id !== user?.id) return c.json({ error: '无权删除他人的标记' }, 403);
  db.prepare('UPDATE issues SET hidden = 1, updated_at = ? WHERE id = ?').run(now(), issue.id);
  db.prepare('DELETE FROM report_cache').run();
  return c.json({ ok: true });
});

issueRoutes.post('/api/issues/:id/confirm', (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '请先登录' }, 401);
  if (user.is_guest && !rateLimit(`confirm:guest:${clientIp(c)}`, 30, 3600_000)) {
    return c.json({ error: '操作太频繁，请稍后再试' }, 429);
  }
  const row = db.prepare('SELECT user_id FROM issues WHERE id = ? AND hidden = 0').get(c.req.param('id')) as
    | { user_id: string }
    | undefined;
  if (!row) return c.json({ error: '问题点不存在' }, 404);
  if (row.user_id === user.id) return c.json({ error: '不能确认自己的标记' }, 400);
  db.prepare('INSERT OR IGNORE INTO confirmations (issue_id, user_id, created_at) VALUES (?, ?, ?)').run(
    c.req.param('id'),
    user.id,
    now(),
  );
  return c.json({ ok: true });
});

// ---------- 路过复查与 AI 前后对比验真 ----------
issueRoutes.post('/api/issues/:id/updates', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '请先登录' }, 401);
  const issue = db.prepare('SELECT * FROM issues WHERE id = ? AND hidden = 0').get(c.req.param('id')) as IssueRow | undefined;
  if (!issue) return c.json({ error: '问题点不存在' }, 404);
  const body = await c.req.parseBody();
  const type = String(body.type) as 'reported' | 'fixed' | 'recheck';
  if (!['reported', 'fixed', 'recheck'].includes(type)) return c.json({ error: '类型无效' }, 400);

  if (type === 'reported') {
    if (db.prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type = 'reported'").get(issue.id, user.id)) {
      return c.json({ error: '你已经标记过“已反映”' }, 400);
    }
  } else {
    if (type === 'fixed' && issue.status === 'fixed') {
      return c.json({ error: '该问题点已标记为「已整改」，无需重复提交' }, 400);
    }
    if (user.is_guest && !rateLimit(`recheck:guest:${user.id}`, GUEST_RECHECK_HOURLY, 3600_000)) {
      return c.json({ error: `访客每小时最多可提交 ${GUEST_RECHECK_HOURLY} 次复查，升级正式账号可享更高额度` }, 429);
    }
    const recent = db
      .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('fixed','fixed_claim','recheck') AND created_at > ?")
      .get(issue.id, user.id, now() - 86400_000);
    if (recent) return c.json({ error: '24 小时内已对该点位提交过复查，明天再来吧' }, 429);
  }

  const raw = await readImage(body.photo).catch(() => null);
  if ((type === 'fixed' || type === 'recheck') && !raw) return c.json({ error: '请上传现场照片作为凭证' }, 400);

  let photo: string | null = null;
  let aiCompare: AiCompareResult | undefined;

  if (raw) {
    const img = await normalize(raw);
    const t = await toAiCanvas(img.buf, img.width, img.height);

    if (type === 'fixed') {
      const originalCanvas = await loadImageAsAiCanvas(issue.photo);
      aiCompare = await compareBeforeAfterImage(originalCanvas, t.canvas, {
        category: issue.category,
        title: issue.title,
        description: issue.description,
      });
    } else {
      const mod = await moderateRecheckImage(t.canvas);
      if (!mod.accept) return c.json({ error: mod.reason || '请上传真实的现场照片' }, 400);
      aiCompare = {
        accept: true,
        reason: '',
        sameScene: true,
        verdict: 'uncertain',
        confidence: 0,
        summary: '',
        privacyBoxes: mod.privacy_boxes,
      };
    }

    const isOwnerOrAdmin = issue.user_id === user.id || user.role === 'admin' || isAdmin(c);
    const priorRow =
      type === 'fixed' && !user.is_guest
        ? (db
            .prepare(
              `SELECT COUNT(DISTINCT up.user_id) AS n,
                      MAX(CASE WHEN up.ai_verdict = 'fixed' THEN 1 ELSE 0 END) AS has_ai_ok
               FROM updates up JOIN users u ON u.id = up.user_id
               WHERE up.issue_id = ? AND up.type IN ('fixed','fixed_claim') AND up.user_id <> ? AND u.is_guest = 0`,
            )
            .get(issue.id, user.id) as { n: number; has_ai_ok: number })
        : { n: 0, has_ai_ok: 0 };

    const decision = decideRecheckOutcome({
      type,
      currentStatus: issue.status,
      isGuest: !!user.is_guest,
      isOwnerOrAdmin,
      priorFormalClaims: priorRow.n,
      priorAiVerifiedClaim: !!priorRow.has_ai_ok,
      aiCompare,
    });

    if (!decision.accepted) {
      return c.json({ error: decision.error, aiVerdict: aiCompare?.verdict, aiReason: aiCompare?.summary }, decision.httpStatus);
    }

    const regions = (aiCompare?.privacyBoxes || [])
      .map((b) => mapBoxToImage(b.bbox, t, img.width, img.height))
      .filter((r): r is NonNullable<typeof r> => !!r);
    const blurred = await pixelate(img.buf, regions);
    photo = await saveImage(blurred, 'updates');

    const ts = now();
    db.prepare(
      `INSERT INTO updates (id, issue_id, user_id, type, note, photo, ai_verdict, ai_confidence, ai_reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      uid(),
      issue.id,
      user.id,
      decision.storedType,
      String(body.note || '').slice(0, 200),
      photo,
      type === 'fixed' ? aiCompare?.verdict || '' : '',
      type === 'fixed' ? aiCompare?.confidence || 0 : 0,
      type === 'fixed' ? aiCompare?.summary || '' : '',
      ts,
    );

    if (decision.nextStatus !== issue.status || decision.markAiVerified) {
      db.prepare(
        `UPDATE issues
         SET status = ?,
             ai_verified_fixed = CASE WHEN ? = 1 THEN 1 ELSE ai_verified_fixed END,
             ai_verify_note = CASE WHEN ? = 1 THEN ? ELSE ai_verify_note END,
             ai_verified_at = CASE WHEN ? = 1 THEN ? ELSE ai_verified_at END,
             updated_at = ?
         WHERE id = ?`,
      ).run(
        decision.nextStatus,
        decision.markAiVerified ? 1 : 0,
        decision.markAiVerified ? 1 : 0,
        decision.aiVerifyNote,
        decision.markAiVerified ? 1 : 0,
        ts,
        ts,
        issue.id,
      );
      db.prepare('DELETE FROM report_cache').run();
    }

    return c.json({
      ok: true,
      status: decision.nextStatus,
      message: decision.message,
      aiVerifiedFixed: decision.markAiVerified || !!issue.ai_verified_fixed,
      aiVerdict: type === 'fixed' ? aiCompare?.verdict || '' : '',
      aiReason: type === 'fixed' ? aiCompare?.summary || '' : '',
    });
  }

  // type === 'reported' (无附图)
  const decision = decideRecheckOutcome({
    type: 'reported',
    currentStatus: issue.status,
    isGuest: !!user.is_guest,
    isOwnerOrAdmin: false,
    priorFormalClaims: 0,
  });
  if (!decision.accepted) return c.json({ error: decision.error }, decision.httpStatus);

  db.prepare('INSERT INTO updates (id, issue_id, user_id, type, note, photo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    uid(),
    issue.id,
    user.id,
    decision.storedType,
    String(body.note || '').slice(0, 200),
    null,
    now(),
  );
  if (decision.nextStatus !== issue.status) {
    db.prepare('UPDATE issues SET status = ?, updated_at = ? WHERE id = ?').run(decision.nextStatus, now(), issue.id);
    db.prepare('DELETE FROM report_cache').run();
  }
  return c.json({ ok: true, status: decision.nextStatus, message: decision.message });
});
