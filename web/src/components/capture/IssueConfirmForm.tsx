import { AlertCircle, Loader2, MapPin, ShieldCheck, Sparkles, ThumbsUp } from 'lucide-react';
import { lazy, Suspense, type RefObject } from 'react';
import { SEVERITY_TEXT, type NearbyIssue } from '../../lib/api';
import MapView from '../MapView';
import type { MosaicHandle } from '../MosaicEditor';

const MosaicEditor = lazy(() => import('../MosaicEditor'));

export type CaptureAnalysis = {
  category: string;
  severity: number;
  title: string;
  description: string;
  department: string;
  channel: string;
};

type Props = {
  draft: { id: string; photo: string; blurredCount: number; isDemo: boolean };
  form: CaptureAnalysis;
  onFormChange: (next: CaptureAnalysis) => void;
  categories: string[];
  tmapKey?: string;
  pos: { lat: number; lng: number } | null;
  livePos: { lat: number; lng: number } | null;
  posSource: 'live' | 'exif' | 'album_no_exif';
  onPosChange: (p: { lat: number; lng: number }) => void;
  onUseLivePos: () => void;
  geo: { address: string; city: string; district: string };
  locError: string;
  isGuest: boolean;
  submitting: boolean;
  mosaicRef: RefObject<MosaicHandle | null>;
  nearbyIssues: NearbyIssue[];
  onOpenDuplicateModal: () => void;
  onSubmit: () => void;
};

export default function IssueConfirmForm({
  draft,
  form,
  onFormChange,
  categories,
  tmapKey,
  pos,
  livePos,
  posSource,
  onPosChange,
  onUseLivePos,
  geo,
  locError,
  isGuest,
  submitting,
  mosaicRef,
  nearbyIssues,
  onOpenDuplicateModal,
  onSubmit,
}: Props) {
  return (
    <div className="page-enter space-y-3.5 p-4">
      {draft.isDemo && (
        <div className="flex items-start gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-sky-800">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
          <p>
            <b>示例图试玩模式：</b>当前已由 AI 真实完成识别与人脸/车牌自动打码，继续点击下方按钮可预览生成的 12345 反映文本，<b>不会写入公共地图</b>。
          </p>
        </div>
      )}

      {!draft.isDemo && nearbyIssues.length > 0 && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/90 px-3.5 py-2.5">
          <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1 text-[12px] leading-snug text-amber-950">
            <p className="font-semibold">附近 50 米内已有 {nearbyIssues.length} 处相似路障</p>
            <p className="mt-0.5 truncate text-amber-800/90">最近：{nearbyIssues[0].title}（距此 {Math.max(1, nearbyIssues[0].distanceMeters)} 米）</p>
          </div>
          <button
            type="button"
            onClick={onOpenDuplicateModal}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-amber-600 px-2.5 py-1.5 text-[12px] font-semibold text-white active:bg-amber-700"
          >
            <ThumbsUp className="h-3.5 w-3.5" />
            去顶上去
          </button>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200/70 bg-white p-3.5 shadow-xs">
        <div className="mb-2.5 flex items-center gap-1.5 text-[13px] font-medium text-emerald-700">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          {draft.blurredCount > 0 ? `已自动为 ${draft.blurredCount} 处人脸或车牌打码` : '已核验画面，未检测到清晰人脸或车牌'}
        </div>
        <Suspense fallback={<div className="grid h-56 place-items-center rounded-xl bg-slate-100 text-[13px] text-slate-400">加载打码预览…</div>}>
          <MosaicEditor ref={mosaicRef} src={draft.photo} />
        </Suspense>
      </section>

      <section className="space-y-3.5 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
        <h2 className="text-[15px] font-semibold text-slate-900">核对问题信息</h2>
        <label className="block">
          <span className="text-[12px] font-medium text-slate-500">问题类型</span>
          <select
            value={form.category}
            onChange={(e) => onFormChange({ ...form, category: e.target.value })}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-[15px] text-slate-900 outline-none focus:border-brand focus:bg-white"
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
          <div className="relative mt-1 grid grid-cols-3 rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="影响程度">
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-1 left-1 w-[calc((100%-8px)/3)] rounded-lg bg-white shadow-xs transition-transform duration-200 ease-out"
              style={{ transform: `translateX(${(form.severity - 1) * 100}%)` }}
            />
            {[1, 2, 3].map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={form.severity === s}
                onClick={() => onFormChange({ ...form, severity: s })}
                className={`relative z-10 rounded-lg py-2 text-[14px] font-medium transition-colors duration-200 ${
                  form.severity === s ? 'text-brand' : 'text-slate-500'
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
            onChange={(e) => onFormChange({ ...form, title: e.target.value })}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-[15px] outline-none focus:border-brand focus:bg-white"
          />
        </label>
        <label className="block">
          <span className="text-[12px] font-medium text-slate-500">现场说明（可修改）</span>
          <textarea
            value={form.description}
            rows={3}
            maxLength={200}
            onChange={(e) => onFormChange({ ...form, description: e.target.value })}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-[15px] outline-none focus:border-brand focus:bg-white"
          />
        </label>
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-[12px] text-slate-500">
          建议反映渠道：<b className="text-slate-700">{form.channel}</b> · 责任部门参考：<b className="text-slate-700">{form.department}</b>
        </p>
      </section>

      <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-slate-900">确认位置</h2>
          {posSource === 'exif' && (
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">已读取照片拍摄位置</span>
              {livePos && (
                <button type="button" onClick={onUseLivePos} className="text-[12px] font-medium text-brand underline">
                  改用当前位置
                </button>
              )}
            </div>
          )}
        </div>
        {posSource === 'album_no_exif' && !draft.isDemo && (
          <p className="mb-2.5 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            相册照片不含位置信息，已先定位到当前位置，请核对或拖动下方地图对齐实际路障点。
          </p>
        )}
        {tmapKey && pos ? (
          <>
            <MapView className="h-52 overflow-hidden rounded-xl" tmapKey={tmapKey} center={pos} zoom={17} onCenterChange={onPosChange} />
            <p className="mt-2 text-[12px] text-slate-500">拖动地图微调图钉位置（系统会自动检测 50 米内是否已有人标过）</p>
          </>
        ) : null}
        <p className="mt-2 flex items-start gap-1.5 text-[14px] text-slate-700">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
          <span>{geo.address || (pos ? `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}` : '定位中…')}</span>
        </p>
        {locError && <p className="mt-1 text-[12px] text-amber-600">{locError}</p>}
      </section>

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md border-t border-slate-200/80 bg-white/95 px-3.5 pt-3 backdrop-blur-md [--sb-pad:0.875rem]">
        {!draft.isDemo && isGuest && (
          <p className="mb-2 text-center text-[11px] text-slate-500">当前为访客体验（每日限发布 3 条真实标记），发布后可随时设昵称转正入榜</p>
        )}
        <button
          onClick={onSubmit}
          disabled={submitting || (!draft.isDemo && !pos)}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand py-3.5 text-[16px] font-semibold text-white shadow-sm shadow-brand/25 transition active:scale-[0.98] active:bg-brand-dark disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitting
            ? draft.isDemo
              ? `正在生成 ${form.channel} 文本预览…`
              : '正在提交…'
            : draft.isDemo
              ? `生成 ${form.channel} 反映文本预览`
              : '提交，标到地图上'}
        </button>
      </div>
    </div>
  );
}
