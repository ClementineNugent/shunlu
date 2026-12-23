import { Hono } from 'hono';
import { db, type IssueRow } from '../db.js';
import {
  clientIp,
  GUEST_HANDLE_HOURLY,
  GUEST_HANDLE_IP_HOURLY,
  GUEST_RECHECK_HOURLY,
  GUEST_RECHECK_IP_HOURLY,
  isValidLatLng,
  now,
  parseCoordinate,
  rateLimit,
  readImage,
  uid,
} from '../lib/http.js';
import { hasPriorRecheckReward, latestReopenTs, queryPriorFormalResolution } from '../lib/issues.js';
import { moderateAndBlurUpdatePhoto, prepareCompareUpdatePhoto, runTxWithPhotoCleanup } from '../lib/media.js';
import { decideHandleAction, decideRecheckOutcome, normalizeHandlerRole, type AiCompareResult } from '../lib/recheck.js';
import { getUser, isAdmin } from '../lib/session.js';
import { distanceMeters } from '../lib/spatial.js';

export const issueActionRoutes = new Hono();

const HANDLER_LOCK_MS = 72 * 3600_000;

function isFormalHandlerLocked(row: IssueRow, userId: string, tsNow: number): boolean {
  if (!row.handler_user_id || row.handler_user_id === userId) return false;
  const handlerActive = !row.handled_at || tsNow - row.handled_at < HANDLER_LOCK_MS;
  if (!handlerActive) return false;
  const curHandler = db.prepare('SELECT is_guest FROM users WHERE id = ?').get(row.handler_user_id) as
    | { is_guest: number }
    | undefined;
  return !(curHandler && curHandler.is_guest === 1);
}

// ---------- 路过复查与 AI 前后对比验真 ----------
issueActionRoutes.post('/api/issues/:id/updates', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '请先登录' }, 401);
  const issue = db.prepare('SELECT * FROM issues WHERE id = ? AND hidden = 0').get(c.req.param('id')) as IssueRow | undefined;
  if (!issue) return c.json({ error: '问题点不存在' }, 404);
  const body = await c.req.parseBody();
  const type = String(body.type) as 'reported' | 'fixed' | 'recheck';
  if (!['reported', 'fixed', 'recheck'].includes(type)) return c.json({ error: '类型无效' }, 400);

  // 所有分支与所有用户类型在调用图片处理 / 付费 AI 接口前均受速率限制保护
  if (user.is_guest) {
    const okUser = rateLimit(`recheck:guest:${user.id}`, GUEST_RECHECK_HOURLY, 3600_000);
    const okIp = rateLimit(`recheck:guest:ip:${clientIp(c)}`, GUEST_RECHECK_IP_HOURLY, 3600_000);
    if (!okUser || !okIp) {
      return c.json({ error: `访客每小时最多可提交 ${GUEST_RECHECK_HOURLY} 次进度/复查，升级正式账号可享更高额度` }, 429);
    }
  } else if (!rateLimit(`recheck:user:${user.id}`, 30, 3600_000)) {
    return c.json({ error: '提交复查过于频繁，请稍后再试' }, 429);
  }

  const reopenTs = latestReopenTs(issue.id);

  if (type === 'reported') {
    if (issue.status === 'fixed') {
      return c.json({ error: '该问题点已标为「已整改」，无需再标记已反映' }, 400);
    }
    if (
      db
        .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type = 'reported' AND created_at > ?")
        .get(issue.id, user.id, reopenTs)
    ) {
      return c.json({ error: '你已经标记过“已反映”' }, 400);
    }

    const commitReported = db.transaction(() => {
      const fresh = db.prepare('SELECT * FROM issues WHERE id = ? AND hidden = 0').get(issue.id) as IssueRow | undefined;
      if (!fresh) return { ok: false as const, status: 404 as const, error: '问题点不存在' };
      if (fresh.status === 'fixed') return { ok: false as const, status: 400 as const, error: '该问题点已标为「已整改」，无需再标记已反映' };
      const freshReopenTs = latestReopenTs(fresh.id);
      if (
        db
          .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type = 'reported' AND created_at > ?")
          .get(fresh.id, user.id, freshReopenTs)
      ) {
        return { ok: false as const, status: 400 as const, error: '你已经标记过“已反映”' };
      }
      const hasPriorReported = !!db
        .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type = 'reported'")
        .get(fresh.id, user.id);
      const decision = decideRecheckOutcome({
        type: 'reported',
        currentStatus: fresh.status,
        isGuest: !!user.is_guest,
        isOwnerOrAdmin: false,
        priorFormalClaims: 0,
        isFirstRewardForIssue: !hasPriorReported,
      });
      if (!decision.accepted) return { ok: false as const, status: decision.httpStatus, error: decision.error };

      const ts = now();
      db.prepare('INSERT INTO updates (id, issue_id, user_id, type, note, photo, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)').run(
        uid(),
        fresh.id,
        user.id,
        decision.storedType,
        String(body.note || '').slice(0, 200),
        ts,
      );
      if (decision.nextStatus !== fresh.status || !fresh.reported_at) {
        db.prepare('UPDATE issues SET status = ?, reported_at = COALESCE(reported_at, ?), updated_at = ? WHERE id = ?').run(
          decision.nextStatus,
          ts,
          ts,
          fresh.id,
        );
        db.prepare('DELETE FROM report_cache').run();
      }
      return { ok: true as const, status: decision.nextStatus, message: decision.message };
    });

    const reportedOutcome = commitReported();
    if (!reportedOutcome.ok) return c.json({ error: reportedOutcome.error }, reportedOutcome.status);
    return c.json({ ok: true, status: reportedOutcome.status, message: reportedOutcome.message });
  }

  // type === 'fixed' | 'recheck'（必须附现场照）
  if (issue.status === 'fixed') {
    return c.json(
      {
        error:
          type === 'fixed'
            ? '该问题点已标记为「已整改」，无需重复提交'
            : '该问题点已标为「已整改」；如障碍复发请使用「目前仍挡道」或「重新开启处理」',
      },
      400,
    );
  }
  const recent = db
    .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('fixed','fixed_claim','recheck') AND created_at > ?")
    .get(issue.id, user.id, now() - 86400_000);
  if (recent) return c.json({ error: '24 小时内已对该点位提交过复查，明天再来吧' }, 429);

  let raw: Buffer | null = null;
  try {
    raw = await readImage(body.photo);
  } catch (e) {
    return c.json({ error: (e as Error).message || '图片读取失败' }, 400);
  }
  if (!raw) return c.json({ error: '请上传现场照片作为凭证' }, 400);

  const isOwnerOrAdmin = issue.user_id === user.id || user.role === 'admin' || isAdmin(c);
  let photo: string;
  let aiCompare: AiCompareResult | undefined;

  if (type === 'fixed') {
    const prepared = await prepareCompareUpdatePhoto(raw, issue);
    if (!prepared.ok) return c.json({ error: prepared.error }, prepared.status);
    aiCompare = prepared.aiCompare;
    const preDecision = decideRecheckOutcome({
      type,
      currentStatus: issue.status,
      isGuest: !!user.is_guest,
      isOwnerOrAdmin,
      priorFormalClaims: 0,
      aiCompare,
    });
    if (!preDecision.accepted) {
      return c.json({ error: preDecision.error, aiVerdict: aiCompare.verdict, aiReason: aiCompare.summary }, preDecision.httpStatus);
    }
    photo = await prepared.saveBlurred();
  } else {
    const saved = await moderateAndBlurUpdatePhoto(raw, { rejectFallback: '请上传真实的现场照片' });
    if (!saved.ok) return c.json({ error: saved.error }, saved.status);
    photo = saved.photo;
    aiCompare = {
      accept: true,
      reason: '',
      sameScene: true,
      verdict: 'uncertain',
      confidence: 0,
      summary: '',
      privacyBoxes: saved.privacyBoxes,
    };
  }

  type TxOutcome =
    | { ok: false; status: 400 | 404 | 429; error: string; aiVerdict?: string; aiReason?: string }
    | { ok: true; nextStatus: IssueRow['status']; aiVerifiedFixed: boolean; message: string };

  const commitUpdate = db.transaction((): TxOutcome => {
    const fresh = db.prepare('SELECT * FROM issues WHERE id = ? AND hidden = 0').get(issue.id) as IssueRow | undefined;
    if (!fresh) return { ok: false, status: 404, error: '问题点不存在' };
    const freshReopenTs = latestReopenTs(fresh.id);
    const ts = now();

    if (fresh.status === 'fixed') return { ok: false, status: 400, error: '该问题点已标记为「已整改」，无需重复提交' };
    const dupRecent = db
      .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('fixed','fixed_claim','recheck') AND created_at > ?")
      .get(fresh.id, user.id, ts - 86400_000);
    if (dupRecent) return { ok: false, status: 429, error: '24 小时内已对该点位提交过复查，明天再来吧' };

    const prior =
      type === 'fixed' && !user.is_guest
        ? queryPriorFormalResolution(fresh.id, user.id, freshReopenTs)
        : { priorFormalClaims: 0, priorAiVerifiedClaim: false, priorAiVerifyNote: '' };

    const decision = decideRecheckOutcome({
      type,
      currentStatus: fresh.status,
      isGuest: !!user.is_guest,
      isOwnerOrAdmin,
      priorFormalClaims: prior.priorFormalClaims,
      priorAiVerifiedClaim: prior.priorAiVerifiedClaim,
      priorAiVerifyNote: prior.priorAiVerifyNote,
      isFirstRewardForIssue: !hasPriorRecheckReward(fresh.id, user.id),
      aiCompare,
    });
    if (!decision.accepted) {
      return { ok: false, status: decision.httpStatus, error: decision.error, aiVerdict: aiCompare?.verdict, aiReason: aiCompare?.summary };
    }

    db.prepare(
      `INSERT INTO updates (id, issue_id, user_id, type, note, photo, ai_verdict, ai_confidence, ai_reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      uid(),
      fresh.id,
      user.id,
      decision.storedType,
      String(body.note || '').slice(0, 200),
      photo,
      type === 'fixed' ? aiCompare?.verdict || '' : '',
      type === 'fixed' ? aiCompare?.confidence || 0 : 0,
      type === 'fixed' ? aiCompare?.summary || '' : '',
      ts,
    );

    if (decision.nextStatus === 'fixed') {
      db.prepare(
        `UPDATE issues
         SET status = 'fixed',
             ai_verified_fixed = CASE WHEN ? = 1 THEN 1 ELSE ai_verified_fixed END,
             ai_verify_note = CASE WHEN ? = 1 THEN ? ELSE ai_verify_note END,
             ai_verified_at = CASE WHEN ? = 1 THEN ? ELSE ai_verified_at END,
             resolved_at = ?,
             pass_status = 'passable',
             pass_at = ?,
             pass_user_id = ?,
             pass_by = ?,
             pass_nearby = 0,
             pass_distance = NULL,
             pass_note = '复查确认已整改可通行',
             updated_at = ?
         WHERE id = ?`,
      ).run(
        decision.markAiVerified ? 1 : 0,
        decision.markAiVerified ? 1 : 0,
        decision.aiVerifyNote,
        decision.markAiVerified ? 1 : 0,
        ts,
        ts,
        ts,
        user.id,
        user.nickname,
        ts,
        fresh.id,
      );
      db.prepare('DELETE FROM report_cache').run();
    } else if (type === 'recheck') {
      db.prepare(
        `UPDATE issues
         SET pass_status = 'blocked',
             pass_at = ?,
             pass_user_id = ?,
             pass_by = ?,
             pass_nearby = 0,
             pass_distance = NULL,
             pass_note = '现场复查：问题仍存在',
             updated_at = ?
         WHERE id = ?`,
      ).run(ts, user.id, user.nickname, ts, fresh.id);
    } else if (decision.nextStatus !== fresh.status || decision.markAiVerified) {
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
        fresh.id,
      );
      db.prepare('DELETE FROM report_cache').run();
    }

    return {
      ok: true,
      nextStatus: decision.nextStatus,
      aiVerifiedFixed: decision.markAiVerified || !!fresh.ai_verified_fixed,
      message: decision.message,
    };
  });

  const outcome = await runTxWithPhotoCleanup(photo, commitUpdate);
  if (!outcome.ok) {
    return c.json({ error: outcome.error, aiVerdict: outcome.aiVerdict, aiReason: outcome.aiReason }, outcome.status);
  }

  return c.json({
    ok: true,
    status: outcome.nextStatus,
    message: outcome.message,
    aiVerifiedFixed: outcome.aiVerifiedFixed,
    aiVerdict: type === 'fixed' ? aiCompare?.verdict || '' : '',
    aiReason: type === 'fixed' ? aiCompare?.summary || '' : '',
  });
});

// ---------- 附近路人 1 秒顺手确认通行：「现在可以走了」 / 「目前仍挡道」（免拍照） ----------
issueActionRoutes.post('/api/issues/:id/passability', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '请先登录或开启游客体验' }, 401);
  if (user.is_guest && !rateLimit(`pass:guest:${clientIp(c)}`, 30, 3600_000)) {
    return c.json({ error: '操作太频繁，请稍后再试' }, 429);
  }
  if (!user.is_guest && !rateLimit(`pass:user:${user.id}`, 60, 3600_000)) {
    return c.json({ error: '操作太频繁，请稍后再试' }, 429);
  }

  const body = await c.req.json().catch(() => ({}));
  const passStatus = body.status === 'passable' ? 'passable' : body.status === 'blocked' ? 'blocked' : null;
  if (!passStatus) return c.json({ error: '请选择「现在可以走了」或「目前仍挡道」' }, 400);

  const storedType = passStatus === 'passable' ? 'passable' : 'still_blocked';
  const note = String(body.note || '').trim().slice(0, 100);
  const rawLat = parseCoordinate(body.lat);
  const rawLng = parseCoordinate(body.lng);

  const commitPass = db.transaction(() => {
    const issue = db.prepare('SELECT * FROM issues WHERE id = ? AND hidden = 0').get(c.req.param('id')) as IssueRow | undefined;
    if (!issue) return { ok: false as const, status: 404 as const, error: '问题点不存在' };
    const ts = now();

    if (issue.status === 'fixed' && passStatus === 'passable' && issue.pass_status !== 'blocked') {
      return { ok: false as const, status: 400 as const, error: '该点位已标为整改恢复通行，无需重复确认「现在可以走了」' };
    }

    // 防刷：同用户同点位 10 分钟内任一通行结论合并冷却（防反复切换刷分），24 小时内最多确认 3 次
    const recentAny = db
      .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('passable','still_blocked') AND created_at > ?")
      .get(issue.id, user.id, ts - 600_000);
    if (recentAny) {
      return { ok: false as const, status: 429 as const, error: '你刚刚已经确认过这条路况了，10 分钟后再更新吧' };
    }
    const dailyCount = (
      db
        .prepare("SELECT COUNT(*) AS n FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('passable','still_blocked') AND created_at > ?")
        .get(issue.id, user.id, ts - 86400_000) as { n: number }
    ).n;
    if (dailyCount >= 3) {
      return { ok: false as const, status: 429 as const, error: '今天对该点位提交的通行确认已达上限，明天再来吧' };
    }

    let nearby = 0;
    let distRounded: number | null = null;
    if (isValidLatLng(rawLat, rawLng)) {
      const d = distanceMeters({ lat: rawLat, lng: rawLng }, { lat: issue.lat, lng: issue.lng });
      if (d <= 500) {
        nearby = 1;
        distRounded = Math.max(10, Math.round(d / 10) * 10);
      }
    }

    // 安全防覆盖：禁止远程未定位访客覆盖 2 小时内由附近现场路人或正式用户/管理员发出的「仍挡道」警告
    const lastBlockedByFormal =
      issue.pass_status === 'blocked' && !!issue.pass_user_id
        ? (
            db.prepare('SELECT is_guest FROM users WHERE id = ?').get(issue.pass_user_id) as
              | { is_guest: number }
              | undefined
          )?.is_guest === 0
        : false;
    if (
      user.is_guest &&
      !nearby &&
      passStatus === 'passable' &&
      issue.pass_status === 'blocked' &&
      (issue.pass_nearby || lastBlockedByFormal) &&
      issue.pass_at &&
      ts - issue.pass_at < 2 * 3600_000
    ) {
      return {
        ok: false as const,
        status: 400 as const,
        error: '2 小时内已有现场路人或正式用户确认此处仍挡道，请到现场附近确认或升级正式账号后再更新',
      };
    }

    const hadPriorPass = !!db
      .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('passable','still_blocked')")
      .get(issue.id, user.id);

    db.prepare(
      `INSERT INTO updates (id, issue_id, user_id, type, note, photo, nearby, distance_meters, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    ).run(uid(), issue.id, user.id, storedType, note, nearby, distRounded, ts);

    db.prepare(
      `UPDATE issues
       SET pass_status = ?,
           pass_at = ?,
           pass_user_id = ?,
           pass_by = ?,
           pass_nearby = ?,
           pass_distance = ?,
           pass_note = ?,
           updated_at = ?
       WHERE id = ?`,
    ).run(passStatus, ts, user.id, user.nickname, nearby, distRounded, note, ts, issue.id);

    const earnedPoints = issue.user_id !== user.id && !hadPriorPass;
    return { ok: true as const, ts, nearby: !!nearby, distRounded, earnedPoints };
  });

  const r = commitPass();
  if (!r.ok) return c.json({ error: r.error }, r.status);

  const label = passStatus === 'passable' ? '现在可以走了' : '目前仍挡道';
  const nearbyHint = r.nearby ? `（现场约 ${r.distRounded} 米内）` : '';
  const ptsHint = r.earnedPoints ? (user.is_guest ? '，累计 +3 公益分' : '，积分 +3') : '';
  return c.json({
    ok: true,
    passStatus,
    passAt: r.ts,
    passBy: user.nickname,
    passNearby: r.nearby,
    passIsGuest: !!user.is_guest,
    passDistance: r.distRounded,
    passNote: note,
    message: `已确认「${label}」${nearbyHint}${ptsHint}`,
  });
});

// ---------- 显性问题处理流：认领处理 / 提交处理进展 / 拍照验真办结 / 复发重开 ----------
issueActionRoutes.post('/api/issues/:id/handle', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '请先登录或开启游客体验' }, 401);
  const issue = db.prepare('SELECT * FROM issues WHERE id = ? AND hidden = 0').get(c.req.param('id')) as IssueRow | undefined;
  if (!issue) return c.json({ error: '问题点不存在' }, 404);

  const ct = c.req.header('content-type') || '';
  let action = '';
  let roleLabelRaw = '';
  let note = '';
  let rawPhoto: Buffer | null = null;

  if (ct.includes('multipart/form-data')) {
    const body = await c.req.parseBody();
    action = String(body.action || '');
    roleLabelRaw = String(body.roleLabel || '');
    note = String(body.note || '').trim().slice(0, 200);
    try {
      rawPhoto = await readImage(body.photo);
    } catch (e) {
      return c.json({ error: (e as Error).message || '图片读取失败' }, 400);
    }
  } else {
    const body = await c.req.json().catch(() => ({}));
    action = String(body.action || '');
    roleLabelRaw = String(body.roleLabel || '');
    note = String(body.note || '').trim().slice(0, 200);
  }

  if (!['claim', 'progress', 'resolve', 'reopen'].includes(action)) {
    return c.json({ error: '处理动作无效' }, 400);
  }

  const adminActor = user.role === 'admin' || isAdmin(c);
  if (user.is_guest) {
    const limitPerUser = action === 'claim' ? 5 : GUEST_HANDLE_HOURLY;
    const okUser = rateLimit(`handle:guest:${action}:${user.id}`, limitPerUser, 3600_000);
    const okIp = rateLimit(`handle:guest:ip:${clientIp(c)}`, GUEST_HANDLE_IP_HOURLY, 3600_000);
    if (!okUser || !okIp) {
      return c.json({ error: '访客操作次数较多，升级正式账号即可解除限制并入榜' }, 429);
    }
  } else {
    const limit = action === 'claim' ? 15 : 30;
    if (!rateLimit(`handle:user:${action}:${user.id}`, limit, 3600_000)) {
      return c.json({ error: '操作过于频繁，请稍后再试' }, 429);
    }
  }

  const normalizedRole = adminActor && roleLabelRaw === '平台管理员' ? '平台管理员' : normalizeHandlerRole(roleLabelRaw);

  // 分支 1：提交处理完成（办结整改，必须带现场处理后照片，走 AI 前后对比验真 + 自动打码）
  if (action === 'resolve') {
    if (issue.status === 'fixed') {
      return c.json({ error: '该问题点已标为「已整改」，无需重复办结' }, 400);
    }
    if (!rawPhoto) {
      return c.json({ error: '请上传处理后的现场照片，供 AI 前后对比验真与公示' }, 400);
    }
    const recent = db
      .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('fixed','fixed_claim') AND created_at > ?")
      .get(issue.id, user.id, now() - 86400_000);
    if (recent && !adminActor) {
      return c.json({ error: '24 小时内已对该点位提交过处理办结，明天再来吧' }, 429);
    }

    const prepared = await prepareCompareUpdatePhoto(rawPhoto, issue);
    if (!prepared.ok) return c.json({ error: prepared.error }, prepared.status);
    const { aiCompare } = prepared;

    const isOwnerOrAdmin = issue.user_id === user.id || adminActor;
    const preDecision = decideRecheckOutcome({
      type: 'fixed',
      currentStatus: issue.status,
      isGuest: !!user.is_guest,
      isOwnerOrAdmin,
      priorFormalClaims: 0,
      aiCompare,
    });
    if (!preDecision.accepted) {
      return c.json({ error: preDecision.error, aiVerdict: aiCompare.verdict, aiReason: aiCompare.summary }, preDecision.httpStatus);
    }

    const photo = await prepared.saveBlurred();

    const commitResolve = db.transaction(() => {
      const fresh = db.prepare('SELECT * FROM issues WHERE id = ? AND hidden = 0').get(issue.id) as IssueRow | undefined;
      if (!fresh) return { ok: false as const, status: 404 as const, error: '问题点不存在' };
      const freshReopenTs = latestReopenTs(fresh.id);
      const ts = now();

      if (fresh.status === 'fixed') return { ok: false as const, status: 400 as const, error: '该问题点已标为「已整改」，无需重复办结' };
      const dupRecent = db
        .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('fixed','fixed_claim') AND created_at > ?")
        .get(fresh.id, user.id, ts - 86400_000);
      if (dupRecent && !adminActor) return { ok: false as const, status: 429 as const, error: '24 小时内已对该点位提交过处理办结，明天再来吧' };

      const prior = !user.is_guest
        ? queryPriorFormalResolution(fresh.id, user.id, freshReopenTs)
        : { priorFormalClaims: 0, priorAiVerifiedClaim: false, priorAiVerifyNote: '' };

      const decision = decideRecheckOutcome({
        type: 'fixed',
        currentStatus: fresh.status,
        isGuest: !!user.is_guest,
        isOwnerOrAdmin,
        priorFormalClaims: prior.priorFormalClaims,
        priorAiVerifiedClaim: prior.priorAiVerifiedClaim,
        priorAiVerifyNote: prior.priorAiVerifyNote,
        isFirstRewardForIssue: !hasPriorRecheckReward(fresh.id, user.id),
        aiCompare,
      });
      if (!decision.accepted) {
        return { ok: false as const, status: decision.httpStatus, error: decision.error };
      }

      const finalNote = note || '已现场处理完成并上传前后对比照片';
      db.prepare(
        `INSERT INTO updates (id, issue_id, user_id, type, note, photo, ai_verdict, ai_confidence, ai_reason, role_label, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        uid(),
        fresh.id,
        user.id,
        decision.storedType,
        finalNote,
        photo,
        aiCompare.verdict || '',
        aiCompare.confidence || 0,
        aiCompare.summary || '',
        normalizedRole,
        ts,
      );

      if (decision.nextStatus === 'fixed') {
        db.prepare(
          `UPDATE issues
           SET status = 'fixed',
               handler_user_id = ?,
               handler_name = ?,
               handler_role = ?,
               handler_note = ?,
               handled_at = ?,
               resolved_at = ?,
               ai_verified_fixed = CASE WHEN ? = 1 THEN 1 ELSE ai_verified_fixed END,
               ai_verify_note = CASE WHEN ? = 1 THEN ? ELSE ai_verify_note END,
               ai_verified_at = CASE WHEN ? = 1 THEN ? ELSE ai_verified_at END,
               pass_status = 'passable',
               pass_at = ?,
               pass_user_id = ?,
               pass_by = ?,
               pass_nearby = 0,
               pass_distance = NULL,
               pass_note = '现场处理完成，现在可以走了',
               updated_at = ?
           WHERE id = ?`,
        ).run(
          user.id,
          user.nickname,
          normalizedRole,
          finalNote,
          ts,
          ts,
          decision.markAiVerified ? 1 : 0,
          decision.markAiVerified ? 1 : 0,
          decision.aiVerifyNote,
          decision.markAiVerified ? 1 : 0,
          ts,
          ts,
          user.id,
          user.nickname,
          ts,
          fresh.id,
        );
        db.prepare('DELETE FROM report_cache').run();
        return {
          ok: true as const,
          nextStatus: 'fixed' as const,
          aiVerifiedFixed: decision.markAiVerified || !!fresh.ai_verified_fixed,
          message: decision.message,
        };
      }

      // 访客提交 fixed_claim 不变更主状态也不占用 handler；正式市民待二次确认时仅在无有效正式处理人锁时推进到处理中
      if (user.is_guest) {
        return {
          ok: true as const,
          nextStatus: fresh.status,
          aiVerifiedFixed: !!fresh.ai_verified_fixed,
          message: decision.message,
        };
      }
      const fallbackStatus = fresh.status === 'pending' || fresh.status === 'reported' ? 'processing' : fresh.status;
      const canSetHandler = !isFormalHandlerLocked(fresh, user.id, ts);
      if (canSetHandler) {
        db.prepare(
          `UPDATE issues
           SET status = ?,
               handler_user_id = ?,
               handler_name = ?,
               handler_role = ?,
               handler_note = ?,
               handled_at = ?,
               updated_at = ?
           WHERE id = ?`,
        ).run(fallbackStatus, user.id, user.nickname, normalizedRole, finalNote, ts, ts, fresh.id);
      } else {
        db.prepare('UPDATE issues SET status = ?, updated_at = ? WHERE id = ?').run(fallbackStatus, ts, fresh.id);
      }
      db.prepare('DELETE FROM report_cache').run();
      return {
        ok: true as const,
        nextStatus: fallbackStatus,
        aiVerifiedFixed: !!fresh.ai_verified_fixed,
        message: decision.message,
      };
    });

    const outcome = await runTxWithPhotoCleanup(photo, commitResolve);
    if (!outcome.ok) {
      return c.json({ error: outcome.error, aiVerdict: aiCompare.verdict, aiReason: aiCompare.summary }, outcome.status);
    }

    return c.json({
      ok: true,
      status: outcome.nextStatus,
      message: outcome.message,
      aiVerifiedFixed: outcome.aiVerifiedFixed,
      aiVerdict: aiCompare.verdict || '',
      aiReason: aiCompare.summary || '',
    });
  }

  // 分支 2：认领处理 / 更新处理进展 / 复发重开
  const computeHandleDecision = (row: IssueRow, tsNow: number) => {
    const hasLockedHandler = row.status === 'processing' && isFormalHandlerLocked(row, user.id, tsNow);
    const alreadyClaimedByMe = !!db
      .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('claimed','processing')")
      .get(row.id, user.id);

    return decideHandleAction({
      action: action as 'claim' | 'progress' | 'reopen',
      currentStatus: row.status,
      isGuest: !!user.is_guest,
      isAdmin: adminActor,
      isOwner: row.user_id === user.id,
      isAiVerifiedFixed: !!row.ai_verified_fixed,
      isAdminResolved: row.handler_user_id === 'system_admin',
      hasLockedHandler,
      isFirstClaimByUser: !alreadyClaimedByMe,
      roleLabel: normalizedRole,
      note,
      hasPhoto: !!rawPhoto,
    });
  };

  // 先做快速前置校验，避免无效请求浪费图片处理与 AI 审核配额
  const preDecision = computeHandleDecision(issue, now());
  if (!preDecision.accepted) {
    return c.json({ error: preDecision.error }, preDecision.httpStatus);
  }
  if (action === 'reopen' && !adminActor) {
    const recentReopen = db
      .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND type = 'reopened' AND created_at > ?")
      .get(issue.id, now() - 3600_000);
    if (recentReopen) {
      return c.json({ error: '该点位 1 小时内已被重新开启过，请稍后再试' }, 429);
    }
  } else if ((action === 'claim' || action === 'progress') && !adminActor) {
    const recentMine = db
      .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('claimed','processing') AND created_at > ?")
      .get(issue.id, user.id, now() - 15_000);
    if (recentMine) {
      return c.json({ error: '你刚刚已提交过处理进展，请稍后再更新' }, 429);
    }
  }

  let savedPhoto: string | null = null;
  if (rawPhoto) {
    const saved = await moderateAndBlurUpdatePhoto(rawPhoto);
    if (!saved.ok) return c.json({ error: saved.error }, saved.status);
    savedPhoto = saved.photo;
  }

  const commitAction = db.transaction(() => {
    const fresh = db.prepare('SELECT * FROM issues WHERE id = ? AND hidden = 0').get(issue.id) as IssueRow | undefined;
    if (!fresh) return { ok: false as const, status: 404 as const, error: '问题点不存在' };
    const ts = now();
    if (action === 'reopen' && !adminActor) {
      const recentReopen = db
        .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND type = 'reopened' AND created_at > ?")
        .get(fresh.id, ts - 3600_000);
      if (recentReopen) return { ok: false as const, status: 429 as const, error: '该点位 1 小时内已被重新开启过，请稍后再试' };
    } else if ((action === 'claim' || action === 'progress') && !adminActor) {
      const recentMine = db
        .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('claimed','processing') AND created_at > ?")
        .get(fresh.id, user.id, ts - 15_000);
      if (recentMine) return { ok: false as const, status: 429 as const, error: '你刚刚已提交过处理进展，请稍后再更新' };
    }

    const decision = computeHandleDecision(fresh, ts);
    if (!decision.accepted) {
      return { ok: false as const, status: decision.httpStatus, error: decision.error };
    }

    db.prepare(
      `INSERT INTO updates (id, issue_id, user_id, type, note, photo, role_label, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(uid(), fresh.id, user.id, decision.storedType, decision.note, savedPhoto, decision.roleLabel, ts);

    if (action === 'reopen') {
      db.prepare(
        `UPDATE issues
         SET status = 'pending',
             ai_verified_fixed = 0,
             ai_verify_note = '',
             ai_verified_at = NULL,
             reported_at = NULL,
             resolved_at = NULL,
             handler_user_id = '',
             handler_name = '',
             handler_role = '',
             handler_note = '',
             handled_at = NULL,
             pass_status = 'blocked',
             pass_at = ?,
             pass_user_id = ?,
             pass_by = ?,
             pass_nearby = 0,
             pass_distance = NULL,
             pass_note = ?,
             updated_at = ?
         WHERE id = ?`,
      ).run(ts, user.id, user.nickname, decision.note.slice(0, 100), ts, fresh.id);
    } else if (decision.updateHandler) {
      db.prepare(
        `UPDATE issues
         SET status = ?,
             handler_user_id = ?,
             handler_name = ?,
             handler_role = ?,
             handler_note = ?,
             handled_at = ?,
             updated_at = ?
         WHERE id = ?`,
      ).run(decision.nextStatus, user.id, user.nickname, decision.roleLabel, decision.note, ts, ts, fresh.id);
    } else {
      db.prepare('UPDATE issues SET status = ?, updated_at = ? WHERE id = ?').run(decision.nextStatus, ts, fresh.id);
    }
    db.prepare('DELETE FROM report_cache').run();
    return {
      ok: true as const,
      nextStatus: decision.nextStatus,
      message: decision.message,
      handlerName: action === 'reopen' ? '' : decision.updateHandler ? user.nickname : fresh.handler_name || '',
      handlerRole: action === 'reopen' ? '' : decision.updateHandler ? decision.roleLabel : fresh.handler_role || '',
    };
  });

  const actionRes = await runTxWithPhotoCleanup(savedPhoto, commitAction);
  if (!actionRes.ok) {
    return c.json({ error: actionRes.error }, actionRes.status);
  }

  return c.json({
    ok: true,
    status: actionRes.nextStatus,
    handlerName: actionRes.handlerName,
    handlerRole: actionRes.handlerRole,
    message: actionRes.message,
  });
});
