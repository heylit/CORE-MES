import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { GONDERME_MADDELERI } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import { hazirlikSablonuYazGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { SABLON_MADDE_KAPALI, sablonIhlali } from './hazirlik-sablonu-kurallari.ts';

// 4471 (T4): gönderirken eksik bilgi maddeleri madde tablosunda değildir; şablon yine de onları tür başına gerekli/gerekmez alır.
describe('hazırlık şablonu: gönderme maddeleri (4471, saf kural)', () => {
  const satir = (madde: string, gerekli = true) => ({ madde, gerekli, rolId: null, gun: 0 });
  const acik = new Set(['cnc', 'aparat']);

  test('altı gönderme maddesi madde tablosunda olmadan kabul edilir', () => {
    assert.equal(sablonIhlali(GONDERME_MADDELERI.map((m) => satir(m, false)), acik, new Set()), null);
    assert.equal(hazirlikSablonuYazGovdesi.safeParse({ satirlar: GONDERME_MADDELERI.map((m) => satir(m)), gerekce: null, beklenenSurum: null }).success, true);
  });

  test('bilinmeyen madde yine reddedilir', () => {
    assert.equal(sablonIhlali([satir('gonderme-yok')], acik, new Set()), SABLON_MADDE_KAPALI);
    assert.equal(hazirlikSablonuYazGovdesi.safeParse({ satirlar: [satir('gonderme-yok')], gerekce: null, beklenenSurum: null }).success, false);
  });
});
