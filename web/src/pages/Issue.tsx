import { Check, ChevronLeft, ChevronRight, MapPin, Pencil, Share2, ThumbsUp, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { appHomePath } from '../App';
import CategoryIcon from '../components/CategoryIcon';
import { AiVerifiedBadge, StatusBadge } from '../components/IssueCard';
import IssueEditModal, { type EditFormState } from '../components/issue/IssueEditModal';
import IssueTimeline from '../components/issue/IssueTimeline';
import RecheckSection from '../components/issue/RecheckSection';
import ReportTextCard from '../components/ReportTextCard';
import SpeakButton from '../components/SpeakButton';
import { api, assetUrl, SEVERITY_TEXT, STATUS_TEXT, timeAgo, type IssueDetail } from '../lib/api';
import { useApp } from '../lib/store';

export default function IssuePage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { config, loggedIn, isGuest, ensureSession, openAuth, toast } = useApp();
  const [issue, setIssue] = useState<IssueDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [verifyingFixed, setVerifyingFixed] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<EditFormState>({ title: '', description: '', category: '', severity: 2 });

  const load = useCallback(() => {
    api<IssueDetail>(`/api/issues/${id}`)
      .then(setIssue)
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    load();
  }, [load, loggedIn, isGuest]);

  async function confirm() {
    if (!(await ensureSession())) return;
    try {
      await api(`/api/issues/${id}/confirm`, { method: 'POST' });
      toast('感谢确认，这会让问题更受重视');
      load();
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function addUpdate(type: 'reported' | 'fixed' | 'recheck', photo?: Blob) {
    if (!(await ensureSession())) return;
    setBusy(true);
    if (type === 'fixed') {
      setVerifyingFixed(true);
      setVerifyError('');
    }
    try {
      const fd = new FormData();
      fd.append('type', type);
      if (photo) fd.append('photo', photo, 'photo.jpg');
      const r = await api<{ message?: string }>(`/api/issues/${id}/updates`, { method: 'POST', body: fd });
      toast(r.message || (type === 'reported' ? '已记录，积分 +5' : '感谢复查，积分 +20'));
      load();
    } catch (e) {
      const msg = (e as Error).message;
      if (type === 'fixed') setVerifyError(msg);
      toast(msg);
    } finally {
      setBusy(false);
      setVerifyingFixed(false);
    }
  }

  function openEdit() {
    if (!issue) return;
    setEditForm({
      title: issue.title,
      description: issue.description,
      category: issue.category,
      severity: issue.severity,
    });
    setEditing(true);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editForm.title.trim()) return toast('标题不能为空');
    setBusy(true);
    try {
      await api(`/api/issues/${id}`, { method: 'PATCH', json: editForm });
      toast('已更新标记与反映文本');
      setEditing(false);
      load();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function removeIssue() {
    if (!window.confirm('确定要撤回/删除这条标记吗？删除后将不再在地图上展示。')) return;
    try {
      await api(`/api/issues/${id}`, { method: 'DELETE' });
      toast('已删除该标记');
      nav(appHomePath(), { replace: true });
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function share() {
    const url = location.href;
    const text = `我在「顺路」发现一处无障碍问题：${issue?.title}（${issue?.address}）。一起关注，让每条路都顺。`;
    if (navigator.share) navigator.share({ title: '顺路', text, url }).catch(() => {});
    else {
      await navigator.clipboard.writeText(`${text} ${url}`).catch(() => {});
      toast('链接已复制，快分享给朋友');
    }
  }

  if (error) {
    return (
      <div className="safe-top p-10 text-center text-slate-500">
        <p>{error}</p>
        <button onClick={() => nav(appHomePath())} className="mt-4 font-medium text-brand">
          返回地图
        </button>
      </div>
    );
  }
  if (!issue) return <div className="safe-top p-10 text-center text-slate-400">加载中…</div>;

  const navUrl = `https://apis.map.qq.com/uri/v1/marker?marker=coord:${issue.lat},${issue.lng};title:${encodeURIComponent(issue.title)};addr:${encodeURIComponent(issue.address)}&referer=shunlu`;

  return (
    <div className="safe-bottom min-h-full bg-surface [--sb-pad:2.5rem]">
      <header className="safe-top sticky top-0 z-20 flex items-center gap-1 border-b border-slate-200/70 bg-white/95 px-2 pb-2 backdrop-blur-md [--st-pad:0.5rem]">
        <button onClick={() => ((window.history.state?.idx ?? 0) > 0 ? nav(-1) : nav(appHomePath()))} className="grid h-10 w-10 place-items-center rounded-full text-slate-700 active:bg-slate-100" aria-label="返回">
          <ChevronLeft className="h-6 w-6" />
        </button>
        <h1 className="text-[17px] font-semibold text-slate-900">问题详情</h1>
        <div className="ml-auto flex items-center gap-1 pr-1">
          {issue.canManage && (
            <>
              <button onClick={openEdit} className="grid h-9 w-9 place-items-center rounded-full text-slate-600 active:bg-slate-100" aria-label="编辑标记" title="编辑标记">
                <Pencil className="h-4 w-4" />
              </button>
              <button onClick={removeIssue} className="grid h-9 w-9 place-items-center rounded-full text-red-500 active:bg-red-50" aria-label="删除我的标记" title="删除标记">
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          )}
          <button onClick={share} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[14px] font-medium text-brand active:bg-brand-soft" aria-label="分享">
            <Share2 className="h-4 w-4" />
            分享
          </button>
        </div>
      </header>

      <img src={assetUrl(issue.photo)} alt={`现场照片：${issue.description}`} className="max-h-[48vh] w-full bg-slate-950 object-contain" />

      <div className="space-y-3.5 p-4">
        <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={issue.status} />
            {issue.aiVerifiedFixed && <AiVerifiedBadge />}
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">{SEVERITY_TEXT[issue.severity]}</span>
          </div>
          <h2 className="mt-2.5 flex items-start gap-2 text-[19px] font-bold leading-snug text-slate-900">
            <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
              <CategoryIcon category={issue.category} className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1 break-words">{issue.title}</span>
          </h2>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1 text-[12px] text-slate-400">
              <span className="truncate">{issue.nickname}</span>
              {issue.isGuestAuthor && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">访客</span>}
              <span className="shrink-0">· {timeAgo(issue.createdAt)}</span>
            </span>
            <SpeakButton
              className="shrink-0"
              text={`无障碍路障提示：${issue.title}。状态：${issue.aiVerifiedFixed ? 'AI 核验已整改' : STATUS_TEXT[issue.status]}，程度：${SEVERITY_TEXT[issue.severity]}。位置在${issue.address || '当前点位'}。现场说明：${issue.description}`}
            />
          </div>
          <p className="mt-2 text-[14px] leading-relaxed text-slate-600">{issue.description}</p>
          <a href={navUrl} target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-2 text-[13px] text-slate-700">
            <MapPin className="h-4 w-4 shrink-0 text-brand" />
            <span className="flex-1 truncate">{issue.address || `${issue.lat.toFixed(5)}, ${issue.lng.toFixed(5)}`}</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
          </a>
          <button
            onClick={confirm}
            disabled={issue.confirmed || issue.mine}
            className="mt-3.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-brand bg-brand-soft/40 py-2.5 text-[15px] font-semibold text-brand transition active:bg-brand-soft disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
          >
            {issue.confirmed ? <Check className="h-4 w-4" /> : <ThumbsUp className="h-4 w-4" />}
            {issue.mine ? `我发布的标记 · ${issue.confirmCount} 人也遇到` : issue.confirmed ? `已确认 · ${issue.confirmCount} 人也遇到` : `我也遇到（${issue.confirmCount}）`}
          </button>
        </section>

        <ReportTextCard text={issue.reportText} channel={issue.channel} reported={issue.reportedByMe} onReported={() => addUpdate('reported')} />

        <RecheckSection
          issue={issue}
          isGuest={isGuest}
          busy={busy}
          verifyingFixed={verifyingFixed}
          verifyError={verifyError}
          onClearVerifyError={() => setVerifyError('')}
          onUpgrade={() => openAuth('upgrade')}
          onEnsureSession={ensureSession}
          onSubmitRecheck={(type, photo) => addUpdate(type, photo)}
        />

        <IssueTimeline issue={issue} />
      </div>

      {editing && (
        <IssueEditModal
          form={editForm}
          categories={config?.categories || [issue.category]}
          busy={busy}
          onChange={setEditForm}
          onSubmit={saveEdit}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}
