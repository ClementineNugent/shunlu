import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Issue } from './api';

type Page = { items: Issue[]; total: number; nextOffset: number | null };
type Point = { lat: number; lng: number };

/** 列表与地图共享筛选条件。地图只取中心附近的点，列表可继续翻页。 */
export function useIssueFeed(keyword: string, category: string, map: boolean, origin: Point | null) {
  const [issues, setIssues] = useState<Issue[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const lastMapFilter = useRef<string | null>(null);

  const params = new URLSearchParams({ paged: '1', limit: map ? '300' : '60' });
  if (keyword) params.set('q', keyword);
  if (category) params.set('category', category);
  if (origin) {
    params.set('sort', 'nearest');
    params.set('lat', String(origin.lat));
    params.set('lng', String(origin.lng));
  }
  const query = params.toString();

  const load = useCallback((offset: number) => {
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;
    setLoading(true);
    setError('');
    api<Page>(`/api/issues?${query}&offset=${offset}`, { signal: ctrl.signal })
      .then(page => {
        if (ctrl.signal.aborted) return;
        setIssues(prev => {
          if (!offset) return page.items;
          const rows = new Map(prev.map(item => [item.id, item]));
          for (const item of page.items) rows.set(item.id, item);
          return [...rows.values()];
        });
        setTotal(page.total);
        setNextOffset(page.nextOffset);
      })
      .catch(e => { if (!ctrl.signal.aborted) setError(e.message || '加载路障失败'); })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
  }, [query]);

  useEffect(() => {
    setLoading(true);
    setError('');
    // 只移动地图时保留原有标记，避免网络请求期间预览卡和聚合点反复消失。
    const filter = map ? JSON.stringify([keyword, category]) : null;
    if (!map || filter !== lastMapFilter.current) {
      setIssues([]);
      setTotal(0);
    }
    lastMapFilter.current = filter;
    setNextOffset(null);
    const timer = window.setTimeout(() => load(0), keyword ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.current?.abort();
    };
  }, [keyword, category, map, load]);

  return { issues, setIssues, total, loading, error, hasMore: nextOffset !== null, loadMore: () => load(nextOffset ?? 0) };
}
