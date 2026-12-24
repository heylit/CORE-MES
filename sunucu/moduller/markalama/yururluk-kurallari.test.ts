import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { TanimSurumIcerigi } from './sorgular.ts';
import { tanimSurumFarki } from './yururluk-kurallari.ts';

const YER = { merkez: ['1.500', '2.000', '0'], normal: ['0', '0', '1'], enMm: '10.00', boyMm: '4.00', aciDerece: '0' };
const TANIM = {
  opNo: 40, operasyonId: 7, uretimEmriId: null, cizimRevizyonKodu: 'A', seriSablonu: '{PARCA}-{SEQ:5}', sayacKapsami: 'malzeme', baslangicSirasi: 1, dogrulama: true, aktif: true,
  modelBelgeId: null, modelRevizyon: null,
};
const ALAN = {
  sira: 1, ad: 'Seri no', icerik: 'seri', sabitMetin: null, kodTuru: 'datamatrix', yontem: 'lazer', yaziYuksekligiMm: '3.00', yaziDerinligiMm: null, yaziTipi: null, program: null, yuzey: null, yer: YER,
};
const icerik = (tanim: Partial<typeof TANIM> | object = {}, ...alanlar: object[]): TanimSurumIcerigi =>
  ({ tanim: { ...TANIM, ...tanim }, alanlar: (alanlar.length === 0 ? [ALAN] : alanlar) as TanimSurumIcerigi['alanlar'] });
const fark = (tanim: object, ...alanlar: object[]) => tanimSurumFarki(icerik(), icerik(tanim, ...alanlar)).map((s) => [s.yer, s.alan, s.eski, s.yeni]);

describe('markalama tanımının yeni sürümü öncekinden neyle ayrılıyor (4952)', () => {
  test('tanımın her alanı görünen adıyla yazılır', () => {
    const degisenler: [object, unknown[]][] = [
      [{ opNo: 50 }, ['Operasyon', 'OP 40', 'OP 50']], [{ uretimEmriId: 3 }, ['Üretim emri', null, '3']], [{ cizimRevizyonKodu: 'B' }, ['Teknik resim revizyonu', 'A', 'B']],
      [{ seriSablonu: '{SEQ:5}' }, ['Seri no şablonu', '{PARCA}-{SEQ:5}', '{SEQ:5}']], [{ sayacKapsami: 'yil' }, ['Sayaç', 'Malzeme boyunca', 'Her yıl baştan']],
      [{ baslangicSirasi: 100 }, ['Başlangıç sırası', '1', '100']], [{ dogrulama: false }, ['Doğrulama okutması', 'Evet', 'Hayır']], [{ aktif: false }, ['Etkin', 'Evet', 'Hayır']],
      [{ modelBelgeId: 5, modelRevizyon: 'C' }, ['3B model', null, 'Belge 5 Rev C']],
    ];
    for (const [t, beklenen] of degisenler) assert.deepEqual(fark(t), [[null, ...beklenen]], JSON.stringify(t));
    assert.deepEqual(fark({}), []);
    assert.deepEqual(fark({ operasyonId: 8 }), [], 'eski kayda sonradan yazılan operasyon kimliği içerik değildir');
  });

  test('markanın her alanı sırası ve adıyla yazılır; yeri ölçüleriyle', () => {
    const degisenler: [object, unknown[]][] = [
      [{ icerik: 'sabit' }, ['İçerik', 'Seri no (birime özel)', 'Sabit metin']], [{ sabitMetin: 'ORN' }, ['Sabit metin', null, 'ORN']], [{ kodTuru: 'qr' }, ['Kod', 'DataMatrix', 'QR']],
      [{ yontem: 'etiket' }, ['Yöntem', 'Lazer', 'Etiket']], [{ yaziYuksekligiMm: '3.50' }, ['Yazı yüksekliği (mm)', '3', '3,5']], [{ yaziDerinligiMm: '0.20' }, ['Yazı derinliği (mm)', null, '0,2']],
      [{ yaziTipi: 'gotik' }, ['Yazı tipi', null, 'Gotik (tırnaksız)']], [{ program: 'ORN-P1' }, ['Program', null, 'ORN-P1']], [{ yuzey: 'üst' }, ['Yüzey', null, 'üst']],
      [{ yer: { ...YER, enMm: '12.50' } }, ['Parça üstündeki yeri', '1,5 / 2 / 0; 10 x 4 mm; 0°', '1,5 / 2 / 0; 12,5 x 4 mm; 0°']], [{ yer: null }, ['Parça üstündeki yeri', '1,5 / 2 / 0; 10 x 4 mm; 0°', null]],
    ];
    for (const [a, beklenen] of degisenler) assert.deepEqual(fark({}, { ...ALAN, ...a }), [['1. marka: Seri no', ...beklenen]], JSON.stringify(a));
    assert.deepEqual(fark({}, { ...ALAN, ad: 'Parça no' }), [['1. marka: Parça no', 'Adı', 'Seri no', 'Parça no']]);
    assert.deepEqual(fark({}, ALAN, { ...ALAN, sira: 2, ad: 'Lot' }), [['2. marka: Lot', 'Satır', null, 'Eklendi']]);
  });
});
