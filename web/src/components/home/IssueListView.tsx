import { Camera, ChevronRight, Footprints, List, Map as MapIcon, MapPin, Route, Search, Wrench, X } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { shouldShowPassPill, type Issue } from '../../lib/api';
import { distanceMeters } from '../../lib/geo';
import type { MobilityProfile, RouteCheckResult, RoutePoint } from '../../lib/route';
import CategoryIcon from '../CategoryIcon';
import IssueCard from '../IssueCard';
import { Chip, type HomeStats } from './MapOverlays';
import RouteCheckSheet from './RouteCheckSheet';

type Props = {
  city?: string;
  stats: HomeStats | null;
  hasMap: boolean;
  view: 'map' | 'list';
  query: string;
  kw: string;
  category: string;
  categories: string[];
  sortBy: 'latest' | 'nearest';
  shown: Issue[];
  total: number;
  loading: boolean;
  error: string;
  hasMore: boolean;
  onLoadMore: () => void;
  routeSession: { id: string; origin: RoutePoint; destination: RoutePoint; report: RouteCheckResult } | null;
  profile: MobilityProfile;
  onViewChange: (v: 'map' | 'list') => void;
  onQueryChange: (q: string) => void;
  onCategoryChange: (c: string) => void;
  onSortLatest: () => void;
  onSortNearest: () => void;
  onOpenRoutePlanner: () => void;
  onProfileChange: (p: MobilityProfile) => void;
  onClearRoute: () => void;
  needConfirmCount?: number;
  processingCount?: number;
};

export default function IssueListView({
  city,
  stats,
  hasMap,
  view,
  query,
  kw,
  category,
  categories,
  sortBy,
  shown,
  total,
  loading,
  error,
  hasMore,
  onLoadMore,
  routeSession,
  profile,
  onViewChange,
  onQueryChange,
  onCategoryChange,
  onSortLatest,
  onSortNearest,
  onOpenRoutePlanner,
  onProfileChange,
  onClearRoute,
  needConfirmCount = 0,
  processingCount = 0,
}: Props) {
  // 只合并附近风险和处理状态一致的记录，避免通行提示遮住受阻提醒。
  const grouped = useMemo(() => {
    const groups: { rep: Issue; count: number; totalConfirm: number; pass: Issue['passStatus'] | null }[] = [];
    for (const item of shown) {
      const pass = shouldShowPassPill(item) ? item.passStatus : null;
      let hit: (typeof groups)[number] | null = null;
      for (const g of groups) {
        if (g.rep.status !== item.status || g.rep.severity !== item.severity || g.pass !== pass) continue;
        if (item.category !== g.rep.category) continue;
        const d = distanceMeters(item, g.rep);
        if (d <= 60) {
          hit = g;
          break;
        }
      }
      if (hit) {
        hit.count += 1;
        hit.totalConfirm += item.confirmCount;
      } else {
        groups.push({ rep: item, count: 1, totalConfirm: item.confirmCount, pass });
      }
    }
    return groups;
  }, [shown]);

  return (
    <div className="flex min-h-full flex-col bg-surface">
      <header className="safe-top sticky top-0 z-10 border-b border-slate-200/70 bg-white/95 px-4 pb-2.5 backdrop-blur-md [--st-pad:0.75rem]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <img src="/logo.svg" width={30} height={30} alt="" className="shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <h1 className="shrink-0 whitespace-nowrap text-[16px] font-bold leading-none tracking-tight text-slate-900">顺路</h1>
                {city && (
                  <span className="max-w-[104px] truncate whitespace-nowrap rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium leading-tight text-brand">
                    {city}
                  </span>
                )}
              </div>
              {stats && (
                <p className="mt-1 truncate whitespace-nowrap text-[11px] leading-none text-slate-500">
                  {stats.issues} 处记录
                  {(stats.processing ?? 0) > 0 ? ` · ${stats.processing} 处理中` : ''} · {stats.fixed} 已整改
                </p>
              )}
            </div>
          </div>
          {hasMap && (
            <div className="relative grid shrink-0 grid-cols-2 rounded-xl bg-slate-100 p-0.5 text-[12px]" role="tablist">
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-lg bg-white shadow-xs transition-transform duration-200 ease-out"
                style={{ transform: view === 'map' ? 'translateX(0%)' : 'translateX(100%)' }}
              />
              <button
                role="tab"
                aria-selected={view === 'map'}
                onClick={() => onViewChange('map')}
                className={`relative z-10 flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 font-medium transition-colors duration-200 ${view === 'map' ? 'text-brand' : 'text-slate-500'}`}
              >
                <MapIcon className="h-3.5 w-3.5" />
                地图
              </button>
              <button
                role="tab"
                aria-selected={view === 'list'}
                onClick={() => onViewChange('list')}
                className={`relative z-10 flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 font-medium transition-colors duration-200 ${view === 'list' ? 'text-brand' : 'text-slate-500'}`}
              >
                <List className="h-3.5 w-3.5" />
                列表
              </button>
            </div>
          )}
        </div>

        <div className="mt-2.5 flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="搜索地点、城市或路障…"
              className="h-9 w-full rounded-xl border border-slate-200/90 bg-slate-50 pl-9 pr-8 text-[13px] text-slate-900 outline-none transition focus:border-brand focus:bg-white"
              aria-label="搜索路障"
            />
            {query && (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                className="absolute right-2.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full bg-slate-200 text-slate-500"
                aria-label="清空搜索"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenRoutePlanner}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[12.5px] font-semibold transition active:scale-95 ${
              routeSession
                ? 'bg-brand text-white shadow-xs shadow-brand/25'
                : 'bg-brand-soft text-brand ring-1 ring-brand/15'
            }`}
          >
            <Route className="h-3.5 w-3.5" />
            {routeSession ? '沿途路况' : '查顺路'}
          </button>
        </div>

        <div className="no-scrollbar -mx-4 mt-2.5 flex gap-1.5 overflow-x-auto px-4 pb-0.5" aria-label="按类型筛选">
          <Chip active={!category} onClick={() => onCategoryChange('')}>
            全部
          </Chip>
          {categories.map((c) => (
            <Chip key={c} active={category === c} onClick={() => onCategoryChange(c)}>
              <CategoryIcon category={c} className="h-3.5 w-3.5" />
              {c}
            </Chip>
          ))}
        </div>
      </header>

      <div className="flex-1 space-y-2.5 p-4">
        {routeSession && (
          <RouteCheckSheet
            key={routeSession.id}
            inline
            origin={routeSession.origin}
            destination={routeSession.destination}
            report={routeSession.report}
            profile={profile}
            onProfileChange={onProfileChange}
            onEditRoute={onOpenRoutePlanner}
            onClose={onClearRoute}
          />
        )}

        {/* 列表页直达问题处理与顺手确认入口卡 */}
        <Link
          to="/tasks"
          className="flex items-center gap-3 rounded-2xl border border-teal-200/80 bg-gradient-to-r from-teal-50/85 to-brand-soft/65 px-3.5 py-3 shadow-2xs transition active:scale-[0.99]"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-teal-600 shadow-2xs">
            <Footprints className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13.5px] font-bold text-slate-900">问题处理台 · 顺手帮确认</p>
            <p className="mt-0.5 truncate text-[11.5px] text-slate-600">
              {needConfirmCount > 0 ? `${needConfirmCount} 处急需回看` : '顺手确认现在能不能走'}
              {processingCount > 0 ? ` · ${processingCount} 处处理中` : ' · 认领处理推动整改'}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-brand px-2.5 py-1 text-[11.5px] font-semibold text-white">
            <Wrench className="h-3 w-3" />
            去处理
            <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </Link>

        {grouped.length > 0 && (
          <div className="flex items-center justify-between px-0.5 text-[12px]">
            <span className="text-slate-500">
              {shown.length < total ? `已加载 ${shown.length}/${total} 条` : `共 ${shown.length} 条`}
              {shown.length > grouped.length && ` · 合并为 ${grouped.length} 处`}
            </span>
            <div className="inline-flex rounded-full bg-slate-200/70 p-0.5 font-medium">
              <button
                onClick={onSortLatest}
                className={`rounded-full px-2.5 py-1 transition ${sortBy === 'latest' ? 'bg-white text-brand shadow-2xs' : 'text-slate-500'}`}
              >
                最新发布
              </button>
              <button
                onClick={onSortNearest}
                className={`rounded-full px-2.5 py-1 transition ${sortBy === 'nearest' ? 'bg-white text-brand shadow-2xs' : 'text-slate-500'}`}
              >
                离我最近
              </button>
            </div>
          </div>
        )}

        {!loading && !error && grouped.length === 0 && (
          <div className="flex flex-col items-center py-20 text-center">
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
              {kw ? <Search className="h-7 w-7" /> : <MapPin className="h-7 w-7" />}
            </div>
            <p className="mt-4 text-[16px] font-semibold text-slate-800">{kw ? `没有找到包含「${kw}」的路障记录` : '附近还没有路障记录'}</p>
            <p className="mt-1 text-[13px] text-slate-500">{kw ? '试试其他城市、路名或分类关键词' : '路过盲道被占或坡道破损时，顺手拍一张'}</p>
            {kw ? (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-5 py-2.5 text-[14px] font-semibold text-slate-700"
              >
                清空搜索条件
              </button>
            ) : (
              <Link to="/capture" className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm shadow-brand/25">
                <Camera className="h-4 w-4" />
                拍下第一条
              </Link>
            )}
          </div>
        )}

        <div className="space-y-2.5">
          {grouped.map(({ rep, count, totalConfirm }) => (
            <div key={rep.id} className="cv-issue-card">
              <IssueCard issue={count > 1 ? { ...rep, confirmCount: totalConfirm } : rep} reportCount={count} />
            </div>
          ))}
        </div>
        {loading && <p role="status" className="py-4 text-center text-sm text-slate-500">正在加载路障…</p>}
        {error && <p role="alert" className="text-center text-sm text-rose-700">{error}</p>}
        {!loading && (hasMore || error) && (
          <button type="button" onClick={onLoadMore} className="w-full rounded-xl bg-white py-3 text-sm font-semibold text-brand ring-1 ring-slate-200">
            {error ? '重新加载' : '加载更多路障'}
          </button>
        )}
      </div>
    </div>
  );
}
