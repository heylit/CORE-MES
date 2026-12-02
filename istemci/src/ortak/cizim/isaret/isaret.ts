import type { Kutu } from './sayfa.ts';

// Çizim üzerine konan işaretlerin saf modeli (toplantı, 4129). Düzenleyici öğesinden farkı: işaret çizimi değiştirmez, örtmez ve
// karartmaz; yalnız gösterir. Koordinat sayfanın görünüm noktasındadır (sayfa.ts). Renk tasarım değişkeninin adıdır; ekran ve
// dondurulan kopya rengi aynı değişkenden okur.

export const ISARET_TURLERI = ['raptiye', 'ok', 'daire', 'cizgi', 'yazi'] as const;
export type IsaretTuru = (typeof ISARET_TURLERI)[number];

export const ISARET_RENKLERI = ['stop', 'hazard', 'run', 'done', 'ink'] as const;
export type IsaretRengi = (typeof ISARET_RENKLERI)[number];
export const ISARET_RENK_ADI: Readonly<Record<IsaretRengi, string>> = {
  stop: 'Kırmızı', hazard: 'Sarı', run: 'Yeşil', done: 'Mavi', ink: 'Koyu',
};
export const ISARET_TURU_ADI: Readonly<Record<IsaretTuru, string>> = {
  raptiye: 'Raptiye', ok: 'Ok', daire: 'Daire', cizgi: 'Serbest çizgi', yazi: 'Yazı',
};

export type Nokta = readonly [number, number];
export type Isaret =
  | { tur: 'raptiye'; x: number; y: number; renk: IsaretRengi }
  | { tur: 'ok'; x0: number; y0: number; x1: number; y1: number; renk: IsaretRengi }
  | ({ tur: 'daire'; renk: IsaretRengi } & Kutu)
  | { tur: 'cizgi'; noktalar: readonly Nokta[]; renk: IsaretRengi }
  | { tur: 'yazi'; x: number; y: number; metin: string; renk: IsaretRengi };

export const ISARET_EN_KUCUK = 4;
export const ISARET_YAZI_EN_UZUN = 200;
export const ISARET_YAZI_BOYU = 14;
export const CIZGI_EN_COK_NOKTA = 500;
// Serbest çizgide bu kadar yakın ardışık noktalar tek nokta sayılır; sunucuya giden veri küçük kalır.
export const CIZGI_SIKLIK = 2;

const sayiMi = (n: number): boolean => Number.isFinite(n);

// Kaydetmeden önce denetlenir: ölçüsüz daire, kısa ok, boş yazı, bilinmeyen renk kayda girmez.
export function isaretReddi(i: Isaret): string | null {
  if (!(ISARET_RENKLERI as readonly string[]).includes(i.renk)) return 'Renk geçersiz.';
  switch (i.tur) {
    case 'raptiye':
      return sayiMi(i.x) && sayiMi(i.y) ? null : 'Yer geçersiz.';
    case 'ok':
      if (![i.x0, i.y0, i.x1, i.y1].every(sayiMi)) return 'Yer geçersiz.';
      return Math.hypot(i.x1 - i.x0, i.y1 - i.y0) < ISARET_EN_KUCUK ? 'Ok çok kısa.' : null;
    case 'daire':
      if (![i.x, i.y, i.g, i.y2].every(sayiMi)) return 'Yer geçersiz.';
      return i.g >= ISARET_EN_KUCUK && i.y2 >= ISARET_EN_KUCUK ? null : 'Daire çok küçük.';
    case 'cizgi': {
      if (i.noktalar.length < 2) return 'Çizgi çok kısa.';
      if (i.noktalar.length > CIZGI_EN_COK_NOKTA) return `Çizgi en çok ${String(CIZGI_EN_COK_NOKTA)} nokta olabilir.`;
      if (!i.noktalar.every(([x, y]) => sayiMi(x) && sayiMi(y))) return 'Yer geçersiz.';
      return cizgiUzunlugu(i.noktalar) < ISARET_EN_KUCUK ? 'Çizgi çok kısa.' : null;
    }
    case 'yazi':
      if (!sayiMi(i.x) || !sayiMi(i.y)) return 'Yer geçersiz.';
      if (i.metin.trim() === '') return 'Yazı boş.';
      return i.metin.length > ISARET_YAZI_EN_UZUN ? `Yazı en çok ${String(ISARET_YAZI_EN_UZUN)} karakter olabilir.` : null;
  }
}

export function cizgiUzunlugu(n: readonly Nokta[]): number {
  let t = 0;
  for (let k = 1; k < n.length; k++) t += Math.hypot(n[k]![0] - n[k - 1]![0], n[k]![1] - n[k - 1]![1]);
  return t;
}

// Serbest çizgiye yeni nokta eklenir; son noktaya CIZGI_SIKLIK'tan yakınsa eklenmez.
export function cizgiyeEkle(n: readonly Nokta[], x: number, y: number): Nokta[] {
  const son = n.at(-1);
  if (son && Math.hypot(x - son[0], y - son[1]) < CIZGI_SIKLIK) return [...n];
  return [...n, [x, y]];
}

// Yazının kutusu tuvalsiz ölçülür (karakter başına yaklaşık genişlik); seçim ve dokunma için yeter, çizim kendi ölçüsüyle yazar.
const yaziKutusu = (i: Extract<Isaret, { tur: 'yazi' }>): Kutu =>
  ({ x: i.x, y: i.y, g: Math.max(ISARET_YAZI_BOYU, i.metin.length * ISARET_YAZI_BOYU * 0.6), y2: ISARET_YAZI_BOYU * 1.25 });

// Raptiyenin ucu (x, y) noktasıdır; gövdesi ucun üstünde durur.
export const RAPTIYE_BOY = 26;

export function isaretKutusu(i: Isaret): Kutu {
  switch (i.tur) {
    case 'raptiye': return { x: i.x - RAPTIYE_BOY / 2.6, y: i.y - RAPTIYE_BOY, g: (RAPTIYE_BOY / 2.6) * 2, y2: RAPTIYE_BOY };
    case 'ok': return { x: Math.min(i.x0, i.x1), y: Math.min(i.y0, i.y1), g: Math.abs(i.x1 - i.x0), y2: Math.abs(i.y1 - i.y0) };
    case 'daire': return { x: i.x, y: i.y, g: i.g, y2: i.y2 };
    case 'cizgi': {
      const xs = i.noktalar.map((n) => n[0]), ys = i.noktalar.map((n) => n[1]);
      const x = Math.min(...xs), y = Math.min(...ys);
      return { x, y, g: Math.max(...xs) - x, y2: Math.max(...ys) - y };
    }
    case 'yazi': return yaziKutusu(i);
  }
}

// Dokunma payı sayfa noktasıdır; çağıran yakınlığa böler (ekranda sabit parmak boyu).
export function isaretIcindeMi(i: Isaret, x: number, y: number, pay = 6): boolean {
  const k = isaretKutusu(i);
  return x >= k.x - pay && x <= k.x + k.g + pay && y >= k.y - pay && y <= k.y + k.y2 + pay;
}

// Üstte çizilen (listede sonraki) işaret önce bulunur.
export function isaretBul(liste: readonly Isaret[], x: number, y: number, pay = 6): number | null {
  for (let k = liste.length - 1; k >= 0; k--) if (isaretIcindeMi(liste[k]!, x, y, pay)) return k;
  return null;
}

export function isaretKaydir(i: Isaret, dx: number, dy: number): Isaret {
  switch (i.tur) {
    case 'ok': return { ...i, x0: i.x0 + dx, y0: i.y0 + dy, x1: i.x1 + dx, y1: i.y1 + dy };
    case 'cizgi': return { ...i, noktalar: i.noktalar.map(([x, y]) => [x + dx, y + dy] as const) };
    case 'raptiye': case 'daire': case 'yazi': return { ...i, x: i.x + dx, y: i.y + dy };
  }
}
