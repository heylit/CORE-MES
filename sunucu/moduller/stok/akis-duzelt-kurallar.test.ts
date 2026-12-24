import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AKIS_DUZELT_GERI_ALINDI, AKIS_DUZELT_GERI_ALMA, AKIS_DUZELT_KALITE, AKIS_DUZELT_MAL_KABUL, AKIS_DUZELT_SAYIM, AKIS_DUZELT_SEVK, AKIS_DUZELT_STATU,
  AKIS_DUZELT_TUR, AKIS_DUZELT_URETIM_GIRISI, akisDuzeltBilgisi,
} from './kurallar.ts';
import type { AkisDuzeltGirdisi } from './kurallar.ts';

// 4500 D2 (T8): akış satırında hangi düzeltme açılır, açılmıyorsa nedeni. Taşıma ve alınmış teslim dört eylem, sarf üç eylem,
// yoldaki teslim Hedefi düzelt + Geri çek; geri alma, geri alınmış, mal kabul, kalite kararı, sevk, sayım düzeltilmez.
const g = (ek: Partial<AkisDuzeltGirdisi>): AkisDuzeltGirdisi => ({
  hareketId: 5, teslimId: null, teslimDurumu: null, hareketTuru: 'transfer', cikisNedeni: null, girisKaynagi: null, statuDegisti: false,
  geriAlindi: false, malKabulSatiriMi: false, kaliteKarari: false, eksiKapanisi: false, ...ek,
});

test('T8: taşıma, alınmış teslim, sarf ve yoldaki teslim düzeltilir; eylemler türe göre', () => {
  assert.deepEqual(akisDuzeltBilgisi(g({})), { tur: 'hareket', id: 5, eylemler: ['nereye', 'nereden', 'miktar', 'geri_al'], engel: null });
  assert.deepEqual(akisDuzeltBilgisi(g({ teslimId: 9, teslimDurumu: 'teslim' })), { tur: 'hareket', id: 5, eylemler: ['nereye', 'nereden', 'miktar', 'geri_al'], engel: null });
  assert.deepEqual(akisDuzeltBilgisi(g({ hareketTuru: 'cikis', cikisNedeni: 'uretime_sarf' })), { tur: 'hareket', id: 5, eylemler: ['nereden', 'miktar', 'geri_al'], engel: null });
  assert.deepEqual(akisDuzeltBilgisi(g({ hareketId: null, teslimId: 9, teslimDurumu: 'yolda' })), { tur: 'teslim', id: 9, eylemler: ['nereye', 'geri_cek'], engel: null });
});

test('T8: düzeltilmeyen satırların her biri ayrı nedenle, eylemsiz', () => {
  const engel = (ek: Partial<AkisDuzeltGirdisi>) => { const b = akisDuzeltBilgisi(g(ek)); assert.deepEqual(b?.eylemler, []); return b?.engel; };
  assert.equal(engel({ hareketTuru: 'geri_alma' }), AKIS_DUZELT_GERI_ALMA);
  assert.equal(engel({ geriAlindi: true }), AKIS_DUZELT_GERI_ALINDI);
  assert.equal(engel({ hareketTuru: 'giris', girisKaynagi: 'mal_kabul', malKabulSatiriMi: true }), AKIS_DUZELT_MAL_KABUL);
  assert.equal(engel({ malKabulSatiriMi: true }), AKIS_DUZELT_MAL_KABUL, 'fason çıkış taşıması da belgeden');
  assert.equal(engel({ kaliteKarari: true }), AKIS_DUZELT_KALITE);
  assert.equal(engel({ hareketTuru: 'cikis', cikisNedeni: 'sevk' }), AKIS_DUZELT_SEVK);
  assert.equal(engel({ hareketTuru: 'sayim_fazla' }), AKIS_DUZELT_SAYIM);
  assert.equal(engel({ hareketTuru: 'sayim_eksik' }), AKIS_DUZELT_SAYIM);
  assert.equal(engel({ statuDegisti: true }), AKIS_DUZELT_STATU);
  assert.equal(engel({ hareketTuru: 'giris', girisKaynagi: 'uretim' }), AKIS_DUZELT_URETIM_GIRISI);
  assert.equal(engel({ hareketTuru: 'cikis', cikisNedeni: 'fire' }), AKIS_DUZELT_TUR);
  assert.equal(engel({ hareketTuru: 'giris', girisKaynagi: 'diger' }), AKIS_DUZELT_TUR);
  // Engeller ayrı metinlerdir (ekran nedeni gösterir).
  const metinler = [AKIS_DUZELT_GERI_ALMA, AKIS_DUZELT_GERI_ALINDI, AKIS_DUZELT_MAL_KABUL, AKIS_DUZELT_KALITE, AKIS_DUZELT_SEVK, AKIS_DUZELT_SAYIM, AKIS_DUZELT_STATU, AKIS_DUZELT_URETIM_GIRISI, AKIS_DUZELT_TUR];
  assert.equal(new Set(metinler).size, metinler.length);
});

test('T8: düzeltilecek kayıt yoksa (istek, alınmamış ya da reddedilen teslim) bilgi yok', () => {
  assert.equal(akisDuzeltBilgisi(g({ hareketId: null })), null);
  assert.equal(akisDuzeltBilgisi(g({ hareketId: null, teslimId: 9, teslimDurumu: 'red' })), null);
});
