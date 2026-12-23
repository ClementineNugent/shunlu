export type IssueStatus = 'pending' | 'reported' | 'processing' | 'fixed';
export type PassStatus = '' | 'passable' | 'blocked';

export const HANDLER_ROLES = [
  '热心路人',
  '高校志愿者',
  '校园后勤·物业',
  '社区网格员',
  '市政/城管联动',
] as const;
export type HandlerRole = (typeof HANDLER_ROLES)[number];

export const PASSABILITY_FRESH_MS = 48 * 3600_000;
export const PASSABILITY_ROUTE_MS = 24 * 3600_000;

/** 结构性物理破损隐患：不得被远程未定位访客的一句「现在可以走了」静默或降级安全告警（与服务端 spatial.ts 保持一致） */
export const STRUCTURAL_HAZARDS = new Set([
  '盲道断头或损坏',
  '缺少坡道或坡道损坏',
  '坡道过陡',
  '台阶没有扶手',
  '无障碍电梯故障',
]);

export function isPassFresh(passAt?: number | null, windowMs = PASSABILITY_FRESH_MS): boolean {
  if (!passAt || !Number.isFinite(passAt)) return false;
  const age = Date.now() - passAt;
  return age >= -60_000 && age <= windowMs;
}

export function isTrustedPassableForSafety(
  issue: Pick<Issue, 'passStatus' | 'passAt' | 'passNearby' | 'passIsGuest' | 'severity' | 'category'>,
  windowMs = PASSABILITY_FRESH_MS,
): boolean {
  if (issue.passStatus !== 'passable' || !isPassFresh(issue.passAt, windowMs)) return false;
  const isRemoteGuest = !!issue.passIsGuest && !issue.passNearby;
  if (isRemoteGuest && (issue.severity >= 3 || STRUCTURAL_HAZARDS.has(issue.category))) return false;
  return true;
}

/** 是否应在列表/卡片上展示实时通行胶囊（未整改点位展示全部新鲜信号；已整改点位仅展示复发挡道告警） */
export function shouldShowPassPill(
  issue: Pick<Issue, 'status' | 'passStatus' | 'passAt'>,
  windowMs = PASSABILITY_FRESH_MS,
): boolean {
  return !!issue.passStatus && isPassFresh(issue.passAt, windowMs) && (issue.status !== 'fixed' || issue.passStatus === 'blocked');
}

export type Issue = {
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
  department: string;
  channel: '12345' | '12315';
  reportText: string;
  photo: string;
  status: IssueStatus;
  hidden: boolean;
  confirmCount: number;
  nickname: string;
  isGuestAuthor?: boolean;
  aiVerifiedFixed?: boolean;
  aiVerifyNote?: string;
  aiVerifiedAt?: number | null;
  handlerName?: string;
  handlerRole?: string;
  handlerNote?: string;
  handledAt?: number | null;
  isAdminResolved?: boolean;
  reportedAt?: number | null;
  resolvedAt?: number | null;
  passStatus?: PassStatus;
  passAt?: number | null;
  passBy?: string;
  passNearby?: boolean;
  passIsGuest?: boolean;
  passDistance?: number | null;
  passNote?: string;
  createdAt: number;
};

export type ActionableIssue = Issue & {
  distanceMeters: number | null;
  hoursSinceActivity: number;
  daysSinceReported: number | null;
  needsRecheck: boolean;
  actionScore: number;
};

export type ActionableResponse = {
  counts: { pending: number; reported: number; processing: number; fixed: number; needConfirm: number };
  needConfirm: ActionableIssue[];
  items: ActionableIssue[];
};

export type NearbyIssue = Issue & {
  distanceMeters: number;
  sameCategory: boolean;
  mine: boolean;
  confirmedByMe: boolean;
};

export type PlaceItem = {
  title: string;
  address: string;
  city: string;
  district: string;
  lat: number;
  lng: number;
};

export type IssueUpdateType =
  | 'reported'
  | 'claimed'
  | 'processing'
  | 'passable'
  | 'still_blocked'
  | 'fixed'
  | 'fixed_claim'
  | 'recheck'
  | 'reopened';

export type IssueDetail = Issue & {
  confirmed: boolean;
  reportedByMe: boolean;
  mine: boolean;
  canManage: boolean;
  isHandler?: boolean;
  updates: {
    id: string;
    type: IssueUpdateType;
    note: string;
    photo: string | null;
    aiVerdict?: '' | 'fixed' | 'not_fixed' | 'uncertain';
    aiConfidence?: number;
    aiReason?: string;
    roleLabel?: string;
    nearby?: boolean;
    distanceMeters?: number | null;
    createdAt: number;
    nickname: string;
  }[];
};

export type Config = { tmapKey: string; aiMock: boolean; categories: string[] };

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';
export const assetUrl = (p: string) => (p.startsWith('http') ? p : API_BASE + p);

const TOKEN_KEY = 'shunlu.token';
export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = (t: string) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

/** 带用户鉴权头拉取私有图片（如草稿预览图）并返回本地 Object URL */
export async function fetchAuthedBlobUrl(path: string): Promise<string> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers['x-user-token'] = token;
  const res = await fetch(API_BASE + path, { headers });
  if (!res.ok) throw new Error('图片加载失败');
  return URL.createObjectURL(await res.blob());
}

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  const token = getToken();
  if (token) headers['x-user-token'] = token;
  const admin = sessionStorage.getItem('shunlu.admin');
  if (admin) headers['x-admin-token'] = admin;
  let body = init.body;
  if (init.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.json);
  }
  const res = await fetch(API_BASE + path, { ...init, headers, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败（${res.status}）`);
  return data as T;
}

export const STATUS_TEXT: Record<Issue['status'], string> = {
  pending: '待反映',
  reported: '已反映',
  processing: '处理中',
  fixed: '已整改',
};
export const STATUS_COLOR: Record<Issue['status'], string> = {
  pending: '#ef4444',
  reported: '#f59e0b',
  processing: '#2563eb',
  fixed: '#10b981',
};
export const SEVERITY_TEXT: Record<number, string> = { 1: '轻微不便', 2: '影响通行', 3: '安全隐患' };

export function timeAgo(ts: number) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

export function formatElapsedZh(ms: number) {
  const mins = Math.max(1, Math.round(ms / 60_000));
  if (mins < 60) return `${mins} 分钟`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs} 小时`;
  return `${Math.round(hrs / 24)} 天`;
}
