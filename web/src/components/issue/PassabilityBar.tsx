import { AlertCircle, CheckCircle2, Clock, Footprints, Loader2, MapPin, MessageSquarePlus } from 'lucide-react';
import { useState } from 'react';
import { isPassFresh, isTrustedPassableForSafety, timeAgo, type IssueDetail } from '../../lib/api';

const QUICK_NOTES = {
  passable: ['单车已移开，盲道畅通', '障碍物已清理，可以正常走', '坡道已恢复通行'],
  blocked: ['盲道仍被单车占压', '障碍还在，建议绕行', '现场暂时无法通行'],
} as const;

type Props = {
  issue: IssueDetail;
  busy: boolean;
  onSubmitPassability: (status: 'passable' | 'blocked', note?: string) => Promise<boolean>;
};

export default function PassabilityBar({ issue, busy, onSubmitPassability }: Props) {
  const [showNote, setShowNote] = useState(false);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState<'passable' | 'blocked' | null>(null);

  const fresh = !!issue.passStatus && isPassFresh(issue.passAt);
  const isPassable = issue.passStatus === 'passable';
  const passableDisabledOnFixed = issue.status === 'fixed' && issue.passStatus !== 'blocked';
  const untrustedRemotePassable = fresh && isPassable && !isTrustedPassableForSafety(issue);

  async function submit(status: 'passable' | 'blocked') {
    setSubmitting(status);
    try {
      const ok = await onSubmitPassability(status, note.trim() || undefined);
      if (ok) {
        setNote('');
        setShowNote(false);
      }
    } finally {
      setSubmitting(null);
    }
  }

  const reportedAge = issue.reportedAt ? timeAgo(issue.reportedAt) : '';

  return (
    <section
      className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs"
      aria-label="当前实时通行参考与路人顺手确认"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-slate-900">
          <Footprints className="h-4 w-4 text-teal-600" />
          现在能走吗？顺手帮确认
        </h2>
        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700">免拍照 · 1 秒 +3 分</span>
      </div>

      {/* 最新实时通行参考卡（直接服务准备出门的视障与轮椅朋友） */}
      {fresh && issue.passAt ? (
        <div
          className={`mt-3 rounded-xl border p-3 ${
            isPassable
              ? untrustedRemotePassable
                ? 'border-amber-200/80 bg-amber-50/75 text-amber-950'
                : 'border-teal-200/80 bg-teal-50/75 text-teal-950'
              : 'border-rose-200/80 bg-rose-50/75 text-rose-950'
          }`}
        >
          <div className="flex items-start gap-2">
            {isPassable && !untrustedRemotePassable ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
            ) : (
              <AlertCircle className={`mt-0.5 h-4 w-4 shrink-0 ${untrustedRemotePassable ? 'text-amber-600' : 'text-rose-600'}`} />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold leading-snug">
                {isPassable
                  ? untrustedRemotePassable
                    ? '远程访客反馈可通行（高危/破损点未现场定位核验，仍请谨慎绕行）'
                    : '最新确认：现在可以走了'
                  : '最新确认：目前仍挡道，请提前绕行'}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] opacity-80">
                <span className="inline-flex items-center gap-0.5">
                  <Clock className="h-3 w-3" />
                  {timeAgo(issue.passAt)}
                </span>
                <span>· {issue.passBy || '热心路人'}</span>
                {issue.passNearby && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-white/75 px-1.5 py-0.5 text-[11px] font-medium">
                    <MapPin className="h-2.5 w-2.5" />
                    附近现场{issue.passDistance ? `约 ${issue.passDistance}m` : ''}确认
                  </span>
                )}
              </p>
              {issue.passNote && <p className="mt-1 text-[12.5px] opacity-90">「{issue.passNote}」</p>}
              {issue.status === 'fixed' && !isPassable && (
                <p className="mt-1 text-[11.5px] font-medium text-rose-700">
                  该点此前已标整改，如障碍反复出现，可在下方点击「问题复发·重开」。
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-2.5 rounded-xl bg-slate-50 px-3 py-2.5 text-[12.5px] leading-relaxed text-slate-600">
          {passableDisabledOnFixed
            ? '该点位已标记整改恢复通行；如路过发现障碍复发，可 1 秒标记「目前仍挡道」提醒视障朋友绕行。'
            : reportedAge
              ? `该问题已于 ${reportedAge} 反映，近期暂无人回看。路过这里吗？顺手确认一句「现在可以走了」，能帮准备出门的视障朋友少走弯路。`
              : '近期暂无人回看通行状况。路过这里时，无需拍照，顺手点一下就能实时同步给准备出门的视障与轮椅朋友。'}
        </p>
      )}

      {/* 可选一句补充（按畅通/挡道分组着色，避免误选矛盾说明） */}
      {showNote && (
        <div className="mt-2.5 space-y-2 rounded-xl bg-slate-50 p-2.5">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={100}
            placeholder="可选：补充一句现场情况，如「单车已挪到框内」"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800 outline-none focus:border-brand"
          />
          <div className="space-y-1.5">
            {!passableDisabledOnFixed && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] font-semibold text-teal-700">畅通：</span>
                {QUICK_NOTES.passable.slice(0, 2).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setNote(preset)}
                    className="rounded-full bg-teal-50/90 px-2.5 py-1 text-[11px] font-medium text-teal-800 ring-1 ring-teal-200/80 active:bg-teal-100"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-semibold text-rose-700">挡道：</span>
              {QUICK_NOTES.blocked.slice(0, 2).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNote(preset)}
                  className="rounded-full bg-rose-50/90 px-2.5 py-1 text-[11px] font-medium text-rose-800 ring-1 ring-rose-200/80 active:bg-rose-100"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 高对比度 1 秒操作按钮（已整改且畅通点位仅展示复发挡道提醒按钮，避免误点触发 400） */}
      {passableDisabledOnFixed ? (
        <div className="mt-3">
          <button
            type="button"
            disabled={busy || submitting !== null}
            onClick={() => submit('blocked')}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/75 px-3 py-2.5 text-[14px] font-semibold text-rose-700 transition active:scale-[0.98] active:bg-rose-100 disabled:opacity-50"
            aria-label="路过发现障碍复发：标记目前仍挡道，提醒视障朋友绕行"
          >
            {submitting === 'blocked' ? <Loader2 className="h-4 w-4 animate-spin" /> : <AlertCircle className="h-4 w-4" />}
            发现复发？目前仍挡道
          </button>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={busy || submitting !== null}
            onClick={() => submit('passable')}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2.5 text-[14px] font-semibold text-white shadow-xs transition active:scale-[0.98] active:bg-teal-700 disabled:opacity-50"
            aria-label="顺手确认：现在可以走了，无需拍照"
          >
            {submitting === 'passable' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            现在可以走了
          </button>
          <button
            type="button"
            disabled={busy || submitting !== null}
            onClick={() => submit('blocked')}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2.5 text-[14px] font-semibold text-rose-700 transition active:scale-[0.98] active:bg-rose-100 disabled:opacity-50"
            aria-label="顺手确认：目前仍挡道，提醒视障朋友绕行"
          >
            {submitting === 'blocked' ? <Loader2 className="h-4 w-4 animate-spin" /> : <AlertCircle className="h-4 w-4" />}
            目前仍挡道
          </button>
        </div>
      )}

      <button
        type="button"
        aria-expanded={showNote}
        onClick={() => setShowNote((v) => !v)}
        className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-slate-400 hover:text-brand"
      >
        <MessageSquarePlus className="h-3.5 w-3.5" />
        {showNote ? '收起文字补充' : '顺手补充一句现场情况（可选）'}
      </button>
    </section>
  );
}
