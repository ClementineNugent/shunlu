import { Camera, List, Map as MapIcon, MapPin, Route, Search, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Issue } from '../../lib/api';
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
}: Props) {
  return (
    <div className="flex min-h-full flex-col bg-surface">
      <header className="safe-top sticky top-0 z-10 border-b border-slate-200/70 bg-white/95 px-4 pb-2.5 backdrop-blur-md [--st-pad:0.75rem]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src="/logo.svg" width={30} height={30} alt="" className="shrink-0 rounded-lg" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-[17px] font-bold tracking-tight text-slate-900">顺路</h1>
                {city && <span className="truncate rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand">{city}</span>}
              </div>
              {stats && (
                <p className="text-[11px] text-slate-500">
                  {stats.issues} 处记录 · {stats.fixed} 处已整改
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenRoutePlanner}
              className="inline-flex items-center gap-1 rounded-xl bg-brand-soft px-2.5 py-1.5 text-[12px] font-semibold text-brand transition active:scale-95"
            >
              <Route className="h-3.5 w-3.5" />
              查顺路
            </button>
            {hasMap && (
              <div className="relative grid grid-cols-2 rounded-xl bg-slate-100 p-0.5 text-[12px]" role="tablist">
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-lg bg-white shadow-xs transition-transform duration-200 ease-out"
                  style={{ transform: view === 'map' ? 'translateX(0%)' : 'translateX(100%)' }}
                />
                <button
                  role="tab"
                  aria-selected={view === 'map'}
                  onClick={() => onViewChange('map')}
                  className={`relative z-10 flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 font-medium transition-colors duration-200 ${view === 'map' ? 'text-brand' : 'text-slate-500'}`}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                  地图
                </button>
                <button
                  role="tab"
                  aria-selected={view === 'list'}
                  onClick={() => onViewChange('list')}
                  className={`relative z-10 flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 font-medium transition-colors duration-200 ${view === 'list' ? 'text-brand' : 'text-slate-500'}`}
                >
                  <List className="h-3.5 w-3.5" />
                  列表
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="relative mt-2.5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="搜索路障标题、地址、城市或分类…"
            className="w-full rounded-xl border border-slate-200/90 bg-slate-50 py-2 pl-9 pr-8 text-[13.5px] text-slate-900 outline-none transition focus:border-brand focus:bg-white"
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

        {shown.length > 0 && (
          <div className="flex items-center justify-between px-0.5 text-[12px]">
            <span className="text-slate-500">共 {shown.length} 处记录</span>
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

        {shown.length === 0 && (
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
          {shown.map((i) => (
            <div key={i.id} className="cv-issue-card">
              <IssueCard issue={i} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
