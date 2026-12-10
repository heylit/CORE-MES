import { afterEach, describe, expect, it, vi } from 'vitest';
import { altYol } from './glif.ts';
import { glifDuzelt } from './ocr.ts';
import { pdfAltYollar, type PdfBelgesi } from './pdf.ts';

// OCR'dan sonra harf şekilleriyle düzeltme kapısı (4346). pdf.js yerine sahte alt yollar.
vi.mock('./pdf.ts', () => ({ pdfAltYollar: vi.fn(), pdfBolge: vi.fn() }));
const altYollar = vi.mocked(pdfAltYollar);
const P = { w: 1000, h: 800, scale: 2, ink: null };
const pdf = {} as PdfBelgesi;
const oge = (s: string, x: number, conf: number) => ({ s, x, y: 100, h: 28, a: 0, w: 22, conf, font: 'ocr' });
// İki harfli sözcük: "1" dik çizgi, "5" kıvrık çizgi (piksel).
const yollar = (x: number) => [altYol([x + 5, 80, x + 5, 100]), altYol([x + 22, 80, x + 12, 80, x + 12, 89, x + 22, 92, x + 12, 100])];
afterEach(() => { altYollar.mockReset(); });

describe('harf şekli kapısı', () => {
  it('alt yol yoksa OCR okuması aynen döner', async () => {
    altYollar.mockResolvedValue([]);
    const l = [oge('15', 100, 90)];
    expect(await glifDuzelt(pdf, 1, P, l)).toBe(l);
  });
  it('çizim komutları alınamazsa hata yutulur, OCR okuması aynen döner', async () => {
    altYollar.mockRejectedValue(new Error('bozuk akış'));
    const uyari = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const l = [oge('15', 100, 90)];
    expect(await glifDuzelt(pdf, 1, P, l)).toBe(l);
    expect(uyari).toHaveBeenCalled();
    uyari.mockRestore();
  });
  it('alt yollar varsa yanlış okunan sözcük düzelir; büyük alt yol sınırı sayfanın kısa kenarından', async () => {
    altYollar.mockResolvedValue([...yollar(100), ...yollar(300), ...yollar(500)]);
    const l = await glifDuzelt(pdf, 1, P, [oge('15', 100, 90), oge('15', 300, 90), oge('IS', 500, 50)]);
    expect(l.map((o) => o.s)).toEqual(['15', '15', '15']);
    expect(altYollar).toHaveBeenCalledWith(pdf, 1, 2, 20);
  });
});
