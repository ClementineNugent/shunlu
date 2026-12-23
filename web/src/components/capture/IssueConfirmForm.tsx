import { AlertCircle, Loader2, MapPin, ShieldCheck, Sparkles, ThumbsUp } from 'lucide-react';
import { lazy, Suspense, useState, type RefObject } from 'react';
import { SEVERITY_TEXT, type NearbyIssue, type PlaceItem } from '../../lib/api';
import { usePlaceSearch } from '../../lib/usePlaceSearch';
import { DEFAULT_CENTER } from '../../lib/geo';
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
  aiMock: boolean;
  posSource: 'live' | 'exif' | 'album_no_exif' | 'manual';
  onPosChange: (p: Pick<PlaceItem, 'lat' | 'lng'> & Partial<PlaceItem>) => void;
  onUseLivePos: () => void;
  geo: { address: string; city: string; district: string };
  locError: string;
  isGuest: boolean;
  submitting: boolean;
  mosaicRef: RefObject<MosaicHandle | null>;
  nearbyIssues: NearbyIssue[];
  checkingNearby: boolean;
  nearbyFailed: boolean;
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
  aiMock,
  posSource,
  onPosChange,
  onUseLivePos,
  geo,
  locError,
  isGuest,
  submitting,
  mosaicRef,
  nearbyIssues,
  checkingNearby,
  nearbyFailed,
  onOpenDuplicateModal,
  onSubmit,
}: Props) {
  const [keyword, setKeyword] = useState('');
  const { items, loading, error } = usePlaceSearch(keyword);
  const mapCenter = pos ?? DEFAULT_CENTER;
  return (
    <div className="page-enter space-y-3.5 p-4">
      {draft.isDemo && (
        <div className="flex items-start gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-sky-800">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
          <p>
            <b>示例图试玩</b>　可预览反映文本，<b>不会写入公共地图</b>。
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
        <div className={`mb-2.5 flex items-center gap-1.5 text-[13px] font-medium ${aiMock ? 'text-amber-800' : 'text-emerald-700'}`}>
          <ShieldCheck className="h-4 w-4 shrink-0" />
          {aiMock ? '模拟识别未执行自动打码，请手动遮挡人脸和车牌' : draft.blurredCount > 0 ? `已自动为 ${draft.blurredCount} 处人脸或车牌打码，请复核` : '未检测到清晰人脸或车牌，请检查是否需要手动打码'}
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

      {!draft.isDemo && <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-slate-900">确认位置</h2>
          {posSource === 'exif' && <span className="text-[12px] text-emerald-700">已读取照片位置</span>}
          {(!pos || posSource === 'exif' || posSource === 'manual') && (
            <button type="button" disabled={submitting} onClick={() => { setKeyword(''); onUseLivePos(); }} className="text-[13px] font-medium text-brand underline">
              {pos ? '改用当前位置' : '重新定位'}
            </button>
          )}
        </div>
        {posSource === 'album_no_exif' && (
          <p className="mb-2.5 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            相册照片没有位置信息，请核对路障实际所在位置。
          </p>
        )}
        <input
          value={keyword}
          disabled={submitting}
          onChange={e => setKeyword(e.target.value)}
          placeholder="输入城市、路名或附近地标，点选地点"
          aria-label="搜索路障位置"
          className="mb-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[14px] outline-none focus:border-brand"
        />
        {loading && <p role="status" className="text-sm text-slate-500">正在搜索地点…</p>}
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {keyword.trim() && !loading && !error && !items.length && (
          <p role="status" className="text-sm text-slate-500">没有找到地点，试试加上城市名。</p>
        )}
        {items.map((item, index) => (
          <button
            type="button"
            key={index}
            className="mb-2 block w-full rounded-lg bg-slate-50 px-3 py-2 text-left text-sm text-slate-900"
            onClick={() => { onPosChange(item); setKeyword(''); }}
          >
            {item.title}
            <span className="block text-xs text-slate-500">{item.address || item.city + item.district}</span>
          </button>
        ))}
        {tmapKey && (
          <>
            <MapView
              className="h-52 overflow-hidden rounded-xl"
              tmapKey={tmapKey}
              center={mapCenter}
              zoom={pos ? 17 : 10}
              onCenterChange={point => {
                if (submitting) return;
                if (Math.abs(point.lat - mapCenter.lat) > 1e-6 || Math.abs(point.lng - mapCenter.lng) > 1e-6) {
                  onPosChange(point);
                }
              }}
            />
            <p className="mt-2 text-[12px] text-slate-500">
              {pos ? '拖动地图微调图钉位置，系统会检查 50 米内的记录。' : '当前仅展示默认地图，请搜索地点或拖动地图选定实际位置。'}
            </p>
          </>
        )}
        <p className="mt-2 flex items-start gap-1.5 text-[14px] text-slate-700">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
          <span>{geo.address || (pos ? `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}` : '请定位或搜索并点选路障位置')}</span>
        </p>
        {locError && !pos && <p role="status" className="mt-1 text-[12px] text-amber-800">暂时无法定位，可以用上方搜索框选点。</p>}
        {nearbyFailed && <p role="status" className="mt-1 text-[12px] text-amber-800">附近查重暂时不可用，请留意重复上报。</p>}
      </section>}

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md border-t border-slate-200/80 bg-white/95 px-3.5 pt-3 backdrop-blur-md [--sb-pad:0.875rem]">
        {!draft.isDemo && isGuest && (
          <p className="mb-2 text-center text-[11px] text-slate-500">当前为访客体验（每日限发布 3 条真实标记），发布后可随时设昵称转正入榜</p>
        )}
        <button
          onClick={onSubmit}
          disabled={submitting || checkingNearby || (!draft.isDemo && (!pos || !!keyword.trim()))}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand py-3.5 text-[16px] font-semibold text-white shadow-sm shadow-brand/25 transition active:scale-[0.98] active:bg-brand-dark disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitting
            ? draft.isDemo
              ? `正在生成 ${form.channel} 文本预览…`
              : '正在提交…'
            : draft.isDemo
              ? `生成 ${form.channel} 反映文本预览`
              : checkingNearby ? '正在检查附近记录…' : '提交，标到地图上'}
        </button>
      </div>
    </div>
  );
}
