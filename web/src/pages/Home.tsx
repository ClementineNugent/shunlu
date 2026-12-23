import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import IssueListView from '../components/home/IssueListView';
import { ClusterSheet, IssuePreviewCard, MapLegendAndLocate, MapTopBar, type HomeStats } from '../components/home/MapOverlays';
import MapSearchPanel from '../components/home/MapSearchPanel';
import QuickConfirmDrawer from '../components/home/QuickConfirmDrawer';
import RouteCheckSheet from '../components/home/RouteCheckSheet';
import MapView, { type RouteMapOverlay } from '../components/MapView';
import { api, type ActionableResponse, type Issue } from '../lib/api';
import { DEFAULT_CENTER, distanceMeters } from '../lib/geo';
import { recomputeRouteForProfile, type MobilityProfile, type RouteCheckResult, type RoutePoint } from '../lib/route';
import { useApp } from '../lib/store';
import { useQuickPassability } from '../lib/useQuickPassability';

function matchesQuery(i: Issue, kw: string) {
  const q = kw.trim().toLowerCase();
  if (!q) return true;
  return (
    i.title.toLowerCase().includes(q) ||
    i.description.toLowerCase().includes(q) ||
    i.address.toLowerCase().includes(q) ||
    i.city.toLowerCase().includes(q) ||
    i.district.toLowerCase().includes(q) ||
    i.category.toLowerCase().includes(q) ||
    i.nickname.toLowerCase().includes(q)
  );
}

type RouteSession = {
  id: string;
  origin: RoutePoint;
  destination: RoutePoint;
  raw: RouteCheckResult;
};

export default function Home() {
  const { config, userGeo, refreshGeo, toast } = useApp();
  const submitPassability = useQuickPassability();
  const nav = useNavigate();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [stats, setStats] = useState<HomeStats | null>(null);
  const [actionable, setActionable] = useState<ActionableResponse | null>(null);
  const [quickConfirmOpen, setQuickConfirmOpen] = useState(false);
  const [category, setCategory] = useState('');
  const [sortBy, setSortBy] = useState<'latest' | 'nearest'>('latest');
  const [view, setView] = useState<'map' | 'list'>('map');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [clusterIssues, setClusterIssues] = useState<Issue[] | null>(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [searchMode, setSearchMode] = useState<'search' | 'route' | null>(null);
  const [focusLabel, setFocusLabel] = useState('');
  const [zoom, setZoom] = useState(15);
  const [profile, setProfile] = useState<MobilityProfile>('all');
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeSession, setRouteSession] = useState<RouteSession | null>(null);
  const autoCenteredRef = useRef(false);
  const routeCtrlRef = useRef<AbortController | null>(null);
  const actionableCtrlRef = useRef<AbortController | null>(null);
  const routeSessionRef = useRef<RouteSession | null>(null);
  routeSessionRef.current = routeSession;
  const profileRef = useRef<MobilityProfile>(profile);
  profileRef.current = profile;

  const [center, setCenter] = useState(() => {
    if (userGeo) return { lat: userGeo.lat, lng: userGeo.lng };
    try {
      const s = sessionStorage.getItem('shunlu.center');
      return s ? (JSON.parse(s) as { lat: number; lng: number }) : DEFAULT_CENTER;
    } catch {
      return DEFAULT_CENTER;
    }
  });

  const fetchActionable = useCallback(
    (signal?: AbortSignal) => {
      let ctrl: AbortController | null = null;
      if (!signal) {
        actionableCtrlRef.current?.abort();
        ctrl = new AbortController();
        actionableCtrlRef.current = ctrl;
      }
      const activeSignal = signal || ctrl!.signal;
      const q = new URLSearchParams({ limit: '15' });
      if (userGeo) {
        q.set('lat', String(userGeo.lat));
        q.set('lng', String(userGeo.lng));
      }
      return api<ActionableResponse>(`/api/issues/actionable?${q}`, { signal: activeSignal })
        .then(setActionable)
        .catch(() => {});
    },
    [userGeo?.lat, userGeo?.lng],
  );

  // 首次挂载并行拉取全量点位列表与统计概览（不因定位更新重复下载全量点位）
  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([
      api<Issue[]>('/api/issues', { signal: ctrl.signal }).then(setIssues).catch((e) => !ctrl.signal.aborted && toast(e.message)),
      api<HomeStats>('/api/stats', { signal: ctrl.signal }).then(setStats).catch(() => {}),
    ]);
    return () => {
      ctrl.abort();
      routeCtrlRef.current?.abort();
      actionableCtrlRef.current?.abort();
    };
  }, [toast]);

  // 定位变化时仅按需刷新轻量的附近待确认清单
  useEffect(() => {
    const ctrl = new AbortController();
    fetchActionable(ctrl.signal);
    return () => ctrl.abort();
  }, [fetchActionable]);

  const checkRoute = useCallback(
    async (origin: RoutePoint, destination: RoutePoint, nextProfile: MobilityProfile) => {
      routeCtrlRef.current?.abort();
      const ctrl = new AbortController();
      routeCtrlRef.current = ctrl;
      setRouteLoading(true);
      setProfile(nextProfile);
      try {
        const res = await api<RouteCheckResult>('/api/route/check', {
          method: 'POST',
          signal: ctrl.signal,
          json: {
            from: { lat: origin.lat, lng: origin.lng },
            to: { lat: destination.lat, lng: destination.lng },
            profile: nextProfile,
          },
        });
        if (ctrl.signal.aborted) return;
        setRouteSession({
          id: `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}:${Date.now()}`,
          origin,
          destination,
          raw: res,
        });
        setSearchMode(null);
        setQuickConfirmOpen(false);
        setSelectedId(null);
        setClusterIssues(null);
        setQuery('');
      } catch (e) {
        if (!ctrl.signal.aborted) toast((e as Error).message);
      } finally {
        if (routeCtrlRef.current === ctrl) setRouteLoading(false);
      }
    },
    [toast],
  );

  // 关闭面板或路线后，迟到的响应不能再次打开已取消的排查。
  const closeSearch = useCallback(() => {
    routeCtrlRef.current?.abort();
    setRouteLoading(false);
    setSearchMode(null);
  }, []);

  const clearRoute = useCallback(() => {
    closeSearch();
    setRouteSession(null);
  }, [closeSearch]);

  const handleQuickPassability = useCallback(
    async (issueId: string, status: 'passable' | 'blocked') => {
      const r = await submitPassability(issueId, status);
      if (!r) return;
      setIssues((prev) =>
        prev.map((it) =>
          it.id === issueId
            ? {
                ...it,
                passStatus: r.passStatus,
                passAt: r.passAt,
                passBy: r.passBy,
                passNearby: r.passNearby,
                passIsGuest: r.passIsGuest,
                passDistance: r.passDistance,
                passNote: r.passNote ?? '',
              }
            : it,
        ),
      );
      // 同步更新沿途排查路线：合并组中的非代表点或改为可通行时需重新聚合
      const curRoute = routeSessionRef.current;
      if (curRoute) {
        const hit = curRoute.raw.obstacles.find((o) => o.id === issueId);
        if (!hit || (r.passStatus === 'passable' && hit.reportCount > 1)) {
          checkRoute(curRoute.origin, curRoute.destination, profileRef.current);
        } else {
          setRouteSession((prev) =>
            prev
              ? {
                  ...prev,
                  raw: {
                    ...prev.raw,
                    obstacles: prev.raw.obstacles.map((obs) =>
                      obs.id === issueId
                        ? {
                            ...obs,
                            passStatus: r.passStatus,
                            passAt: r.passAt,
                            passBy: r.passBy,
                            passNearby: r.passNearby,
                            passIsGuest: r.passIsGuest,
                          }
                        : obs,
                    ),
                  },
                }
              : null,
          );
        }
      }
      fetchActionable();
    },
    [submitPassability, fetchActionable, checkRoute],
  );

  useEffect(() => {
    if (userGeo) {
      autoCenteredRef.current = true;
      setCenter({ lat: userGeo.lat, lng: userGeo.lng });
    }
  }, [userGeo?.lat, userGeo?.lng]);

  useEffect(() => {
    if (autoCenteredRef.current || userGeo || sessionStorage.getItem('shunlu.center') || issues.length === 0) return;
    autoCenteredRef.current = true;
    const first = issues[0];
    setCenter({ lat: first.lat, lng: first.lng });
    setZoom(13);
    if (first.city) setFocusLabel(first.city);
  }, [issues, userGeo]);

  useEffect(() => {
    if (!selectedId && !clusterIssues && !searchMode && !routeSession && !quickConfirmOpen) return;
    const dismissTop = () => {
      if (searchMode) closeSearch();
      else if (quickConfirmOpen) setQuickConfirmOpen(false);
      else if (selectedId) setSelectedId(null);
      else if (clusterIssues) setClusterIssues(null);
      else if (routeSession) clearRoute();
    };
    const onBack = (e: Event) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      dismissTop();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      dismissTop();
    };
    window.addEventListener('shunlu:back', onBack);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('shunlu:back', onBack);
      window.removeEventListener('keydown', onKey);
    };
  }, [selectedId, clusterIssues, searchMode, routeSession, quickConfirmOpen, closeSearch, clearRoute]);

  const closeQuickConfirm = useCallback(() => setQuickConfirmOpen(false), []);

  const locateMe = useCallback(async () => {
    const g = await refreshGeo(false);
    if (g) {
      setCenter({ lat: g.lat, lng: g.lng });
      setZoom(15);
      setFocusLabel('');
    }
  }, [refreshGeo]);

  const locateOriginPoint = useCallback(async (): Promise<RoutePoint | null> => {
    const g = await refreshGeo(false);
    if (!g) return null;
    return { lat: g.lat, lng: g.lng, label: g.address || '我的位置' };
  }, [refreshGeo]);

  const jumpToIssue = useCallback(
    (item: Issue) => {
      setSearchMode(null);
      setQuickConfirmOpen(false);
      setClusterIssues(null);
      if (!config?.tmapKey) {
        nav(`/issue/${item.id}`);
        return;
      }
      setView('map');
      setCenter({ lat: item.lat, lng: item.lng });
      setZoom(16);
      setSelectedId(item.id);
      if (item.city) setFocusLabel(item.city);
    },
    [config?.tmapKey, nav],
  );

  const jumpToPlace = useCallback(
    (p: { title: string; city?: string; lat: number; lng: number }, nextZoom = 14) => {
      setSearchMode(null);
      setQuickConfirmOpen(false);
      setClusterIssues(null);
      setSelectedId(null);
      if (!config?.tmapKey) {
        setQuery(p.city || p.title);
        return;
      }
      setView('map');
      setCenter({ lat: p.lat, lng: p.lng });
      setZoom(nextZoom);
      setFocusLabel(p.city || p.title);
      setQuery('');
    },
    [config?.tmapKey],
  );

  // 根据当前出行方式零延迟重算路线摘要、语音播报与重点路障优先级
  const activeRouteReport = useMemo(
    () => (routeSession ? recomputeRouteForProfile(routeSession.raw, profile) : null),
    [routeSession, profile],
  );

  const mapRouteOverlay = useMemo<RouteMapOverlay | null>(() => {
    if (!routeSession || !activeRouteReport) return null;
    return {
      id: routeSession.id,
      polyline: activeRouteReport.polyline,
      origin: routeSession.origin,
      destination: routeSession.destination,
      obstacles: activeRouteReport.obstacles,
      rating: activeRouteReport.rating,
    };
  }, [routeSession, activeRouteReport]);

  // O(1) ID 索引表（js-index-maps）
  const issueById = useMemo(() => {
    const map = new Map<string, Issue>();
    for (const i of issues) map.set(i.id, i);
    return map;
  }, [issues]);

  const dataCities = useMemo(() => {
    const map = new Map<string, { city: string; count: number; lat: number; lng: number }>();
    for (const i of issues) {
      if (!i.city) continue;
      const cur = map.get(i.city);
      if (cur) cur.count++;
      else map.set(i.city, { city: i.city, count: 1, lat: i.lat, lng: i.lng });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [issues]);

  const kw = deferredQuery.trim();
  const matchedIssues = useMemo(() => (kw ? issues.filter((i) => matchesQuery(i, kw)) : []), [issues, kw]);
  const matchedCities = useMemo(
    () => (kw ? dataCities.filter((c) => c.city.toLowerCase().includes(kw.toLowerCase())) : dataCities),
    [dataCities, kw],
  );

  const shown = useMemo(() => {
    const byCat = category ? issues.filter((i) => i.category === category) : issues;
    const filtered = kw ? byCat.filter((i) => matchesQuery(i, kw)) : byCat;
    if (sortBy === 'nearest' && userGeo) {
      return [...filtered].sort((a, b) => distanceMeters(userGeo, a) - distanceMeters(userGeo, b));
    }
    return filtered;
  }, [issues, category, kw, sortBy, userGeo]);

  const selected = selectedId ? issueById.get(selectedId) || null : null;

  useEffect(() => {
    setClusterIssues(null);
  }, [category, kw]);

  const handleSelectIssue = useCallback((id: string) => {
    // 路线可能包含首页最近 1000 条之外的点位，直接打开详情，避免点击无响应。
    if (!issueById.has(id)) {
      nav('/issue/' + id);
      return;
    }
    setSearchMode(null);
    setQuickConfirmOpen(false);
    setClusterIssues(null);
    setSelectedId(id);
  }, [issueById, nav]);

  const handleSelectCluster = useCallback((list: Issue[]) => {
    const rank: Record<Issue['status'], number> = { pending: 0, reported: 1, processing: 2, fixed: 3 };
    const sorted = [...list].sort((a, b) => rank[a.status] - rank[b.status] || b.severity - a.severity || b.createdAt - a.createdAt);
    setSearchMode(null);
    setQuickConfirmOpen(false);
    setSelectedId(null);
    setClusterIssues(sorted);
  }, []);

  const defaultOrigin = useMemo<RoutePoint>(
    () =>
      userGeo
        ? { lat: userGeo.lat, lng: userGeo.lng, label: userGeo.address || '我的位置' }
        : { lat: center.lat, lng: center.lng, label: focusLabel ? `${focusLabel}附近` : '当前地图中心' },
    [userGeo, center.lat, center.lng, focusLabel],
  );

  const me = useMemo(() => (userGeo ? { lat: userGeo.lat, lng: userGeo.lng } : null), [userGeo?.lat, userGeo?.lng]);
  const hasMap = !!config?.tmapKey;
  const effectiveView = hasMap ? view : 'list';
  const cityTag = focusLabel || userGeo?.city || '';
  const categories = config?.categories || [];

  if (effectiveView === 'map' && config) {
    return (
      <div className="relative h-full w-full overflow-hidden">
        <MapView
          className="h-full w-full"
          tmapKey={config.tmapKey}
          center={center}
          zoom={zoom}
          issues={shown}
          route={mapRouteOverlay}
          me={me}
          onSelect={handleSelectIssue}
          onSelectCluster={handleSelectCluster}
        />

        {/* 顶部柔光渐隐遮罩：让状态栏时间/电量图标与浮层卡片在浅色底图上清晰利落 */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-28 bg-gradient-to-b from-white/75 via-white/30 to-transparent" aria-hidden />

        {!searchMode && (
          <div className="safe-top pointer-events-none absolute inset-x-0 top-0 z-20 px-3.5 [--st-pad:0.5rem]">
            <MapTopBar
              cityTag={cityTag}
              stats={stats}
              kw={query.trim()}
              view={view}
              category={category}
              categories={categories}
              routeActive={!!routeSession}
              onOpenSearch={() => {
                setQuickConfirmOpen(false);
                setSearchMode('search');
              }}
              onOpenRoute={() => {
                setQuickConfirmOpen(false);
                setSearchMode('route');
              }}
              onClearQuery={() => setQuery('')}
              onViewChange={setView}
              onCategoryChange={setCategory}
            />
          </div>
        )}

        {/* 搜索/查顺路浮层覆盖在底栏之上（z-40），避免手机弹起输入法时底栏顶上来挤压视野 */}
        {searchMode && (
          <div className="fixed inset-0 z-40 overflow-y-auto bg-slate-950/30 backdrop-blur-[2px]" onClick={closeSearch}>
            <div
              className="safe-top mx-auto max-w-md px-3.5 [--st-pad:0.5rem]"
              onClick={(e) => e.stopPropagation()}
            >
              <MapSearchPanel
                initialMode={searchMode}
                query={query}
                onQueryChange={setQuery}
                userCity={userGeo?.city}
                defaultOrigin={defaultOrigin}
                initialOrigin={routeSession?.origin || null}
                initialDestination={routeSession?.destination || null}
                profile={profile}
                onProfileChange={setProfile}
                routeLoading={routeLoading}
                dataCities={dataCities}
                recentIssues={issues}
                matchedIssues={matchedIssues}
                matchedCities={matchedCities}
                onClose={closeSearch}
                onSelectIssue={jumpToIssue}
                onSelectPlace={jumpToPlace}
                onCheckRoute={checkRoute}
                onLocateOrigin={locateOriginPoint}
              />
            </div>
          </div>
        )}

        {!selected && !clusterIssues && !activeRouteReport && !quickConfirmOpen && (
          <MapLegendAndLocate
            onLocate={locateMe}
            needConfirmCount={actionable?.counts.needConfirm ?? 0}
            processingCount={actionable?.counts.processing ?? stats?.processing ?? 0}
            onOpenQuickConfirm={
              (actionable?.needConfirm.length ?? 0) > 0 ? () => setQuickConfirmOpen(true) : undefined
            }
          />
        )}

        {!selected && !clusterIssues && !activeRouteReport && quickConfirmOpen && (
          <QuickConfirmDrawer
            items={actionable?.needConfirm || []}
            counts={actionable?.counts || null}
            onQuickPassability={handleQuickPassability}
            onClose={closeQuickConfirm}
          />
        )}

        {!selected && !clusterIssues && routeSession && activeRouteReport && (
          <RouteCheckSheet
            key={routeSession.id}
            origin={routeSession.origin}
            destination={routeSession.destination}
            report={activeRouteReport}
            profile={profile}
            onProfileChange={setProfile}
            onFocusObstacle={(obs) => {
              setCenter({ lat: obs.lat, lng: obs.lng });
              setZoom(17);
              handleSelectIssue(obs.id);
            }}
            onEditRoute={() => setSearchMode('route')}
            onClose={clearRoute}
          />
        )}

        {!selected && clusterIssues && clusterIssues.length > 0 && (
          <ClusterSheet items={clusterIssues} onClose={() => setClusterIssues(null)} />
        )}

        {selected && (
          <IssuePreviewCard
            key={selected.id}
            issue={selected}
            onClose={() => setSelectedId(null)}
            onQuickPassability={handleQuickPassability}
          />
        )}
      </div>
    );
  }

  return (
    <div className="relative min-h-full">
      {searchMode && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-slate-950/35 p-3.5 pt-12 backdrop-blur-[1px]" onClick={closeSearch}>
          <div className="mx-auto max-w-md" onClick={(e) => e.stopPropagation()}>
            <MapSearchPanel
              initialMode={searchMode}
              query={query}
              onQueryChange={setQuery}
              userCity={userGeo?.city}
              defaultOrigin={defaultOrigin}
              initialOrigin={routeSession?.origin || null}
              initialDestination={routeSession?.destination || null}
              profile={profile}
              onProfileChange={setProfile}
              routeLoading={routeLoading}
              dataCities={dataCities}
              recentIssues={issues}
              matchedIssues={matchedIssues}
              matchedCities={matchedCities}
              onClose={closeSearch}
              onSelectIssue={jumpToIssue}
              onSelectPlace={jumpToPlace}
              onCheckRoute={checkRoute}
              onLocateOrigin={locateOriginPoint}
            />
          </div>
        </div>
      )}
      <IssueListView
        city={userGeo?.city}
        stats={stats}
        hasMap={hasMap}
        view={view}
        query={query}
        kw={kw}
        category={category}
        categories={categories}
        sortBy={sortBy}
        shown={shown}
        routeSession={
          routeSession && activeRouteReport
            ? { id: routeSession.id, origin: routeSession.origin, destination: routeSession.destination, report: activeRouteReport }
            : null
        }
        profile={profile}
        onViewChange={setView}
        onQueryChange={setQuery}
        onCategoryChange={setCategory}
        onSortLatest={() => setSortBy('latest')}
        onSortNearest={async () => {
          if (userGeo) {
            setSortBy('nearest');
            return;
          }
          const g = await refreshGeo(false);
          if (g) {
            setCenter({ lat: g.lat, lng: g.lng });
            setZoom(15);
            setFocusLabel('');
            setSortBy('nearest');
          }
        }}
        onOpenRoutePlanner={() => setSearchMode('route')}
        onProfileChange={setProfile}
        onClearRoute={clearRoute}
        needConfirmCount={actionable?.counts.needConfirm ?? 0}
        processingCount={actionable?.counts.processing ?? stats?.processing ?? 0}
      />
    </div>
  );
}
