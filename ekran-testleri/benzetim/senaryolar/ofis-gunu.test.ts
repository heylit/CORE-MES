import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { gunleriKos } from '../gun-dongusu.ts';
import { KosuKaydi } from '../kayit.ts';
import { DOSYA, adimSatiriOku } from '../sozlesme.ts';
import ofisGunu, { SON_ADIM, Yarim, farklar, sayi } from './ofis-gunu.ts';
import type { AdimSatiri } from '../sozlesme.ts';

const gecici = mkdtempSync(join(tmpdir(), 'tmiv2-robot-ofis-'));
after(() => { rmSync(gecici, { recursive: true, force: true }); });

describe('ofis günü yardımcıları', () => {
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

describe('ofis günü akışı', () => {
  it('cevap veren ama iş yapmayan sunucuda yeşil kalmaz', async () => {
    const kayit = new KosuKaydi({
      kok: gecici, kosuId: 'bos', taban: 'abc1234', tohum: 7, gunSayisi: 1, roller: [...ofisGunu.roller], senaryolar: ['ofis-gunu'],
      model: { kip: 'kapali', ustSinir: 0 }, simdi: () => new Date('2026-10-23T10:00:00Z'),
    });
    // Her isteği kabul eder, hiçbir şey saklamaz.
    const bos = { istek: () => Promise.resolve({ durum: 200, govde: { id: 1, surum: 1 } }) };
    await gunleriKos({ kayit, senaryolar: [ofisGunu], gunSayisi: 1, tohum: 1, esZamanli: 1, istemci: () => bos });
    const adimlar = readFileSync(join(kayit.klasor, DOSYA.adimlar), 'utf8').trim().split('\n').map((x) => adimSatiriOku(x) as AdimSatiri);
    assert.equal(adimlar.filter((a) => a.sonuc === 'dustu').length, 7);
    assert.ok(!adimlar.some((a) => a.adim === SON_ADIM && a.sonuc === 'gecti'));
  });
});
