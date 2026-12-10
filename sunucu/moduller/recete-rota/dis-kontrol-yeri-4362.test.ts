import assert from 'node:assert/strict';
import { test } from 'node:test';
import { durumEmirlerSemasi } from '#paylasilan/sozlesme/recete-rota.ts';
import { emirleriCevir, type EmirKaydi } from './kurallar.ts';

// 4362: emrin dış kontrol adımı plan motoruna opYer.kontrolDisi, termin günü ve beklemesinin geçen günüyle gider (motor fason gibi kurar).
// Veriler uydurmadır.
const adim = (sira: number, ek: Partial<EmirKaydi['isEmirleri'][number]> = {}): EmirKaydi['isEmirleri'][number] => ({
  sira, opNo: sira * 10, durum: 'bekliyor', saglamAdet: null, canliAdet: null, ad: `OP ${String(sira)}`, operasyonTipiId: 3,
  istasyonId: 10, ayarSuresiDk: '0', birimSureDk: '1', ...ek,
});
const emir = (isEmirleri: EmirKaydi['isEmirleri']): EmirKaydi => ({
  id: 1, emirNo: 'E-1', malzemeNo: 50, adet: 4, baslangic: null, teslim: null, oncelik: 1, aciklama: null, kaynakRotaRevizyonId: 7,
  durum: 'planli', emirTuru: 'normal', acilma: '2026-10-19T05:00:00.000Z', bitis: null, ustEmirId: null, bolunmeSira: null,
  birlestigiEmirId: null, birlesmeOpNo: null, surum: 1, isEmirleri,
});
const dis = (ek: Partial<EmirKaydi['isEmirleri'][number]> = {}) =>
  ({ istasyonId: null, ayarSuresiDk: null, birimSureDk: null, kaynak: null, terminGun: 2, kontrolDisi: true as const, ...ek });

test('dış kontrol adımı opYer\'de bayrağı, termin günü ve geçen günüyle; başlamamışta geçen gün yok; iç adımda alan yok; sözleşmeden geçer', () => {
  const d = emirleriCevir([emir([
    adim(1), adim(2, dis({ disKontrolGecenGun: 0.5 })), adim(3, dis({ terminGun: null, disKontrolGecenGun: null })), adim(4),
  ])]);
  assert.deepEqual(d.opYer?.['1|root|2'], { fasonId: null, terminGun: 2, stationId: null, setup: null, cycle: null, kontrolDisi: true, gecenGun: 0.5 });
  assert.deepEqual(d.opYer?.['1|root|3'], { fasonId: null, terminGun: null, stationId: null, setup: null, cycle: null, kontrolDisi: true });
  assert.equal(d.opYer?.['1|root|4']?.kontrolDisi, undefined);
  assert.equal(d.opYer?.['1|root|4']?.terminGun, null);
  assert.doesNotThrow(() => durumEmirlerSemasi.parse(d));
});
