// 模块级 SVG Data-URI 缓存，避免地图平移/缩放触发聚合更新时重复编码 SVG
const svgCache = new Map<string, string>();

function cached(key: string, build: () => string): string {
  let hit = svgCache.get(key);
  if (!hit) {
    hit = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(build())}`;
    svgCache.set(key, hit);
  }
  return hit;
}

export function pinSvg(color: string): string {
  return cached(`pin:${color}`, () =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="46" viewBox="0 0 36 46"><path d="M18 45s15-15.6 15-27A15 15 0 0 0 3 18c0 11.4 15 27 15 27z" fill="${color}" stroke="#fff" stroke-width="3"/><circle cx="18" cy="18" r="6" fill="#fff"/></svg>`,
  );
}

export function clusterSvg(label: string, color: string, size: number): string {
  return cached(`cl:${label}:${color}:${size}`, () => {
    const r = size / 2;
    const inner = r - 5;
    const fontSize = label.length >= 3 ? 12 : label.length === 2 ? 13 : 14;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${r}" cy="${r}" r="${r}" fill="${color}" fill-opacity="0.24"/><circle cx="${r}" cy="${r}" r="${inner}" fill="${color}" stroke="#fff" stroke-width="2.5"/><text x="${r}" y="${r + 0.5}" text-anchor="middle" dominant-baseline="central" fill="#fff" font-family="system-ui,-apple-system,sans-serif" font-size="${fontSize}" font-weight="700">${label}</text></svg>`;
  });
}

export function meDotSvg(): string {
  return cached('me', () =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22"><circle cx="11" cy="11" r="8" fill="#2563eb" stroke="#fff" stroke-width="3"/></svg>`,
  );
}

export function routeEndpointSvg(kind: 'origin' | 'destination'): string {
  return cached(`ep:${kind}`, () => {
    const color = kind === 'origin' ? '#10b981' : '#1677ff';
    const text = kind === 'origin' ? '起' : '终';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="42" viewBox="0 0 34 42"><path d="M17 41s14-14.2 14-24.5A14 14 0 0 0 3 16.5C3 26.8 17 41 17 41z" fill="${color}" stroke="#fff" stroke-width="2.5"/><text x="17" y="17.5" text-anchor="middle" dominant-baseline="central" fill="#fff" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="700">${text}</text></svg>`;
  });
}

/** 路线沿途高亮路障编号气泡：critical 用高对比猩红光环，normal 用醒目琥珀色光环 */
export function routeObstacleSvg(index: number, critical: boolean): string {
  const label = index > 99 ? '!' : String(index);
  return cached(`obs:${label}:${critical ? 'c' : 'n'}`, () => {
    const color = critical ? '#dc2626' : '#d97706';
    const ring = critical ? '#ef4444' : '#f59e0b';
    const size = critical ? 44 : 38;
    const r = size / 2;
    const inner = r - 6;
    const fontSize = label.length >= 2 ? 12 : 14;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${r}" cy="${r}" r="${r}" fill="${ring}" fill-opacity="0.28"/><circle cx="${r}" cy="${r}" r="${inner}" fill="${color}" stroke="#fff" stroke-width="2.5"/><text x="${r}" y="${r + 0.5}" text-anchor="middle" dominant-baseline="central" fill="#fff" font-family="system-ui,-apple-system,sans-serif" font-size="${fontSize}" font-weight="800">${label}</text></svg>`;
  });
}
