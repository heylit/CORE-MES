import { afterEach, describe, expect, it, vi } from 'vitest';
import { ocrBolge, type ocrGoruntu } from './ocr.ts';
import { olcuOnerileri, type MetinOgesi } from './okuma.ts';
import { pdfAltYollar, pdfBolge, type PdfBelgesi } from './pdf.ts';

// Bölge okumasının seçim sırası ve istifli toleransın ayrı okunması (4346 D3, D3b). pdf.js ve OCR yerine sahte görüntü ve sahte okuyucu:
// sahte görüntü hangi sayfa kutusundan çizildiğini taşır, okuyucu kutuya göre sözcük döner.
vi.mock('./pdf.ts', () => ({ pdfAltYollar: vi.fn(), pdfBolge: vi.fn() }));
const bolge = vi.mocked(pdfBolge);
vi.mocked(pdfAltYollar).mockResolvedValue([]);
afterEach(() => { bolge.mockReset(); });

const P = { w: 3000, h: 2000, scale: 2, ink: null };
const pdf = {} as PdfBelgesi;
// Bölge sayfa pikselinde; içinde "20" (yazı 30 px) ve sağında üstte "+0.1", altta "-0.05" (yazı 13 px).
const KUTU = [1000, 1000, 160, 64] as const;
type Dikdortgen = [x: number, y: number, w: number, h: number];
const SAYI: Dikdortgen[] = [[1010, 1017, 18, 30], [1032, 1017, 18, 30]];
const UST: Dikdortgen[] = [[1062, 1012, 9, 9], [1074, 1010, 8, 13], [1085, 1010, 8, 13], [1096, 1010, 8, 13]];
const ALT: Dikdortgen[] = [[1062, 1038, 9, 3], [1074, 1033, 8, 13], [1085, 1033, 8, 13], [1096, 1033, 8, 13], [1107, 1033, 8, 13]];
type SahteGoruntu = ImageData & { kutu: readonly number[]; f: number };

function ciz(kutu: readonly number[], f: number, murekkep: readonly Dikdortgen[]): SahteGoruntu {
  const w = Math.max(1, Math.round(kutu[2]! * f)), h = Math.max(1, Math.round(kutu[3]! * f)), data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (const [x, y, dw, dh] of murekkep) {
    for (let j = Math.floor((y - kutu[1]!) * f); j < Math.ceil((y + dh - kutu[1]!) * f); j++) {
      for (let i = Math.floor((x - kutu[0]!) * f); i < Math.ceil((x + dw - kutu[0]!) * f); i++) {
        if (i < 0 || j < 0 || i >= w || j >= h) continue;
        const k = (j * w + i) * 4; data[k] = data[k + 1] = data[k + 2] = 0;
      }
    }
  }
  return { width: w, height: h, data, colorSpace: 'srgb', kutu, f } as unknown as SahteGoruntu;
}
bolge.mockImplementation(() => Promise.resolve({ img: ciz(KUTU, 1, []), f: 1 }));
const sahneyiKur = () => bolge.mockImplementation((_p, _n, _s, kutu, f = 1) => Promise.resolve({ img: ciz(kutu, f, [...SAYI, ...UST, ...ALT]), f }));

// Sözcük sayfa pikselinde verilir, okuyucu görüntü pikseline çevirip döner (ocrGoruntu gibi: x sol, y taban çizgisi, h yazı boyu).
const sozcuk = (s: string, ds: readonly Dikdortgen[]): MetinOgesi => {
  const x0 = Math.min(...ds.map((d) => d[0])), x1 = Math.max(...ds.map((d) => d[0] + d[2])), y1 = Math.max(...ds.map((d) => d[1] + d[3]));
  const h = Math.max(...ds.map((d) => d[3]));
  return { s, x: x0, y: y1, w: x1 - x0, h: h / 0.72, a: 0, font: 'ocr' };
};
const merkezIcinde = (o: MetinOgesi, k: readonly number[]) => {
  const cx = o.x + o.w / 2, cy = o.y - o.h * 0.35;
  return cx >= k[0]! && cx <= k[0]! + k[2]! && cy >= k[1]! && cy <= k[1]! + k[3]!;
};
// Okuyucu: bölge görüntüsünde bolgeSozcukleri, parça görüntüsünde merkezi parçanın içinde kalan parcaSozcukleri.
function okuyucu(bolgeSozcukleri: (f: number) => MetinOgesi[], parcaSozcukleri: MetinOgesi[]) {
  const cagri: string[] = [];
  const oku = vi.fn((img: ImageData) => {
    const { kutu, f } = img as SahteGoruntu, esit = kutu.every((v, i) => v === KUTU[i]);
    cagri.push(esit ? 'bolge' : 'parca');
    // "+0.1"in ± yeniden okuması (geniş kutu) alt sapmayı da görür; OCR ikisini tek satır okuyabilir ("-0.05 +0.1").
    const ust = parcaSozcukleri[1], ikisi = parcaSozcukleri.length === 3 && !!ust && merkezIcinde(ust, kutu) && kutu[2]! > 3 * ust.w;
    const l = esit ? bolgeSozcukleri(f) : ikisi ? [sozcuk('-0.05', [[1040, 1010, 18, 13]]), sozcuk('+0.1', UST.slice(1))]
      : parcaSozcukleri.filter((o) => merkezIcinde(o, kutu));
    return Promise.resolve(l.map((o) => ({ ...o, x: (o.x - kutu[0]!) * f, y: (o.y - kutu[1]!) * f, w: o.w * f, h: o.h * f, conf: 90 })));
  });
  return { oku: oku as unknown as typeof ocrGoruntu, cagri };
}
const oneriler = (l: MetinOgesi[]) => olcuOnerileri(l, 'm', { w: P.w, h: P.h, ink: null, ocr: true, region: true }).map((p) => p.raw);

describe('bölge okuması seçimi (4346 D3)', () => {
  it('ilk çarpanda ölçü çıkmazsa sonraki çarpan denenir; ölçü çıkan ilk okumada durulur', async () => {
    bolge.mockImplementation((_p, _n, _s, kutu, f = 1) => Promise.resolve({ img: ciz(kutu, f, []), f }));
    let sira = 0;
    const { oku, cagri } = okuyucu(() => (sira++ === 0 ? [] : [sozcuk('R5', SAYI)]), []);
    const l = await ocrBolge(pdf, 1, P, KUTU, null, oku);
    expect(oneriler(l)).toEqual(['R5']);
    expect(cagri.filter((c) => c === 'bolge')).toHaveLength(2);
  });
  it('ilk çarpanda ölçü çıkarsa ikinci çarpan okunmaz', async () => {
    bolge.mockImplementation((_p, _n, _s, kutu, f = 1) => Promise.resolve({ img: ciz(kutu, f, []), f }));
    const { oku, cagri } = okuyucu(() => [sozcuk('R5', SAYI)], []);
    await ocrBolge(pdf, 1, P, KUTU, null, oku);
    expect(cagri.filter((c) => c === 'bolge')).toHaveLength(1);
  });
  it('hiçbir çarpanda ölçü çıkmazsa eşitlikte ilk okuma (yazı boyuna göre çarpan) kalır', async () => {
    bolge.mockImplementation((_p, _n, _s, kutu, f = 1) => Promise.resolve({ img: ciz(kutu, f, []), f }));
    let sira = 0;
    const { oku } = okuyucu(() => [sozcuk(sira++ === 0 ? 'KAPLAMA' : 'KESKIN', SAYI)], []);
    const l = await ocrBolge(pdf, 1, P, KUTU, null, oku);
    expect(l.map((o) => o.s)).toEqual(['KAPLAMA']);
  });
});

describe('istifli tolerans ayrı okunur (4346 D3b)', () => {
  const parcalar = [sozcuk('20', SAYI), sozcuk('+0.1', UST.slice(1)), sozcuk('-0.05', ALT.slice(1))];
  it('bölge okuması sapmaları karıştırınca sayı ve iki sapma ayrı okunup istif birleşir', async () => {
    sahneyiKur();
    const { oku, cagri } = okuyucu(() => [sozcuk('20', SAYI), sozcuk('3-1', [...UST, ...ALT])], parcalar);
    const l = await ocrBolge(pdf, 1, P, KUTU, null, oku);
    expect(oneriler(l)).toContain('20 +0.1/-0.05');
    expect(l.some((o) => o.s === '3-1')).toBe(false);
    expect(cagri.filter((c) => c === 'parca').length).toBeGreaterThanOrEqual(3);
  });
  it('ayrı okuma istif çıkarmazsa bölge okuması aynen kalır', async () => {
    sahneyiKur();
    const { oku } = okuyucu(() => [sozcuk('20', SAYI), sozcuk('3-1', [...UST, ...ALT])], [sozcuk('20', SAYI), sozcuk('+0.1', UST.slice(1))]);
    const l = await ocrBolge(pdf, 1, P, KUTU, null, oku);
    expect(l.map((o) => o.s).sort()).toEqual(['20', '3-1']);
  });
  it('parça okunamazsa bölge okumasının o kutudaki sözcüğü kullanılır (tek rakam)', async () => {
    sahneyiKur();
    const { oku } = okuyucu(() => [sozcuk('20', SAYI), sozcuk('3-1', [...UST, ...ALT])], parcalar.slice(1));
    const l = await ocrBolge(pdf, 1, P, KUTU, null, oku);
    expect(oneriler(l)).toContain('20 +0.1/-0.05');
  });
  it('mürekkepte istif yoksa parça okuması yapılmaz', async () => {
    bolge.mockImplementation((_p, _n, _s, kutu, f = 1) => Promise.resolve({ img: ciz(kutu, f, SAYI), f }));
    const { oku, cagri } = okuyucu(() => [sozcuk('20', SAYI)], parcalar);
    await ocrBolge(pdf, 1, P, KUTU, null, oku);
    expect(cagri.filter((c) => c === 'parca')).toHaveLength(0);
  });
});
