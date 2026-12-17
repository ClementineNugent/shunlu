import { ArrowUpDown, ChevronRight, Loader2, LocateFixed, MapPin, Navigation, Route, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, STATUS_COLOR, type Issue, type PlaceItem } from '../../lib/api';
import { MOBILITY_PROFILES, type MobilityProfile, type RoutePoint } from '../../lib/route';

export type CitySummary = { city: string; count: number; lat: number; lng: number };

type Props = {
  initialMode: 'search' | 'route';
  query: string;
  onQueryChange: (q: string) => void;
  userCity?: string;
  defaultOrigin: RoutePoint;
  initialOrigin?: RoutePoint | null;
  initialDestination?: RoutePoint | null;
  profile: MobilityProfile;
  onProfileChange: (p: MobilityProfile) => void;
  routeLoading: boolean;
  dataCities: CitySummary[];
  recentIssues: Issue[];
  matchedIssues: Issue[];
  matchedCities: CitySummary[];
  onClose: () => void;
  onSelectIssue: (item: Issue) => void;
  onSelectPlace: (p: { title: string; city?: string; lat: number; lng: number }, zoom?: number) => void;
  onCheckRoute: (origin: RoutePoint, destination: RoutePoint, profile: MobilityProfile) => void;
  onLocateOrigin: () => Promise<RoutePoint | null>;
};

export default function MapSearchPanel({
  initialMode,
  query,
  onQueryChange,
  userCity,
  defaultOrigin,
  initialOrigin,
  initialDestination,
  profile,
  onProfileChange,
  routeLoading,
  dataCities,
  recentIssues,
  matchedIssues,
  matchedCities,
  onClose,
  onSelectIssue,
  onSelectPlace,
  onCheckRoute,
  onLocateOrigin,
}: Props) {
  const [mode, setMode] = useState<'search' | 'route'>(initialMode);
  const [places, setPlaces] = useState<PlaceItem[]>([]);
  const [placeLoading, setPlaceLoading] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // 路线规划模式下的起点与终点状态
  const [origin, setOrigin] = useState<RoutePoint>(initialOrigin || defaultOrigin);
  const [destination, setDestination] = useState<RoutePoint | null>(initialDestination || null);
  const [activeField, setActiveField] = useState<'origin' | 'destination'>(initialDestination ? 'origin' : 'destination');
  const [originInput, setOriginInput] = useState(initialOrigin?.label || defaultOrigin.label);
  const [destInput, setDestInput] = useState(initialDestination?.label || '');
  const [routeSuggestions, setRouteSuggestions] = useState<PlaceItem[]>([]);
  const [routeSuggestLoading, setRouteSuggestLoading] = useState(false);

  const kw = query.trim();
  const routeKw = (activeField === 'origin' ? originInput : destInput).trim();

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (mode === 'search') window.setTimeout(() => searchInputRef.current?.focus(), 50);
  }, [mode]);

  // 搜地点/路障模式下的地点联想
  useEffect(() => {
    if (mode !== 'search' || !kw) {
      setPlaces([]);
      setPlaceLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setPlaceLoading(true);
    const t = window.setTimeout(() => {
      const qs = new URLSearchParams({ q: kw });
      if (userCity) qs.set('region', userCity);
      api<{ items: PlaceItem[] }>(`/api/place-search?${qs}`, { signal: ctrl.signal })
        .then((r) => setPlaces(r.items || []))
        .catch(() => {
          if (!ctrl.signal.aborted) setPlaces([]);
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setPlaceLoading(false);
        });
    }, 300);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [kw, mode, userCity]);

  // 路线规划模式下的起/终点地点联想
  useEffect(() => {
    if (mode !== 'route' || !routeKw || routeKw === '我的位置' || routeKw === '当前地图中心') {
      setRouteSuggestions([]);
      setRouteSuggestLoading(false);
      return;
    }
    // 已选中精准地点且输入未改动时无需重复请求
    const matchedSelected =
      (activeField === 'origin' && origin.label === routeKw) ||
      (activeField === 'destination' && destination?.label === routeKw);
    if (matchedSelected) {
      setRouteSuggestions([]);
      setRouteSuggestLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setRouteSuggestLoading(true);
    const t = window.setTimeout(() => {
      const qs = new URLSearchParams({ q: routeKw });
      if (userCity) qs.set('region', userCity);
      api<{ items: PlaceItem[] }>(`/api/place-search?${qs}`, { signal: ctrl.signal })
        .then((r) => setRouteSuggestions(r.items || []))
        .catch(() => {
          if (!ctrl.signal.aborted) setRouteSuggestions([]);
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setRouteSuggestLoading(false);
        });
    }, 280);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [routeKw, mode, activeField, userCity, origin.label, destination?.label]);

  function pickRoutePlace(p: PlaceItem) {
    const pt: RoutePoint = { lat: p.lat, lng: p.lng, label: p.title || p.address };
    if (activeField === 'origin') {
      setOrigin(pt);
      setOriginInput(pt.label);
      setActiveField('destination');
    } else {
      setDestination(pt);
      setDestInput(pt.label);
    }
    setRouteSuggestions([]);
  }

  function swapEndpoints() {
    if (!destination) return;
    const prevOrigin = origin;
    setOrigin(destination);
    setOriginInput(destination.label);
    setDestination(prevOrigin);
    setDestInput(prevOrigin.label);
  }

  function quickCheckToPlace(p: PlaceItem) {
    const dest: RoutePoint = { lat: p.lat, lng: p.lng, label: p.title || p.address };
    onCheckRoute(defaultOrigin, dest, profile);
  }

  return (
    <div className="pointer-events-auto overflow-hidden rounded-2xl bg-white shadow-[0_12px_32px_rgba(15,23,42,0.16)] ring-1 ring-slate-900/5">
      {/* 顶部模式切换栏 */}
      <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
        <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-[12px]" role="tablist" aria-label="搜索模式">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'search'}
            onClick={() => setMode('search')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
              mode === 'search' ? 'bg-white text-brand shadow-2xs' : 'text-slate-500'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            搜地点/路障
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'route'}
            onClick={() => setMode('route')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
              mode === 'route' ? 'bg-white text-brand shadow-2xs' : 'text-slate-500'
            }`}
          >
            <Route className="h-3.5 w-3.5" />
            查沿途顺不顺
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-1.5 py-1 text-[13px] font-medium text-slate-500 active:text-slate-800"
        >
          取消
        </button>
      </div>

      {mode === 'route' ? (
        <div className="p-3">
          {/* 起终点输入框 + 互换按钮 */}
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 space-y-2">
              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 transition ${
                  activeField === 'origin' ? 'border-brand bg-white' : 'border-slate-200/80 bg-slate-50'
                }`}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />
                <input
                  value={originInput}
                  onFocus={() => setActiveField('origin')}
                  onChange={(e) => setOriginInput(e.target.value)}
                  placeholder="出发地（如：学校大门、当前位置）"
                  className="min-w-0 flex-1 bg-transparent text-[13.5px] text-slate-900 outline-none placeholder:text-slate-400"
                  aria-label="出发地"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const pt = await onLocateOrigin();
                    if (pt) {
                      setOrigin(pt);
                      setOriginInput(pt.label);
                      setRouteSuggestions([]);
                    }
                  }}
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-brand active:bg-brand-soft"
                  title="使用当前位置作为起点"
                  aria-label="使用当前位置作为起点"
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                </button>
              </div>
              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 transition ${
                  activeField === 'destination' ? 'border-brand bg-white' : 'border-slate-200/80 bg-slate-50'
                }`}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-brand" aria-hidden />
                <input
                  value={destInput}
                  autoFocus
                  onFocus={() => setActiveField('destination')}
                  onChange={(e) => {
                    setDestInput(e.target.value);
                    setDestination(null);
                  }}
                  placeholder="要去哪里？（如：商场、医院、地铁站）"
                  className="min-w-0 flex-1 bg-transparent text-[13.5px] text-slate-900 outline-none placeholder:text-slate-400"
                  aria-label="目的地"
                />
                {destInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setDestInput('');
                      setDestination(null);
                    }}
                    className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-slate-200 text-slate-500"
                    aria-label="清空目的地"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={swapEndpoints}
              disabled={!destination}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition active:scale-95 disabled:opacity-40"
              aria-label="互换起点和终点"
              title="互换起终点"
            >
              <ArrowUpDown className="h-4 w-4" />
            </button>
          </div>

          {/* 出行需求筛选 */}
          <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar" role="radiogroup" aria-label="出行需求">
            <span className="shrink-0 text-[11px] font-medium text-slate-400">出行需求</span>
            {MOBILITY_PROFILES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={profile === item.id}
                onClick={() => onProfileChange(item.id)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium transition ${
                  profile === item.id ? 'bg-brand text-white shadow-2xs' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* 联想地点列表 */}
          {(routeSuggestLoading || routeSuggestions.length > 0) && (
            <div className="mt-2.5 max-h-[34vh] overflow-y-auto border-t border-slate-100 pt-2">
              <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
                选择{activeField === 'origin' ? '起点' : '目的地'}
                {routeSuggestLoading && <Loader2 className="h-3 w-3 animate-spin text-brand" />}
              </p>
              <ul className="divide-y divide-slate-100">
                {routeSuggestions.map((p, idx) => (
                  <li key={`${idx}:${p.title}`}>
                    <button
                      type="button"
                      onClick={() => pickRoutePlace(p)}
                      className="flex w-full items-center gap-2.5 py-2 text-left active:bg-slate-50"
                    >
                      <MapPin className="h-4 w-4 shrink-0 text-brand" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-slate-900">{p.title}</p>
                        <p className="truncate text-[11px] text-slate-400">{p.address || `${p.city}${p.district}`}</p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 无输入时提供周边已有路障点快速试查 */}
          {!routeSuggestLoading && routeSuggestions.length === 0 && !destination && recentIssues.length > 0 && (
            <div className="mt-2.5 border-t border-slate-100 pt-2">
              <p className="mb-1.5 text-[11px] font-semibold text-slate-400">或选附近已知路段快速体验</p>
              <div className="flex flex-wrap gap-1.5">
                {recentIssues.slice(0, 3).map((item) => {
                  const label = item.address || item.title;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        const pt = { lat: item.lat, lng: item.lng, label };
                        setDestination(pt);
                        setDestInput(label);
                      }}
                      className="max-w-full truncate rounded-full bg-slate-100 px-2.5 py-1 text-[11.5px] text-slate-700 active:bg-brand-soft active:text-brand"
                    >
                      去：{label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={!destination || routeLoading}
            onClick={() => destination && onCheckRoute(origin, destination, profile)}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-brand py-2.5 text-[14px] font-semibold text-white shadow-sm shadow-brand/25 transition active:scale-[0.99] disabled:opacity-50"
          >
            {routeLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Route className="h-4 w-4" />}
            {routeLoading ? '正在排查沿途路障…' : '查沿途顺不顺'}
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2.5">
            <Search className="h-4 w-4 shrink-0 text-brand" />
            <input
              ref={searchInputRef}
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') onClose();
                if (e.key === 'Enter' && kw) {
                  if (matchedIssues.length > 0) onSelectIssue(matchedIssues[0]);
                  else if (matchedCities.length > 0) {
                    const c = matchedCities[0];
                    onSelectPlace({ title: c.city, city: c.city, lat: c.lat, lng: c.lng }, 13);
                  } else if (places.length > 0) onSelectPlace(places[0], 14);
                }
              }}
              placeholder="搜索想去的地方、城市或路障关键词…"
              className="min-w-0 flex-1 bg-transparent text-[14px] text-slate-900 outline-none placeholder:text-slate-400"
              aria-label="搜索地点、城市或路障"
            />
            {query && (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500"
                aria-label="清空搜索"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-[52vh] overflow-y-auto p-3">
            {!kw ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setMode('route')}
                  className="flex w-full items-center gap-2.5 rounded-xl border border-brand/20 bg-brand-soft/60 px-3 py-2.5 text-left transition active:scale-[0.99]"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand text-white">
                    <Route className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-slate-900">出门前查一下「这一路顺不顺」</p>
                    <p className="text-[11px] text-slate-500">画步行路线、标出未整改路障，支持轮椅/视障语音播报</p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-brand" />
                </button>

                {dataCities.length > 0 && (
                  <div>
                    <p className="mb-2 text-[11px] font-semibold text-slate-400">已有记录的城市</p>
                    <div className="flex flex-wrap gap-1.5">
                      {dataCities.map((c) => (
                        <button
                          key={c.city}
                          type="button"
                          onClick={() => onSelectPlace({ title: c.city, city: c.city, lat: c.lat, lng: c.lng }, 13)}
                          className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1.5 text-[12px] font-medium text-slate-700 active:bg-brand-soft active:text-brand"
                        >
                          <MapPin className="h-3 w-3 text-brand" />
                          {c.city}
                          <span className="text-[11px] text-slate-400">{c.count}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {recentIssues.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold text-slate-400">最新路障记录</p>
                    <ul className="divide-y divide-slate-100">
                      {recentIssues.slice(0, 4).map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => onSelectIssue(item)}
                            className="flex w-full items-center gap-2.5 py-2 text-left active:bg-slate-50"
                          >
                            <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_COLOR[item.status] }} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-medium text-slate-800">{item.title}</p>
                              <p className="truncate text-[11px] text-slate-400">{item.address || item.city}</p>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {(matchedCities.length > 0 || places.length > 0 || placeLoading) && (
                  <div>
                    <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
                      地点与城市（点击右侧可直接查沿途顺不顺）
                      {placeLoading && <Loader2 className="h-3 w-3 animate-spin text-brand" />}
                    </p>
                    <ul className="divide-y divide-slate-100">
                      {places.map((p, idx) => (
                        <li key={`place:${idx}:${p.title}`} className="flex items-center gap-2 py-2">
                          <button
                            type="button"
                            onClick={() => onSelectPlace(p, 15)}
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left active:bg-slate-50"
                          >
                            <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-medium text-slate-800">{p.title}</p>
                              <p className="truncate text-[11px] text-slate-400">{p.address || `${p.city}${p.district}`}</p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => quickCheckToPlace(p)}
                            disabled={routeLoading}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 text-[11.5px] font-semibold text-brand transition active:scale-95"
                          >
                            <Route className="h-3 w-3" />
                            查顺路
                          </button>
                        </li>
                      ))}
                      {matchedCities.map((c) => (
                        <li key={`city:${c.city}`}>
                          <button
                            type="button"
                            onClick={() => onSelectPlace({ title: c.city, city: c.city, lat: c.lat, lng: c.lng }, 13)}
                            className="flex w-full items-center gap-2.5 py-2 text-left active:bg-slate-50"
                          >
                            <Navigation className="h-4 w-4 shrink-0 text-brand" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-semibold text-slate-900">{c.city}</p>
                              <p className="text-[11px] text-slate-500">已有 {c.count} 处无障碍记录</p>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {matchedIssues.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold text-slate-400">相关路障（{matchedIssues.length}）</p>
                    <ul className="divide-y divide-slate-100">
                      {matchedIssues.slice(0, 6).map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => onSelectIssue(item)}
                            className="flex w-full items-center gap-2.5 py-2 text-left active:bg-slate-50"
                          >
                            <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_COLOR[item.status] }} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-semibold text-slate-900">{item.title}</p>
                              <p className="truncate text-[11px] text-slate-500">
                                {item.category} · {item.address || item.city}
                              </p>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {!placeLoading && matchedIssues.length === 0 && matchedCities.length === 0 && places.length === 0 && (
                  <p className="py-6 text-center text-[13px] text-slate-400">未找到相关路障或地点，换个关键词试试</p>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
