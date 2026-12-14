import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ESITLIK_AYARLARI, ESITLIK_BEKLENEN, ESITLIK_PAKETLERI } from '../../../istemci/src/moduller/arkon/yeni/hazirlik/gonderme-esitligi-fikstur.ts';
import { gondermeDenetimi } from './kurallar.ts';

// 4471 T15 (sunucu tarafı): yayın kapısı ortak fikstürde Hazırlık ekranıyla aynı kararı verir (ekran tarafı istemci gonderme-esitligi.test.ts).
describe('4471 T15 yayın kapısı gönderme kararı ortak fikstürle', () => {
  for (const [pAd, p] of ESITLIK_PAKETLERI) {
    for (const [aAd, e] of ESITLIK_AYARLARI) {
      test(`${pAd} · ${aAd}`, () => {
        const s = gondermeDenetimi('pkgs', { ...p, status: 'published', version: 1 }, p, (m) => e[m] ?? 'gec');
        assert.ok(s);
        assert.deepEqual({ durdur: [...s.durdur].sort(), sor: [...s.sor].sort(), gec: [...s.gec].sort() }, ESITLIK_BEKLENEN[`${pAd} · ${aAd}`]);
      });
    }
  }
});
