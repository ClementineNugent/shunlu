import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import IssueListView from '../components/home/IssueListView';
import { ClusterSheet, IssuePreviewCard, MapLegendAndLocate, MapTopBar, type HomeStats } from '../components/home/MapOverlays';
import MapSearchPanel from '../components/home/MapSearchPanel';
import RouteCheckSheet from '../components/home/RouteCheckSheet';
import MapView, { type RouteMapOverlay } from '../components/MapView';
import { api, type Issue } from '../lib/api';
import { DEFAULT_CENTER, distanceMeters } from '../lib/geo';
import { recomputeRouteForProfile, type MobilityProfile, type RouteCheckResult, type RoutePoint } from '../lib/route';
import { useApp } from '../lib/store';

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
  const [issues, setIssues] = useState<Issue[]>([]);
  const [stats, setStats] = useState<HomeStats | null>(null);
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

  const [center, setCenter] = useState(() => {
    if (userGeo) return { lat: userGeo.lat, lng: userGeo.lng };
    try {
      const s = sessionStorage.getItem('shunlu.center');
      return s ? (JSON.parse(s) as { lat: number; lng: number }) : DEFAULT_CENTER;
    } catch {
      return DEFAULT_CENTER;
    }
  });

  // 并行拉取点位列表与统计概览（async-parallel）
  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([
      api<Issue[]>('/api/issues', { signal: ctrl.signal }).then(setIssues).catch((e) => !ctrl.signal.aborted && toast(e.message)),
      api<HomeStats>('/api/stats', { signal: ctrl.signal }).then(setStats).catch(() => {}),
    ]);
    return () => ctrl.abort();
  }, [toast]);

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
    if (!selectedId && !clusterIssues && !searchMode && !routeSession) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      if (searchMode) setSearchMode(null);
      else if (selectedId) setSelectedId(null);
      else if (clusterIssues) setClusterIssues(null);
      else if (routeSession) setRouteSession(null);
    };
    window.addEventListener('shunlu:back', onBack);
    return () => window.removeEventListener('shunlu:back', onBack);
  }, [selectedId, clusterIssues, searchMode, routeSession]);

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

  const jumpToIssue = useCallback((item: Issue) => {
    setCenter({ lat: item.lat, lng: item.lng });
    setZoom(16);
    setClusterIssues(null);
    setSelectedId(item.id);
    if (item.city) setFocusLabel(item.city);
    setSearchMode(null);
  }, []);

  const jumpToPlace = useCallback((p: { title: string; city?: string; lat: number; lng: number }, nextZoom = 14) => {
    setCenter({ lat: p.lat, lng: p.lng });
    setZoom(nextZoom);
    setClusterIssues(null);
    setSelectedId(null);
    setFocusLabel(p.city || p.title);
    setQuery('');
    setSearchMode(null);
  }, []);

  const checkRoute = useCallback(
    async (origin: RoutePoint, destination: RoutePoint, nextProfile: MobilityProfile) => {
      setRouteLoading(true);
      setProfile(nextProfile);
      try {
        const res = await api<RouteCheckResult>('/api/route/check', {
          method: 'POST',
          json: {
            from: { lat: origin.lat, lng: origin.lng },
            to: { lat: destination.lat, lng: destination.lng },
            profile: nextProfile,
          },
        });
        setRouteSession({
          id: `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}:${Date.now()}`,
          origin,
          destination,
          raw: res,
        });
        setSearchMode(null);
        setSelectedId(null);
        setClusterIssues(null);
        setQuery('');
      } catch (e) {
        toast((e as Error).message);
      } finally {
        setRouteLoading(false);
      }
    },
    [toast],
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
    setSearchMode(null);
    setClusterIssues(null);
    setSelectedId(id);
  }, []);

  const handleSelectCluster = useCallback((list: Issue[]) => {
    const rank: Record<Issue['status'], number> = { pending: 0, reported: 1, fixed: 2 };
    const sorted = [...list].sort((a, b) => rank[a.status] - rank[b.status] || b.severity - a.severity || b.createdAt - a.createdAt);
    setSearchMode(null);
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
              onOpenSearch={() => setSearchMode('search')}
              onOpenRoute={() => setSearchMode('route')}
              onClearQuery={() => setQuery('')}
              onViewChange={setView}
              onCategoryChange={setCategory}
            />
          </div>
        )}

        {/* 搜索/查顺路浮层覆盖在底栏之上（z-40），避免手机弹起输入法时底栏顶上来挤压视野 */}
        {searchMode && (
          <div className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[2px]" onClick={() => setSearchMode(null)}>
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
                onClose={() => setSearchMode(null)}
                onSelectIssue={jumpToIssue}
                onSelectPlace={jumpToPlace}
                onCheckRoute={checkRoute}
                onLocateOrigin={locateOriginPoint}
              />
            </div>
          </div>
        )}

        {!selected && !clusterIssues && !activeRouteReport && <MapLegendAndLocate onLocate={locateMe} />}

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
              setSelectedId(obs.id);
            }}
            onEditRoute={() => setSearchMode('route')}
            onClose={() => setRouteSession(null)}
          />
        )}

        {!selected && clusterIssues && clusterIssues.length > 0 && (
          <ClusterSheet items={clusterIssues} onClose={() => setClusterIssues(null)} />
        )}

        {selected && <IssuePreviewCard issue={selected} onClose={() => setSelectedId(null)} />}
      </div>
    );
  }

  return (
    <div className="relative min-h-full">
      {searchMode && (
        <div className="fixed inset-0 z-40 bg-slate-950/35 p-3.5 pt-12 backdrop-blur-[1px]" onClick={() => setSearchMode(null)}>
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
              onClose={() => setSearchMode(null)}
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
        onClearRoute={() => setRouteSession(null)}
      />
    </div>
  );
}
