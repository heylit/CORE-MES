import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { gecenHafta, gununHaftasi, haftaAraligi, komsuHaftalar } from './kurallar.ts';

// 4318: hafta sınırları. An hep dışarıdan verilir.
describe('haftalık rapor kuralları (4318)', () => {
  test('ISO haftası: Pazartesi-Pazar, yıl dönümü Perşembeye göre', () => {
    assert.deepEqual(gununHaftasi('2026-12-02'), { hafta: '2026-W49', baslangic: '2026-11-30', bitis: '2026-12-06' });
    assert.deepEqual(gununHaftasi('2026-12-06'), { hafta: '2026-W49', baslangic: '2026-11-30', bitis: '2026-12-06' });
    assert.equal(gununHaftasi('2027-01-01').hafta, '2026-W53');
    assert.equal(gununHaftasi('2025-12-31').hafta, '2026-W01');
  });

  test('hafta adından aralık; yılda olmayan hafta null', () => {
    assert.deepEqual(haftaAraligi('2026-W49'), { hafta: '2026-W49', baslangic: '2026-11-30', bitis: '2026-12-06' });
    assert.deepEqual(haftaAraligi('2026-W01'), { hafta: '2026-W01', baslangic: '2025-12-29', bitis: '2026-01-04' });
    assert.equal(haftaAraligi('2027-W53'), null);
  });

  test('geçen hafta tesis saatiyle: Pazartesi 00:30 tesis saati yeni haftadır', () => {
    const pazartesi = tesisGunBasi('2026-12-07');
    assert.equal(gecenHafta(pazartesi + 30 * 60_000).hafta, '2026-W49');
    assert.equal(gecenHafta(pazartesi - 30 * 60_000).hafta, '2026-W48', 'Pazar 23:30 hâlâ önceki hafta');
  });

  test('gezinme: geçen haftadan ileri gidilmez; yıl dönümünde önceki hafta önceki yılın', () => {
    const an = tesisGunBasi('2026-12-09');
    assert.deepEqual(komsuHaftalar(gununHaftasi('2026-12-02'), an), { onceki: '2026-W48', sonraki: null });
    assert.deepEqual(komsuHaftalar(gununHaftasi('2026-11-25'), an), { onceki: '2026-W47', sonraki: '2026-W49' });
    assert.equal(komsuHaftalar(gununHaftasi('2026-01-01'), an).onceki, '2025-W52');
  });
});
