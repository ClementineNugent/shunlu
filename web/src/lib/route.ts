import type { Issue } from './api';

export type MobilityProfile = 'all' | 'wheelchair' | 'blind' | 'stroller';

export type RoutePoint = { lat: number; lng: number; label: string };

export type RouteObstacle = Pick<
  Issue,
  'id' | 'lat' | 'lng' | 'address' | 'city' | 'district' | 'category' | 'severity' | 'title' | 'description' | 'photo' | 'status' | 'confirmCount' | 'createdAt'
> & {
  alongMeters: number;
  offsetMeters: number;
  priority: 'critical' | 'normal';
  focusReason: string;
  reportCount?: number;
};

export type RouteCheckResult = {
  profile: MobilityProfile;
  distanceMeters: number;
  durationMinutes: number;
  source: 'tencent' | 'osrm' | 'straight';
  estimated: boolean;
  polyline: { lat: number; lng: number }[];
  rating: 'smooth' | 'caution' | 'warning';
  summary: string;
  speechText: string;
  totalCount: number;
  rawReportCount?: number;
  criticalCount: number;
  obstacles: RouteObstacle[];
};

export const MOBILITY_PROFILES: { id: MobilityProfile; label: string; shortHint: string }[] = [
  { id: 'all', label: '通用', shortHint: '查看全部未整改路障' },
  { id: 'wheelchair', label: '轮椅', shortHint: '重点看坡道、台阶与无障碍电梯' },
  { id: 'blind', label: '视障', shortHint: '重点看盲道占用、断头与扶手' },
  { id: 'stroller', label: '婴儿车', shortHint: '重点看坡道台阶与通道阻挡' },
];

const FOCUS_MAP: Record<MobilityProfile, { label: string; categories: Set<string>; reason: string }> = {
  all: { label: '无障碍', categories: new Set(), reason: '高危安全隐患，建议绕行' },
  wheelchair: {
    label: '轮椅通行',
    categories: new Set(['缺少坡道或坡道损坏', '坡道过陡', '台阶没有扶手', '无障碍电梯故障', '无障碍卫生间问题', '无障碍停车位被占']),
    reason: '轮椅重点关注：坡道/台阶或无障碍设施受阻',
  },
  blind: {
    label: '视障通行',
    categories: new Set(['盲道被占用', '盲道断头或损坏', '台阶没有扶手']),
    reason: '视障重点关注：盲道受阻或无扶手隐患',
  },
  stroller: {
    label: '婴儿车推行',
    categories: new Set(['缺少坡道或坡道损坏', '坡道过陡', '台阶没有扶手', '无障碍电梯故障', '盲道被占用']),
    reason: '婴儿车重点关注：坡道台阶或通道占压',
  },
};

export function formatMetersZh(meters: number): string {
  const m = Math.max(0, Math.round(meters));
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} 米`;
  return `${(m / 1000).toFixed(1)} 公里`;
}

/** 切换出行需求（轮椅/视障/婴儿车/通用）时零延迟在前端重算重点提醒与播报总结 */
export function recomputeRouteForProfile(base: RouteCheckResult, profile: MobilityProfile): RouteCheckResult {
  const cfg = FOCUS_MAP[profile];
  const obstacles: RouteObstacle[] = base.obstacles.map((o) => {
    if (profile === 'all') {
      return {
        ...o,
        priority: o.severity >= 3 ? 'critical' : 'normal',
        focusReason: o.severity >= 3 ? '高危安全隐患，建议绕行' : '沿途未整改路障',
      };
    }
    const isFocus = cfg.categories.has(o.category);
    return {
      ...o,
      priority: isFocus ? 'critical' : 'normal',
      focusReason: isFocus ? cfg.reason : '沿途其他未整改路障',
    };
  });

  const distText = formatMetersZh(base.distanceMeters);
  const totalCount = obstacles.length;
  const critical = obstacles.filter((o) => o.priority === 'critical');
  const criticalCount = critical.length;

  if (totalCount === 0) {
    const summary = `全程 ${distText}（约步行 ${base.durationMinutes} 分钟），沿途暂未发现未整改路障，可以顺路出行。`;
    return {
      ...base,
      profile,
      obstacles,
      criticalCount: 0,
      rating: 'smooth',
      summary,
      speechText: `${summary}祝你一路顺行。`,
    };
  }

  const lead = critical[0] || obstacles[0];
  const leadAt = formatMetersZh(lead.alongMeters);
  const focusClause = profile !== 'all' && criticalCount > 0 ? `（含 ${criticalCount} 处重点影响${cfg.label}）` : '';
  const summary = `全程 ${distText}，沿途有 ${totalCount} 处未整改路障${focusClause}，${leadAt}处${lead.title}，建议提前绕行。`;

  const highlights = (critical.length > 0 ? critical : obstacles)
    .slice(0, 3)
    .map((o) => {
      const dupText = (o.reportCount || 1) > 1 ? `，共${o.reportCount}次上报` : '';
      return `${formatMetersZh(o.alongMeters)}处，${o.title}（${o.category}${dupText}）`;
    })
    .join('；');
  const speechText = `顺路出行提醒：全程 ${distText}，预计步行 ${base.durationMinutes} 分钟，沿途共有 ${totalCount} 处未整改路障${focusClause}。请注意：${highlights}。建议提前规划绕行。`;

  const hasSevere = obstacles.some((o) => o.severity >= 3);
  const rating: 'caution' | 'warning' = criticalCount > 0 || hasSevere ? 'warning' : 'caution';

  return {
    ...base,
    profile,
    obstacles,
    criticalCount,
    rating,
    summary,
    speechText,
  };
}
