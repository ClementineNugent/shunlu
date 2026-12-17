import { useEffect, useRef, useState } from 'react';
import { STATUS_COLOR, type Issue } from '../lib/api';

declare global {
  interface Window {
    TMap: any;
  }
}

let loader: Promise<any> | null = null;
export function loadTMap(key: string): Promise<any> {
  if (window.TMap) return Promise.resolve(window.TMap);
  if (!loader)
    loader = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `https://map.qq.com/api/gljs?v=1.exp&key=${encodeURIComponent(key)}`;
      s.onload = () => (window.TMap ? resolve(window.TMap) : reject(new Error('地图加载失败')));
      s.onerror = () => {
        loader = null;
        reject(new Error('地图加载失败，请检查网络'));
      };
      document.head.appendChild(s);
    });
  return loader;
}

function pinSvg(color: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="46" viewBox="0 0 36 46"><path d="M18 45s15-15.6 15-27A15 15 0 0 0 3 18c0 11.4 15 27 15 27z" fill="${color}" stroke="#fff" stroke-width="3"/><circle cx="18" cy="18" r="6" fill="#fff"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function clusterSvg(label: string, color: string, size: number) {
  const r = size / 2;
  const inner = r - 5;
  const fontSize = label.length >= 3 ? 12 : label.length === 2 ? 13 : 14;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${r}" cy="${r}" r="${r}" fill="${color}" fill-opacity="0.24"/><circle cx="${r}" cy="${r}" r="${inner}" fill="${color}" stroke="#fff" stroke-width="2.5"/><text x="${r}" y="${r + 0.5}" text-anchor="middle" dominant-baseline="central" fill="#fff" font-family="system-ui,-apple-system,sans-serif" font-size="${fontSize}" font-weight="700">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function clusterPriorityStatus(items: Issue[]): Issue['status'] {
  if (items.some((i) => i.status === 'pending')) return 'pending';
  if (items.some((i) => i.status === 'reported')) return 'reported';
  return 'fixed';
}

type Props = {
  tmapKey: string;
  center: { lat: number; lng: number };
  zoom?: number;
  issues?: Issue[];
  onSelect?: (id: string) => void;
  /** 点击已放大到极限仍重合的聚合点时的回调，用于在底部列出该处多条路障 */
  onSelectCluster?: (issues: Issue[]) => void;
  /** 选点模式：地图中心固定一个图钉，拖动地图选择位置 */
  onCenterChange?: (c: { lat: number; lng: number }) => void;
  me?: { lat: number; lng: number } | null;
  className?: string;
};

export default function MapView({ tmapKey, center, zoom = 15, issues = [], onSelect, onSelectCluster, onCenterChange, me, className }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<any>(null);
  const clusterMarkersRef = useRef<any>(null);
  const clusterRef = useRef<any>(null);
  const clusterStylesRef = useRef<Record<string, any>>({});
  const clusterItemsRef = useRef<Map<string, { items: Issue[]; center: any }>>(new Map());
  const issueMapRef = useRef<Map<string, Issue>>(new Map());
  const meRef = useRef<any>(null);
  const [error, setError] = useState('');
  const cbRef = useRef({ onSelect, onSelectCluster, onCenterChange });
  cbRef.current = { onSelect, onSelectCluster, onCenterChange };
  const latestRef = useRef({ center, zoom, issues, me });
  latestRef.current = { center, zoom, issues, me };

  function syncClusters() {
    const cluster = clusterRef.current;
    const singleLayer = markersRef.current;
    const clusterLayer = clusterMarkersRef.current;
    const TMap = window.TMap;
    if (!cluster || !singleLayer || !clusterLayer || !TMap) return;

    const clusters = (cluster.getClusters?.() as any[]) || [];
    const singleGeoms: any[] = [];
    const clusterGeoms: any[] = [];
    const nextClusterItems = new Map<string, { items: Issue[]; center: any }>();
    let stylesDirty = false;

    clusters.forEach((cl, idx) => {
      const rawGeoms = (cl?.geometries as any[]) || [];
      const items: Issue[] = [];
      for (const g of rawGeoms) {
        const found = issueMapRef.current.get(g.id);
        if (found) items.push(found);
      }
      if (items.length === 0) return;

      if (items.length === 1) {
        const item = items[0];
        singleGeoms.push({
          id: item.id,
          styleId: item.status,
          position: new TMap.LatLng(item.lat, item.lng),
        });
        return;
      }

      const statusKey = clusterPriorityStatus(items);
      const count = items.length;
      const label = count > 99 ? '99+' : String(count);
      const size = count >= 100 ? 50 : count >= 10 ? 44 : 38;
      const styleId = `c_${statusKey}_${label}`;
      if (!clusterStylesRef.current[styleId]) {
        clusterStylesRef.current[styleId] = new TMap.MarkerStyle({
          width: size,
          height: size,
          anchor: { x: size / 2, y: size / 2 },
          src: clusterSvg(label, STATUS_COLOR[statusKey], size),
        });
        stylesDirty = true;
      }

      const pos = cl.center || cl.centroid || new TMap.LatLng(items[0].lat, items[0].lng);
      const cid = `cluster_${idx}`;
      nextClusterItems.set(cid, { items, center: pos });
      clusterGeoms.push({ id: cid, styleId, position: pos });
    });

    clusterItemsRef.current = nextClusterItems;
    if (stylesDirty) {
      clusterLayer.setStyles({ ...clusterStylesRef.current });
    }
    singleLayer.setGeometries(singleGeoms);
    clusterLayer.setGeometries(clusterGeoms);
  }

  function handleClusterClick(clusterId: string) {
    const entry = clusterItemsRef.current.get(clusterId);
    const map = mapRef.current;
    const TMap = window.TMap;
    if (!entry || !map || !TMap) return;

    const { items, center: clCenter } = entry;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const it of items) {
      if (it.lat < minLat) minLat = it.lat;
      if (it.lat > maxLat) maxLat = it.lat;
      if (it.lng < minLng) minLng = it.lng;
      if (it.lng > maxLng) maxLng = it.lng;
    }

    const latSpan = maxLat - minLat;
    const lngSpan = maxLng - minLng;
    const curZoom = typeof map.getZoom === 'function' ? map.getZoom() : 15;

    // 多个点位坐标几乎重合，或已放大到接近极限时，直接弹出聚合点位清单
    if ((latSpan < 5e-5 && lngSpan < 5e-5) || curZoom >= 18.5) {
      if (cbRef.current.onSelectCluster) {
        cbRef.current.onSelectCluster(items);
      } else if (items[0]) {
        cbRef.current.onSelect?.(items[0].id);
      }
      return;
    }

    if (typeof map.fitBounds === 'function' && typeof TMap.LatLngBounds === 'function') {
      const bounds = new TMap.LatLngBounds(new TMap.LatLng(minLat, minLng), new TMap.LatLng(maxLat, maxLng));
      map.fitBounds(bounds, {
        padding: { top: 130, bottom: 110, left: 48, right: 48 },
        minZoom: Math.min(19, Math.floor(curZoom) + 1),
        maxZoom: 19,
        ease: { duration: 350 },
      });
    } else {
      map.setCenter(clCenter);
      map.setZoom(Math.min(19, curZoom + 2));
    }
  }

  useEffect(() => {
    let destroyed = false;
    loadTMap(tmapKey)
      .then((TMap) => {
        if (destroyed || !el.current) return;
        const init = latestRef.current;
        const map = new TMap.Map(el.current, {
          center: new TMap.LatLng(init.center.lat, init.center.lng),
          zoom: init.zoom,
          viewMode: '2D',
          showControl: false,
        });
        mapRef.current = map;
        const styles: Record<string, any> = {};
        for (const [k, c] of Object.entries(STATUS_COLOR))
          styles[k] = new TMap.MarkerStyle({ width: 30, height: 38, src: pinSvg(c), anchor: { x: 15, y: 38 } });
        markersRef.current = new TMap.MultiMarker({ map, zIndex: 2, styles, geometries: [] });
        markersRef.current.on('click', (e: any) => {
          if (e?.geometry?.id) cbRef.current.onSelect?.(e.geometry.id);
        });

        // 地图浏览模式下启用腾讯地图 MarkerCluster 点聚合；选点模式不需要聚合
        if (!cbRef.current.onCenterChange && typeof TMap.MarkerCluster === 'function') {
          clusterStylesRef.current = {};
          clusterMarkersRef.current = new TMap.MultiMarker({ map, zIndex: 3, styles: {}, geometries: [] });
          clusterMarkersRef.current.on('click', (e: any) => {
            if (e?.geometry?.id) handleClusterClick(e.geometry.id);
          });
          clusterRef.current = new TMap.MarkerCluster({
            id: 'shunlu-issue-cluster',
            map,
            enableDefaultStyle: false,
            minimumClusterSize: 2,
            gridSize: 52,
            maxZoom: 20,
            zoomOnClick: false,
            geometries: [],
          });
          clusterRef.current.on('cluster_changed', syncClusters);
        }

        meRef.current = new TMap.MultiMarker({
          map,
          zIndex: 4,
          styles: {
            me: new TMap.MarkerStyle({
              width: 22,
              height: 22,
              anchor: { x: 11, y: 11 },
              src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22"><circle cx="11" cy="11" r="8" fill="#2563eb" stroke="#fff" stroke-width="3"/></svg>')}`,
            }),
          },
          geometries: [],
        });
        if (cbRef.current.onCenterChange) {
          let t = 0;
          map.on('center_changed', () => {
            window.clearTimeout(t);
            t = window.setTimeout(() => {
              const c = map.getCenter();
              cbRef.current.onCenterChange?.({ lat: c.getLat(), lng: c.getLng() });
            }, 250);
          });
        }
        setMarkers();
        setMe();
      })
      .catch((e) => setError(e.message));
    return () => {
      destroyed = true;
      clusterRef.current?.setGeometries?.([]);
      clusterRef.current?.setMap?.(null);
      clusterRef.current = null;
      clusterMarkersRef.current?.setMap?.(null);
      clusterMarkersRef.current = null;
      clusterStylesRef.current = {};
      clusterItemsRef.current.clear();
      markersRef.current?.setMap?.(null);
      markersRef.current = null;
      meRef.current?.setMap?.(null);
      meRef.current = null;
      mapRef.current?.destroy();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmapKey]);

  function setMarkers() {
    if (!markersRef.current || !window.TMap) return;
    const list = latestRef.current.issues;
    const nextMap = new Map<string, Issue>();
    for (const item of list) nextMap.set(item.id, item);
    issueMapRef.current = nextMap;

    if (clusterRef.current) {
      if (list.length === 0) {
        clusterRef.current.setGeometries([]);
        markersRef.current.setGeometries([]);
        clusterMarkersRef.current?.setGeometries([]);
        clusterItemsRef.current.clear();
        return;
      }
      clusterRef.current.setGeometries(
        list.map((i) => ({ id: i.id, position: new window.TMap.LatLng(i.lat, i.lng) })),
      );
      syncClusters();
      return;
    }

    markersRef.current.setGeometries(
      list.map((i) => ({ id: i.id, styleId: i.status, position: new window.TMap.LatLng(i.lat, i.lng) })),
    );
  }
  function setMe() {
    if (!meRef.current || !window.TMap) return;
    const curMe = latestRef.current.me;
    meRef.current.setGeometries(curMe ? [{ id: 'me', styleId: 'me', position: new window.TMap.LatLng(curMe.lat, curMe.lng) }] : []);
  }

  useEffect(setMarkers, [issues]);
  useEffect(setMe, [me]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !window.TMap) return;
    const c = map.getCenter();
    if (Math.abs(c.getLat() - center.lat) > 1e-6 || Math.abs(c.getLng() - center.lng) > 1e-6)
      map.setCenter(new window.TMap.LatLng(center.lat, center.lng));
  }, [center.lat, center.lng]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !window.TMap) return;
    if (typeof map.getZoom === 'function' && Math.abs(map.getZoom() - zoom) > 0.1) {
      map.setZoom(zoom);
    }
  }, [zoom]);

  return (
    <div className={`relative isolate z-0 overflow-hidden ${className || ''}`}>
      <div ref={el} className="absolute inset-0" aria-label="问题地图" role="application" />
      {onCenterChange && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-full" aria-hidden>
          <img src={pinSvg('#1677ff')} width={36} height={46} alt="" />
        </div>
      )}
      {error && (
        <div className="absolute inset-0 grid place-items-center bg-white/90 p-6 text-center text-[15px] text-gray-600">{error}</div>
      )}
    </div>
  );
}
