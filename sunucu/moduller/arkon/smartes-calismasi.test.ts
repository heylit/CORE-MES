import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { smartesCalismaAlaniniEkle } from './kurallar.ts';

// 4623 B3: Terminal + SmartES'te adımın SmartES çalışması pakette `tmi.smartesCalisma`dır; SmartES başlattıysa düğmeler kapanır
// (uretimKaynagi 'smartes'), kişi eşlemesi bekleyen işte kapanmaz (başlatma kural satırıyla geçer, 4623 B2b).
describe('arkon SmartES çalışması alanı (4623 B3, saf)', () => {
  const c = { an: '2026-12-19T07:42:00.000Z', makineKodu: 'ORN-CNC-02', kullanici: 'ORN-OP1', kisiBekliyor: false, eski: false };
  const govde = { id: 'tmi-1', tmi: { isEmriId: 1, smartesMakineleri: ['ORN-CNC-01'] } };

  test('SmartES başlattıysa alan ve uretimKaynagi yazılır; öteki tmi alanları korunur', () => {
    assert.deepEqual(smartesCalismaAlaniniEkle(govde, { ...c, basladi: true }),
      { id: 'tmi-1', tmi: { isEmriId: 1, smartesMakineleri: ['ORN-CNC-01'], smartesCalisma: { ...c, basladi: true }, uretimKaynagi: 'smartes' } });
  });

  test('kişi eşlemesi bekleyen işte yalnız alan yazılır, düğmeler açık kalır; çalışma yoksa gövde aynı', () => {
    const bekleyen = { ...c, kisiBekliyor: true, basladi: false };
    assert.deepEqual(smartesCalismaAlaniniEkle(govde, bekleyen), { id: 'tmi-1', tmi: { isEmriId: 1, smartesMakineleri: ['ORN-CNC-01'], smartesCalisma: bekleyen } });
    assert.equal(smartesCalismaAlaniniEkle(govde, null), govde);
  });
});
