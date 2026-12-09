import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ACIKLAMA_ISTEYEN_NEDENLER, GECIKME_NEDENI_ADLARI, GECIKME_NEDENLERI, beklemedenGecikmeNedeni, gecikmeNedeniMi } from './gecikme-nedenleri.ts';
import { BEKLEME_NEDENLERI } from './uretim-emirleri.ts';

describe('Gecikme kök nedeni listesi (4319, 4324 ortak)', () => {
  test('anahtarlar tekil, her birinin adı var, sıra kullanıcının tarifiyle başlar', () => {
    assert.equal(new Set(GECIKME_NEDENLERI).size, GECIKME_NEDENLERI.length);
    assert.deepEqual(Object.keys(GECIKME_NEDENI_ADLARI).sort(), [...GECIKME_NEDENLERI].sort());
    assert.deepEqual(GECIKME_NEDENLERI.slice(0, 5), ['malzeme', 'fason', 'kalite', 'makine', 'planlama']);
    assert.equal(GECIKME_NEDENLERI.at(-1), 'diger');
  });
  test('yalnız "Diğer" açıklama ister', () => {
    assert.deepEqual(ACIKLAMA_ISTEYEN_NEDENLER, ['diger']);
  });
  test('bilinmeyen değer neden değildir', () => {
    assert.equal(gecikmeNedeniMi('malzeme'), true);
    assert.equal(gecikmeNedeniMi('takim'), false);
    assert.equal(gecikmeNedeniMi(''), false);
  });
  test('emir bekleme nedeninden öneri: takım makineye gider, teslim ve diğer öneri vermez', () => {
    assert.equal(beklemedenGecikmeNedeni('takim'), 'makine');
    assert.equal(beklemedenGecikmeNedeni('malzeme'), 'malzeme');
    assert.equal(beklemedenGecikmeNedeni('teslim'), null);
    assert.equal(beklemedenGecikmeNedeni('diger'), null);
    for (const b of BEKLEME_NEDENLERI) {
      const o = beklemedenGecikmeNedeni(b);
      assert.ok(o === null || gecikmeNedeniMi(o), b);
    }
  });
});
