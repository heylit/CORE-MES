import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { planSatirlari } from './plan-kurallari.ts';

const YOK = { ucYil: [], kayitsiz: [] };
const satirlar = (...g: Parameters<typeof planSatirlari>) => planSatirlari(...g).map((s) => [s.anahtar, s.durum, s.metin]);

describe('Eksikler: yıllık denetim planı (4881 D4)', () => {
  test('T-j: onaysız plan 1 Nisan\'da ya da ilk denetim başlayınca "eksik"tir; onaylanınca ve fark kalmayınca satır yoktur', () => {
    const onay = { yil: 2030, adet: 2, basladi: false, onayli: false, fark: 0 };
    assert.deepEqual(satirlar({ onay, bolumler: YOK }, '2030-03-31'), []);
    const eksik = [['ic-denetim-plan-onaysiz', 'eksik', '2030 iç denetim planı onaylanmamış']];
    assert.deepEqual(satirlar({ onay, bolumler: YOK }, '2030-04-01'), eksik);
    assert.deepEqual(satirlar({ onay: { ...onay, basladi: true }, bolumler: YOK }, '2030-01-15'), eksik);
    assert.deepEqual(satirlar({ onay: { ...onay, onayli: true }, bolumler: YOK }, '2030-04-01'), []);
    assert.deepEqual(satirlar({ onay: { ...onay, onayli: true, fark: 2 }, bolumler: YOK }, '2030-01-15'),
      [['ic-denetim-plan-farki', 'gorulemiyor', '2030 iç denetim planında onaydan sonra 2 değişiklik var']]);
  });

  test('A9, A10: üç yılı dolan bölüm "eksik", programda biteni olmayan "görülemiyor"; ikisi karışmaz', () => {
    const s = planSatirlari({ onay: { yil: 2030, adet: 0, basladi: false, onayli: false, fark: 0 }, bolumler: { ucYil: [{ ad: 'Örnek Depo', son: '2027-01-10' }], kayitsiz: ['Örnek Kalite'] } }, '2030-05-01');
    assert.deepEqual(s.map((x) => [x.anahtar, x.durum, x.kayitlar.map((k) => `${k.ad}: ${k.aciklama}`)]), [
      ['ic-denetim-uc-yil', 'eksik', ['Örnek Depo: son denetim 10.01.2027']],
      ['ic-denetim-bolum-kayitsiz', 'gorulemiyor', ['Örnek Kalite: programda biten denetimi yok']],
    ]);
  });
});
