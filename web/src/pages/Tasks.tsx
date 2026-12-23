import { ChevronLeft, Footprints, Navigation, Wrench } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { appHomePath } from '../App';
import TaskCard from '../components/tasks/TaskCard';
import { api, type ActionableIssue, type ActionableResponse, type HandlerRole, type IssueStatus } from '../lib/api';
import { useApp } from '../lib/store';
import { useQuickPassability } from '../lib/useQuickPassability';

type TabFilter = '' | 'need_confirm' | IssueStatus;

const TABS: { id: TabFilter; label: string }[] = [
  { id: '', label: '全部任务' },
  { id: 'need_confirm', label: '急需回看' },
  { id: 'pending', label: '待反映' },
  { id: 'reported', label: '已反映' },
  { id: 'processing', label: '处理中' },
  { id: 'fixed', label: '已整改' },
];

export default function Tasks() {
  const nav = useNavigate();
  const { userGeo, refreshGeo, ensureSession, toast } = useApp();
  const submitPassability = useQuickPassability();
  const [filter, setFilter] = useState<TabFilter>('');
  const [onlyMyCity, setOnlyMyCity] = useState(false);
  const [data, setData] = useState<ActionableResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busyKey, setBusyKey] = useState('');
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [roleLabel, setRoleLabel] = useState<HandlerRole>('热心路人');
  const [claimNote, setClaimNote] = useState('');
  const loadCtrlRef = useRef<AbortController | null>(null);

  const load = useCallback((offset = 0) => {
    loadCtrlRef.current?.abort();
    const ctrl = new AbortController();
    loadCtrlRef.current = ctrl;
    const q = new URLSearchParams();
    if (userGeo) {
      q.set('lat', String(userGeo.lat));
      q.set('lng', String(userGeo.lng));
      if (onlyMyCity && userGeo.city) q.set('city', userGeo.city);
    }
    if (filter) q.set('status', filter);
    q.set('limit', '60');
    if (offset) q.set('offset', String(offset));
    setLoadError('');
    setLoading(true);
    api<ActionableResponse>(`/api/issues/actionable?${q}`, { signal: ctrl.signal })
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setData(prev => {
          if (!offset || !prev) return res;
          // 翻页期间任务状态可能变化，按点位 ID 去重，保留最新返回的详情。
          const seen = new Map(prev.items.map(i => [i.id, i]));
          for (const item of res.items) seen.set(item.id, item);
          return { ...res, items: [...seen.values()] };
        });
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setLoadError(e.message || '加载失败，请重试');
      })
      .finally(() => {
        if (loadCtrlRef.current === ctrl) setLoading(false);
      });
  }, [userGeo?.lat, userGeo?.lng, userGeo?.city, onlyMyCity, filter]);

  useEffect(() => {
    setData(null);
    setClaimingId(null);
    setClaimNote('');
    load();
    return () => loadCtrlRef.current?.abort();
  }, [load, revision]);

  async function quickPassability(item: ActionableIssue, status: 'passable' | 'blocked') {
    setBusyKey(`pass:${item.id}:${status}`);
    try {
      const r = await submitPassability(item.id, status);
      if (r) setRevision(v => v + 1);
    } finally {
      setBusyKey('');
    }
  }

  async function submitQuickClaim(item: ActionableIssue) {
    if (!(await ensureSession())) return;
    const isProgress = item.status === 'processing';
    if (isProgress && claimNote.trim().length < 4) {
      toast('请填写至少 4 字的最新处理进展说明（或点选下方快捷进展）');
      return;
    }
    setBusyKey(`claim:${item.id}`);
    try {
      const r = await api<{ message?: string }>(`/api/issues/${item.id}/handle`, {
        method: 'POST',
        json: {
          action: isProgress ? 'progress' : 'claim',
          roleLabel,
          note: claimNote.trim(),
        },
      });
      toast(r.message || (isProgress ? '已更新处理进展' : '已认领处理，状态已更新为「处理中」'));
      setClaimingId(null);
      setClaimNote('');
      setRevision(v => v + 1);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusyKey('');
    }
  }

  async function toggleCityOrLocate() {
    if (!userGeo) {
      const g = await refreshGeo(false);
      if (g?.city) setOnlyMyCity(true);
      return;
    }
    if (userGeo.city) setOnlyMyCity((v) => !v);
    else await refreshGeo(false);
  }

  const counts = data?.counts;

  return (
    <div className="min-h-full bg-surface pb-12">
      <header className="safe-top sticky top-0 z-20 border-b border-slate-200/70 bg-white/95 px-3 pb-2.5 backdrop-blur-md [--st-pad:0.625rem]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => ((window.history.state?.idx ?? 0) > 0 ? nav(-1) : nav(appHomePath()))}
            className="grid h-9 w-9 place-items-center rounded-full text-slate-700 active:bg-slate-100"
            aria-label="返回"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-1.5 text-[17px] font-bold tracking-tight text-slate-900">
              <Wrench className="h-4 w-4 text-brand" />
              问题处理台
            </h1>
            <p className="truncate text-[11px] text-slate-500">认领处理 · 顺手确认现在能不能走</p>
          </div>
          <button
            type="button"
            onClick={toggleCityOrLocate}
            aria-pressed={onlyMyCity}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11.5px] font-semibold transition ${
              onlyMyCity && userGeo?.city
                ? 'bg-brand text-white shadow-2xs'
                : 'bg-brand-soft text-brand active:bg-brand/15'
            }`}
          >
            <Navigation className="h-3.5 w-3.5" />
            {userGeo?.city ? (onlyMyCity ? `仅看${userGeo.city}` : '全国·近优先') : '定位排序'}
          </button>
        </div>

        {/* 4 态数据总览条（可点击直达筛选） */}
        {counts && (
          <div className="mt-2.5 grid grid-cols-4 gap-1.5 px-1">
            <KpiChip
              label="待反映"
              count={counts.pending}
              active={filter === 'pending'}
              tone="red"
              onClick={() => setFilter(filter === 'pending' ? '' : 'pending')}
            />
            <KpiChip
              label="已反映"
              count={counts.reported}
              active={filter === 'reported'}
              tone="amber"
              onClick={() => setFilter(filter === 'reported' ? '' : 'reported')}
            />
            <KpiChip
              label="处理中"
              count={counts.processing}
              active={filter === 'processing'}
              tone="blue"
              onClick={() => setFilter(filter === 'processing' ? '' : 'processing')}
            />
            <KpiChip
              label="已整改"
              count={counts.fixed}
              active={filter === 'fixed'}
              tone="emerald"
              onClick={() => setFilter(filter === 'fixed' ? '' : 'fixed')}
            />
          </div>
        )}

        {/* 筛选胶囊栏 */}
        <div className="no-scrollbar mt-2.5 flex gap-1.5 overflow-x-auto px-1 pb-0.5" role="tablist" aria-label="按处理状态筛选">
          {TABS.map((t) => (
            <button
              key={t.id || 'all'}
              type="button"
              role="tab"
              aria-selected={filter === t.id}
              onClick={() => setFilter(t.id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-medium transition ${
                filter === t.id
                  ? 'bg-brand text-white shadow-2xs'
                  : 'border border-slate-200 bg-white text-slate-600 active:bg-slate-50'
              }`}
            >
              {t.label}
              {t.id === 'need_confirm' && counts ? ` (${counts.needConfirm})` : ''}
            </button>
          ))}
        </div>
      </header>

      <div className="space-y-3 p-4">
        {/* 公益引导提示条 */}
        <div className="flex items-start gap-2.5 rounded-2xl border border-teal-200/80 bg-teal-50/70 p-3.5 text-[12.5px] leading-relaxed text-teal-950">
          <Footprints className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
          <p>
            路过单车占盲道或已反映的点位？点<b>「现在可以走了」</b>（免拍照 1 秒完成）立即同步给视障朋友；点击<b>「认领处理」</b>推进至处理中并留痕。
          </p>
        </div>

        {loading && !data && <p className="py-16 text-center text-[14px] text-slate-400">正在加载待处理清单…</p>}

        {data && data.items.length === 0 && (
          <div className="rounded-2xl border border-slate-200/70 bg-white p-10 text-center">
            <p className="text-[15px] font-semibold text-slate-800">
              {filter === 'need_confirm' ? '当前没有超期未回看的路障' : '当前筛选下暂无问题记录'}
            </p>
            <p className="mt-1 text-[13px] text-slate-500">切换其他状态标签，或查看全国所有任务</p>
            <div className="mt-4 flex justify-center gap-2">
              {filter && (
                <button
                  type="button"
                  onClick={() => setFilter('')}
                  className="rounded-full bg-brand px-4 py-2 text-[13px] font-semibold text-white"
                >
                  查看全部任务
                </button>
              )}
              {onlyMyCity && (
                <button
                  type="button"
                  onClick={() => setOnlyMyCity(false)}
                  className="rounded-full border border-slate-200 bg-white px-4 py-2 text-[13px] font-medium text-slate-700"
                >
                  切换查看全国
                </button>
              )}
            </div>
          </div>
        )}

        {data?.items.map((item) => (
          <TaskCard
            key={item.id}
            item={item}
            busyKey={busyKey}
            isClaimOpen={claimingId === item.id}
            roleLabel={roleLabel}
            claimNote={claimNote}
            onToggleClaim={() => {
              setClaimingId((prev) => (prev === item.id ? null : item.id));
              setClaimNote('');
            }}
            onRoleChange={setRoleLabel}
            onClaimNoteChange={setClaimNote}
            onQuickPassability={(st) => quickPassability(item, st)}
            onSubmitClaim={() => submitQuickClaim(item)}
          />
        ))}
        {loadError && <p role="alert" className="text-center text-sm text-rose-700">{loadError}</p>}
        {(data?.nextOffset != null || loadError) && (
          <button
            type="button"
            disabled={loading}
            onClick={() => load(data?.nextOffset ?? 0)}
            className="min-h-11 w-full rounded-xl border border-brand/20 bg-white text-sm font-semibold text-brand disabled:opacity-60"
          >
            {loading ? '加载中…' : loadError ? '重新加载' : '加载更多任务'}
          </button>
        )}
      </div>
    </div>
  );
}

function KpiChip({
  label,
  count,
  active,
  tone,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  tone: 'red' | 'amber' | 'blue' | 'emerald';
  onClick: () => void;
}) {
  const palette = {
    red: active ? 'border-red-500 bg-red-50 text-red-700' : 'border-slate-200/80 bg-slate-50/70 text-slate-700',
    amber: active ? 'border-amber-500 bg-amber-50 text-amber-800' : 'border-slate-200/80 bg-slate-50/70 text-slate-700',
    blue: active ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-200/80 bg-slate-50/70 text-slate-700',
    emerald: active ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-200/80 bg-slate-50/70 text-slate-700',
  }[tone];
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-xl border px-2 py-1.5 text-center transition ${palette}`}
    >
      <span className="block text-[15px] font-bold leading-tight">{count}</span>
      <span className="mt-0.5 block text-[10.5px] opacity-80">{label}</span>
    </button>
  );
}
