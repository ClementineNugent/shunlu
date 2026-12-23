export type ReportTotals = { n: number; fixed: number; processing?: number; reported: number; severe: number; users: number };

export function calcHealth(t: ReportTotals) {
  const n = Math.max(1, t.n);
  const fixed = t.fixed || 0;
  const processing = t.processing || 0;
  const reported = t.reported || 0;
  const severe = t.severe || 0;
  const raw =
    68 +
    Math.round((fixed / n) * 28) +
    Math.round((processing / n) * 14) +
    Math.round((reported / n) * 8) -
    Math.round((severe / n) * 22);
  const score = Math.max(45, Math.min(98, raw));
  if (score >= 85) return { score, grade: 'A 优良', color: '#10b981', pill: 'bg-emerald-50 text-emerald-700' };
  if (score >= 72) return { score, grade: 'B+ 良好', color: '#1677ff', pill: 'bg-brand-soft text-brand' };
  if (score >= 60) return { score, grade: 'B 待提升', color: '#f59e0b', pill: 'bg-amber-50 text-amber-700' };
  return { score, grade: 'C 需关注', color: '#ef4444', pill: 'bg-red-50 text-red-600' };
}

export function parseSummary(text: string) {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const overviewParts: string[] = [];
  const suggestions: string[] = [];
  for (const line of lines) {
    const m = line.match(/^[1-9][.、)\s]+(.+)$/);
    if (m) suggestions.push(m[1].trim());
    else if (suggestions.length > 0) suggestions[suggestions.length - 1] += line;
    else overviewParts.push(line);
  }
  return { overview: overviewParts.join(' '), suggestions };
}

export function ratePercent(a: number, b: number) {
  return b ? Math.round((a / b) * 100) : 0;
}

export default function HealthCard({ total }: { total: ReportTotals }) {
  const health = calcHealth(total);
  const processingCount = total.processing || 0;
  const pendingCount = Math.max(0, total.n - (total.reported || 0) - processingCount - (total.fixed || 0));
  const isSmallSample = total.n > 0 && total.n < 10;

  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-4">
        <HealthRing score={health.score} color={health.color} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[15px] font-bold text-slate-900">无障碍健康度</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${health.pill}`}>{health.grade}</span>
            {isSmallSample && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">局部参考</span>}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {isSmallSample ? `当前样本较少（${total.n} 处），仅反映已记录点位情况` : '综合整改率、反映进展与安全隐患占比评估'}
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <MiniStat n={total.n} label="已记录" />
            <MiniStat n={`${ratePercent(total.fixed || 0, total.n)}%`} label="整改率" good />
            <MiniStat n={total.severe || 0} label="高危隐患" danger />
          </div>
        </div>
      </div>

      <div className="mt-4 border-t border-slate-100 pt-3">
        <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
          {pendingCount > 0 && <div className="bg-red-400 transition-all" style={{ width: `${(pendingCount / total.n) * 100}%` }} />}
          {(total.reported || 0) > 0 && (
            <div className="bg-amber-400 transition-all" style={{ width: `${((total.reported || 0) / total.n) * 100}%` }} />
          )}
          {processingCount > 0 && (
            <div className="bg-blue-500 transition-all" style={{ width: `${(processingCount / total.n) * 100}%` }} />
          )}
          {(total.fixed || 0) > 0 && (
            <div className="bg-emerald-500 transition-all" style={{ width: `${((total.fixed || 0) / total.n) * 100}%` }} />
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <i className="h-2 w-2 rounded-full bg-red-400" /> 待反映 {pendingCount}
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="h-2 w-2 rounded-full bg-amber-400" /> 已反映 {total.reported || 0}
          </span>
          {processingCount > 0 && (
            <span className="inline-flex items-center gap-1">
              <i className="h-2 w-2 rounded-full bg-blue-500" /> 处理中 {processingCount}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <i className="h-2 w-2 rounded-full bg-emerald-500" /> 已整改 {total.fixed || 0}
          </span>
          <span className="text-slate-400">{total.users} 人参与</span>
        </div>
      </div>
    </section>
  );
}

function HealthRing({ score, color }: { score: number; color: string }) {
  const r = 36;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - score / 100);
  return (
    <div className="relative grid h-[88px] w-[88px] shrink-0 place-items-center">
      <svg viewBox="0 0 88 88" className="h-full w-full -rotate-90">
        <circle cx="44" cy="44" r={r} fill="none" stroke="#e2e8f0" strokeWidth="7.5" />
        <circle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <div className="absolute text-center">
        <span className="block text-[22px] font-bold leading-none text-slate-900">{score}</span>
        <span className="mt-0.5 block text-[10px] text-slate-400">健康分</span>
      </div>
    </div>
  );
}

function MiniStat({ n, label, good, danger }: { n: number | string; label: string; good?: boolean; danger?: boolean }) {
  return (
    <div className="rounded-xl bg-slate-50 py-1.5">
      <p className={`text-[16px] font-bold leading-tight ${good ? 'text-emerald-600' : danger && Number(n) > 0 ? 'text-red-500' : 'text-slate-900'}`}>{n}</p>
      <p className="mt-0.5 text-[10px] text-slate-500">{label}</p>
    </div>
  );
}
