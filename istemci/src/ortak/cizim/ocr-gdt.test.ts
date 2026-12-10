import { afterEach, describe, expect, it, vi } from 'vitest';
import { gdtOku, type ocrGoruntu } from './ocr.ts';
import { olcuOnerileri, type MetinOgesi } from './okuma.ts';
import { pdfBolge, type PdfBelgesi } from './pdf.ts';

// Geometrik tolerans çerçevesinin hücre hücre okunması (4346 D4). Sayfa mürekkebi sentetik; pdf.js ve OCR yerine sahte görüntü ve sahte
// okuyucu: görüntü hangi sayfa kutusundan çizildiğini taşır, okuyucu kutuya göre sözcük döner.
vi.mock('./pdf.ts', () => ({ pdfAltYollar: vi.fn(), pdfBolge: vi.fn() }));
const bolge = vi.mocked(pdfBolge);
bolge.mockImplementation((_p, _n, _s, kutu, f = 1) => Promise.resolve({ img: { width: 1, height: 1, data: new Uint8ClampedArray(4), kutu, f } as unknown as ImageData, f }));
afterEach(() => { bolge.mockClear(); });

// Sayfa yüksekliği tablo bulucunun satır aralığı sınırına (yüksekliğin %6sı) çerçeve yüksekliğini sığdırır.
const W = 800, H = 1000, pdf = {} as PdfBelgesi;
function sayfa(sembol: 'konum' | 'harf' | 'yok', tablo = false): Uint8Array {
  const b = new Uint8Array(W * H);
  const nokta = (x: number, y: number) => { for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) b[(Math.round(y) + j) * W + Math.round(x) + i] = 1; };
  const cizgi = (x0: number, y0: number, x1: number, y1: number) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2); for (let t = 0; t <= n; t++) nokta(x0 + (x1 - x0) * t / n, y0 + (y1 - y0) * t / n); };
  // Çerçeve x 100..300, y 100..150: hücreler 50 (sembol), 90 (tolerans), 30, 30 (datum).
  cizgi(100, 100, 300, 100); cizgi(100, 150, 300, 150); for (const x of [100, 150, 240, 270, 300]) cizgi(x, 100, x, 150);
  if (sembol === 'konum') {
    for (let t = 0; t < 120; t++) nokta(125 + 12 * Math.cos(t * Math.PI / 60), 125 + 12 * Math.sin(t * Math.PI / 60));
    cizgi(109, 125, 141, 125); cizgi(125, 109, 125, 141);
  }
  if (sembol === 'harf') { cizgi(112, 140, 125, 110); cizgi(125, 110, 138, 140); cizgi(118, 128, 132, 128); }
  // Antet benzeri tablo: çerçeve tablonun bir satırı, üstünde ve altında aynı uçlarda satırlar.
  if (tablo) { for (const y of [50, 75, 175, 200]) cizgi(100, y, 300, y); cizgi(100, 50, 100, 200); cizgi(300, 50, 300, 200); }
  return b;
}
const P = (ink: Uint8Array | null) => ({ w: W, h: H, scale: 2, ink });
const oge = (s: string, x: number, y: number, w = 20): MetinOgesi & { conf: number } => ({ s, x, y, w, h: 20, a: 0, conf: 90, font: 'ocr' });

// Okuyucu: tolerans hücresi kutusunda tolerans, tolerans hücresinden çerçeve sonuna uzanan kutuda bütün satır.
function okuyucu(tolerans: string | null, satir: [string, number, number?][]) {
  const oku = vi.fn((img: ImageData) => {
    const { kutu, f } = img as unknown as { kutu: number[]; f: number }, sag = kutu[0]! + kutu[2]!;
    const l = sag < 245 ? (tolerans ? [oge(tolerans, 160, 135, 60)] : []) : satir.map(([s, x, w = 12]) => oge(s, x, 135, w));
    return Promise.resolve(l.map((o) => ({ ...o, x: (o.x - kutu[0]!) * f, y: (o.y - kutu[1]!) * f, w: o.w * f, h: o.h * f })));
  });
  return oku as unknown as typeof ocrGoruntu;
}
const ILK = [oge('@0.05', 160, 135, 60), oge('AB', 245, 135, 40), oge('52', 500, 300)];
// "|B" sözcüğü ayraçtan başlar: sol ucu üçüncü hücrede, ortası dördüncüde.
const SATIR: [string, number, number?][] = [['Ø0.05', 160], ['A', 249], ['|B', 266]];

describe('GD&T çerçevesi hücre hücre (4346 D4)', () => {
  it('sembol şekilden, tolerans ve datumlar hücrelerden; çerçevedeki OCR sözcükleri düşer', async () => {
    const l = await gdtOku(pdf, 1, P(sayfa('konum')), ILK, okuyucu('Ø0.05', SATIR));
    expect(l.map((o) => o.s).sort()).toEqual(['52', '⌖ Ø0.05 A B']);
    const o = olcuOnerileri(l, 'm', { w: W, h: H, ink: null, ocr: true }).find((p) => p.kind === 'gdt');
    expect(o?.l).toBe('Konum');
    expect(o?.why).toContain('çerçeve hücrelerinden');
    expect(o?.conf).toBeLessThanOrEqual(0.59);
  });
  it('ayraç üstünden tek sözcük okunan iki datum harf yerine göre ayrılır ("A|B")', async () => {
    const l = await gdtOku(pdf, 1, P(sayfa('konum')), ILK, okuyucu('Ø0.05', [['Ø0.05', 160], ['A|B', 248, 40]]));
    expect(l.map((o) => o.s)).toContain('⌖ Ø0.05 A B');
  });
  it('sembol tanınmazsa çerçevenin OCR okuması kalır, hücre okunmaz', async () => {
    const oku = okuyucu('Ø0.05', SATIR);
    expect(await gdtOku(pdf, 1, P(sayfa('harf')), ILK, oku)).toBe(ILK);
    expect(oku).not.toHaveBeenCalled();
  });
  it('tolerans ya da bir datum okunamazsa OCR okuması kalır', async () => {
    expect((await gdtOku(pdf, 1, P(sayfa('konum')), ILK, okuyucu(null, SATIR))).map((o) => o.s)).toEqual(ILK.map((o) => o.s));
    expect((await gdtOku(pdf, 1, P(sayfa('konum')), ILK, okuyucu('Ø0.05', [['Ø0.05', 160], ['A', 249]]))).map((o) => o.s)).toEqual(ILK.map((o) => o.s));
  });
  it('tolerans hücresi ilk çarpanda okunmazsa iki kat çarpanla okunur', async () => {
    let n = 0;
    const tek = okuyucu('Ø0.05', SATIR), oku = vi.fn((img: ImageData, opt) => {
      const sag = (img as unknown as { kutu: number[] }).kutu;
      if (sag[0]! + sag[2]! < 245 && n++ === 0) return Promise.resolve([]);
      return tek(img, opt);
    }) as unknown as typeof ocrGoruntu;
    expect((await gdtOku(pdf, 1, P(sayfa('konum')), ILK, oku)).map((o) => o.s)).toContain('⌖ Ø0.05 A B');
    expect(bolge.mock.calls.filter((c) => c[3][0]! + c[3][2]! < 245).map((c) => c[4])).toHaveLength(2);
  });
  it('büyük tablonun içindeki çerçeve, bölge dışındaki çerçeve ve mürekkepsiz sayfa okunmaz', async () => {
    expect(await gdtOku(pdf, 1, P(sayfa('konum', true)), ILK, okuyucu('Ø0.05', SATIR))).toBe(ILK);
    expect(await gdtOku(pdf, 1, P(sayfa('konum')), ILK, okuyucu('Ø0.05', SATIR), [400, 0, 300, 400])).toBe(ILK);
    expect(await gdtOku(pdf, 1, P(null), ILK, okuyucu('Ø0.05', SATIR))).toBe(ILK);
  });
  it('çerçevenin altındaki ikinci çizgi onu tablo yapmaz', async () => {
    const ink = sayfa('konum');
    for (let x = 100; x <= 300; x++) ink[156 * W + x] = ink[157 * W + x] = 1;
    expect((await gdtOku(pdf, 1, P(ink), ILK, okuyucu('Ø0.05', SATIR))).map((o) => o.s)).toContain('⌖ Ø0.05 A B');
  });
  it('bölge çerçeveyi kapsayınca okunur', async () => {
    expect((await gdtOku(pdf, 1, P(sayfa('konum')), ILK, okuyucu('Ø0.05', SATIR), [80, 80, 240, 90])).map((o) => o.s)).toContain('⌖ Ø0.05 A B');
  });
});
