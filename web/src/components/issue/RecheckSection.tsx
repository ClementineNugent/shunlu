import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck, Sparkles, XCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { assetUrl, type IssueDetail } from '../../lib/api';
import { compressImage } from '../../lib/image';

type Props = {
  issue: IssueDetail;
  isGuest: boolean;
  busy: boolean;
  verifyingFixed: boolean;
  verifyError: string;
  onClearVerifyError: () => void;
  onUpgrade: () => void;
  onEnsureSession: () => Promise<boolean>;
  onSubmitRecheck: (type: 'fixed' | 'recheck', photo: Blob) => Promise<void>;
};

export default function RecheckSection({
  issue,
  isGuest,
  busy,
  verifyingFixed,
  verifyError,
  onClearVerifyError,
  onUpgrade,
  onEnsureSession,
  onSubmitRecheck,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [recheckType, setRecheckType] = useState<'fixed' | 'recheck'>('fixed');

  // 找到最新一张通过 AI 核验或确认已整改的复查照，用于前后对比卡片展示
  const verifiedUpdate = [...issue.updates]
    .reverse()
    .find((u) => u.photo && (u.aiVerdict === 'fixed' || u.type === 'fixed'));

  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-1.5 text-[15px] font-semibold text-slate-900">
          <RefreshCw className="h-4 w-4 shrink-0 text-brand" />
          <span className="truncate">路过复查 · AI 验真</span>
        </h2>
        {issue.aiVerifiedFixed && (
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            AI 核验已整改
          </span>
        )}
      </div>

      {/* 前后对比验真展示卡片 */}
      {issue.aiVerifiedFixed && verifiedUpdate?.photo && (
        <div className="mt-3 overflow-hidden rounded-xl border border-emerald-200/80 bg-emerald-50/55 p-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="mb-1 inline-block rounded bg-slate-900/80 px-1.5 py-0.5 text-[10.5px] font-medium text-white">整改前原图</span>
              <img
                src={assetUrl(issue.photo)}
                alt="整改前原问题照"
                className="h-28 w-full rounded-lg bg-slate-200 object-cover"
                loading="lazy"
              />
            </div>
            <div>
              <span className="mb-1 inline-block rounded bg-emerald-600 px-1.5 py-0.5 text-[10.5px] font-medium text-white">整改后复查照</span>
              <img
                src={assetUrl(verifiedUpdate.photo)}
                alt="整改后复查照"
                className="h-28 w-full rounded-lg bg-slate-200 object-cover"
                loading="lazy"
              />
            </div>
          </div>
          {issue.aiVerifyNote && (
            <p className="mt-2.5 flex items-start gap-1.5 text-[12.5px] leading-relaxed text-emerald-900">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>{issue.aiVerifyNote}</span>
            </p>
          )}
        </div>
      )}

      <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
        点「已经修好了」上传现场照后，AI 会将<b>原问题照与新复查照放在一起对比</b>，确认障碍已清理即打上「AI 核验已整改」标记（积分 +20），既防刷分又更有说服力。
      </p>

      {isGuest && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          <span>访客可提交现场复查凭证，但暂不触发自动结案。</span>
          <button type="button" onClick={onUpgrade} className="shrink-0 font-semibold text-brand underline">
            升级生效
          </button>
        </div>
      )}

      {verifyingFixed && (
        <div
          className="mt-3 flex items-center gap-2 rounded-xl border border-brand/20 bg-brand-soft/75 px-3 py-2.5 text-[13px] font-medium text-brand"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span>AI 正在对比原问题照与复查新照，核验障碍是否已真正清理…</span>
        </div>
      )}

      {verifyError && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[12.5px] leading-relaxed text-red-800" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-red-900">AI 前后对比未通过</p>
            <p className="mt-0.5">{verifyError}</p>
          </div>
          <button type="button" onClick={onClearVerifyError} className="shrink-0 text-[11px] font-medium text-red-600 underline">
            知道了
          </button>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) {
            onClearVerifyError();
            await onSubmitRecheck(recheckType, await compressImage(f));
          }
        }}
      />

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <button
          disabled={busy || issue.status === 'fixed'}
          onClick={async () => {
            if (!(await onEnsureSession())) return;
            setRecheckType('fixed');
            fileRef.current?.click();
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-[14px] font-semibold text-white active:bg-emerald-600 disabled:opacity-50"
        >
          {verifyingFixed ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {verifyingFixed ? 'AI 对比中…' : '已经修好了'}
        </button>
        <button
          disabled={busy}
          onClick={async () => {
            if (!(await onEnsureSession())) return;
            setRecheckType('recheck');
            fileRef.current?.click();
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-[14px] font-medium text-slate-700 active:bg-slate-50 disabled:opacity-50"
        >
          <XCircle className="h-4 w-4 text-slate-400" />
          还是老样子
        </button>
      </div>
    </section>
  );
}
