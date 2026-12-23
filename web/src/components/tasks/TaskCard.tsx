import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Loader2,
  MapPin,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  assetUrl,
  HANDLER_ROLES,
  shouldShowPassPill,
  timeAgo,
  type ActionableIssue,
  type HandlerRole,
} from '../../lib/api';
import { formatDistance } from '../../lib/geo';
import { AiVerifiedBadge, PassabilityPill, StatusBadge } from '../IssueCard';

const QUICK_CLAIM_NOTES = [
  '已顺手将占道单车挪至停车区',
  '已联系物业/校园后勤跟进处理',
  '正在现场核实与清理障碍',
];

type Props = {
  item: ActionableIssue;
  busyKey: string;
  isClaimOpen: boolean;
  roleLabel: HandlerRole;
  claimNote: string;
  onToggleClaim: () => void;
  onRoleChange: (role: HandlerRole) => void;
  onClaimNoteChange: (note: string) => void;
  onQuickPassability: (status: 'passable' | 'blocked') => void;
  onSubmitClaim: () => void;
};

/** 处理台单条任务卡片：支持 1 秒通行确认、内联认领/进展填写、直达拍照验真办结 */
export default function TaskCard({
  item,
  busyKey,
  isClaimOpen,
  roleLabel,
  claimNote,
  onToggleClaim,
  onRoleChange,
  onClaimNoteChange,
  onQuickPassability,
  onSubmitClaim,
}: Props) {
  const showPassPill = shouldShowPassPill(item);
  const isProgress = item.status === 'processing';

  return (
    <article className="rounded-2xl border border-slate-200/75 bg-white p-3.5 shadow-2xs">
      <div className="flex gap-3">
        <Link to={`/issue/${item.id}`} className="shrink-0">
          <img
            src={assetUrl(item.photo)}
            alt={item.title}
            width={76}
            height={76}
            className="h-[76px] w-[76px] rounded-xl bg-slate-100 object-cover"
            loading="lazy"
          />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={item.status} />
            {item.aiVerifiedFixed && item.status === 'fixed' && <AiVerifiedBadge compact />}
            {item.distanceMeters !== null && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-brand-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-brand">
                <MapPin className="h-2.5 w-2.5" />
                {formatDistance(item.distanceMeters)}
              </span>
            )}
            <span className="ml-auto text-[11px] text-slate-400">{timeAgo(item.createdAt)}</span>
          </div>
          <Link to={`/issue/${item.id}`} className="mt-1 block truncate text-[14.5px] font-bold text-slate-900">
            {item.title}
          </Link>
          <p className="mt-0.5 truncate text-[12px] text-slate-500">{item.address || item.city || '查看位置详情'}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {showPassPill && (
              <PassabilityPill passStatus={item.passStatus} passAt={item.passAt} passNearby={item.passNearby} compact />
            )}
            {item.status !== 'fixed' && item.daysSinceReported !== null && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-700">
                <Clock className="h-3 w-3" />
                {item.daysSinceReported >= 1 ? `已反映 ${item.daysSinceReported} 天` : '今日已反映'}
                {!showPassPill ? ' · 待回看' : ''}
              </span>
            )}
            {item.status !== 'fixed' && !showPassPill && item.daysSinceReported === null && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] text-slate-500">
                <Clock className="h-3 w-3" />
                暂无人确认通行
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 若已有人认领处理，展示处理人摘要 */}
      {item.handlerName && (
        <div className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-blue-50/70 px-3 py-2 text-[12px] text-slate-700">
          <UserCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
          <div className="min-w-0 flex-1">
            <span className="font-semibold text-slate-900">{item.handlerName}</span>
            {item.handlerRole && <span className="ml-1 text-blue-700">({item.handlerRole})</span>}
            {item.handlerNote && <span className="ml-1 text-slate-600">· {item.handlerNote}</span>}
          </div>
        </div>
      )}

      {/* 快捷操作栏：第一行 1 秒顺手通行确认，第二行认领处理与拍照验真办结 */}
      {item.status !== 'fixed' ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!!busyKey}
              onClick={() => onQuickPassability('passable')}
              aria-label={`确认「${item.title}」现在可以走了`}
              className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-teal-600 px-2.5 py-2 text-[12.5px] font-semibold text-white active:bg-teal-700 disabled:opacity-50"
            >
              {busyKey === `pass:${item.id}:passable` ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              )}
              现在可以走了
            </button>
            <button
              type="button"
              disabled={!!busyKey}
              onClick={() => onQuickPassability('blocked')}
              aria-label={`确认「${item.title}」目前仍挡道`}
              className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50/70 px-2.5 py-2 text-[12.5px] font-semibold text-rose-700 active:bg-rose-100 disabled:opacity-50"
            >
              {busyKey === `pass:${item.id}:blocked` ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              目前仍挡道
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!!busyKey}
              aria-expanded={isClaimOpen}
              aria-label={`${isProgress ? '更新处理进展' : '认领处理'}「${item.title}」`}
              onClick={onToggleClaim}
              className={`inline-flex min-h-10 items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[12.5px] font-semibold transition disabled:opacity-50 ${
                isClaimOpen ? 'bg-blue-700 text-white' : 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/80 active:bg-blue-100'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
              {isProgress ? '更新处理进展' : '认领处理'}
            </button>
            <Link
              to={`/issue/${item.id}?action=resolve#handle`}
              aria-label={`上传现场照并办结「${item.title}」`}
              className="inline-flex min-h-10 items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-[12.5px] font-semibold text-slate-700 active:bg-slate-100"
            >
              拍照验真办结
              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            </Link>
          </div>

          {isClaimOpen && (
            <div className="mt-2.5 space-y-2 rounded-xl border border-blue-200/80 bg-blue-50/50 p-3">
              <div className="flex flex-wrap gap-1.5">
                {HANDLER_ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={roleLabel === r}
                    onClick={() => onRoleChange(r)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                      roleLabel === r ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                value={claimNote}
                onChange={(e) => onClaimNoteChange(e.target.value)}
                maxLength={200}
                placeholder={isProgress ? '填写最新处理进展说明（至少 4 字）' : '写一句处理计划或措施（可选）'}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] outline-none focus:border-blue-500"
              />
              <div className="flex flex-wrap gap-1">
                {QUICK_CLAIM_NOTES.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onClaimNoteChange(preset)}
                    className="rounded-full bg-white px-2 py-0.5 text-[10.5px] text-slate-600 ring-1 ring-slate-200"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={!!busyKey}
                onClick={onSubmitClaim}
                className="w-full rounded-lg bg-blue-600 py-2.5 text-[12.5px] font-semibold text-white active:bg-blue-700 disabled:opacity-50"
              >
                {busyKey === `claim:${item.id}` ? '提交中…' : isProgress ? '提交处理进展' : '确认认领 · 标为处理中'}
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[12px]">
          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            {item.resolvedAt ? `${timeAgo(item.resolvedAt)}完成整改` : '已整改恢复通行'}
          </span>
          <Link to={`/issue/${item.id}`} className="inline-flex items-center gap-0.5 font-semibold text-brand">
            查看对比与时间线
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
    </article>
  );
}
