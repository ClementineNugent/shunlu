import { db, type IssueRow, type IssueStatus } from '../db.js';
import { scoreActionableIssue } from './recheck.js';
import { boundingBox, distanceMeters, polylineBounds, type LatLng, type RouteCandidateIssue } from './spatial.js';

export const ISSUE_SELECT = `
  SELECT i.*, u.nickname, u.is_guest AS is_guest_author,
    (SELECT COUNT(*) FROM confirmations c WHERE c.issue_id = i.id) AS confirm_count,
    (SELECT pu.is_guest FROM users pu WHERE pu.id = i.pass_user_id) AS pass_is_guest
  FROM issues i JOIN users u ON u.id = i.user_id`;

export type EnrichedIssueRow = IssueRow & {
  confirm_count?: number;
  nickname?: string;
  is_guest_author?: number;
  pass_is_guest?: number | null;
};

export function publicIssue(i: EnrichedIssueRow) {
  return {
    id: i.id,
    lat: i.lat,
    lng: i.lng,
    address: i.address,
    city: i.city,
    district: i.district,
    category: i.category,
    severity: i.severity,
    title: i.title,
    description: i.description,
    department: i.department,
    channel: i.channel,
    reportText: i.report_text,
    photo: `/uploads/${i.photo}`,
    status: i.status,
    hidden: !!i.hidden,
    confirmCount: i.confirm_count ?? 0,
    nickname: i.nickname ?? '',
    isGuestAuthor: !!i.is_guest_author,
    aiVerifiedFixed: !!i.ai_verified_fixed,
    aiVerifyNote: i.ai_verify_note || '',
    aiVerifiedAt: i.ai_verified_at || null,
    handlerName: i.handler_name || '',
    handlerRole: i.handler_role || '',
    handlerNote: i.handler_note || '',
    handledAt: i.handled_at || null,
    isAdminResolved: i.handler_user_id === 'system_admin',
    reportedAt: i.reported_at || null,
    resolvedAt: i.resolved_at || null,
    passStatus: (i.pass_status || '') as '' | 'passable' | 'blocked',
    passAt: i.pass_at || null,
    passBy: i.pass_by || '',
    passNearby: !!i.pass_nearby,
    passIsGuest: !!i.pass_is_guest,
    passDistance: i.pass_distance ?? null,
    passNote: i.pass_note || '',
    createdAt: i.created_at,
  };
}

export function levelOf(points: number) {
  const levels = [
    { min: 0, name: '见习体检官' },
    { min: 50, name: '体检官' },
    { min: 200, name: '高级体检官' },
    { min: 500, name: '首席体检官' },
  ];
  let idx = 0;
  levels.forEach((l, i) => points >= l.min && (idx = i));
  const next = levels[idx + 1];
  return { name: levels[idx].name, index: idx, next: next ? { name: next.name, need: next.min - points } : null };
}

export function computeBadges(stats: Record<string, number>) {
  return [
    { id: 'first', name: '初次体检', desc: '完成第一次随手拍', got: stats.issues >= 1 },
    { id: 'ten', name: '火眼金睛', desc: '累计标记 10 个问题', got: stats.issues >= 10 },
    { id: 'echo', name: '一呼百应', desc: '你的标记被确认 10 次', got: stats.confirmed >= 10 },
    { id: 'helper', name: '热心路人', desc: '为他人的标记点 5 次“我也遇到”', got: stats.helped >= 5 },
    { id: 'fixer', name: '见证改变', desc: '你标记的问题有 1 个已整改', got: stats.fixed >= 1 },
    { id: 'recheck', name: '回头看', desc: '提交 1 次整改复查', got: stats.rechecks >= 1 },
    { id: 'handler', name: '顺手解困', desc: '参与处理或顺手确认通行 1 次', got: (stats.handled ?? 0) >= 1 },
    { id: 'traveler', name: '城市漫游者', desc: '在 2 个以上城市留下标记', got: stats.cities >= 2 },
  ];
}

const nearbyBoxStmt = db.prepare(
  `${ISSUE_SELECT}
   WHERE i.hidden = 0 AND i.status <> 'fixed'
     AND i.lat BETWEEN ? AND ?
     AND i.lng BETWEEN ? AND ?
   ORDER BY i.created_at DESC
   LIMIT 60`,
);

/** 返回某问题点最近一次「重新开启」时间戳，用于隔离不同处置轮次的复查与结案共识 */
export function latestReopenTs(issueId: string): number {
  return (
    db.prepare("SELECT COALESCE(MAX(created_at), 0) AS ts FROM updates WHERE issue_id = ? AND type = 'reopened'").get(issueId) as {
      ts: number;
    }
  ).ts;
}

/** 查询当前处置轮次中其他正式市民已提交的结案凭证与 AI 核验记录 */
export function queryPriorFormalResolution(
  issueId: string,
  excludeUserId: string,
  sinceTs: number,
): { priorFormalClaims: number; priorAiVerifiedClaim: boolean; priorAiVerifyNote: string } {
  const row = db
    .prepare(
      `SELECT COUNT(DISTINCT up.user_id) AS n,
              MAX(CASE WHEN up.ai_verdict = 'fixed' AND up.ai_confidence >= 75 THEN 1 ELSE 0 END) AS has_ai_ok
       FROM updates up JOIN users u ON u.id = up.user_id
       WHERE up.issue_id = ? AND up.type IN ('fixed','fixed_claim')
         AND up.user_id <> ? AND u.is_guest = 0 AND u.id <> 'system_admin' AND up.created_at > ?`,
    )
    .get(issueId, excludeUserId, sinceTs) as { n: number; has_ai_ok: number };

  const aiNoteRow = row.has_ai_ok
    ? (db
        .prepare(
          `SELECT up.ai_reason FROM updates up JOIN users u ON u.id = up.user_id
           WHERE up.issue_id = ? AND up.type IN ('fixed','fixed_claim')
             AND up.ai_verdict = 'fixed' AND up.ai_confidence >= 75
             AND u.is_guest = 0 AND u.id <> 'system_admin' AND up.created_at > ?
           ORDER BY up.created_at DESC LIMIT 1`,
        )
        .get(issueId, sinceTs) as { ai_reason: string } | undefined)
    : undefined;

  return {
    priorFormalClaims: row.n,
    priorAiVerifiedClaim: !!row.has_ai_ok,
    priorAiVerifyNote: aiNoteRow?.ai_reason || '',
  };
}

/** 判断用户是否曾对该问题点获得过 +20 复查/办结积分奖励 */
export function hasPriorRecheckReward(issueId: string, userId: string): boolean {
  return !!db
    .prepare("SELECT 1 FROM updates WHERE issue_id = ? AND user_id = ? AND type IN ('fixed','recheck','fixed_claim')")
    .get(issueId, userId);
}

const userConfirmedStmt = db.prepare('SELECT issue_id FROM confirmations WHERE user_id = ? AND issue_id IN (SELECT value FROM json_each(?))');

/** 查询指定坐标半径内（默认 50 米）的未整改路障，用于拍照提交前自动防重复提醒 */
export function findNearbyDuplicates(params: {
  lat: number;
  lng: number;
  radiusMeters?: number;
  category?: string;
  userId?: string | null;
  limit?: number;
}) {
  const radius = Math.max(10, Math.min(200, Math.round(params.radiusMeters ?? 50)));
  const box = boundingBox(params.lat, params.lng, radius);
  const rows = nearbyBoxStmt.all(box.minLat, box.maxLat, box.minLng, box.maxLng) as EnrichedIssueRow[];

  const matches = rows
    .map((row) => ({
      row,
      distance: distanceMeters({ lat: params.lat, lng: params.lng }, { lat: row.lat, lng: row.lng }),
      sameCategory: !!params.category && row.category === params.category,
    }))
    .filter((item) => item.distance <= radius)
    .sort((a, b) => {
      if (a.sameCategory !== b.sameCategory) return a.sameCategory ? -1 : 1;
      if (Math.abs(a.distance - b.distance) > 5) return a.distance - b.distance;
      return (b.row.confirm_count ?? 0) - (a.row.confirm_count ?? 0);
    })
    .slice(0, params.limit ?? 5);

  const confirmedSet = new Set<string>();
  if (params.userId && matches.length > 0) {
    const idsJson = JSON.stringify(matches.map((m) => m.row.id));
    const confirmedRows = userConfirmedStmt.all(params.userId, idsJson) as { issue_id: string }[];
    for (const r of confirmedRows) confirmedSet.add(r.issue_id);
  }

  return matches.map(({ row, distance, sameCategory }) => ({
    ...publicIssue(row),
    distanceMeters: Math.round(distance),
    sameCategory,
    mine: !!params.userId && row.user_id === params.userId,
    confirmedByMe: confirmedSet.has(row.id),
  }));
}

const routeBoxStmt = db.prepare(
  `${ISSUE_SELECT}
   WHERE i.hidden = 0 AND i.status <> 'fixed'
     AND i.lat BETWEEN ? AND ?
     AND i.lng BETWEEN ? AND ?
   LIMIT 400`,
);

/** 使用空间外包框快速预筛选步行路线沿途可能经过的未整改路障 */
export function queryRouteCandidates(polyline: LatLng[], padMeters: number): RouteCandidateIssue[] {
  if (polyline.length === 0) return [];
  const box = polylineBounds(polyline, padMeters);
  const rows = routeBoxStmt.all(box.minLat, box.maxLat, box.minLng, box.maxLng) as EnrichedIssueRow[];
  return rows.map((row) => ({
    id: row.id,
    lat: row.lat,
    lng: row.lng,
    address: row.address,
    city: row.city,
    district: row.district,
    category: row.category,
    severity: row.severity,
    title: row.title,
    description: row.description,
    photo: `/uploads/${row.photo}`,
    status: row.status,
    confirmCount: row.confirm_count ?? 0,
    passStatus: (row.pass_status || '') as '' | 'passable' | 'blocked',
    passAt: row.pass_at || null,
    passBy: row.pass_by || '',
    passNearby: !!row.pass_nearby,
    passIsGuest: !!row.pass_is_guest,
    handlerName: row.handler_name || '',
    createdAt: row.created_at,
  }));
}

/** 聚合待处理与急需路人顺手回看的问题列表，支撑首页「顺手确认」抽屉与「问题处理台」 */
export function queryActionableIssues(params: {
  lat?: number | null;
  lng?: number | null;
  city?: string;
  status?: IssueStatus | 'need_confirm' | '';
  limit?: number;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const baseWhere = ['i.hidden = 0'];
  const baseArgs: unknown[] = [];
  if (params.city) {
    baseWhere.push('i.city = ?');
    baseArgs.push(params.city);
  }
  const baseSql = baseWhere.join(' AND ');

  // 1. 全量精确统计四态数量（不被列表分页 LIMIT 截断，与 /api/stats 保持严格一致）
  const counts = { pending: 0, reported: 0, processing: 0, fixed: 0, needConfirm: 0 };
  const groupedCounts = db
    .prepare(`SELECT status, COUNT(*) AS n FROM issues i WHERE ${baseSql} GROUP BY status`)
    .all(...baseArgs) as { status: IssueStatus; n: number }[];
  for (const row of groupedCounts) {
    if (row.status in counts) counts[row.status] = row.n;
  }

  // 2. 未整改问题独立查询（不受历史大量已整改记录挤压，保证最老的已反映逾期点位永不丢失）
  const activeRows = db
    .prepare(`${ISSUE_SELECT} WHERE ${baseSql} AND i.status <> 'fixed' ORDER BY i.created_at ASC LIMIT 1000`)
    .all(...baseArgs) as EnrichedIssueRow[];

  const hasPos = typeof params.lat === 'number' && Number.isFinite(params.lat) && typeof params.lng === 'number' && Number.isFinite(params.lng);
  const pos = hasPos ? { lat: params.lat as number, lng: params.lng as number } : null;

  const enrich = (row: EnrichedIssueRow) => {
    const pub = publicIssue(row);
    const dist = pos ? Math.round(distanceMeters(pos, { lat: row.lat, lng: row.lng })) : null;
    const meta = scoreActionableIssue(
      {
        status: pub.status,
        severity: pub.severity,
        createdAt: pub.createdAt,
        reportedAt: pub.reportedAt,
        handledAt: pub.handledAt,
        passAt: pub.passAt,
        passStatus: pub.passStatus,
      },
      dist,
      nowMs,
    );
    return {
      ...pub,
      distanceMeters: dist,
      hoursSinceActivity: meta.hoursSinceActivity,
      daysSinceReported: meta.daysSinceReported,
      needsRecheck: meta.needsRecheck,
      actionScore: meta.score,
    };
  };

  const activeEnriched = activeRows.map(enrich);
  const overdueConfirm = activeEnriched
    .filter((i) => i.needsRecheck)
    .sort((a, b) => b.actionScore - a.actionScore || b.createdAt - a.createdAt);
  counts.needConfirm = overdueConfirm.length;

  const limit = Math.max(1, Math.min(100, Math.round(params.limit ?? 30)));
  const needConfirm = overdueConfirm.slice(0, Math.min(15, limit));

  let filtered: ReturnType<typeof enrich>[];
  if (params.status === 'need_confirm') {
    filtered = overdueConfirm;
  } else if (params.status === 'fixed') {
    const fixedRows = db
      .prepare(`${ISSUE_SELECT} WHERE ${baseSql} AND i.status = 'fixed' ORDER BY COALESCE(i.resolved_at, i.updated_at) DESC LIMIT ?`)
      .all(...baseArgs, limit) as EnrichedIssueRow[];
    filtered = fixedRows.map(enrich);
  } else if (params.status && ['pending', 'reported', 'processing'].includes(params.status)) {
    filtered = activeEnriched.filter((i) => i.status === params.status);
    if (pos) filtered = [...filtered].sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity));
    else filtered = [...filtered].sort((a, b) => b.actionScore - a.actionScore || b.createdAt - a.createdAt);
  } else {
    const fixedRows = db
      .prepare(`${ISSUE_SELECT} WHERE ${baseSql} AND i.status = 'fixed' ORDER BY COALESCE(i.resolved_at, i.updated_at) DESC LIMIT 40`)
      .all(...baseArgs) as EnrichedIssueRow[];
    const order: Record<IssueStatus, number> = { processing: 0, reported: 1, pending: 2, fixed: 3 };
    filtered = [...activeEnriched, ...fixedRows.map(enrich)].sort(
      (a, b) => order[a.status] - order[b.status] || b.actionScore - a.actionScore || b.createdAt - a.createdAt,
    );
  }

  return {
    counts,
    needConfirm,
    items: filtered.slice(0, limit),
  };
}
