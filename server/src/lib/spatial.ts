export type LatLng = { lat: number; lng: number };

export type MobilityProfile = 'all' | 'wheelchair' | 'blind' | 'stroller';

export type WalkingRoute = {
  distanceMeters: number;
  durationMinutes: number;
  polyline: LatLng[];
  source: 'tencent' | 'osrm' | 'straight';
  estimated: boolean;
};

export type RouteCandidateIssue = {
  id: string;
  lat: number;
  lng: number;
  address: string;
  city: string;
  district: string;
  category: string;
  severity: number;
  title: string;
  description: string;
  photo: string;
  status: 'pending' | 'reported' | 'processing' | 'fixed';
  confirmCount: number;
  passStatus?: '' | 'passable' | 'blocked';
  passAt?: number | null;
  passBy?: string;
  passNearby?: boolean;
  passIsGuest?: boolean;
  handlerName?: string;
  createdAt: number;
};

export type RouteObstacle = RouteCandidateIssue & {
  alongMeters: number;
  offsetMeters: number;
  priority: 'critical' | 'normal';
  focusReason: string;
  /** 同位置合并后的上报次数（>= 1） */
  reportCount: number;
};

export type RouteAccessibilityReport = {
  profile: MobilityProfile;
  distanceMeters: number;
  durationMinutes: number;
  source: WalkingRoute['source'];
  estimated: boolean;
  polyline: LatLng[];
  rating: 'smooth' | 'caution' | 'warning';
  summary: string;
  speechText: string;
  totalCount: number;
  /** 合并去重前的原始沿途记录总数 */
  rawReportCount: number;
  criticalCount: number;
  obstacles: RouteObstacle[];
};

const PI = Math.PI;
const EARTH_A = 6378245.0;
const EARTH_EE = 0.00669342162296594323;
const EARTH_R = 6371000;

function tLat(x: number, y: number): number {
  let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  r += ((20 * Math.sin(y * PI) + 40 * Math.sin((y / 3) * PI)) * 2) / 3;
  r += ((160 * Math.sin((y / 12) * PI) + 320 * Math.sin((y * PI) / 30)) * 2) / 3;
  return r;
}

function tLng(x: number, y: number): number {
  let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  r += ((20 * Math.sin(x * PI) + 40 * Math.sin((x / 3) * PI)) * 2) / 3;
  r += ((150 * Math.sin((x / 12) * PI) + 300 * Math.sin((x / 30) * PI)) * 2) / 3;
  return r;
}

function gcjOffset(lat: number, lng: number): { dLat: number; dLng: number } | null {
  if (lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271) return null;
  let dLat = tLat(lng - 105, lat - 35);
  let dLng = tLng(lng - 105, lat - 35);
  const radLat = (lat / 180) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EARTH_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180) / (((EARTH_A * (1 - EARTH_EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180) / ((EARTH_A / sqrtMagic) * Math.cos(radLat) * PI);
  return { dLat, dLng };
}

export function gcj02ToWgs84(lat: number, lng: number): LatLng {
  const off = gcjOffset(lat, lng);
  return off ? { lat: lat - off.dLat, lng: lng - off.dLng } : { lat, lng };
}

export function wgs84ToGcj02(lat: number, lng: number): LatLng {
  const off = gcjOffset(lat, lng);
  return off ? { lat: lat + off.dLat, lng: lng + off.dLng } : { lat, lng };
}

/** 两点球面距离（米） */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return EARTH_R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(Math.max(0, 1 - s)));
}

/** 以某点为圆心的经纬度外包框，用于 SQLite 范围索引预过滤 */
export function boundingBox(lat: number, lng: number, radiusMeters: number) {
  const latDelta = radiusMeters / 111_320;
  const cosLat = Math.max(0.15, Math.cos((lat * PI) / 180));
  const lngDelta = radiusMeters / (111_320 * cosLat);
  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLng: lng - lngDelta,
    maxLng: lng + lngDelta,
  };
}

/** 折线外扩缓冲区后的经纬度外包框 */
export function polylineBounds(points: LatLng[], padMeters: number) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  const midLat = (minLat + maxLat) / 2;
  const latPad = padMeters / 111_320;
  const lngPad = padMeters / (111_320 * Math.max(0.15, Math.cos((midLat * PI) / 180)));
  return {
    minLat: minLat - latPad,
    maxLat: maxLat + latPad,
    minLng: minLng - lngPad,
    maxLng: maxLng + lngPad,
  };
}

/** 解码腾讯位置服务步行规划返回的前向差分压缩 polyline */
export function decodeTencentPolyline(raw: number[]): LatLng[] {
  if (!Array.isArray(raw) || raw.length < 2) return [];
  const coors = raw.map(Number);
  for (let i = 2; i < coors.length; i++) {
    coors[i] = coors[i - 2] + coors[i] / 1_000_000;
  }
  const points: LatLng[] = [];
  for (let i = 0; i + 1 < coors.length; i += 2) {
    const lat = coors[i];
    const lng = coors[i + 1];
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      points.push({ lat, lng });
    }
  }
  return points;
}

/** 构造直线插值折线（仅当外部路线服务全部不可用时的平滑兜底） */
export function interpolateStraightRoute(from: LatLng, to: LatLng, steps = 16): WalkingRoute {
  const n = Math.max(2, steps);
  const polyline: LatLng[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    polyline.push({
      lat: from.lat + (to.lat - from.lat) * t,
      lng: from.lng + (to.lng - from.lng) * t,
    });
  }
  const straight = distanceMeters(from, to);
  const distance = Math.max(10, Math.round(straight * 1.15));
  return {
    distanceMeters: distance,
    durationMinutes: Math.max(1, Math.round(distance / 75)),
    polyline,
    source: 'straight',
    estimated: true,
  };
}

/**
 * 将点投影到步行折线上，返回：
 * - offsetMeters：点到路线最近线段的垂直距离（米）
 * - alongMeters：从起点沿路线行走到该投影点的累计步行距离（米）
 */
export function projectPointToRoute(point: LatLng, polyline: LatLng[]): { offsetMeters: number; alongMeters: number } {
  if (polyline.length === 0) return { offsetMeters: Infinity, alongMeters: 0 };
  if (polyline.length === 1) return { offsetMeters: distanceMeters(point, polyline[0]), alongMeters: 0 };

  const refLatRad = (polyline[0].lat * PI) / 180;
  const metersPerLat = 111_320;
  const metersPerLng = 111_320 * Math.max(0.15, Math.cos(refLatRad));
  const px = (point.lng - polyline[0].lng) * metersPerLng;
  const py = (point.lat - polyline[0].lat) * metersPerLat;

  let bestDistSq = Infinity;
  let bestAlong = 0;
  let cumDist = 0;

  let ax = 0;
  let ay = 0;
  for (let i = 0; i < polyline.length - 1; i++) {
    const b = polyline[i + 1];
    const bx = (b.lng - polyline[0].lng) * metersPerLng;
    const by = (b.lat - polyline[0].lat) * metersPerLat;
    const dx = bx - ax;
    const dy = by - ay;
    const segLenSq = dx * dx + dy * dy;
    const segLen = Math.sqrt(segLenSq);

    let t = 0;
    if (segLenSq > 1e-6) {
      t = ((px - ax) * dx + (py - ay) * dy) / segLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
    const projX = ax + t * dx;
    const projY = ay + t * dy;
    const distSq = (px - projX) ** 2 + (py - projY) ** 2;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestAlong = cumDist + t * segLen;
    }

    cumDist += segLen;
    ax = bx;
    ay = by;
  }

  return { offsetMeters: Math.sqrt(bestDistSq), alongMeters: bestAlong };
}

type ProfileConfig = {
  label: string;
  focusCategories: Set<string>;
  focusReason: string;
};

const PROFILE_CONFIG: Record<MobilityProfile, ProfileConfig> = {
  all: {
    label: '无障碍',
    focusCategories: new Set(),
    focusReason: '高危无障碍路障',
  },
  wheelchair: {
    label: '轮椅通行',
    focusCategories: new Set([
      '缺少坡道或坡道损坏',
      '坡道过陡',
      '台阶没有扶手',
      '无障碍电梯故障',
      '无障碍卫生间问题',
      '无障碍停车位被占',
    ]),
    focusReason: '轮椅重点关注：坡道/台阶或无障碍设施受阻',
  },
  blind: {
    label: '视障通行',
    focusCategories: new Set(['盲道被占用', '盲道断头或损坏', '台阶没有扶手']),
    focusReason: '视障重点关注：盲道受阻或无扶手隐患',
  },
  stroller: {
    label: '婴儿车推行',
    focusCategories: new Set([
      '缺少坡道或坡道损坏',
      '坡道过陡',
      '台阶没有扶手',
      '无障碍电梯故障',
      '盲道被占用',
    ]),
    focusReason: '婴儿车重点关注：坡道台阶或通道占压',
  },
};

export function normalizeMobilityProfile(raw: unknown): MobilityProfile {
  if (raw === 'wheelchair' || raw === 'blind' || raw === 'stroller') return raw;
  return 'all';
}

export function classifyObstacleForProfile(
  issue: Pick<RouteCandidateIssue, 'category' | 'severity'>,
  profile: MobilityProfile,
): { priority: 'critical' | 'normal'; focusReason: string } {
  const cfg = PROFILE_CONFIG[profile];
  if (profile === 'all') {
    return issue.severity >= 3
      ? { priority: 'critical', focusReason: '高危安全隐患，建议绕行' }
      : { priority: 'normal', focusReason: '沿途未整改路障' };
  }
  if (cfg.focusCategories.has(issue.category)) {
    return { priority: 'critical', focusReason: cfg.focusReason };
  }
  return { priority: 'normal', focusReason: '沿途其他未整改路障' };
}

export function formatMetersZh(meters: number): string {
  const m = Math.max(0, Math.round(meters));
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} 米`;
  return `${(m / 1000).toFixed(1)} 公里`;
}

const ROUTE_PASS_FRESH_MS = 24 * 3600_000;
/** 结构性物理破损隐患：不得被远程未定位访客的一句「现在可以走了」降级红色安全告警 */
const STRUCTURAL_HAZARDS = new Set([
  '盲道断头或损坏',
  '缺少坡道或坡道损坏',
  '坡道过陡',
  '台阶没有扶手',
  '无障碍电梯故障',
]);

function isFreshRoutePass(o: RouteObstacle, nowMs: number): boolean {
  if (!o.passStatus || !o.passAt) return false;
  const age = nowMs - o.passAt;
  return age >= -60_000 && age <= ROUTE_PASS_FRESH_MS;
}

/** 仅当「现在可以走了」具有足够可信度时才允许软化路线高危预警（远程访客不得静默高危或结构性破损） */
function isTrustedPassableForRoute(o: RouteObstacle, nowMs: number): boolean {
  if (!isFreshRoutePass(o, nowMs) || o.passStatus !== 'passable') return false;
  const isRemoteGuest = !!o.passIsGuest && !o.passNearby;
  if (isRemoteGuest && (o.severity >= 3 || STRUCTURAL_HAZARDS.has(o.category))) return false;
  return true;
}

function formatPassAgeZh(ts: number, nowMs: number): string {
  const mins = Math.max(0, Math.floor((nowMs - ts) / 60_000));
  if (mins < 5) return '刚刚';
  if (mins < 60) return `${mins} 分钟前`;
  const hrs = Math.floor(mins / 60);
  return `${hrs} 小时前`;
}

export function buildRouteSummary(
  distanceMetersValue: number,
  durationMinutes: number,
  obstacles: RouteObstacle[],
  profile: MobilityProfile,
  nowMs = Date.now(),
): { rating: 'smooth' | 'caution' | 'warning'; summary: string; speechText: string; criticalCount: number } {
  const distText = formatMetersZh(distanceMetersValue);
  const totalCount = obstacles.length;
  const critical = obstacles.filter((o) => o.priority === 'critical');
  const criticalCount = critical.length;

  if (totalCount === 0) {
    const summary = `全程 ${distText}（约步行 ${durationMinutes} 分钟），沿途暂未发现未整改路障，可以顺路出行。`;
    return {
      rating: 'smooth',
      summary,
      speechText: `${summary}祝你一路顺行。`,
      criticalCount: 0,
    };
  }

  const freshPassable = obstacles.filter((o) => isTrustedPassableForRoute(o, nowMs));
  const allFreshPassable = freshPassable.length === totalCount;
  const activeCritical = critical.filter((o) => !isTrustedPassableForRoute(o, nowMs));
  const activeObstacles = obstacles.filter((o) => !isTrustedPassableForRoute(o, nowMs));
  const lead = activeCritical[0] || activeObstacles[0] || critical[0] || obstacles[0];
  const leadAt = formatMetersZh(lead.alongMeters);
  const profileLabel = PROFILE_CONFIG[profile].label;
  const focusClause =
    profile !== 'all' && criticalCount > 0 ? `（含 ${criticalCount} 处重点影响${profileLabel}）` : '';

  const passNoteFor = (o: RouteObstacle) => {
    if (!isFreshRoutePass(o, nowMs) || !o.passAt) return '';
    if (o.passStatus === 'passable' && !isTrustedPassableForRoute(o, nowMs)) return '';
    const who = o.passNearby ? '附近路人' : '路人';
    const age = formatPassAgeZh(o.passAt, nowMs);
    return o.passStatus === 'passable'
      ? `，${age}${who}确认现在可以走了`
      : `，${age}${who}确认目前仍挡道`;
  };

  let summary: string;
  if (allFreshPassable) {
    const newest = Math.max(...freshPassable.map((o) => o.passAt || 0));
    summary = `全程 ${distText}，沿途有 ${totalCount} 处未整改路障，但${formatPassAgeZh(newest, nowMs)}已有路人确认现在可以走了，通行时仍请留意。`;
  } else {
    const passHint = freshPassable.length > 0 ? `（其中 ${freshPassable.length} 处近期有路人确认现在可以走了）` : '';
    summary = `全程 ${distText}，沿途有 ${totalCount} 处未整改路障${focusClause}${passHint}，${leadAt}处${lead.title}，建议提前绕行。`;
  }

  const orderedForSpeech =
    activeCritical.length > 0
      ? [...activeCritical, ...critical.filter((o) => !activeCritical.includes(o))]
      : critical.length > 0
        ? critical
        : activeObstacles.length > 0
          ? activeObstacles
          : obstacles;
  const highlights = orderedForSpeech
    .slice(0, 3)
    .map((o) => `${formatMetersZh(o.alongMeters)}处，${o.title}（${o.category}${passNoteFor(o)}）`)
    .join('；');
  const speechEnding = allFreshPassable ? '近期路人反馈可以通行，但仍请小心留意。' : '建议提前规划绕行。';
  const speechText = `顺路出行提醒：全程 ${distText}，预计步行 ${durationMinutes} 分钟，沿途共有 ${totalCount} 处未整改路障${focusClause}。请注意：${highlights}。${speechEnding}`;

  const hasSevereActive = obstacles.some((o) => o.severity >= 3 && !isTrustedPassableForRoute(o, nowMs));
  const hasCriticalActive = critical.some((o) => !isTrustedPassableForRoute(o, nowMs));
  const rating: 'caution' | 'warning' = !allFreshPassable && (hasCriticalActive || hasSevereActive) ? 'warning' : 'caution';
  return { rating, summary, speechText, criticalCount };
}

/**
 * 将沿途同一位置且同类型的重复上报聚合成单条代表点位（保留最严重/最新记录并汇总上报次数），
 * 不同类型的独立隐患绝不互相吞并，实时通行状态按保守原则聚合（任一仍挡道则报挡道，全部近期确认可通行才报可通行）。
 */
export function mergeDuplicateRouteObstacles(raw: RouteObstacle[], nowMs = Date.now()): RouteObstacle[] {
  if (raw.length === 0) return [];
  const groups: RouteObstacle[][] = [];

  for (const item of raw) {
    let matched: RouteObstacle[] | null = null;
    for (const g of groups) {
      const rep = g[0];
      if (item.category !== rep.category) continue;
      const d = distanceMeters(item, rep);
      // 60m 内同类型路障归为同一处重复上报；不同类型绝不合并，避免把「单车已移走」误盖到「盲道砖破损」上
      if (d <= 60) {
        matched = g;
        break;
      }
    }
    if (matched) matched.push(item);
    else groups.push([item]);
  }

  return groups
    .map((g) => {
      const sorted = [...g].sort(
        (a, b) =>
          (a.priority === 'critical' ? 0 : 1) - (b.priority === 'critical' ? 0 : 1) ||
          b.severity - a.severity ||
          b.confirmCount - a.confirmCount ||
          b.createdAt - a.createdAt,
      );
      const best = sorted[0];
      const earliestAlong = Math.min(...g.map((x) => x.alongMeters));
      const totalConfirm = g.reduce((acc, x) => acc + (x.confirmCount || 0), 0);

      // 安全保守原则聚合实时通行信号：
      // 1) 若同组内任一点位有近期「仍挡道」，按「仍挡道」提示；
      // 2) 仅当同组所有点位均在 24h 内确认「现在可以走了」，才整体提示可通行；
      // 3) 否则不传播单点可通行状态，防止遮蔽未确认隐患。
      const freshBlocked = g
        .filter((x) => isFreshRoutePass(x, nowMs) && x.passStatus === 'blocked')
        .sort((a, b) => (b.passAt || 0) - (a.passAt || 0))[0];
      const allFreshPassable = g.every((x) => isTrustedPassableForRoute(x, nowMs));
      const freshestPassable = allFreshPassable
        ? [...g].sort((a, b) => (b.passAt || 0) - (a.passAt || 0))[0]
        : undefined;
      const pickedPass = freshBlocked || freshestPassable;

      return {
        ...best,
        alongMeters: earliestAlong,
        confirmCount: totalConfirm,
        reportCount: g.length,
        passStatus: pickedPass?.passStatus ?? '',
        passAt: pickedPass?.passAt ?? null,
        passBy: pickedPass?.passBy ?? '',
        passNearby: pickedPass?.passNearby ?? false,
        passIsGuest: pickedPass?.passIsGuest ?? false,
      };
    })
    .sort((a, b) => a.alongMeters - b.alongMeters || (a.priority === 'critical' ? -1 : 1));
}

/** 端到端分析一条步行路线沿途所有未整改路障，合并同位置重复上报，按行走顺序排序并生成播报文案 */
export function analyzeRouteAccessibility(
  route: WalkingRoute,
  candidates: RouteCandidateIssue[],
  profile: MobilityProfile = 'all',
  bufferMeters = 50,
): RouteAccessibilityReport {
  const rawObstacles: RouteObstacle[] = [];
  for (const item of candidates) {
    if (item.status === 'fixed') continue;
    const { offsetMeters, alongMeters } = projectPointToRoute(item, route.polyline);
    if (offsetMeters <= bufferMeters) {
      const { priority, focusReason } = classifyObstacleForProfile(item, profile);
      rawObstacles.push({
        ...item,
        alongMeters: Math.round(alongMeters),
        offsetMeters: Math.round(offsetMeters),
        priority,
        focusReason,
        reportCount: 1,
      });
    }
  }

  rawObstacles.sort((a, b) => a.alongMeters - b.alongMeters || (a.priority === 'critical' ? -1 : 1));
  const obstacles = mergeDuplicateRouteObstacles(rawObstacles);

  const { rating, summary, speechText, criticalCount } = buildRouteSummary(
    route.distanceMeters,
    route.durationMinutes,
    obstacles,
    profile,
  );

  return {
    profile,
    distanceMeters: Math.round(route.distanceMeters),
    durationMinutes: Math.max(1, Math.round(route.durationMinutes)),
    source: route.source,
    estimated: route.estimated,
    polyline: route.polyline,
    rating,
    summary,
    speechText,
    totalCount: obstacles.length,
    rawReportCount: rawObstacles.length,
    criticalCount,
    obstacles,
  };
}
