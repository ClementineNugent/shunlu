import { X } from 'lucide-react';
import { useRef } from 'react';
import { SEVERITY_TEXT } from '../../lib/api';
import { useModalDismiss } from '../../lib/useModalDismiss';

export type EditFormState = {
  title: string;
  description: string;
  category: string;
  severity: number;
};

type Props = {
  form: EditFormState;
  categories: string[];
  busy: boolean;
  onChange: (next: EditFormState) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
};

export default function IssueEditModal({ form, categories, busy, onChange, onSubmit, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalDismiss(true, onClose, { containerRef: dialogRef });

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="编辑标记信息"
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-slate-950/45 backdrop-blur-[2px] outline-none sm:items-center"
      onClick={onClose}
    >
      <form
        onSubmit={onSubmit}
        onClick={(e) => e.stopPropagation()}
        className="sheet-up safe-bottom w-full max-w-md space-y-3.5 rounded-t-3xl bg-white px-5 pt-5 shadow-2xl [--sb-pad:1.5rem] sm:rounded-3xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-bold text-slate-900">编辑标记信息</h2>
          <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-slate-500" aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>
        <label className="block">
          <span className="text-[12px] font-medium text-slate-500">问题类型</span>
          <select
            value={form.category}
            onChange={(e) => onChange({ ...form, category: e.target.value })}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-[14px] text-slate-900 outline-none focus:border-brand focus:bg-white"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <div>
          <span className="text-[12px] font-medium text-slate-500">影响程度</span>
          <div className="mt-1 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
            {[1, 2, 3].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onChange({ ...form, severity: s })}
                className={`rounded-lg py-2 text-[13px] font-medium transition ${
                  form.severity === s ? 'bg-white text-brand shadow-xs' : 'text-slate-500'
                }`}
              >
                {SEVERITY_TEXT[s]}
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="text-[12px] font-medium text-slate-500">标题</span>
          <input
            value={form.title}
            maxLength={20}
            onChange={(e) => onChange({ ...form, title: e.target.value })}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-[14px] outline-none focus:border-brand focus:bg-white"
          />
        </label>
        <label className="block">
          <span className="text-[12px] font-medium text-slate-500">现场说明</span>
          <textarea
            value={form.description}
            rows={3}
            maxLength={200}
            onChange={(e) => onChange({ ...form, description: e.target.value })}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-[14px] outline-none focus:border-brand focus:bg-white"
          />
        </label>
        <button
          disabled={busy}
          className="w-full rounded-xl bg-brand py-3 text-[15px] font-semibold text-white shadow-sm shadow-brand/25 disabled:opacity-60"
        >
          {busy ? '保存中…' : '保存修改并同步更新反映文本'}
        </button>
      </form>
    </div>
  );
}
