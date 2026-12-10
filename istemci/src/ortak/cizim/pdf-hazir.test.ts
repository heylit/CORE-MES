import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OKUMA_VARSAYILANI, ayarDuzelt, ocrGerekir } from './kurallar.ts';
import type { MetinOgesi } from './okuma.ts';

const pdf = vi.hoisted(() => ({ ac: vi.fn(), ciz: vi.fn(), birakilan: 0 }));
vi.mock('./pdf.ts', () => ({ pdfAc: pdf.ac, pdfCiz: pdf.ciz }));
vi.mock('./model.ts', () => ({ dosyaOzeti: async () => 'ozet1' }));

const { pdfHazirla, pdfKaydiAnahtari, saklananiAc, sayfaKaydi } = await import('./pdf-hazir.ts');

// 4x2 piksellik sayfa: sol yarı siyah, sağ yarı beyaz; metin katmanı yok.
function sayfa() {
  const data = new Uint8ClampedArray(4 * 2 * 4).fill(255);
  for (const p of [0, 1, 4, 5]) data.set([0, 0, 0, 255], p * 4);
  return { w: 4, h: 2, img: { data, width: 4, height: 2 }, items: [] as MetinOgesi[], yorumlar: [] as MetinOgesi[], pages: 3, scale: 2, junk: false, ms: 5 };
}
const belge = (sayfaSayisi = 3) => ({ numPages: sayfaSayisi, loadingTask: { destroy: async () => { pdf.birakilan += 1; } } });
const ayar = ayarDuzelt(OKUMA_VARSAYILANI);

beforeEach(() => { pdf.ac.mockReset(); pdf.ciz.mockReset(); pdf.birakilan = 0; });

describe('hazır PDF okuması (731)', () => {
  it('yayında sayfa okunur, cihaz önbelleğiyle aynı anahtar ve biçimde döner; görüntü pakete girmez; belge bırakılır', async () => {
    pdf.ac.mockResolvedValue(belge()); pdf.ciz.mockResolvedValue(sayfa());
    const kayit = await pdfHazirla(new Uint8Array([1]), 2, ayar);
    expect(Object.keys(kayit)).toEqual([pdfKaydiAnahtari('ozet1', 2, ayar)]);
    expect(pdfKaydiAnahtari('ozet1', 2, ayar)).toBe('pdf:ozet1#2');
    const k = Object.values(kayit)[0]!;
    expect(k.png).toEqual({});
    expect(k.textless).toBe(true);
    expect(k.inkBits).toBeInstanceOf(Uint8Array);
    expect(pdf.ciz).toHaveBeenCalledWith(expect.anything(), 2, ayar);
    // Pakettenki kayıt görüntüleyicide aynı mürekkep haritasıyla açılır.
    expect(Array.from(saklananiAc(k)!.ink)).toEqual([1, 1, 0, 0, 1, 1, 0, 0]);
    expect(pdf.birakilan).toBe(1);
  });

  it('sayfa numarası belgenin sınırına çekilir', async () => {
    pdf.ac.mockResolvedValue(belge(1)); pdf.ciz.mockResolvedValue(sayfa());
    expect(Object.keys(await pdfHazirla(new Uint8Array([1]), 5, ayar))).toEqual(['pdf:ozet1#1']);
  });

  it('şifreli ya da okunamayan PDF yayını durdurmaz: hazır veri boş döner', async () => {
    pdf.ac.mockRejectedValue(new Error('PDF şifreli · şifre girilmedi'));
    expect(await pdfHazirla(new Uint8Array([1]), 1, ayar)).toEqual({});
    pdf.ac.mockResolvedValue(belge()); pdf.ciz.mockRejectedValue(new Error('çizilemedi'));
    expect(await pdfHazirla(new Uint8Array([1]), 1, ayar)).toEqual({});
    expect(pdf.birakilan).toBe(1);
  });

  // 4346: yazısı seçilebilen PDF önce metin katmanından okunur; yorum katmanı metinsiz (eğri yazılı) sayfada da okunur.
  const yazi = (s: string, x: number, y: number): MetinOgesi => ({ s, x, y, h: 10, a: 0, w: s.length * 6 });
  const genis = (items: MetinOgesi[], yorumlar: MetinOgesi[] = []) => ({ ...sayfa(), w: 800, h: 600, img: { data: new Uint8ClampedArray(800 * 600 * 4).fill(255), width: 800, height: 600 }, items, yorumlar });
  const METIN = ['ORN-PRC-0005', 'MALZEME ORN', 'OLCEK 1:1', 'NOTLAR', '52 ±0.1', 'Ø12 H7', '24.5', 'R5 ±0.1'].map((s, i) => yazi(s, 100 + (i % 4) * 160, 100 + Math.floor(i / 4) * 200));
  it('yazısı seçilebilir PDF (en az 8 okunur yazı) metin katmanından okunur, görüntüden okuma gerekmez', () => {
    const k = sayfaKaydi(genis(METIN) as never, ayar, false);
    expect(k.textless).toBe(false);
    expect(k.dims.map((d) => d.nom)).toEqual(expect.arrayContaining(['52', 'Ø12 H7', '24.5']));
    expect(ocrGerekir(ayar, k.textless, k.dims.length)).toBe(false);
  });
  it('yorum yazısı metin katmanına eklenir; metinsiz sayfada yorumdan öneri gelir, sayfa yine metinsiz sayılır (görüntüden okunur)', () => {
    const yorum = yazi('38 ±0.2', 500, 450);
    expect(sayfaKaydi(genis(METIN, [yorum]) as never, ayar, false).dims.map((d) => d.nom)).toContain('38');
    const k = sayfaKaydi(genis([], [yorum]) as never, ayar, false);
    expect([k.textless, k.dims.map((d) => d.nom), k.yorumlar]).toEqual([true, ['38'], [yorum]]);
    expect(ocrGerekir(ayar, k.textless, k.dims.length)).toBe(true);
    expect(sayfaKaydi(genis([]) as never, ayar, false).dims).toEqual([]);
  });

  it('biçimi tutmayan saklı kayıt yok sayılır', () => {
    for (const k of [null, undefined, {}, { w: 4, h: 2 }, { w: 4, h: 2, inkBits: [1] }, { w: 400, h: 2, inkBits: new Uint8Array(1) }]) expect(saklananiAc(k)).toBeNull();
    expect(saklananiAc({ w: 4, h: 2, inkBits: new Uint8Array([0b11001100]) })?.ink.length).toBe(8);
    // Yorum katmanından önceki kayıtta yorum yok: boş sayılır; olan kayıtta korunur.
    expect(saklananiAc({ w: 4, h: 2, inkBits: new Uint8Array(1) })?.yorumlar).toEqual([]);
    const y = { s: '38', x: 1, y: 1, h: 1, a: 0, w: 1 };
    expect(saklananiAc({ w: 4, h: 2, inkBits: new Uint8Array(1), yorumlar: [y] })?.yorumlar).toEqual([y]);
  });
});
