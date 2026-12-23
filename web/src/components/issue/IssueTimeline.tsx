import { Clock, MapPin, ShieldCheck, Sparkles } from 'lucide-react';
import { assetUrl, formatElapsedZh, type IssueDetail, type IssueUpdateType } from '../../lib/api';

const UPDATE_TEXT: Record<IssueUpdateType, string> = {
  reported: '已向有关部门反映',
  claimed: '认领了这个问题，开始处理',
  processing: '更新了处理进展',
  passable: '顺手确认：现在可以走了',
  still_blocked: '顺手确认：目前仍挡道',
  fixed: '核实处理完成并已整改',
  fixed_claim: '提交了整改处理凭证（待二次确认）',
  recheck: '拍照复查：问题仍存在',
  reopened: '发现问题复发，已重新开启处理',
};

function dotColor(type: IssueUpdateType) {
  switch (type) {
    case 'fixed':
      return 'bg-emerald-500';
    case 'passable':
      return 'bg-teal-500';
    case 'claimed':
    case 'processing':
      return 'bg-blue-600';
    case 'reported':
    case 'fixed_claim':
      return 'bg-amber-500';
    case 'still_blocked':
    case 'reopened':
      return 'bg-rose-500';
    default:
      return 'bg-slate-400';
  }
}

function shortDateTime(ts: number) {
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export default function IssueTimeline({ issue }: { issue: IssueDetail }) {
  // 仅统计当前处置轮次（最近一次重开之后）的复查/确认时间；若刚重开尚未有人复查，则显示重开时间
  let lastReopenIdx = -1;
  for (let idx = issue.updates.length - 1; idx >= 0; idx--) {
    if (issue.updates[idx].type === 'reopened') {
      lastReopenIdx = idx;
      break;
    }
  }
  const cycleUpdates = lastReopenIdx >= 0 ? issue.updates.slice(lastReopenIdx) : issue.updates;
  const latestRecheckTs =
    cycleUpdates
      .filter((u) => ['passable', 'still_blocked', 'fixed', 'fixed_claim', 'recheck', 'reopened'].includes(u.type))
      .at(-1)?.createdAt || null;

  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-slate-900">处理与复查时间线</h2>
        {issue.status === 'fixed' && issue.resolvedAt && issue.resolvedAt > issue.createdAt && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
            <Clock className="h-3 w-3" />
            全程 {formatElapsedZh(issue.resolvedAt - issue.createdAt)}
          </span>
        )}
      </div>

      {/* 关键时间速览条：清晰呈现反映与复查时间，呼应公益可追溯细节 */}
      <div className="mb-4 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-50 p-2.5 text-center">
        <div>
          <span className="block text-[10.5px] text-slate-400">发现标记</span>
          <span className="mt-0.5 block text-[11.5px] font-semibold text-slate-700">{shortDateTime(issue.createdAt)}</span>
        </div>
        <div className="border-x border-slate-200/70">
          <span className="block text-[10.5px] text-slate-400">反映 / 受理</span>
          <span className="mt-0.5 block text-[11.5px] font-semibold text-slate-700">
            {issue.reportedAt ? shortDateTime(issue.reportedAt) : issue.handledAt ? shortDateTime(issue.handledAt) : '待反映'}
          </span>
        </div>
        <div>
          <span className="block text-[10.5px] text-slate-400">最近复查/确认</span>
          <span className="mt-0.5 block text-[11.5px] font-semibold text-slate-700">
            {latestRecheckTs ? shortDateTime(latestRecheckTs) : '待路人回看'}
          </span>
        </div>
      </div>

      <ol className="relative space-y-4 border-l-2 border-slate-200 pl-5">
        <li>
          <span className="absolute -left-[6px] mt-1.5 h-2.5 w-2.5 rounded-full bg-red-500 ring-4 ring-white" aria-hidden />
          <p className="text-[14px] font-medium text-slate-800">{issue.nickname} 标记了这个问题</p>
          <p className="text-[12px] text-slate-400">{new Date(issue.createdAt).toLocaleString('zh-CN')}</p>
        </li>
        {issue.updates.map((u) => (
          <li key={u.id}>
            <span className={`absolute -left-[6px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${dotColor(u.type)}`} aria-hidden />
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-[14px] font-medium text-slate-800">
                {u.nickname} {UPDATE_TEXT[u.type] || '更新了进展'}
              </p>
              {u.roleLabel && (
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-medium text-blue-700">{u.roleLabel}</span>
              )}
              {u.nearby && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-50 px-2 py-0.5 text-[10.5px] font-medium text-teal-700">
                  <MapPin className="h-2.5 w-2.5" />
                  附近现场{u.distanceMeters ? `约 ${u.distanceMeters}m` : ''}
                </span>
              )}
              {u.aiVerdict === 'fixed' && (u.aiConfidence ?? 0) >= 75 && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                  <ShieldCheck className="h-3 w-3" />
                  AI 核验已清理
                </span>
              )}
              {(u.aiVerdict === 'uncertain' || (u.aiVerdict === 'fixed' && (u.aiConfidence ?? 0) < 75)) && u.aiReason && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-700">
                  <Sparkles className="h-3 w-3" />
                  AI 建议人工复核
                </span>
              )}
            </div>
            {u.aiReason && <p className="mt-0.5 text-[12.5px] text-slate-600">AI 对比结论：{u.aiReason}</p>}
            {u.note && <p className="mt-0.5 text-[13px] text-slate-600">{u.note}</p>}
            {u.photo && <img src={assetUrl(u.photo)} alt="现场进展照片" className="mt-1.5 h-28 rounded-xl object-cover" loading="lazy" />}
            <p className="mt-0.5 text-[12px] text-slate-400">{new Date(u.createdAt).toLocaleString('zh-CN')}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
