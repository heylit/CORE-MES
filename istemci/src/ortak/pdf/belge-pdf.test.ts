import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream } from 'pdf-lib';
import { belgePdf, pdfDosyaAdi, satirlaraBol, type BelgeModeli } from './index.ts';

// Testte yerleşik Helvetica ölçülür (test dosya okumaz); Türkçe harfli gömülü TTF basımı DEVIR'de pdftoppm ile doğrulandı.
async function yaziTipi() {
  const d = await PDFDocument.create();
  return d.embedFont(StandardFonts.Helvetica);
}

const MODEL: BelgeModeli = {
  baslik: 'Ön teknik kontrol listesi',
  altBaslik: 'RFQ-2026-001 · Deneme Müşteri A',
  bilgiler: [{ etiket: 'Müşteri RFQ no', deger: 'ORN-MRFQ-1' }, { etiket: 'Yazan', deger: 'Deneme Kişi' }, { etiket: 'Tarih', deger: '29.11.2026' }],
  bolumler: [
    { tur: 'baslik', metin: 'Geometri ve tolerans' },
    { tur: 'liste', satirlar: [{ etiket: 'En dar tolerans tezgah kabiliyetinde mi?', deger: 'Risk', not: 'Deneme: ±0,005 sınırda; ölçüm ŞĞÜİÖÇ şğüıöç' }] },
    { tur: 'paragraf', metin: 'Deneme açıklama satırı.\nİkinci satır.' },
    {
      tur: 'tablo',
      sutunlar: [{ baslik: 'Kod', oran: 1 }, { baslik: 'Tanım', oran: 3 }, { baslik: 'Miktar', oran: 1, hiza: 'sag' }],
      satirlar: Array.from({ length: 80 }, (_, i) => [`ORN-${String(i)}`, `Deneme kalem ${String(i)} uzun tanım metni alt satıra kaymalı ve kesilmemeli`, '1.250,000']),
      toplamlar: [{ etiket: 'Toplam', deger: '100.000,00 TL' }],
    },
  ],
  imzalar: ['Hazırlayan', 'Onaylayan'],
  altBilgi: 'CORE MES · Deneme',
};

describe('ortak PDF parçası (3902-3)', () => {
  it('uzun metin sözcük sözcük kayar, tek uzun sözcük bölünür, satır sonu korunur, yazı tipinde olmayan harf ? olur', async () => {
    const y = await yaziTipi();
    const satirlar = satirlaraBol('Deneme kalem uzun tanim metni alt satira kaymali', y, 10, 80);
    expect(satirlar.length).toBeGreaterThan(1);
    expect(satirlar.join(' ')).toBe('Deneme kalem uzun tanim metni alt satira kaymali');
    expect(satirlar.every((s) => y.widthOfTextAtSize(s, 10) <= 80)).toBe(true);
    const bolunmus = satirlaraBol('ÇokUzunBirSözcükKimseninSöküldüğü', y, 10, 50);
    expect(bolunmus.join('')).toBe('ÇokUzunBirSözcükKimseninSöküldü?ü');
    expect(bolunmus.every((s) => y.widthOfTextAtSize(s, 10) <= 50)).toBe(true);
    expect(satirlaraBol('bir\niki', y, 10, 500)).toEqual(['bir', 'iki']);
    expect(satirlaraBol('100 ₺ ş', y, 10, 500)).toEqual(['100 ? ?']);
  });

  it('belge modeli A4 PDF olur: başlık meta veride, uzun tablo yeni sayfaya geçer, dış adres yok', async () => {
    const veri = await belgePdf(MODEL, 'yerlesik');
    expect(new TextDecoder().decode(veri.slice(0, 5))).toBe('%PDF-');
    const pdf = await PDFDocument.load(veri);
    expect(pdf.getTitle()).toBe('Ön teknik kontrol listesi');
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    const [g, y] = [pdf.getPage(0).getWidth(), pdf.getPage(0).getHeight()];
    expect([Math.round(g), Math.round(y)]).toEqual([595, 842]);
    const metin = new TextDecoder('latin1').decode(veri);
    expect(metin).not.toMatch(/https?:\/\//);
  });

  // Arayüz 3902-3 bulgu 2: imza kutuları son satırla aynı sayfada kalır; son sayfada yalnız imza ve sayfa numarası olmaz.
  it('imza kutuları sayfaya tek başına düşmez', async () => {
    const sonSayfaYazisi = async (n: number): Promise<number> => {
      const pdf = await PDFDocument.load(await belgePdf({
        baslik: 'Deneme', imzalar: ['A', 'B'],
        bolumler: [{ tur: 'liste', satirlar: Array.from({ length: n }, (_, i) => ({ etiket: `Deneme soru ${String(i)}`, deger: 'Uygun', not: 'Deneme not' })) }],
      }, 'yerlesik'));
      const sayfa = pdf.getPage(pdf.getPageCount() - 1);
      const akis = sayfa.node.Contents();
      const akislar = akis instanceof PDFArray ? akis.asArray().map((r) => pdf.context.lookup(r)) : [akis];
      const metin = akislar.map((a) => (a instanceof PDFRawStream ? new TextDecoder('latin1').decode(decodePDFRawStream(a).decode()) : '')).join('');
      return (metin.match(/Tj/g) ?? []).length;
    };
    // İmza adları (2) ve sayfa numarası (1) dışında en az bir satırın etiketi ve değeri son sayfadadır.
    for (let n = 20; n <= 40; n += 1) expect(await sonSayfaYazisi(n), `${String(n)} satır`).toBeGreaterThan(3);
  });

  it('dosya adı Windows için temizlenir', () => {
    expect(pdfDosyaAdi('RFQ-2026-001 / Ön teknik: liste?')).toBe('RFQ-2026-001 - Ön teknik- liste-.pdf');
  });
});
