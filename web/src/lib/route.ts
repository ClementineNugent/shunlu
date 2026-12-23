import type { MobilityProfile } from '../../../shared/route';

export { formatMetersZh, recomputeRouteForProfile } from '../../../shared/route';
export type { MobilityProfile, RouteAccessibilityReport as RouteCheckResult, RouteObstacle } from '../../../shared/route';

export type RoutePoint = { lat: number; lng: number; label: string };

export const MOBILITY_PROFILES: { id: MobilityProfile; label: string; shortHint: string }[] = [
  { id: 'all', label: '通用', shortHint: '查看全部未整改路障' },
  { id: 'wheelchair', label: '轮椅', shortHint: '重点看坡道、台阶与无障碍电梯' },
  { id: 'blind', label: '视障', shortHint: '重点看盲道占用、断头与扶手' },
  { id: 'stroller', label: '婴儿车', shortHint: '重点看坡道台阶与通道阻挡' },
];
