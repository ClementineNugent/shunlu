import { ArrowUpDown, ChevronRight, Loader2, LocateFixed, MapPin, Navigation, Route, Search, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, STATUS_COLOR, type Issue, type PlaceItem } from '../../lib/api';
import { distanceMeters, formatDistance } from '../../lib/geo';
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
  issueLoading: boolean;
  issueError: string;
  matchCount: number;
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
  issueLoading,
  issueError,
  matchCount,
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
  const [swappedTick, setSwappedTick] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const destInputRef = useRef<HTMLInputElement>(null);

  // 路线规划模式下的起点与终点状态
  const [origin, setOrigin] = useState<RoutePoint | null>(initialOrigin || defaultOrigin);
  const [destination, setDestination] = useState<RoutePoint | null>(initialDestination || null);
  const [activeField, setActiveField] = useState<'origin' | 'destination'>(initialDestination ? 'origin' : 'destination');
  const [originInput, setOriginInput] = useState(initialOrigin?.label || defaultOrigin.label);
  const [destInput, setDestInput] = useState(initialDestination?.label || '');
  const [routeSuggestions, setRouteSuggestions] = useState<PlaceItem[]>([]);
  const [routeSuggestLoading, setRouteSuggestLoading] = useState(false);

  const kw = query.trim();
  const routeKw = (activeField === 'origin' ? originInput : destInput).trim();
  const profileIdx = Math.max(0, MOBILITY_PROFILES.findIndex((p) => p.id === profile));

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    const input = mode === 'search' ? searchInputRef.current : destInputRef.current;
    if (input && !input.value) input.focus();
  }, [mode]);

  // 搜地点/路障模式下的地点联想
  useEffect(() => {
    if (mode !== 'search' || !kw) {
      setPlaces([]);
      setPlaceLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setPlaces([]);
    setPlaceLoading(true);
    const t = window.setTimeout(() => {
      const qs = new URLSearchParams({ q: kw });
      if (userCity) qs.set('region', userCity);
      api<{ items: PlaceItem[] }>(`/api/place-search?${qs}`, { signal: ctrl.signal })
        .then((r) => { if (!ctrl.signal.aborted) setPlaces(r.items || []); })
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
    const matchedSelected =
      (activeField === 'origin' && origin?.label === routeKw) ||
      (activeField === 'destination' && destination?.label === routeKw);
    if (matchedSelected) {
      setRouteSuggestions([]);
      setRouteSuggestLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setRouteSuggestions([]);
    setRouteSuggestLoading(true);
    const t = window.setTimeout(() => {
      const qs = new URLSearchParams({ q: routeKw });
      if (userCity) qs.set('region', userCity);
      api<{ items: PlaceItem[] }>(`/api/place-search?${qs}`, { signal: ctrl.signal })
        .then((r) => { if (!ctrl.signal.aborted) setRouteSuggestions(r.items || []); })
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
  }, [routeKw, mode, activeField, userCity, origin?.label, destination?.label]);

  // 真正按距离当前起点由近到远筛选并做空间去重（同处 60m 内只留 1 个代表路段并统计上报次数，绝不把外省标成「附近」）
  const nearbyCandidates = useMemo(() => {
    if (!origin || recentIssues.length === 0) {
      return { list: [] as { item: Issue; dist: number; shortLabel: string; count: number }[], isLocal: true };
    }
    const withDist = recentIssues
      .map((item) => {
        const dist = distanceMeters(origin, { lat: item.lat, lng: item.lng });
        const rawLabel = (item.address || item.title).replace(/^(中国)?[^市区县]{1,6}省/, '');
        const shortLabel = userCity && rawLabel.startsWith(userCity) ? rawLabel.slice(userCity.length) || rawLabel : rawLabel;
        return { item, dist, shortLabel };
      })
      .filter((x) => x.dist >= 40)
      .sort((a, b) => a.dist - b.dist);

    const clusterPick = (arr: typeof withDist) => {
      const groups: { item: Issue; dist: number; shortLabel: string; count: number }[] = [];
      for (const x of arr) {
        const hit = groups.find(
          (g) => distanceMeters(x.item, g.item) <= 60 || g.shortLabel.slice(0, 12) === x.shortLabel.slice(0, 12),
        );
        if (hit) {
          hit.count += 1;
        } else {
          groups.push({ ...x, count: 1 });
        }
      }
      return groups.slice(0, 3);
    };

    const walkingRange = withDist.filter((x) => x.dist <= 10_000);
    if (walkingRange.length > 0) {
      return { list: clusterPick(walkingRange), isLocal: true };
    }
    return { list: clusterPick(withDist), isLocal: false };
  }, [recentIssues, origin, userCity]);

  // 「搜地点」页的最新路障记录同样按同位置去重，避免同一门口连刷 4 条
  const dedupedRecentIssues = useMemo(() => {
    const groups: { item: Issue; count: number }[] = [];
    for (const item of recentIssues) {
      const hit = groups.find((g) => {
        if (item.category !== g.item.category) return false;
        const d = distanceMeters(item, g.item);
        return d <= 60;
      });
      if (hit) hit.count += 1;
      else groups.push({ item, count: 1 });
      if (groups.length >= 4 && recentIssues.length > 30) break;
    }
    return groups.slice(0, 4);
  }, [recentIssues]);

  function pickRoutePlace(p: PlaceItem) {
    const pt: RoutePoint = { lat: p.lat, lng: p.lng, label: p.title || p.address };
    if (activeField === 'origin') {
      setOrigin(pt);
      setOriginInput(pt.label);
      setActiveField('destination');
      window.setTimeout(() => destInputRef.current?.focus(), 40);
    } else {
      setDestination(pt);
      setDestInput(pt.label);
    }
    setRouteSuggestions([]);
  }

  function swapEndpoints() {
    if (!origin || !destination) return;
    setSwappedTick((t) => t + 1);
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
    <div className="panel-drop pointer-events-auto overflow-hidden rounded-[22px] bg-white shadow-[0_16px_44px_rgba(15,23,42,0.18)] ring-1 ring-slate-900/6">
      {/* 顶部滑动模式切换栏 */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
        <div className="relative grid grid-cols-2 rounded-xl bg-slate-100/90 p-0.5 text-[12.5px]" role="tablist" aria-label="搜索模式">
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-[10px] bg-white shadow-xs transition-transform duration-200 ease-out"
            style={{ transform: mode === 'search' ? 'translateX(0%)' : 'translateX(100%)' }}
          />
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'search'}
            disabled={routeLoading}
            onClick={() => setMode('search')}
            className={`relative z-10 inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-3 py-1.5 font-semibold transition-colors duration-200 ${
              mode === 'search' ? 'text-slate-900' : 'text-slate-500'
            }`}
          >
            <Search className={`h-3.5 w-3.5 ${mode === 'search' ? 'text-brand' : 'text-slate-400'}`} />
            搜地点
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'route'}
            onClick={() => setMode('route')}
            className={`relative z-10 inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-3 py-1.5 font-semibold transition-colors duration-200 ${
              mode === 'route' ? 'text-slate-900' : 'text-slate-500'
            }`}
          >
            <Route className={`h-3.5 w-3.5 ${mode === 'route' ? 'text-brand' : 'text-slate-400'}`} />
            查顺路
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-full px-2.5 py-1 text-[13px] font-medium text-slate-500 transition active:bg-slate-100 active:text-slate-900"
        >
          取消
        </button>
      </div>

      {mode === 'route' ? (
        <div className="p-3.5">
          {/* 成熟导航风格：起终点合并一体式卡片 + 绿点→虚线→蓝点连接线 + 右侧互换 */}
          <div className="flex items-center gap-2.5">
            <div className="relative min-w-0 flex-1 overflow-hidden rounded-2xl bg-slate-50/90 ring-1 ring-slate-200/80">
              {/* 左侧起终点连接竖虚线 */}
              <span
                aria-hidden
                className="pointer-events-none absolute left-[18.25px] top-[26px] bottom-[26px] border-l-[1.5px] border-dashed border-slate-300"
              />

              {/* 起点行 */}
              <div
                className={`relative flex h-11 items-center gap-2.5 border-b border-slate-200/65 pl-3.5 pr-2 transition-colors duration-150 ${
                  activeField === 'origin' ? 'bg-white' : 'bg-transparent'
                }`}
              >
                <span className="relative z-10 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 ring-4 ring-emerald-500/15" aria-hidden />
                <input
                  value={originInput}
                  disabled={routeLoading}
                  onFocus={() => setActiveField('origin')}
                  onChange={(e) => {
                    setOriginInput(e.target.value);
                    setOrigin(null);
                    setRouteSuggestions([]);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && !routeSuggestLoading && routeSuggestions.length) {
                      pickRoutePlace(routeSuggestions[0]);
                    }
                  }}
                  placeholder="我的位置 / 输入起点"
                  className="min-w-0 flex-1 bg-transparent text-[14px] font-medium text-slate-900 outline-none focus:outline-none placeholder:font-normal placeholder:text-slate-400"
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
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-brand transition active:scale-90 active:bg-brand-soft"
                  title="定位当前位置为起点"
                  disabled={routeLoading}
                  aria-label="使用当前位置作为起点"
                >
                  <LocateFixed className="h-4 w-4" />
                </button>
              </div>

              {/* 终点行 */}
              <div
                className={`relative flex h-11 items-center gap-2.5 pl-3.5 pr-2 transition-colors duration-150 ${
                  activeField === 'destination' ? 'bg-white' : 'bg-transparent'
                }`}
              >
                <span className="relative z-10 h-2.5 w-2.5 shrink-0 rounded-full bg-brand ring-4 ring-brand/15" aria-hidden />
                <input
                  ref={destInputRef}
                  value={destInput}
                  disabled={routeLoading}
                  onFocus={() => setActiveField('destination')}
                  onChange={(e) => {
                    setDestInput(e.target.value);
                    setDestination(null);
                    setRouteSuggestions([]);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && origin && !routeLoading && !routeSuggestLoading) {
                      if (destination) onCheckRoute(origin, destination, profile);
                      else if (routeSuggestions.length > 0) {
                        const first = routeSuggestions[0];
                        const pt = { lat: first.lat, lng: first.lng, label: first.title || first.address };
                        setDestination(pt);
                        setDestInput(pt.label);
                        setRouteSuggestions([]);
                        onCheckRoute(origin, pt, profile);
                      }
                    }
                  }}
                  placeholder="输入目的地（医院、商场、地铁站）"
                  className="min-w-0 flex-1 bg-transparent text-[14px] font-medium text-slate-900 outline-none focus:outline-none placeholder:font-normal placeholder:text-slate-400"
                  aria-label="目的地"
                />
                {destInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setDestInput('');
                      setDestination(null);
                      destInputRef.current?.focus();
                    }}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-200/80 text-slate-500 transition active:scale-90"
                    aria-label="清空目的地"
                    disabled={routeLoading}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* 圆形互换按钮（带旋转微动效） */}
            <button
              type="button"
              onClick={swapEndpoints}
              disabled={!origin || !destination || routeLoading}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600 transition duration-200 active:scale-90 active:bg-slate-200 disabled:opacity-35"
              aria-label="互换起点和终点"
              title="互换起终点"
            >
              <ArrowUpDown
                className="h-4 w-4 transition-transform duration-300 ease-out"
                style={{ transform: `rotate(${swappedTick * 180}deg)` }}
              />
            </button>
          </div>

          {/* 4 等分滑动出行视角栏 */}
          <div className="mt-3">
            <div className="relative grid grid-cols-4 rounded-xl bg-slate-100/90 p-0.5 text-[12px]" role="radiogroup" aria-label="出行需求">
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(25%-1px)] rounded-[10px] bg-white shadow-xs transition-transform duration-200 ease-out"
                style={{ transform: `translateX(${profileIdx * 100}%)` }}
              />
              {MOBILITY_PROFILES.map((item) => {
                const active = profile === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onProfileChange(item.id)}
                    className={`relative z-10 rounded-[10px] py-1.5 font-semibold transition-colors duration-200 ${
                      active ? 'text-brand' : 'text-slate-500'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 联想地点列表 */}
          {(routeSuggestLoading || routeSuggestions.length > 0) && (
            <div className="mt-3 max-h-[34vh] overflow-y-auto border-t border-slate-100 pt-2">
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
                      className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-2.5 text-left transition active:bg-slate-50"
                    >
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
                        <MapPin className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-semibold text-slate-900">{p.title}</p>
                        <p className="truncate text-[11.5px] text-slate-400">{p.address || `${p.city}${p.district}`}</p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 真实按距离排序的周边步行推荐（一键直查） */}
          {origin && !routeSuggestLoading && routeSuggestions.length === 0 && !destInput && !destination && nearbyCandidates.list.length > 0 && (
            <div className="mt-3 border-t border-slate-100 pt-2.5">
              <p className="mb-1.5 flex items-center gap-1 text-[11.5px] font-semibold text-slate-400">
                <Sparkles className="h-3 w-3 text-brand" />
                {nearbyCandidates.isLocal ? '附近有记录路段 · 点一下直接排查' : '快速体验路线排查（示例点位）'}
              </p>
              <ul className="divide-y divide-slate-100/90">
                {nearbyCandidates.list.map(({ item, dist, shortLabel, count }) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={routeLoading}
                      onClick={() => {
                        const pt = { lat: item.lat, lng: item.lng, label: shortLabel };
                        setDestination(pt);
                        setDestInput(shortLabel);
                        onCheckRoute(origin, pt, profile);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-1 py-2 text-left transition active:bg-slate-50 disabled:opacity-60"
                    >
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500">
                        <Navigation className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-[13px] font-medium text-slate-800">{shortLabel}</p>
                          {count > 1 && (
                            <span className="shrink-0 whitespace-nowrap rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                              {count}条
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[11px] text-slate-400">{item.title}</p>
                      </div>
                      {nearbyCandidates.isLocal && (
                        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                          {formatDistance(dist)}
                        </span>
                      )}
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 底部主操作钮（仅选好目的地或正在加载时高亮主蓝，未选时轻柔提示不抢戏） */}
          <button
            type="button"
            disabled={!origin || !destination || routeLoading}
            onClick={() => origin && destination && onCheckRoute(origin, destination, profile)}
            className={`mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-[14px] font-semibold transition active:scale-[0.99] ${
              (origin && destination) || routeLoading
                ? 'bg-brand text-white shadow-sm shadow-brand/25'
                : 'bg-slate-100 text-slate-400'
            }`}
          >
            {routeLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Route className="h-4 w-4" />}
            {routeLoading ? '正在排查沿途路障…' : !origin ? '请先点选起点或使用当前位置' : destination ? '开始排查沿途顺不顺' : '请先输入或点选目的地'}
          </button>
        </div>
      ) : (
        <>
          <div className="px-3.5 pt-3 pb-2.5">
            <div className="flex h-10 items-center gap-2 rounded-xl bg-slate-100/90 px-3 ring-1 ring-transparent transition focus-within:bg-white focus-within:ring-brand/30">
              <Search className="h-4 w-4 shrink-0 text-brand" />
              <input
                ref={searchInputRef}
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onClose();
                  if (e.key === 'Enter' && kw && !e.nativeEvent.isComposing && !issueLoading) {
                    if (matchedIssues.length > 0) onSelectIssue(matchedIssues[0]);
                    else if (matchedCities.length > 0) {
                      const c = matchedCities[0];
                      onSelectPlace({ title: c.city, city: c.city, lat: c.lat, lng: c.lng }, 13);
                    } else if (places.length > 0) onSelectPlace(places[0], 14);
                  }
                }}
                placeholder="搜索地点、城市或路障关键词…"
                className="min-w-0 flex-1 bg-transparent text-[14px] text-slate-900 outline-none focus:outline-none placeholder:text-slate-400"
                aria-label="搜索地点、城市或路障"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => onQueryChange('')}
                  className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-slate-200 text-slate-500"
                  aria-label="清空搜索"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[54vh] overflow-y-auto px-3.5 pb-3.5">
            {!kw ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setMode('route')}
                  className="flex w-full items-center gap-2.5 rounded-2xl border border-brand/15 bg-brand-soft/60 px-3 py-2.5 text-left transition active:scale-[0.99]"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-white shadow-xs shadow-brand/25">
                    <Route className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-slate-900">出门前查一下「这一路顺不顺」</p>
                    <p className="text-[11.5px] text-slate-500">画步行路线、高亮沿途路障，支持轮椅/视障语音播报</p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-brand" />
                </button>

                {dataCities.length > 0 && (
                  <div>
                    <p className="mb-2 text-[11px] font-semibold text-slate-400">已有记录的城市</p>
                    <div className="flex flex-wrap gap-1.5">
                      {dataCities.slice(0, 12).map((c) => (
                        <button
                          key={c.city}
                          type="button"
                          onClick={() => onSelectPlace({ title: c.city, city: c.city, lat: c.lat, lng: c.lng }, 13)}
                          className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1.5 text-[12px] font-medium text-slate-700 transition active:bg-brand-soft active:text-brand"
                        >
                          <MapPin className="h-3 w-3 text-brand" />
                          {c.city}
                          <span className="text-[11px] text-slate-400">{c.count}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {dedupedRecentIssues.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold text-slate-400">路障记录</p>
                    <ul className="divide-y divide-slate-100">
                      {dedupedRecentIssues.map(({ item, count }) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => onSelectIssue(item)}
                            className="flex w-full items-center gap-2.5 py-2 text-left active:bg-slate-50"
                          >
                            <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_COLOR[item.status] }} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate text-[13px] font-medium text-slate-800">{item.title}</p>
                                {count > 1 && (
                                  <span className="shrink-0 whitespace-nowrap rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                                    同处 {count} 次
                                  </span>
                                )}
                              </div>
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
                      地点与城市（点右侧直接查顺路）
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
                    <p className="mb-1.5 text-[11px] font-semibold text-slate-400">相关路障（{matchCount}）</p>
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

                {issueLoading && <p role="status" className="text-center text-sm text-slate-500">正在搜索路障…</p>}
                {issueError && <p role="alert" className="text-center text-sm text-rose-700">{issueError}</p>}
                {!issueLoading && !issueError && !placeLoading && matchedIssues.length === 0 && matchedCities.length === 0 && places.length === 0 && (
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
