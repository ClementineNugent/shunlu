import { Camera, Image as ImageIcon, LocateFixed, ShieldCheck, Sparkles } from 'lucide-react';
import CategoryIcon from '../CategoryIcon';

const HINTS = ['盲道被占用', '缺少坡道或坡道损坏', '台阶没有扶手', '无障碍电梯故障', '无障碍停车位被占'];

type Props = {
  aiMock: boolean;
  address: string;
  hasPos: boolean;
  locError: string;
  onOpenCamera: () => void;
  onOpenAlbum: () => void;
  onRefreshGeo: () => void;
  onRunDemo: () => void;
};

export default function CameraViewfinder({
  aiMock,
  address,
  hasPos,
  locError,
  onOpenCamera,
  onOpenAlbum,
  onRefreshGeo,
  onRunDemo,
}: Props) {
  return (
    <div className="p-4">
      <div className="relative flex aspect-[4/5] max-h-[60vh] w-full flex-col justify-between overflow-hidden rounded-3xl bg-slate-900 p-5 text-white shadow-lg">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(22,119,255,0.22),transparent_68%)]" />

        <div className="relative z-10 flex justify-center">
          <span className="inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full bg-white/10 px-3 py-1 text-[11.5px] text-white/85 backdrop-blur-sm">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-sky-300" />
            {aiMock ? '模拟识别 · 需手动打码' : '免注册即拍 · 自动打码'} · 50 米防重复
          </span>
        </div>

        <div className="relative z-10 mx-2 my-4 flex flex-1 flex-col items-center justify-center text-center">
          <span className="pointer-events-none absolute left-0 top-0 h-5 w-5 rounded-tl-md border-l-2 border-t-2 border-white/45" />
          <span className="pointer-events-none absolute right-0 top-0 h-5 w-5 rounded-tr-md border-r-2 border-t-2 border-white/45" />
          <span className="pointer-events-none absolute bottom-0 left-0 h-5 w-5 rounded-bl-md border-b-2 border-l-2 border-white/45" />
          <span className="pointer-events-none absolute bottom-0 right-0 h-5 w-5 rounded-br-md border-b-2 border-r-2 border-white/45" />
          <p className="text-[19px] font-semibold tracking-tight">对准路障拍一张</p>
          <p className="mt-1.5 max-w-[216px] text-[13px] leading-relaxed text-white/60">尽量让障碍物和周边路面同时入镜，方便定位核实</p>
          {address && (
            <p className="mt-3 max-w-[260px] truncate rounded-full bg-black/25 px-3 py-1 text-[11px] text-white/70">
              {address}
            </p>
          )}
        </div>

        <div className="relative z-10 grid grid-cols-3 items-center pt-1">
          <div className="flex justify-center">
            <button onClick={onOpenAlbum} className="flex flex-col items-center gap-1.5 transition active:scale-90" aria-label="从相册选取照片">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/12 ring-1 ring-white/15 backdrop-blur-sm">
                <ImageIcon className="h-5 w-5 text-white" />
              </span>
              <span className="text-[11px] text-white/75">相册</span>
            </button>
          </div>

          <div className="flex justify-center">
            <button
              onClick={onOpenCamera}
              className="grid h-[76px] w-[76px] place-items-center rounded-full border-[3px] border-white/85 p-1.5 shadow-xl transition duration-150 active:scale-90"
              aria-label="打开相机拍照"
            >
              <span className="grid h-full w-full place-items-center rounded-full bg-white text-slate-900">
                <Camera className="h-7 w-7" strokeWidth={2.1} />
              </span>
            </button>
          </div>

          <div className="flex justify-center">
            <button onClick={onRefreshGeo} className="flex flex-col items-center gap-1.5 transition active:scale-90" aria-label="刷新当前位置">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/10 backdrop-blur-sm">
                <LocateFixed className={`h-5 w-5 ${hasPos && !locError ? 'text-sky-300' : 'text-white/60'}`} />
              </span>
              <span className="text-[11px] text-white/75">{hasPos ? '已定位' : locError ? '重新定位' : '定位中'}</span>
            </button>
          </div>
        </div>
      </div>

      {locError && <p role="status" className="mt-3 text-center text-[13px] text-amber-800">{locError}</p>}
      <button
        type="button"
        onClick={onRunDemo}
        className="mt-4 flex w-full items-center gap-3 rounded-2xl border border-brand/20 bg-white p-3.5 text-left shadow-xs transition hover:border-brand/40 active:scale-[0.99]"
      >
        <img src="/demo-barrier.jpg" alt="示例路障照片" width={48} height={48} className="h-12 w-12 shrink-0 rounded-xl object-cover" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-[14px] font-semibold text-slate-900">
            <Sparkles className="h-4 w-4 shrink-0 text-brand" />
            <span className="truncate">没有现成照片？用示例图试玩 AI</span>
          </p>
          <p className="mt-0.5 text-[12px] leading-snug text-slate-500">
            {aiMock ? '体验模拟识别、手动打码与反映文本' : '体验自动识别、打码与反映文本'}（仅预览不入图）
          </p>
        </div>
      </button>

      <div className="mt-4">
        <p className="mb-2.5 px-1 text-[12px] font-medium text-slate-500">常见可记录场景</p>
        <div className="flex flex-wrap gap-2">
          {HINTS.map((h) => (
            <span key={h} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-3 py-1.5 text-[12px] text-slate-600">
              <CategoryIcon category={h} className="h-3.5 w-3.5 text-brand" />
              {h}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
