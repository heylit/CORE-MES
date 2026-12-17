import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gkkKartFoyu } from './kurallar.ts';

const bos = {
  kod: null, ad: null, tur: null, cinsi: null, birim: null, kalite: null, form: null, olcu: null, olculer: [], durum: null, yuzey: null, islem: null,
  standartlar: [], tolerans: null, sertifikalar: [], mensei: null, gtip: null, ureticiUrunKodu: null, resimNo: null, revizyon: null, aciklamalar: [], not: null,
};

// 4590: kart föyü yalnız dolu alanlardır, sıra sabittir; ölçü yazılı değilse ölçülerden kurulur.
test('kart föyü: boş alan yazılmaz, ölçü ölçülerden kurulur, listeler virgülle', () => {
  assert.deepEqual(gkkKartFoyu(bos), []);
  assert.deepEqual(gkkKartFoyu({ ...bos, kod: 'ORN-HM-1', ad: ' ', olculer: [{ ad: 'Cap', deger: '170 mm' }], standartlar: ['ORN-S1', 'ORN-S2'] }), [
    { ad: 'Kod', deger: 'ORN-HM-1' }, { ad: 'Ölçü', deger: 'Cap 170 mm' }, { ad: 'Standart', deger: 'ORN-S1, ORN-S2' },
  ]);
  assert.equal(gkkKartFoyu({ ...bos, olcu: 'Ø170 × 35', olculer: [{ ad: 'Cap', deger: '1' }] })[0]?.deger, 'Ø170 × 35');
});
