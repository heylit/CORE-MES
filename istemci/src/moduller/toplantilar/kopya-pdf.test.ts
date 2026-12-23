import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFName, PDFPage, degrees } from 'pdf-lib';
import type { Toplanti, ToplantiIsaretiKaydi, ToplantiRaptiye3B } from '#paylasilan/sozlesme/toplantilar.ts';
import { belgePdf } from '../../ortak/pdf/index.ts';
import { gorunumNoktasi } from '../../ortak/cizim/isaret/sayfa.ts';
import { KopyaHatasi, isaretliPdf, katmanYerlesimi, notListesiModeli } from './kopya-pdf.ts';

// 4129-5 (TOP-28): işaretli kopyanın içeriği. Katman resmi tarayıcı tuvalinde çizilir; jsdom'da tuval sahte, 1x1 PNG döner.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const cizimler: string[] = [];
HTMLCanvasElement.prototype.getContext = (function (this: HTMLCanvasElement) {
  return new Proxy({}, { get: (_h, ad) => (ad === 'canvas' ? this : (...a: unknown[]) => { if (ad === 'fillText') cizimler.push(String(a[0])); }) });
}) as never;
// jsdom Blob'unda arrayBuffer yok; tarayıcıdaki toBlob sonucunun kullanılan yüzü verilir.
HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { cb({ arrayBuffer: async () => PNG.slice().buffer } as unknown as Blob); };
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#c00' }));

const T: Pick<Toplanti, 'baslik' | 'baslangic' | 'gundemMaddeleri'> = {
  baslik: 'ORN-Teknik gözden geçirme', baslangic: '2026-12-02T07:00:00Z',
  gundemMaddeleri: [{ sira: 1, metin: 'ORN-Flanş toleransı', rfqMadde: null, rfq: null, yazabilir: false }],
};
const isaret = (i: Partial<ToplantiIsaretiKaydi>): ToplantiIsaretiKaydi => ({
  id: 1, cizimId: 1, sayfa: 1, isaret: { tur: 'raptiye', x: 40, y: 60, renk: 'stop' }, not: 'ORN-Pah 1 mm', yazan: { id: 1, ad: 'ORN-Düzenleyen' },
  yazildi: '2026-12-02T07:10:00Z', surum: 1, degistirebilir: false, ...i,
});
const raptiye = (r: Partial<ToplantiRaptiye3B>): ToplantiRaptiye3B => ({
  id: 5, cizimId: 6, ucBoyut: { nokta: [1, 2, 3], normal: [0, 0, 1], kamera: { konum: [9, 9, 9], hedef: [0, 0, 0] } }, not: 'ORN-Delik 25',
  yazan: { id: 2, ad: 'ORN-Kalite' }, yazildi: '2026-12-02T07:20:00Z', surum: 1, degistirebilir: false, ...r,
});

async function kaynak(sayfalar: { en: number; boy: number; donme?: number }[]): Promise<Uint8Array> {
  const b = await PDFDocument.create();
  for (const s of sayfalar) { const p = b.addPage([s.en, s.boy]); if (s.donme !== undefined) p.setRotation(degrees(s.donme)); }
  return b.save();
}
const resimSayisi = (b: PDFDocument, k: number): number => {
  const x = b.getPage(k).node.Resources()?.lookup(PDFName.of('XObject'));
  return x === undefined ? 0 : (x as unknown as { keys: () => unknown[] }).keys().length;
};

describe('İşaretli kopya PDF (4129-5)', () => {
  it('not listesi: PDF işaretinde raptiye sayfa başına numaralanır, diğerleri türüyle; toplantı, madde ve revizyon bilgide', () => {
    const m = notListesiModeli(T, { ad: 'ORN-PRC-1042', revKodu: 'C', gundemSira: 1, dosyaTuru: 'pdf' }, [
      isaret({ id: 1 }), isaret({ id: 2, isaret: { tur: 'daire', x: 1, y: 1, g: 10, y2: 10, renk: 'hazard' }, not: null }),
      isaret({ id: 3, sayfa: 2 }), isaret({ id: 4, sayfa: 2 }),
    ], []);
    const tablo = m.bolumler.find((b) => b.tur === 'tablo');
    expect(tablo?.tur === 'tablo' && tablo.satirlar).toEqual([
      ['Raptiye 1', '1', 'ORN-Pah 1 mm', 'ORN-Düzenleyen'], ['Daire', '1', '', 'ORN-Düzenleyen'],
      ['Raptiye 1', '2', 'ORN-Pah 1 mm', 'ORN-Düzenleyen'], ['Raptiye 2', '2', 'ORN-Pah 1 mm', 'ORN-Düzenleyen'],
    ]);
    expect(m.bilgiler).toEqual([
      { etiket: 'Toplantı', deger: 'ORN-Teknik gözden geçirme' }, { etiket: 'Tarih', deger: '2026-12-02 10:00' },
      { etiket: 'Gündem', deger: '1. ORN-Flanş toleransı' }, { etiket: 'Çizim', deger: 'ORN-PRC-1042 Rev C' },
    ]);
  });

  it('3B not listesi konma sırasıyla numaralanır ve Sayfa sütunu yoktur; işaretsiz çizimde "işaret yok" yazar', () => {
    const m = notListesiModeli(T, { ad: 'ORN-model', revKodu: null, gundemSira: null, dosyaTuru: 'stl' }, [], [raptiye({}), raptiye({ id: 6, not: null })]);
    const tablo = m.bolumler.find((b) => b.tur === 'tablo');
    expect(tablo?.tur === 'tablo' && tablo.sutunlar.map((s) => s.baslik)).toEqual(['İşaret', 'Not', 'Yazan']);
    expect(tablo?.tur === 'tablo' && tablo.satirlar).toEqual([['3B raptiye 1', 'ORN-Delik 25', 'ORN-Kalite'], ['3B raptiye 2', '', 'ORN-Kalite']]);
    expect(m.bilgiler?.[2]).toEqual({ etiket: 'Gündem', deger: 'Genel' });
    const bos = notListesiModeli(T, { ad: 'ORN-model', revKodu: null, gundemSira: null, dosyaTuru: 'pdf' }, [], []);
    expect(bos.bolumler).toContainEqual({ tur: 'paragraf', metin: 'Bu çizimde işaret yok.' });
  });

  it.each([0, 90, 180, 270])('katman resmi dönmesi %i olan sayfada görünümün köşelerine oturur', (donme) => {
    const s = { kutu: [10, 20, 610, 420] as const, donme };
    const y = katmanYerlesimi(s);
    const r = (y.donme * Math.PI) / 180;
    // Resmin sol alt köşesi görünümün sol alt köşesi, sağ üst köşesi görünümün sağ üst köşesidir.
    expect(gorunumNoktasi(s, y.x, y.y).map((n) => Math.round(n))).toEqual([0, Math.round(y.boy)]);
    const ust = [y.x + y.en * Math.cos(r) - y.boy * Math.sin(r), y.y + y.en * Math.sin(r) + y.boy * Math.cos(r)] as const;
    expect(gorunumNoktasi(s, ust[0], ust[1]).map((n) => Math.round(n))).toEqual([Math.round(y.en), 0]);
  });

  it('işaretli sayfaya katman resmi konur, işaretsiz sayfa aynen kalır; not listesi sona eklenir', async () => {
    const notlar = await belgePdf(notListesiModeli(T, { ad: 'ORN-PRC-1042', revKodu: 'C', gundemSira: 1, dosyaTuru: 'pdf' }, [isaret({})], []), 'yerlesik');
    const cikti = await PDFDocument.load(await isaretliPdf(await kaynak([{ en: 600, boy: 400 }, { en: 600, boy: 400, donme: 90 }]), [
      isaret({}), isaret({ id: 2, isaret: { tur: 'yazi', x: 5, y: 5, metin: 'ORN-Kırmızı çizgi', renk: 'stop' } }),
    ], notlar));
    const notSayfasi = (await PDFDocument.load(notlar)).getPageCount();
    expect(cikti.getPageCount()).toBe(2 + notSayfasi);
    expect(resimSayisi(cikti, 0)).toBe(1);
    expect(resimSayisi(cikti, 1)).toBe(0);
    expect(cikti.getPage(1).getRotation().angle).toBe(90);
    expect(cizimler).toContain('ORN-Kırmızı çizgi');
  });

  it('dönük sayfada katman resmi hesaplanan yer ve açıyla konur', async () => {
    const ciz = vi.spyOn(PDFPage.prototype, 'drawImage');
    try {
      const notlar = await belgePdf(notListesiModeli(T, { ad: 'ORN-PRC-1042', revKodu: null, gundemSira: null, dosyaTuru: 'pdf' }, [isaret({})], []), 'yerlesik');
      await isaretliPdf(await kaynak([{ en: 600, boy: 400, donme: 90 }]), [isaret({})], notlar);
      const y = katmanYerlesimi({ kutu: [0, 0, 600, 400], donme: 90 });
      expect(y.donme).not.toBe(0);
      expect(ciz).toHaveBeenCalledTimes(1);
      expect(ciz.mock.calls[0]![1]).toEqual({ x: y.x, y: y.y, width: y.en, height: y.boy, rotate: degrees(y.donme) });
    } finally { ciz.mockRestore(); }
  });

  it('okunamayan çizim PDF\'i açık iletiyle durur', async () => {
    await expect(isaretliPdf(new Uint8Array([1, 2, 3]), [], new Uint8Array())).rejects.toThrow(KopyaHatasi);
  });
});
