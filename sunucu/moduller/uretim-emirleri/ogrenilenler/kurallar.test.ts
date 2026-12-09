import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adimPlanDk, dersKaldirabilirMi, fireYuzdesi, gecmisOku } from './kurallar.ts';
import type { GecmisSatiri } from './sorgular.ts';

// 4320: parça geçmişinin saf hesapları (Test plan: ilk üretim, OP başına plan/gerçek, fire paydası 0) ve kaldırma kuralı.
const SATIR: GecmisSatiri = {
  emirId: 1, emirNo: 'UE-000001', bitis: '2026-11-14T15:00:00.000Z', adet: 50, saglam: 47, sayimVar: true, hurda: 3, hataliKayit: 1, sonDurum: 'ORN not',
  oplar: [
    { opNo: 10, ad: 'Kesim', ayarDk: '10.00', birimDk: '0.5000', fason: false, gercekSn: 2400 },
    { opNo: 20, ad: 'Kaplama', ayarDk: null, birimDk: null, fason: true, gercekSn: null },
    { opNo: 30, ad: 'Freze', ayarDk: '30.00', birimDk: '2.0000', fason: false, gercekSn: null },
  ],
};

describe('uretim-emirleri öğrenilenler kuralları (4320)', () => {
  test('OP başına plan: ayar + birim x adet; fason ya da süresiz adım null', () => {
    assert.equal(adimPlanDk({ ayarDk: '10.00', birimDk: '0.5000', fason: false }, 50), 35);
    assert.equal(adimPlanDk({ ayarDk: null, birimDk: '1.2500', fason: false }, 4), 5);
    assert.equal(adimPlanDk({ ayarDk: '10', birimDk: '1', fason: true }, 4), null, 'fason');
    assert.equal(adimPlanDk({ ayarDk: null, birimDk: null, fason: false }, 4), null, 'süre girilmemiş');
  });

  test('OP başına gerçek ve toplamlar: bilinmeyen adım toplamı sıfırlamaz, hepsi bilinmiyorsa null', () => {
    const g = gecmisOku(SATIR);
    assert.deepEqual(g.oplar.map((o) => [o.opNo, o.planDk, o.gercekDk]), [[10, 35, 40], [20, null, null], [30, 130, null]]);
    assert.equal(g.planDk, 165);
    assert.equal(g.gercekDk, 40);
    const hicbiri = gecmisOku({ ...SATIR, oplar: [{ opNo: 10, ad: 'Kaplama', ayarDk: null, birimDk: null, fason: true, gercekSn: null }] });
    assert.deepEqual([hicbiri.planDk, hicbiri.gercekDk], [null, null]);
  });

  test('fire: hurda / (sağlam + hurda); payda 0 ya da sayım yoksa null, 0 ya da NaN değil', () => {
    assert.equal(fireYuzdesi(47, 3), 6);
    assert.equal(fireYuzdesi(2, 1), 33.3);
    assert.equal(fireYuzdesi(40, 0), 0, 'sayılmış ve hurdasız: gerçek sıfır');
    assert.equal(fireYuzdesi(0, 0), null, 'payda 0');
    assert.equal(fireYuzdesi(null, 3), null);
    const sayimsiz = gecmisOku({ ...SATIR, sayimVar: false, hurda: 0 });
    assert.deepEqual([sayimsiz.hurda, sayimsiz.fireYuzde], [null, null], 'ilk üretim/fason: sayım yok, sayılar null');
    assert.equal(gecmisOku(SATIR).fireYuzde, 6);
  });

  test('kaldırma: yazan ya da yönetici', () => {
    assert.equal(dersKaldirabilirMi(5, 5, false), true);
    assert.equal(dersKaldirabilirMi(5, 6, true), true);
    assert.equal(dersKaldirabilirMi(5, 6, false), false);
  });
});
