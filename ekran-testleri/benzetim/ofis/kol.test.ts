import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { gunleriKos } from '../gun-dongusu.ts';
import { KosuKaydi } from '../kayit.ts';
import bakimGunu, { SON_ADIM as BAKIM_SONU } from '../senaryolar/bakim-gunu.ts';
import belgeGunu, { SON_ADIM as BELGE_SONU } from '../senaryolar/belge-gunu.ts';
import depoGunu, { SON_ADIM as DEPO_SONU } from '../senaryolar/depo-gunu.ts';
import ofisGunu, { SON_ADIM as OFIS_SONU } from '../senaryolar/ofis-gunu.ts';
import yonetimBelgesiGunu, { SON_ADIM as YONETIM_BELGESI_SONU } from '../senaryolar/yonetim-belgesi-gunu.ts';
import { DOSYA, adimSatiriOku } from '../sozlesme.ts';
import { Yarim, farklar, sayi } from './kol.ts';
import type { AdimSatiri } from '../sozlesme.ts';

const gecici = mkdtempSync(join(tmpdir(), 'tmiv2-robot-kol-'));
after(() => { rmSync(gecici, { recursive: true, force: true }); });

describe('iş kolu yardımcıları', () => {
  it('farklar yalnız beklenen alanlara bakar; eksik alan ve boş kayıt farktır', () => {
    assert.equal(farklar({ durum: 'musait', km: 5 }, { durum: 'musait', km: 5, plaka: 'x' }), null);
    assert.equal(farklar({ durum: 'musait', km: 5 }, { durum: 'gorevde', km: 5 }), 'durum: "gorevde", beklenen "musait"');
    assert.match(farklar({ acikZimmet: null }, {}) ?? '', /undefined, beklenen null/);
    assert.match(farklar({ adet: 0 }, null) ?? '', /adet/);
  });

  it('sayı olmayan alan işi yarıda keser', () => {
    assert.equal(sayi({ id: 0 }, 'id'), 0);
    assert.throws(() => sayi({ id: '1' }, 'id'), Yarim);
  });
});

describe('cevap veren ama iş yapmayan sunucuda hiçbir iş yeşil kalmaz', () => {
  for (const [s, sonAdim, isSayisi] of [[ofisGunu, OFIS_SONU, 7], [bakimGunu, BAKIM_SONU, 5], [depoGunu, DEPO_SONU, 6], [belgeGunu, BELGE_SONU, 3], [yonetimBelgesiGunu, YONETIM_BELGESI_SONU, 3]] as const) {
    it(s.ad, async () => {
      const kayit = new KosuKaydi({
        kok: gecici, kosuId: s.ad, taban: 'abc1234', tohum: 7, gunSayisi: 1, roller: [...s.roller], senaryolar: [s.ad],
        model: { kip: 'kapali', ustSinir: 0 }, simdi: () => new Date('2026-10-23T10:00:00Z'),
      });
      const bos = { istek: () => Promise.resolve({ durum: 200, govde: { id: 1, surum: 1 } }) };
      await gunleriKos({ kayit, senaryolar: [s], gunSayisi: 1, tohum: 1, esZamanli: 1, istemci: () => bos });
      const adimlar = readFileSync(join(kayit.klasor, DOSYA.adimlar), 'utf8').trim().split('\n').map((x) => adimSatiriOku(x) as AdimSatiri);
      assert.equal(adimlar.filter((a) => a.sonuc === 'dustu').length, isSayisi);
      assert.ok(!adimlar.some((a) => a.adim === sonAdim && a.sonuc === 'gecti'));
    });
  }
});
