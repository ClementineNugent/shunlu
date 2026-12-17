import { ChevronRight, List, LocateFixed, Map as MapIcon, MapPin, Route, Search, ShieldCheck, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { assetUrl, STATUS_COLOR, STATUS_TEXT, type Issue } from '../../lib/api';
import CategoryIcon from '../CategoryIcon';
import { StatusBadge } from '../IssueCard';

export type HomeStats = { issues: number; fixed: number; confirmations: number; cities: number; users: number };

export function Chip({
  active,
  onClick,
  floating,
  children,
}: {
  active: boolean;
  onClick: () => void;
  floating?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-medium transition-all duration-200 active:scale-95 ${
        active
          ? 'bg-brand text-white shadow-sm'
          : floating
            ? 'bg-white/92 text-slate-700 shadow-sm ring-1 ring-slate-900/5 backdrop-blur-md'
            : 'border border-slate-200 bg-white text-slate-600'
      }`}
    >
      {children}
    </button>
  );
}

export function MapTopBar({
  cityTag,
  stats,
  kw,
  view,
  category,
  categories,
  routeActive,
  onOpenSearch,
  onOpenRoute,
  onClearQuery,
  onViewChange,
  onCategoryChange,
}: {
  cityTag: string;
  stats: HomeStats | null;
  kw: string;
  view: 'map' | 'list';
  category: string;
  categories: string[];
  routeActive: boolean;
  onOpenSearch: () => void;
  onOpenRoute: () => void;
  onClearQuery: () => void;
  onViewChange: (v: 'map' | 'list') => void;
  onCategoryChange: (c: string) => void;
}) {
  return (
    <>
      <div className="pointer-events-auto overflow-hidden rounded-2xl bg-white/95 shadow-[0_8px_28px_rgba(15,23,42,0.12)] ring-1 ring-slate-900/6 backdrop-blur-md">
        {/* 第一行：品牌、城市与实时统计 + 右侧地图/列表切换（永不挤压换行） */}
        <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <img src="/logo.svg" width={30} height={30} alt="" className="shrink-0 rounded-lg shadow-2xs" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 whitespace-nowrap text-[15px] font-bold leading-none tracking-tight text-slate-900">顺路</span>
                {cityTag && (
                  <button
                    type="button"
                    onClick={onOpenSearch}
                    className="max-w-[104px] truncate whitespace-nowrap rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium leading-tight text-brand transition active:bg-brand/15"
                  >
                    {cityTag}
                  </button>
                )}
              </div>
              {stats && (
                <p className="mt-1 truncate whitespace-nowrap text-[11px] leading-none text-slate-500">
                  {stats.issues} 处记录 · {stats.fixed} 处已整改
                </p>
              )}
            </div>
          </div>

          <div className="relative grid shrink-0 grid-cols-2 rounded-xl bg-slate-100 p-0.5 text-[12px]" role="tablist" aria-label="视图切换">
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
        </div>

        {/* 第二行：独立搜索框 + 查顺路路线入口，宽敞直观不打架 */}
        <div className="flex items-center gap-2 border-t border-slate-100/90 px-3 py-2">
          <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-xl bg-slate-100/85 px-3 text-[13px] transition active:bg-slate-200/70">
            <button
              type="button"
              onClick={onOpenSearch}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
              aria-label="搜索地点、城市或路障"
            >
              <Search className={`h-4 w-4 shrink-0 ${kw ? 'text-brand' : 'text-slate-400'}`} />
              <span className={`truncate ${kw ? 'font-medium text-slate-900' : 'text-slate-400'}`}>
                {kw || '搜索地点、城市或路障…'}
              </span>
            </button>
            {kw && (
              <button
                type="button"
                onClick={onClearQuery}
                className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-slate-200 text-slate-500"
                aria-label="清空搜索"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenRoute}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[12.5px] font-semibold transition active:scale-95 ${
              routeActive
                ? 'bg-brand text-white shadow-xs shadow-brand/25'
                : 'bg-brand-soft text-brand ring-1 ring-brand/15'
            }`}
            aria-label="查沿途顺不顺"
            title="查沿途顺不顺"
          >
            <Route className="h-3.5 w-3.5" />
            {routeActive ? '沿途路况' : '查顺路'}
          </button>
        </div>
      </div>

      {!routeActive && (
        <div className="no-scrollbar pointer-events-auto mt-2 flex gap-1.5 overflow-x-auto pb-1" aria-label="按类型筛选">
          <Chip active={!category} onClick={() => onCategoryChange('')} floating>
            全部
          </Chip>
          {categories.map((c) => (
            <Chip key={c} active={category === c} onClick={() => onCategoryChange(c)} floating>
              <CategoryIcon category={c} className="h-3.5 w-3.5" />
              {c}
            </Chip>
          ))}
        </div>
      )}
    </>
  );
}

export function MapLegendAndLocate({ onLocate }: { onLocate: () => void }) {
  return (
    <>
      <div
        className="absolute bottom-8 left-3.5 z-10 flex items-center gap-3 rounded-full bg-white/92 px-3 py-1.5 text-[11px] font-medium text-slate-600 shadow-md ring-1 ring-slate-900/5 backdrop-blur-md"
        aria-label="状态图例"
      >
        {Object.entries(STATUS_TEXT).map(([k, t]) => (
          <span key={k} className="inline-flex items-center gap-1">
            <i className="inline-block h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[k as Issue['status']] }} />
            {t}
          </span>
        ))}
      </div>
      <button
        onClick={onLocate}
        className="absolute bottom-8 right-3.5 z-10 grid h-11 w-11 place-items-center rounded-full bg-white/95 text-slate-700 shadow-md ring-1 ring-slate-900/5 backdrop-blur-md transition active:scale-95"
        aria-label="定位到当前位置"
      >
        <LocateFixed className="h-5 w-5" />
      </button>
    </>
  );
}

export function ClusterSheet({ items, onClose }: { items: Issue[]; onClose: () => void }) {
  return (
    <div className="sheet-up absolute inset-x-3.5 bottom-8 z-20 overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-slate-900/5">
      <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
        <span className="text-[13px] font-semibold text-slate-900">此处共有 {items.length} 处路障记录</span>
        <button
          onClick={onClose}
          className="grid h-7 w-7 place-items-center rounded-full bg-slate-100 text-slate-500"
          aria-label="关闭重合点位列表"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <ul className="max-h-[42vh] divide-y divide-slate-100 overflow-y-auto px-3">
        {items.map((item) => (
          <li key={item.id}>
            <Link to={`/issue/${item.id}`} className="flex items-center gap-2.5 py-2.5 active:bg-slate-50">
              <img src={assetUrl(item.photo)} alt={item.title} width={48} height={48} className="h-12 w-12 shrink-0 rounded-lg bg-slate-100 object-cover" loading="lazy" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <StatusBadge status={item.status} />
                  {item.aiVerifiedFixed && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                      <ShieldCheck className="h-3 w-3" />
                      AI 验真
                    </span>
                  )}
                  <span className="truncate text-[11px] text-slate-500">{item.category}</span>
                </div>
                <p className="mt-0.5 truncate text-[14px] font-semibold text-slate-900">{item.title}</p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function IssuePreviewCard({ issue, onClose }: { issue: Issue; onClose: () => void }) {
  return (
    <div className="sheet-up absolute inset-x-3.5 bottom-8 z-20 rounded-2xl bg-white p-3 shadow-xl ring-1 ring-slate-900/5">
      <button
        onClick={onClose}
        className="absolute right-2.5 top-2.5 grid h-7 w-7 place-items-center rounded-full bg-slate-100 text-slate-500"
        aria-label="关闭预览"
      >
        <X className="h-4 w-4" />
      </button>
      <Link to={`/issue/${issue.id}`} className="flex gap-3 pr-7">
        <img src={assetUrl(issue.photo)} alt={issue.title} width={80} height={80} className="h-20 w-20 shrink-0 rounded-xl bg-slate-100 object-cover" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={issue.status} />
            {issue.aiVerifiedFixed && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                <ShieldCheck className="h-3 w-3" />
                AI 核验已整改
              </span>
            )}
            <span className="truncate text-[11px] text-slate-500">{issue.category}</span>
          </div>
          <h3 className="mt-1 truncate text-[15px] font-semibold text-slate-900">{issue.title}</h3>
          <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-slate-500">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate">{issue.address || `${issue.lat.toFixed(5)}, ${issue.lng.toFixed(5)}`}</span>
          </p>
          <span className="mt-1 inline-flex items-center text-[12px] font-medium text-brand">
            查看详情与反映文本
            <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </Link>
    </div>
  );
}
