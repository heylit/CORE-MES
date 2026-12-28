import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { HAZIRLIK_DENEMESI, hazirlananaKadar } from './hazirlik.ts';
import type { HazirlikliSonuc } from './hazirlik.ts';

const sonra = Date.now() + 3_600_000;
const eksik: HazirlikliSonuc = { denenmedi: 'uygun kayıt oluşmadı', hazirlikEksik: true };
const kosucu = (sonuclar: readonly HazirlikliSonuc[]): { tohumlar: number[]; kos: (t: number) => Promise<HazirlikliSonuc> } => {
  const tohumlar: number[] = [];
  return { tohumlar, kos: (t) => { tohumlar.push(t); return Promise.resolve(sonuclar[tohumlar.length - 1] ?? eksik); } };
};

describe('Deneyin hazırlığı', () => {
  test('kayıt bırakmayan tohumdan sonra sıradaki denenir, bırakanda durulur', async () => {
    const k = kosucu([eksik, eksik, { denenmedi: null, hazirlikEksik: false }]);
    assert.equal((await hazirlananaKadar(76, sonra, k.kos)).denenmedi, null);
    assert.equal(k.tohumlar.length, 3);
    for (const bolen of [2, 3, 4, 5]) assert.deepEqual(new Set(k.tohumlar.map((t) => t % bolen)), new Set([76 % bolen]), 'işlem kümesi değişmez');
  });

  test('hiçbir tohum bırakmazsa denenmedi kalır ve nedeni görünür', async () => {
    const k = kosucu([]);
    const s = await hazirlananaKadar(76, sonra, k.kos);
    assert.equal(k.tohumlar.length, HAZIRLIK_DENEMESI);
    assert.equal(s.denenmedi, `${String(HAZIRLIK_DENEMESI)} tohumda hazırlık bulunamadı: uygun kayıt oluşmadı`);
  });

  test('hazırlık dışındaki neden yeni tohumla gizlenmez', async () => {
    const k = kosucu([{ denenmedi: 'kayıt kesintiden önce bozuktu', hazirlikEksik: false }]);
    assert.equal((await hazirlananaKadar(76, sonra, k.kos)).denenmedi, 'kayıt kesintiden önce bozuktu');
    assert.equal(k.tohumlar.length, 1);
  });

  test('süre dolunca yeni tohum açılmaz', async () => {
    const k = kosucu([]);
    await hazirlananaKadar(76, Date.now() - 1, k.kos);
    assert.equal(k.tohumlar.length, 1);
  });
});
