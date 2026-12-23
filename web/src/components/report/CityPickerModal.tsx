import { ChevronRight, Globe, LocateFixed, Search, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useModalDismiss } from '../../lib/useModalDismiss';

const HOT_CITIES = ['北京市', '上海市', '广州市', '深圳市', '杭州市', '成都市', '武汉市', '南京市', '西安市', '重庆市', '长春市', '沈阳市'];

type Props = {
  activeCity: string;
  userCity?: string;
  dataCities: { city: string; issues: number }[];
  onLocateCity: () => Promise<string | null>;
  onSelect: (city: string) => void;
  onClose: () => void;
};

export default function CityPickerModal({ activeCity, userCity, dataCities, onLocateCity, onSelect, onClose }: Props) {
  const [query, setQuery] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalDismiss(true, onClose, { containerRef: dialogRef });

  const candidateCities = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of dataCities) map.set(c.city, c.issues);
    for (const c of HOT_CITIES) if (!map.has(c)) map.set(c, 0);
    if (userCity && !map.has(userCity)) map.set(userCity, 0);
    const list = Array.from(map.entries()).map(([city, issues]) => ({ city, issues }));
    const kw = query.trim();
    if (!kw) return list;
    return list.filter((c) => c.city.includes(kw));
  }, [dataCities, userCity, query]);

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="选择报告范围"
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-slate-950/45 backdrop-blur-[2px] outline-none sm:items-center"
      onClick={onClose}
    >
      <div className="sheet-up safe-bottom flex max-h-[80vh] w-full max-w-md flex-col rounded-t-3xl bg-white px-5 pt-5 [--sb-pad:1.25rem] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[17px] font-bold text-slate-900">选择报告范围</h2>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-slate-500" aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) onSelect(query.trim());
            }}
            placeholder="输入城市名（如：长春市、杭州市）"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-[14px] outline-none focus:border-brand focus:bg-white"
          />
        </div>

        <div className="mb-3 flex flex-wrap gap-2">
          <button
            onClick={async () => {
              const city = userCity || (await onLocateCity());
              if (city) onSelect(city);
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3.5 py-1.5 text-[13px] font-medium text-brand"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            {userCity ? `当前定位：${userCity}` : '重新定位当前城市'}
          </button>
          <button
            onClick={() => onSelect('')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium ${!activeCity ? 'bg-brand text-white' : 'bg-slate-100 text-slate-700'}`}
          >
            <Globe className="h-3.5 w-3.5" />
            全国汇总
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {query.trim() && !candidateCities.some((c) => c.city === query.trim()) && (
            <button
              onClick={() => onSelect(query.trim())}
              className="mb-2 flex w-full items-center justify-between rounded-xl bg-brand-soft/60 px-3.5 py-2.5 text-[14px] font-medium text-brand"
            >
              <span>查看「{query.trim()}」报告</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
          <div className="grid grid-cols-3 gap-2">
            {candidateCities.map((c) => (
              <button
                key={c.city}
                onClick={() => onSelect(c.city)}
                className={`rounded-xl border px-2.5 py-2 text-center text-[13px] transition active:scale-95 ${
                  activeCity === c.city ? 'border-brand bg-brand-soft font-semibold text-brand' : 'border-slate-200/80 bg-white text-slate-700 active:bg-slate-50'
                }`}
              >
                <span className="block truncate">{c.city}</span>
                {c.issues > 0 && <span className="text-[11px] text-slate-400">{c.issues} 条</span>}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
