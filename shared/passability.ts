/** 实时通行确认在 48 小时内视为有效展示，24 小时内直接纳入出门前路线语音播报 */
export const PASSABILITY_FRESH_MS = 48 * 3600_000;
export const PASSABILITY_ROUTE_MS = 24 * 3600_000;

export function isPassabilityFresh(passAt?: number | null, nowMs = Date.now(), windowMs = PASSABILITY_FRESH_MS): boolean {
  if (!passAt || !Number.isFinite(passAt)) return false;
  const age = nowMs - passAt;
  return age >= -60_000 && age <= windowMs;
}

/** 结构性物理破损隐患：不得被远程未定位访客的一句「现在可以走了」静默或降级安全告警 */
export const STRUCTURAL_HAZARDS = new Set([
  '盲道断头或损坏',
  '缺少坡道或坡道损坏',
  '坡道过陡',
  '台阶没有扶手',
  '无障碍电梯故障',
]);

type PassSignal = {
  category: string;
  severity: number;
  passStatus?: '' | 'blocked' | 'passable';
  passAt?: number | null;
  passIsGuest?: boolean;
  passNearby?: boolean;
};

export function isTrustedPassableForSafety(
  issue: PassSignal,
  windowMs = PASSABILITY_FRESH_MS,
  nowMs = Date.now(),
): boolean {
  if (issue.passStatus !== 'passable' || !isPassabilityFresh(issue.passAt, nowMs, windowMs)) return false;
  const isRemoteGuest = !!issue.passIsGuest && !issue.passNearby;
  if (isRemoteGuest && (issue.severity >= 3 || STRUCTURAL_HAZARDS.has(issue.category))) return false;
  return true;
}
