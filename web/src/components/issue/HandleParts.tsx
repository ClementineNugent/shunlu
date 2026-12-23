import { Camera, RotateCcw, Sparkles, UserCheck } from 'lucide-react';
import { assetUrl, timeAgo, type IssueDetail } from '../../lib/api';

const STEPS: { key: IssueDetail['status']; label: string }[] = [
  { key: 'pending', label: '待反映' },
  { key: 'reported', label: '已反映' },
  { key: 'processing', label: '处理中' },
  { key: 'fixed', label: '已整改' },
];

/** 四阶段可视处理进度条（含无障碍读屏语义） */
export function HandleProgressStepper({ status }: { status: IssueDetail['status'] }) {
  const stepIndex = STEPS.findIndex((s) => s.key === status);
  return (
    <ol className="mt-3 grid grid-cols-4 gap-1.5" aria-label="问题处理阶段">
      {STEPS.map((st, idx) => {
        const active = idx <= stepIndex;
        const current = idx === stepIndex;
        return (
          <li key={st.key} aria-current={current ? 'step' : undefined} className="text-center">
            <div
              aria-hidden
              className={`h-1.5 rounded-full transition-colors ${
                active
                  ? st.key === 'fixed'
                    ? 'bg-emerald-500'
                    : st.key === 'processing'
                      ? 'bg-blue-600'
                      : st.key === 'reported'
                        ? 'bg-amber-500'
                        : 'bg-red-500'
                  : 'bg-slate-100'
              }`}
            />
            <span
              className={`mt-1 block text-[11px] ${
                current ? 'font-semibold text-slate-900' : active ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              {st.label}
              <span className="sr-only">（{current ? '当前阶段' : active ? '已完成' : '未开始'}）</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** 当前处理人 / 处置说明摘要卡 */
export function HandlerSummaryCard({ issue }: { issue: IssueDetail }) {
  if (!issue.handlerName) return null;
  return (
    <div className="mt-3 rounded-xl border border-blue-200/80 bg-blue-50/60 p-3 text-[12.5px] text-slate-700">
      <div className="flex flex-wrap items-center gap-1.5">
        <UserCheck className="h-3.5 w-3.5 shrink-0 text-blue-600" />
        <span className="font-semibold text-slate-900">{issue.handlerName}</span>
        {issue.handlerRole && (
          <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-medium text-blue-700 ring-1 ring-blue-200/80">
            {issue.handlerRole}
          </span>
        )}
        {issue.handledAt && <span className="ml-auto text-[11px] text-slate-400">{timeAgo(issue.handledAt)}更新</span>}
      </div>
      {issue.handlerNote && <p className="mt-1.5 leading-relaxed text-slate-700">{issue.handlerNote}</p>}
    </div>
  );
}

/** 整改前后对比验真展示卡片 */
export function BeforeAfterCompareCard({
  beforePhoto,
  afterPhoto,
  aiVerifyNote,
}: {
  beforePhoto: string;
  afterPhoto: string;
  aiVerifyNote?: string;
}) {
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-emerald-200/80 bg-emerald-50/55 p-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <span className="mb-1 inline-block rounded bg-slate-900/80 px-1.5 py-0.5 text-[10.5px] font-medium text-white">
            处理前原图
          </span>
          <img
            src={assetUrl(beforePhoto)}
            alt="处理前原问题照"
            className="h-28 w-full rounded-lg bg-slate-200 object-cover"
            loading="lazy"
          />
        </div>
        <div>
          <span className="mb-1 inline-block rounded bg-emerald-600 px-1.5 py-0.5 text-[10.5px] font-medium text-white">
            处理后现场照
          </span>
          <img
            src={assetUrl(afterPhoto)}
            alt="处理后现场照"
            className="h-28 w-full rounded-lg bg-slate-200 object-cover"
            loading="lazy"
          />
        </div>
      </div>
      {aiVerifyNote && (
        <p className="mt-2.5 flex items-start gap-1.5 text-[12.5px] leading-relaxed text-emerald-900">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
          <span>{aiVerifyNote}</span>
        </p>
      )}
    </div>
  );
}

/** 已整改状态下的问题复发重开面板 */
export function ReopenPanel({
  open,
  isGuest,
  needPhotoToReopen,
  busy,
  note,
  onNoteChange,
  onToggleOpen,
  onCancel,
  onUpgrade,
  onSubmitText,
  onPickPhoto,
}: {
  open: boolean;
  isGuest: boolean;
  needPhotoToReopen: boolean;
  busy: boolean;
  note: string;
  onNoteChange: (val: string) => void;
  onToggleOpen: () => void;
  onCancel: () => void;
  onUpgrade: () => void;
  onSubmitText: () => void;
  onPickPhoto: () => void;
}) {
  return (
    <div className="mt-3">
      {!open ? (
        <button
          type="button"
          disabled={busy}
          aria-expanded={false}
          onClick={onToggleOpen}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2 text-[12.5px] font-medium text-slate-600 active:bg-slate-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          障碍复发了？重新开启处理
        </button>
      ) : (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/55 p-3">
          {isGuest ? (
            <div className="flex items-center justify-between gap-2 text-[12.5px] text-amber-900">
              <span>访客可先点上方「目前仍挡道」提醒视障朋友；正式账号可重新开启处理。</span>
              <button
                type="button"
                onClick={onUpgrade}
                className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-[12px] font-semibold text-white"
              >
                去转正
              </button>
            </div>
          ) : (
            <>
              <p className="text-[12px] text-amber-900">
                {needPhotoToReopen
                  ? '该点此前已通过 AI 核验或管理员办结，请填写复发说明并上传最新现场照片后重新开启。'
                  : '共享单车等动态占压若反复出现，请简述复发情况（至少 4 字）或附现场照后重新开启。'}
              </p>
              <input
                value={note}
                onChange={(e) => onNoteChange(e.target.value)}
                maxLength={200}
                placeholder="说明复发情况，如：今天早高峰盲道又停满单车"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] outline-none focus:border-brand"
              />
              <div className="flex gap-2">
                {needPhotoToReopen ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onPickPhoto}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-600 py-2 text-[13px] font-semibold text-white active:bg-amber-700 disabled:opacity-50"
                  >
                    <Camera className="h-4 w-4" />
                    拍照凭证并重开处理
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onSubmitText}
                      className="flex-1 rounded-lg bg-amber-600 py-2 text-[13px] font-semibold text-white active:bg-amber-700 disabled:opacity-50"
                    >
                      确认重开待处理
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onPickPhoto}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-[12.5px] font-semibold text-amber-800"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      配图重开
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onCancel}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-600"
                >
                  取消
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
