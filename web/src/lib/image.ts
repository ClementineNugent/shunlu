import { wgs84ToGcj02 } from './geo';

/** 从原始 JPEG EXIF 中轻量解析拍摄地 GPS（并转为 GCJ-02），压缩上传时仍会剥离全部 EXIF 保护隐私 */
export async function readPhotoGps(file: Blob): Promise<{ lat: number; lng: number } | null> {
  try {
    const buf = await file.slice(0, 262144).arrayBuffer();
    const view = new DataView(buf);
    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) return null;

    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      if (view.getUint8(offset) !== 0xff) break;
      const marker = view.getUint8(offset + 1);
      offset += 2;
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (offset + 2 > view.byteLength) break;
      const segLen = view.getUint16(offset, false);
      if (segLen < 2 || offset + segLen > view.byteLength) break;

      if (marker === 0xe1 && segLen >= 16) {
        // "Exif\0\0"
        if (
          view.getUint8(offset + 2) === 0x45 &&
          view.getUint8(offset + 3) === 0x78 &&
          view.getUint8(offset + 4) === 0x69 &&
          view.getUint8(offset + 5) === 0x66 &&
          view.getUint16(offset + 6, false) === 0x0000
        ) {
          const tiff = offset + 8;
          const bo = view.getUint16(tiff, false);
          if (bo !== 0x4949 && bo !== 0x4d4d) return null;
          const le = bo === 0x4949;
          if (view.getUint16(tiff + 2, le) !== 42) return null;
          const ifd0 = tiff + view.getUint32(tiff + 4, le);
          if (ifd0 + 2 > view.byteLength) return null;

          const entries = view.getUint16(ifd0, le);
          let gpsIfd = 0;
          for (let i = 0; i < entries; i++) {
            const e = ifd0 + 2 + i * 12;
            if (e + 12 > view.byteLength) break;
            if (view.getUint16(e, le) === 0x8825) {
              gpsIfd = tiff + view.getUint32(e + 8, le);
              break;
            }
          }
          if (!gpsIfd || gpsIfd + 2 > view.byteLength) return null;

          const gpsEntries = view.getUint16(gpsIfd, le);
          let latRef = '';
          let lngRef = '';
          let latDms: [number, number, number] | null = null;
          let lngDms: [number, number, number] | null = null;

          const readDms = (valOffset: number): [number, number, number] | null => {
            const p = tiff + valOffset;
            if (p + 24 > view.byteLength) return null;
            const out: number[] = [];
            for (let k = 0; k < 3; k++) {
              const num = view.getUint32(p + k * 8, le);
              const den = view.getUint32(p + k * 8 + 4, le);
              if (!den) return null;
              out.push(num / den);
            }
            return [out[0], out[1], out[2]];
          };

          for (let i = 0; i < gpsEntries; i++) {
            const e = gpsIfd + 2 + i * 12;
            if (e + 12 > view.byteLength) break;
            const tag = view.getUint16(e, le);
            if (tag === 0x0001) latRef = String.fromCharCode(view.getUint8(e + 8));
            else if (tag === 0x0003) lngRef = String.fromCharCode(view.getUint8(e + 8));
            else if (tag === 0x0002) latDms = readDms(view.getUint32(e + 8, le));
            else if (tag === 0x0004) lngDms = readDms(view.getUint32(e + 8, le));
          }

          if (!latDms || !lngDms) return null;
          let lat = latDms[0] + latDms[1] / 60 + latDms[2] / 3600;
          let lng = lngDms[0] + lngDms[1] / 60 + lngDms[2] / 3600;
          if (latRef === 'S') lat = -lat;
          if (lngRef === 'W') lng = -lng;
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          if ((lat === 0 && lng === 0) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
          return wgs84ToGcj02(lat, lng);
        }
      }
      offset += segLen;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 前端压缩：长边不超过 maxSize，输出 JPEG，减少上传流量并剥离 EXIF。
 * 旧版 WebView 可能没有 createImageBitmap（直接调用会同步抛 TypeError，
 * .catch 接不住），此时回退到 Image 解码；两种方式都失败时明确报错，
 * 绝不把带 EXIF/GPS 的原图当作 photo.jpg 上传。
 */
export async function compressImage(file: Blob, maxSize = 1600, quality = 0.85): Promise<Blob> {
  const bitmap =
    typeof createImageBitmap === 'function' ? await createImageBitmap(file).catch(() => null) : null;
  let source: CanvasImageSource;
  let srcW: number;
  let srcH: number;
  let objectUrl = '';
  if (bitmap) {
    source = bitmap;
    srcW = bitmap.width;
    srcH = bitmap.height;
  } else {
    objectUrl = URL.createObjectURL(file);
    const img = await loadImage(objectUrl).catch(() => null);
    if (!img) {
      URL.revokeObjectURL(objectUrl);
      throw new Error('这张照片无法读取（可能是 HEIC 等格式），请换一张 JPG/PNG 照片再试');
    }
    source = img;
    srcW = img.naturalWidth;
    srcH = img.naturalHeight;
  }
  try {
    const scale = Math.min(1, maxSize / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(source, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality),
    );
    if (!blob) throw new Error('照片压缩失败，请换一张照片再试');
    return blob;
  } finally {
    bitmap?.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}
