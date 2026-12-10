import { describe, expect, it } from 'vitest';
import { donukKutuGeri, murekkepParcalari, saatYonunde, yiginBolmesi, type Kutu } from './yigin.ts';

// Sentetik mürekkep: her "harf" dolu bir dikdörtgen (rakam), eksi yassı bir çubuk.
function resim(w: number, h: number, kutular: readonly Kutu[]): Uint8Array {
  const b = new Uint8Array(w * h);
  for (const [x, y, kw, kh] of kutular) for (let j = y; j < y + kh; j++) for (let i = x; i < x + kw; i++) b[j * w + i] = 1;
  return b;
}
const harfler = (x: number, y: number, n: number, gen: number, yuk: number, ara: number): Kutu[] =>
  Array.from({ length: n }, (_, i) => [x + i * (gen + ara), y, gen, yuk] as Kutu);
// "20" (yükseklik 30) ve sağında "+0.1" üstte, "-0.05" altta (yükseklik 13).
const W = 200, Hh = 80;
const sayi = harfler(20, 25, 2, 18, 30, 4);
const ust = [[70, 20, 9, 9] as Kutu, ...harfler(82, 18, 3, 8, 13, 3)];
const alt = [[70, 46, 9, 3] as Kutu, ...harfler(82, 41, 4, 8, 13, 3)];
const kapsar = (k: Kutu, p: Kutu) => p[0] >= k[0] && p[1] >= k[1] && p[0] + p[2] <= k[0] + k[2] && p[1] + p[3] <= k[1] + k[3];

describe('istifli tolerans bölmesi (4346 D3b)', () => {
  it('ölçü, üst ve alt sapma ayrı kutulara düşer; kutular birbirine taşmaz', () => {
    const Y = yiginBolmesi(resim(W, Hh, [...sayi, ...ust, ...alt]), W, Hh);
    expect(Y).not.toBeNull();
    for (const p of sayi) expect(kapsar(Y!.sayi, p)).toBe(true);
    for (const p of ust) expect(kapsar(Y!.ust, p)).toBe(true);
    for (const p of alt) expect(kapsar(Y!.alt, p)).toBe(true);
    expect(Y!.sayi[0] + Y!.sayi[2]).toBeLessThanOrEqual(70);
    expect(Y!.ust[1] + Y!.ust[3]).toBeLessThanOrEqual(Y!.alt[1]);
  });

  it('eksi işareti (rakam boyunda olmayan şerit) alt sapmaya katılır', () => {
    const eksi: Kutu = [70, 50, 9, 3], alt2 = harfler(82, 45, 4, 8, 13, 3);
    const Y = yiginBolmesi(resim(W, Hh, [...sayi, ...ust, eksi, ...alt2]), W, Hh);
    expect(Y).not.toBeNull();
    expect(kapsar(Y!.alt, eksi)).toBe(true);
  });

  it('tek satır sapma (± ölçü), tek başına ölçü ve uzak küçük yazı istif sayılmaz', () => {
    expect(yiginBolmesi(resim(W, Hh, [...sayi, ...harfler(70, 25, 4, 16, 30, 3)]), W, Hh)).toBeNull();
    expect(yiginBolmesi(resim(W, Hh, sayi), W, Hh)).toBeNull();
    const uzak = [...ust, ...alt].map(([x, y, w, h]) => [x + 60, y, w, h] as Kutu);
    expect(yiginBolmesi(resim(W + 60, Hh, [...sayi, ...uzak]), W + 60, Hh)).toBeNull();
  });

  it('aynı boyda iki satır (iki ayrı ölçü) istif sayılmaz', () => {
    const iriUst = harfler(70, 10, 3, 16, 30, 3), iriAlt = harfler(70, 45, 3, 16, 30, 3);
    expect(yiginBolmesi(resim(W, 90, [...sayi, ...iriUst, ...iriAlt]), W, 90)).toBeNull();
  });

  it('ölçü çizgisi ve uzatma çizgisi yazıdan sayılmaz', () => {
    const cizgi: Kutu = [0, 60, 190, 2], uzatma: Kutu = [5, 0, 2, 78];
    const Y = yiginBolmesi(resim(W, Hh, [...sayi, ...ust, ...alt, cizgi, uzatma]), W, Hh);
    expect(Y).not.toBeNull();
    expect(Y!.sayi[0]).toBeGreaterThan(8);
  });

  it('dikey yazı döndürülünce aynı bölme bulunur, kutu asıl görüntüye geri çevrilir', () => {
    // Yatay resmi saat yönünün tersine çevirip dikey yazı üret (aşağıdan yukarı okunur), sonra saat yönünde döndürerek böl.
    const yat = resim(W, Hh, [...sayi, ...ust, ...alt]), dik = new Uint8Array(W * Hh);
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) dik[(W - 1 - x) * Hh + y] = yat[y * W + x]!;
    const Y = yiginBolmesi(saatYonunde(dik, Hh, W), W, Hh);
    expect(Y).not.toBeNull();
    const g = donukKutuGeri(Y!.sayi, W);
    // "20" dikey resimde x 25..55, y (W-1-62)..(W-1-20) aralığında.
    expect(g[0]).toBeLessThanOrEqual(25); expect(g[0] + g[2]).toBeGreaterThanOrEqual(55);
    expect(g[1]).toBeLessThanOrEqual(W - 1 - 62); expect(g[1] + g[3]).toBeGreaterThanOrEqual(W - 20);
  });

  it('ölçünün sonundaki ince "1" yığına katılmaz', () => {
    const yirmiBir: Kutu[] = [[20, 25, 18, 30], [42, 25, 4, 30]], ust2 = ust.map(([x, y, w, h]) => [x - 14, y, w, h] as Kutu), alt2 = alt.map(([x, y, w, h]) => [x - 14, y, w, h] as Kutu);
    const Y = yiginBolmesi(resim(W, Hh, [...yirmiBir, ...ust2, ...alt2]), W, Hh);
    expect(Y).not.toBeNull();
    expect(kapsar(Y!.sayi, yirmiBir[1]!)).toBe(true);
  });

  it('üç küçük satır istif sayılmaz', () => {
    const uc = [...harfler(70, 14, 3, 8, 11, 3), ...harfler(70, 30, 3, 8, 11, 3), ...harfler(70, 46, 3, 8, 11, 3)];
    expect(yiginBolmesi(resim(W, Hh, [...sayi, ...uc]), W, Hh)).toBeNull();
  });

  it('solda uzakta başka büyük yazı varsa düzen belirsiz sayılır', () => {
    const kaydir = (k: Kutu[]) => k.map(([x, y, w, h]) => [x + 40, y, w, h] as Kutu);
    expect(yiginBolmesi(resim(W + 40, Hh, [[0, 25, 18, 30], ...kaydir(sayi), ...kaydir(ust), ...kaydir(alt)]), W + 40, Hh)).toBeNull();
  });

  it('sağdaki uzatma çizgisi ve sapmalardan sağa uzanan ölçü çizgisi kutulara girmez', () => {
    const uzatma: Kutu = [180, 0, 2, 78], cizgi: Kutu = [70, 66, 90, 2];
    const Y = yiginBolmesi(resim(W, Hh, [...sayi, ...ust, ...alt, uzatma, cizgi]), W, Hh);
    expect(Y).not.toBeNull();
    expect(Y!.alt[1] + Y!.alt[3]).toBeLessThan(66);
  });

  it('ölçüyü saran kutu çerçevesi yazıdan sayılmaz', () => {
    const cerceve: Kutu[] = [[12, 6, 112, 2], [12, 60, 112, 2], [12, 6, 2, 56], [122, 6, 2, 56]];
    const Y = yiginBolmesi(resim(W, Hh, [...sayi, ...ust, ...alt, ...cerceve]), W, Hh);
    expect(Y).not.toBeNull();
    for (const p of sayi) expect(kapsar(Y!.sayi, p)).toBe(true);
  });

  it('alt satırın altındaki ayrık eksi işareti alt sapma kutusuna katılır', () => {
    const eksi: Kutu = [70, 58, 9, 3];
    const Y = yiginBolmesi(resim(W, Hh, [...sayi, ...ust, ...alt.slice(1), eksi]), W, Hh);
    expect(Y).not.toBeNull();
    expect(kapsar(Y!.alt, eksi)).toBe(true);
  });

  it('bağlı parçalar 8 komşulukla birleşir', () => {
    const b = new Uint8Array(16); b[0] = b[5] = b[10] = 1; b[3] = 1;
    expect(murekkepParcalari(b, 4, 4).map((p) => p.n).sort()).toEqual([1, 3]);
  });
});
