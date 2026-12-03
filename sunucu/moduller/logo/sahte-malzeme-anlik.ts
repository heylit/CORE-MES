import type { SahteKopru } from './sahte-kopru.ts';

// 4172-7 sahte köprü: tek kartın birim ve ambar stoğu (ORN- veri). Kart `kartlar`da yoksa 404 (yardımcı gibi).
export interface SahteMalzemeAnlik {
  kartlar: Map<string, { birimler: unknown[]; stok: unknown[] }>;
  durum: number;
  istenenler: string[];
}

const YOL = /^\/api\/Material\/([^/]+)\/(units|stock)$/;

export function sahteMalzemeAnlikKur(s: SahteKopru): SahteMalzemeAnlik {
  const z: SahteMalzemeAnlik = { kartlar: new Map(), durum: 200, istenenler: [] };
  s.ekUclar.push((i, yanit) => {
    const m = i.yontem === 'GET' ? YOL.exec(i.yol) : null;
    if (m === null) return false;
    z.istenenler.push(i.yol);
    const kart = z.kartlar.get(decodeURIComponent(m[1] ?? ''));
    if (z.durum !== 200) yanit(z.durum, { success: false, logicalRef: 0, error: 'ORN sahte hata', validate: null });
    else if (kart === undefined) yanit(404, { success: false, logicalRef: 0, error: 'Item not found', validate: null });
    else yanit(200, m[2] === 'units' ? kart.birimler : kart.stok);
    return true;
  });
  return z;
}
