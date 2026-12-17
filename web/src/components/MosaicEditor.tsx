import { Check, Paintbrush, Undo2 } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { loadImage } from '../lib/image';

export type ManualRegion = { x: number; y: number; w: number; h: number };
export type MosaicHandle = {
  /** 返回归并后的归一化涂抹区域（0–1），供服务端直接叠加到已审核草稿图上 */
  getRegions: () => ManualRegion[];
  /** 返回前端画布预览图（仅用于示例图本地预览，不替换服务端审核原图） */
  getBlob: () => Promise<Blob | null>;
};

/** 在照片上用手指涂抹马赛克 */
const MosaicEditor = forwardRef<MosaicHandle, { src: string }>(function MosaicEditor({ src }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [editing, setEditing] = useState(false);
  const [edited, setEdited] = useState(false);
  const original = useRef<HTMLImageElement | null>(null);
  const drawing = useRef(false);
  const cellsRef = useRef<Set<string>>(new Set());
  const gridBlockRef = useRef(16);

  useEffect(() => {
    loadImage(src).then((img) => {
      original.current = img;
      reset();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  function reset() {
    const img = original.current;
    const c = canvasRef.current;
    if (!img || !c) return;
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    gridBlockRef.current = Math.max(10, Math.round(c.width / 40));
    cellsRef.current.clear();
    c.getContext('2d')!.drawImage(img, 0, 0);
    setEdited(false);
  }

  function paint(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * c.width;
    const y = ((e.clientY - rect.top) / rect.height) * c.height;
    const ctx = c.getContext('2d')!;
    const block = gridBlockRef.current;
    const radius = block * 2;
    for (let bx = x - radius; bx < x + radius; bx += block) {
      for (let by = y - radius; by < y + radius; by += block) {
        const col = Math.floor(bx / block);
        const row = Math.floor(by / block);
        const gx = col * block;
        const gy = row * block;
        if (gx < 0 || gy < 0 || gx >= c.width || gy >= c.height) continue;
        const key = `${row}:${col}`;
        if (cellsRef.current.has(key)) continue;
        cellsRef.current.add(key);
        const sx = Math.min(c.width - 1, Math.floor(gx + block / 2));
        const sy = Math.min(c.height - 1, Math.floor(gy + block / 2));
        const [r, g, b] = ctx.getImageData(sx, sy, 1, 1).data;
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(gx, gy, block, block);
      }
    }
    setEdited(cellsRef.current.size > 0);
  }

  useImperativeHandle(ref, () => ({
    getRegions: () => {
      const c = canvasRef.current;
      if (!c || !c.width || !c.height || cellsRef.current.size === 0) return [];
      const block = gridBlockRef.current;
      // 按行归并相邻马赛克格子，大幅减少请求体积与服务端合成次数
      const byRow = new Map<number, number[]>();
      for (const key of cellsRef.current) {
        const [r, col] = key.split(':').map(Number);
        const arr = byRow.get(r);
        if (arr) arr.push(col);
        else byRow.set(r, [col]);
      }
      const regions: ManualRegion[] = [];
      for (const [row, cols] of byRow.entries()) {
        cols.sort((a, b) => a - b);
        let start = cols[0];
        let prev = cols[0];
        const flush = (s: number, e: number) => {
          const px = s * block;
          const py = row * block;
          const pw = Math.min(c.width - px, (e - s + 1) * block);
          const ph = Math.min(c.height - py, block);
          if (pw > 0 && ph > 0) {
            regions.push({
              x: Number((px / c.width).toFixed(4)),
              y: Number((py / c.height).toFixed(4)),
              w: Number((pw / c.width).toFixed(4)),
              h: Number((ph / c.height).toFixed(4)),
            });
          }
        };
        for (let i = 1; i < cols.length; i++) {
          if (cols[i] === prev + 1) {
            prev = cols[i];
          } else {
            flush(start, prev);
            start = cols[i];
            prev = cols[i];
          }
        }
        flush(start, prev);
      }
      return regions;
    },
    getBlob: () =>
      edited && canvasRef.current
        ? new Promise((resolve) => canvasRef.current!.toBlob((b) => resolve(b), 'image/jpeg', 0.88))
        : Promise.resolve(null),
  }));

  return (
    <div>
      <canvas
        ref={canvasRef}
        className={`w-full rounded-xl bg-slate-100 ${editing ? 'touch-none ring-2 ring-brand' : ''}`}
        aria-label="打码后的现场照片"
        onPointerDown={(e) => {
          if (!editing) return;
          drawing.current = true;
          (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
          paint(e);
        }}
        onPointerMove={(e) => editing && drawing.current && paint(e)}
        onPointerUp={() => (drawing.current = false)}
      />
      <div className="mt-2.5 flex gap-2 text-[13px]">
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 font-medium transition ${
            editing ? 'bg-brand text-white' : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          {editing ? <Check className="h-4 w-4" /> : <Paintbrush className="h-4 w-4" />}
          {editing ? '完成涂抹' : '手动补涂马赛克'}
        </button>
        {edited && (
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-2 font-medium text-slate-600"
          >
            <Undo2 className="h-4 w-4" />
            撤销
          </button>
        )}
      </div>
      {editing && <p className="mt-1.5 text-[12px] text-slate-500">用手指在照片上涂抹需要遮挡的人脸或车牌</p>}
    </div>
  );
});

export default MosaicEditor;
