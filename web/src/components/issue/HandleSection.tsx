import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { formatElapsedZh, HANDLER_ROLES, type HandlerRole, type IssueDetail } from '../../lib/api';
import { compressImage } from '../../lib/image';
import { BeforeAfterCompareCard, HandleProgressStepper, HandlerSummaryCard, ReopenPanel } from './HandleParts';

const CLAIM_PRESETS = [
  '已顺手将占道单车移至停车区',
  '已联系物业/校园后勤安排维修',
  '已通过 12345 持续跟进处理中',
  '正在现场协助清理与设置临时警示',
];

const RESOLVE_PRESETS = [
  '已将占道车辆全部清理，盲道恢复畅通',
  '物业/市政已完成坡道与盲道修复',
  '现场障碍已彻底清除，可安全通行',
];

type Mode = 'none' | 'claim' | 'resolve' | 'reopen';

type Props = {
  issue: IssueDetail;
  isGuest: boolean;
  busy: boolean;
  verifyingFixed: boolean;
  verifyError: string;
  initialMode?: Mode;
  onClearVerifyError: () => void;
  onUpgrade: () => void;
  onEnsureSession: () => Promise<boolean>;
  onClaimOrProgress: (action: 'claim' | 'progress', roleLabel: HandlerRole, note: string, photo?: Blob) => Promise<boolean>;
  onResolveWithPhoto: (roleLabel: HandlerRole, note: string, photo: Blob) => Promise<boolean>;
  onSubmitRecheckStillBlocked: (photo: Blob) => Promise<boolean>;
  onReopen: (note: string, photo?: Blob) => Promise<boolean>;
};

export default function HandleSection({
  issue,
  isGuest,
  busy,
  verifyingFixed,
  verifyError,
  initialMode = 'none',
  onClearVerifyError,
  onUpgrade,
  onEnsureSession,
  onClaimOrProgress,
  onResolveWithPhoto,
  onSubmitRecheckStillBlocked,
  onReopen,
}: Props) {
  const [mode, setMode] = useState<Mode>(issue.status === 'fixed' ? 'none' : initialMode);
  const [roleLabel, setRoleLabel] = useState<HandlerRole>('热心路人');
  const [note, setNote] = useState('');
  const [reopenNote, setReopenNote] = useState('');
  const resolveFileRef = useRef<HTMLInputElement>(null);
  const progressFileRef = useRef<HTMLInputElement>(null);
  const recheckFileRef = useRef<HTMLInputElement>(null);
  const reopenFileRef = useRef<HTMLInputElement>(null);

  // 仅检索最近一次「重新开启」之后的复查凭证照，避免重开后再结案时误展示上一轮的旧对比图
  let lastReopenIdx = -1;
  for (let idx = issue.updates.length - 1; idx >= 0; idx--) {
    if (issue.updates[idx].type === 'reopened') {
      lastReopenIdx = idx;
      break;
    }
  }
  const currentCycleUpdates = lastReopenIdx >= 0 ? issue.updates.slice(lastReopenIdx + 1) : issue.updates;
  const verifiedUpdate = [...currentCycleUpdates]
    .reverse()
    .find((u) => u.photo && (u.type === 'fixed' || (u.aiVerdict === 'fixed' && (u.aiConfidence ?? 0) >= 75)));

  const resolveElapsed =
    issue.status === 'fixed' && issue.resolvedAt && issue.resolvedAt > issue.createdAt
      ? formatElapsedZh(issue.resolvedAt - issue.createdAt)
      : '';

  const isAlreadyProcessing = issue.status === 'processing';
  const needPhotoToReopen = (!!issue.aiVerifiedFixed || !!issue.isAdminResolved) && !issue.canManage;

  async function submitClaim(photo?: Blob) {
    const action = isAlreadyProcessing ? 'progress' : 'claim';
    const ok = await onClaimOrProgress(action, roleLabel, note.trim(), photo);
    if (ok) {
      setNote('');
      setMode('none');
    }
  }

  async function submitReopen(photo?: Blob) {
    const ok = await onReopen(reopenNote.trim(), photo);
    if (ok) {
      setReopenNote('');
      setMode('none');
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs" aria-label="问题处理与整改验真">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-1.5 text-[15px] font-semibold text-slate-900">
          <Wrench className="h-4 w-4 shrink-0 text-brand" />
          <span className="truncate">问题处理与 AI 验真</span>
        </h2>
        {issue.aiVerifiedFixed && issue.status === 'fixed' ? (
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            AI 核验已整改
          </span>
        ) : resolveElapsed ? (
          <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
            耗时 {resolveElapsed} 解决
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand">
            处理 +10~20 分
          </span>
        )}
      </div>

      {/* 四阶段可视处理进度条 + 处理人摘要 + 整改前后对比验真卡 */}
      <HandleProgressStepper status={issue.status} />
      <HandlerSummaryCard issue={issue} />
      {issue.status === 'fixed' && verifiedUpdate?.photo && (
        <BeforeAfterCompareCard
          beforePhoto={issue.photo}
          afterPhoto={verifiedUpdate.photo}
          aiVerifyNote={issue.aiVerifyNote}
        />
      )}

      {isGuest && issue.status !== 'fixed' && (
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          <span>访客可体验认领处理与提交现场照，但结案需升级正式账号。</span>
          <button type="button" onClick={onUpgrade} className="shrink-0 font-semibold text-brand underline">
            去转正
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
          <span>AI 正在对比原问题照与处理后新照，核验障碍是否已真正清理…</span>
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

      {/* 隐藏文件选择控件 */}
      <input
        ref={resolveFileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) {
            onClearVerifyError();
            const ok = await onResolveWithPhoto(roleLabel, note.trim(), await compressImage(f));
            if (ok) {
              setNote('');
              setMode('none');
            }
          }
        }}
      />
      <input
        ref={progressFileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) await submitClaim(await compressImage(f));
        }}
      />
      <input
        ref={recheckFileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) await onSubmitRecheckStillBlocked(await compressImage(f));
        }}
      />
      <input
        ref={reopenFileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) await submitReopen(await compressImage(f));
        }}
      />

      {/* 未结案状态下的显性处理行动按钮 */}
      {issue.status !== 'fixed' ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              aria-expanded={mode === 'claim'}
              onClick={async () => {
                if (!(await onEnsureSession())) return;
                setMode((m) => (m === 'claim' ? 'none' : 'claim'));
              }}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold transition active:scale-[0.98] disabled:opacity-50 ${
                mode === 'claim'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'bg-blue-600 text-white shadow-xs active:bg-blue-700'
              }`}
            >
              <ClipboardCheck className="h-4 w-4 shrink-0" />
              {isAlreadyProcessing ? (issue.isHandler ? '更新处理进展' : '补充处理进展') : '我来认领处理'}
            </button>
            <button
              type="button"
              disabled={busy}
              aria-expanded={mode === 'resolve'}
              onClick={async () => {
                if (!(await onEnsureSession())) return;
                setMode((m) => (m === 'resolve' ? 'none' : 'resolve'));
              }}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold transition active:scale-[0.98] disabled:opacity-50 ${
                mode === 'resolve'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-emerald-500 text-white shadow-xs active:bg-emerald-600'
              }`}
            >
              {verifyingFixed ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
              {verifyingFixed ? 'AI 验真中…' : '已处理完·验真'}
            </button>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!(await onEnsureSession())) return;
              recheckFileRef.current?.click();
            }}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2 text-[13px] font-medium text-slate-600 active:bg-slate-50 disabled:opacity-50"
          >
            <XCircle className="h-4 w-4 text-slate-400" />
            路过拍照复查：还是老样子（+20 分）
          </button>

          {/* 展开态：认领处理 / 填写处理措施 */}
          {mode === 'claim' && (
            <div className="mt-3 space-y-2.5 rounded-xl border border-blue-200/80 bg-blue-50/45 p-3">
              <div>
                <p className="mb-1.5 text-[12px] font-semibold text-slate-700">选择你的处理身份</p>
                <div className="flex flex-wrap gap-1.5">
                  {HANDLER_ROLES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={roleLabel === r}
                      onClick={() => setRoleLabel(r)}
                      className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
                        roleLabel === r ? 'bg-blue-600 text-white shadow-2xs' : 'bg-white text-slate-600 ring-1 ring-slate-200'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1 text-[12px] font-semibold text-slate-700">处理措施 / 进度说明</p>
                <textarea
                  rows={2}
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={
                    isAlreadyProcessing
                      ? '填写最新处理进展说明（至少 4 字，或直接配图）'
                      : '写明你准备如何处理，或已对接了哪方（如物业/校园后勤/城管）'
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800 outline-none focus:border-blue-500"
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {CLAIM_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNote(preset)}
                      className="rounded-full bg-white px-2 py-0.5 text-[11px] text-slate-600 ring-1 ring-slate-200 active:bg-blue-50 active:text-blue-700"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submitClaim()}
                  className="flex-1 rounded-xl bg-blue-600 py-2.5 text-[13.5px] font-semibold text-white active:bg-blue-700 disabled:opacity-50"
                >
                  {isAlreadyProcessing ? '提交处理进展' : '确认认领 · 标为处理中'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => progressFileRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-white px-3 py-2.5 text-[12.5px] font-semibold text-blue-700 active:bg-blue-50 disabled:opacity-50"
                  title="附带处理现场照片"
                >
                  <Camera className="h-4 w-4" />
                  配图提交
                </button>
              </div>
            </div>
          )}

          {/* 展开态：提交处理完成（拍照 + AI 前后对比验真） */}
          {mode === 'resolve' && (
            <div className="mt-3 space-y-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/45 p-3">
              <p className="text-[12.5px] leading-relaxed text-emerald-900">
                上传处理后的现场照片，AI 会自动与<b>原问题照前后对比验真</b>并为人脸车牌打码；核验通过即标为「已整改」并同步更新为「现在可以走了」（积分 +20）。
              </p>
              <div className="flex flex-wrap gap-1.5">
                {HANDLER_ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={roleLabel === r}
                    onClick={() => setRoleLabel(r)}
                    className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
                      roleLabel === r ? 'bg-emerald-600 text-white shadow-2xs' : 'bg-white text-slate-600 ring-1 ring-slate-200'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={200}
                placeholder="简述处理结果（可选），如：已将单车移至划定停车框"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800 outline-none focus:border-emerald-500"
              />
              <div className="flex flex-wrap gap-1.5">
                {RESOLVE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setNote(preset)}
                    className="rounded-full bg-white px-2 py-0.5 text-[11px] text-slate-600 ring-1 ring-slate-200 active:bg-emerald-50 active:text-emerald-700"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => resolveFileRef.current?.click()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-[14px] font-semibold text-white active:bg-emerald-700 disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                上传处理后现场照并 AI 验真办结
              </button>
            </div>
          )}
        </>
      ) : (
        /* 已整改状态下：允许问题复发时重新开启处理 */
        <ReopenPanel
          open={mode === 'reopen'}
          isGuest={isGuest}
          needPhotoToReopen={needPhotoToReopen}
          busy={busy}
          note={reopenNote}
          onNoteChange={setReopenNote}
          onToggleOpen={async () => {
            if (!(await onEnsureSession())) return;
            setMode('reopen');
          }}
          onCancel={() => setMode('none')}
          onUpgrade={onUpgrade}
          onSubmitText={() => submitReopen()}
          onPickPhoto={() => reopenFileRef.current?.click()}
        />
      )}
    </section>
  );
}
