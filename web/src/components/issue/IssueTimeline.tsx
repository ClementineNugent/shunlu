import { ShieldCheck, Sparkles } from 'lucide-react';
import { assetUrl, type IssueDetail } from '../../lib/api';

const UPDATE_TEXT: Record<IssueDetail['updates'][number]['type'], string> = {
  reported: '已向有关部门反映',
  fixed: '核实已整改完成',
  fixed_claim: '提交了整改复查凭证（待二次确认）',
  recheck: '复查：问题仍存在',
};

export default function IssueTimeline({ issue }: { issue: IssueDetail }) {
  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
      <h2 className="mb-3.5 text-[15px] font-semibold text-slate-900">处理进展</h2>
      <ol className="relative space-y-4 border-l-2 border-slate-200 pl-5">
        <li>
          <span className="absolute -left-[6px] mt-1.5 h-2.5 w-2.5 rounded-full bg-red-500 ring-4 ring-white" aria-hidden />
          <p className="text-[14px] font-medium text-slate-800">{issue.nickname} 标记了这个问题</p>
          <p className="text-[12px] text-slate-400">{new Date(issue.createdAt).toLocaleString('zh-CN')}</p>
        </li>
        {issue.updates.map((u) => (
          <li key={u.id}>
            <span
              className={`absolute -left-[6px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                u.type === 'fixed' ? 'bg-emerald-500' : u.type === 'reported' || u.type === 'fixed_claim' ? 'bg-amber-500' : 'bg-slate-400'
              }`}
              aria-hidden
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-[14px] font-medium text-slate-800">
                {u.nickname} {UPDATE_TEXT[u.type] || '更新了进展'}
              </p>
              {u.aiVerdict === 'fixed' && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                  <ShieldCheck className="h-3 w-3" />
                  AI 核验已清理
                </span>
              )}
              {u.aiVerdict === 'uncertain' && u.aiReason && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-700">
                  <Sparkles className="h-3 w-3" />
                  AI 建议人工复核
                </span>
              )}
            </div>
            {u.aiReason && <p className="mt-0.5 text-[12.5px] text-slate-600">AI 对比结论：{u.aiReason}</p>}
            {u.note && <p className="text-[13px] text-slate-600">{u.note}</p>}
            {u.photo && <img src={assetUrl(u.photo)} alt="复查照片" className="mt-1.5 h-28 rounded-xl object-cover" loading="lazy" />}
            <p className="mt-0.5 text-[12px] text-slate-400">{new Date(u.createdAt).toLocaleString('zh-CN')}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
