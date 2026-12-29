import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { KISA_TUR } from '../tiklama/senaryolar/liste.ts';
import { HATA_TURU, YERLESIM_TURU } from './senaryolar/liste.ts';

const HEPSI = [...HATA_TURU, ...YERLESIM_TURU];

describe('hata ve yerleşim turu', () => {
  it('on dört senaryodur; adları tekildir ve kısa turla çakışmaz, adımları tekildir', () => {
    assert.deepEqual(HEPSI.map((s) => s.ad), ['Z2', 'Z9', 'Z10', 'Z12', 'Z16', 'Z17', 'Z18', 'Z19', 'Z20', 'Z21', 'Y8', 'Y13', 'Y15', 'Y15D']);
    const hepsi = [...KISA_TUR, ...HEPSI].map((s) => s.ad);
    assert.equal(new Set(hepsi).size, hepsi.length);
    for (const s of HEPSI) assert.equal(new Set(s.adimlar).size, s.adimlar.length, s.ad);
  });
  // Ad kodun beş rakamının yerine geçer; beşten uzunsa kod uzar ve istasyon kodu sınırı aşılır.
  it('ad beş karakteri aşmaz', () => {
    for (const s of HEPSI) assert.ok(s.ad.length <= 5, s.ad);
  });
});
