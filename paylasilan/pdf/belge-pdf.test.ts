import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument } from 'pdf-lib';
import { belgePdf, satirlaraBol, type BelgeModeli } from './belge-pdf.ts';
import { sunucuYaziTipleri } from './yazi-tipleri-oku.ts';

// 4425 E5: belge parçası sunucuda da (DOM yok) çalışır; yazı tipi diskten okunur, Türkçe harfler soru işaretine dönmez.
// Ayrıntılı çizim testleri istemcide (`istemci/src/ortak/pdf/belge-pdf.test.ts`).

describe('paylaşılan belge PDF parçası sunucuda (4425)', () => {
  test('dosyadan okunan yazı tipiyle A4 belge üretir', async () => {
    const model: BelgeModeli = {
      baslik: 'ORN Satınalma Sipariş Emri',
      kagitBasligi: { logo: null, ad: 'SATINALMA SİPARİŞ EMRİ', kimlik: [{ etiket: 'Dok. No', deger: 'ORN-F-01' }] },
      bilgiler: [{ etiket: 'Tedarikçi', deger: 'ORN-TED-01 Çelik Şaft İşleme' }],
      bolumler: [{ tur: 'tablo', sutunlar: [{ baslik: 'Malzeme' }, { baslik: 'Miktar', hiza: 'sag' }], satirlar: [['ORN Ğ şaft', '12']] }],
      imzalar: ['Hazırlayan', 'Onaylayan'],
    };
    const pdf = await belgePdf(model, await sunucuYaziTipleri());
    assert.equal(Buffer.from(pdf.subarray(0, 5)).toString('latin1'), '%PDF-');
    const belge = await PDFDocument.load(pdf);
    assert.equal(belge.getPageCount(), 1);
    assert.deepEqual(belge.getPage(0).getSize(), { width: 595.28, height: 841.89 });
    assert.equal(belge.getTitle(), 'ORN Satınalma Sipariş Emri');
  });

  test('yazı tipinde Türkçe harflerin hepsi var: satır bölme hiçbirini soru işaretine çevirmez', async () => {
    const belge = await PDFDocument.create();
    belge.registerFontkit(fontkit);
    const metin = 'ÇçĞğİıÖöŞşÜü ORN';
    const tipler = await sunucuYaziTipleri();
    for (const [ad, veri] of Object.entries(tipler)) {
      const yazi = await belge.embedFont(veri, { subset: true });
      assert.deepEqual(satirlaraBol(metin, yazi, 10, 500), [metin], ad);
    }
    // Karşı örnek: yazı tipinde olmayan harf (₺) soru işaretine döner; sınama gerçekten harf kümesine bakıyor.
    assert.deepEqual(satirlaraBol('₺', await belge.embedFont(tipler.normal), 10, 500), ['?']);
  });
});
