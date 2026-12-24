import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kabulEngeli, kabulGorevlisiMi, retHali, revizyonAdi, sorulurMu, yururlukKipi } from './kurallar.ts';

const RET = { hal: 'reddedildi', alanKisiId: 1, reddedenKisiId: 2 } as const;
const YAYINLA = ['degisiklik-yonetimi.yayinla'];

describe('yürürlük kaydı kuralları (4952)', () => {
  test('tanınmayan ayar değeri engellemez; soru yalnız Uyarır\'da ve onay yokken', () => {
    assert.deepEqual(['durdur', 'uyar', 'gec', 'eski-deger', ''].map(yururlukKipi), ['durdur', 'uyar', 'gec', 'gec', 'gec']);
    assert.deepEqual([sorulurMu('uyar', false), sorulurMu('uyar', true), sorulurMu('gec', false)], [true, false, false]);
  });

  test('DY-40: ret, parçaların hepsinde yerine yenisi girmediyse iş bırakır', () => {
    assert.deepEqual([retHali(0), retHali(1), retHali(3)], ['yerine_gecti', 'reddedildi', 'reddedildi']);
  });

  test('DY-41: alan ve reddeden kabul edemez; başka hâlde kabul yoktur', () => {
    assert.deepEqual([kabulEngeli(RET, 1)?.tur, kabulEngeli(RET, 2)?.tur, kabulEngeli(RET, 3)], ['yetki', 'yetki', null]);
    for (const hal of ['bekliyor', 'onaylandi', 'yerine_gecti', 'kabul_edildi'] as const) assert.equal(kabulEngeli({ ...RET, hal }, 3)?.tur, 'cakisma', hal);
  });

  test('A35: iş kabul edebilen yetkilinindir; yetkili yoksa ya da engelliyse kabul edebilen sistem yöneticisinin', () => {
    const kim = (yetkililer: number[], id: number, sistemYoneticisi = false) => kabulGorevlisiMi(RET, { id, sistemYoneticisi }, new Map(yetkililer.map((x) => [x, YAYINLA])));
    assert.deepEqual([kim([5], 5), kim([5], 9, true), kim([5], 6)], [true, false, false]);
    assert.deepEqual([kim([1], 1), kim([1], 9, true), kim([1, 2], 9, true), kim([], 9, true)], [false, true, true, true]);
    assert.equal(kim([], 2, true), false, 'reddeden yönetici');
    assert.equal(kabulGorevlisiMi(RET, { id: 7, sistemYoneticisi: false }, new Map([[7, ['degisiklik-yonetimi.ccb-kalite']]])), false);
  });

  test('revizyonun adı türüyle yazılır; iki rota ayarı aynı addır', () => {
    assert.deepEqual([revizyonAdi({ tur: 'rota-sure', etiket: 'B' }), revizyonAdi({ tur: 'rota-operasyon', etiket: 'B' }), revizyonAdi({ tur: 'teknik-resim', etiket: 'C' })], ['Rota B', 'Rota B', 'Teknik resim C']);
  });
});
