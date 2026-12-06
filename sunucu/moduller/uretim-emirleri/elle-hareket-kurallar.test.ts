import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ELLE_ACIK_ADIM, ELLE_BITMIS_ADIM, ELLE_BOS, ELLE_FASON, ELLE_HURDA_NEDENI, ELLE_ISTASYONSUZ, ELLE_NEDEN_FAZLA, ELLE_SURE_UZUN, ELLE_ZAMAN_ESKI,
  ELLE_ZAMAN_ILERI, ELLE_ZAMAN_SIRASI, elleAdetIhlali, elleAdimIhlali, elleZamanIhlali,
} from './elle-hareket-kurallar.ts';

const SIMDI = Date.parse('2026-10-20T12:00:00Z');
const SAAT = 3_600_000;
const iso = (ms: number): string => new Date(ms).toISOString();

test('zaman: sıra, ileri, 31 günden eski ve 7 günden uzun giriş reddedilir; sınırlar kabul', () => {
  assert.equal(elleZamanIhlali(SIMDI, iso(SIMDI - 2 * SAAT), iso(SIMDI - SAAT)), null);
  assert.equal(elleZamanIhlali(SIMDI, iso(SIMDI - SAAT), iso(SIMDI)), null, 'bitiş şu an olabilir');
  assert.deepEqual(elleZamanIhlali(SIMDI, iso(SIMDI - SAAT), iso(SIMDI - SAAT)), { ileti: ELLE_ZAMAN_SIRASI, alan: 'bitis' });
  assert.deepEqual(elleZamanIhlali(SIMDI, iso(SIMDI - SAAT), iso(SIMDI + 1000)), { ileti: ELLE_ZAMAN_ILERI, alan: 'bitis' });
  assert.equal(elleZamanIhlali(SIMDI, iso(SIMDI - 31 * 24 * SAAT), iso(SIMDI - 30 * 24 * SAAT)), null);
  assert.deepEqual(elleZamanIhlali(SIMDI, iso(SIMDI - 31 * 24 * SAAT - 1000), iso(SIMDI - 30 * 24 * SAAT)), { ileti: ELLE_ZAMAN_ESKI, alan: 'baslangic' });
  assert.equal(elleZamanIhlali(SIMDI, iso(SIMDI - 8 * 24 * SAAT), iso(SIMDI - 24 * SAAT)), null, 'tam 7 gün');
  assert.deepEqual(elleZamanIhlali(SIMDI, iso(SIMDI - 8 * 24 * SAAT), iso(SIMDI - 24 * SAAT + 1000)), { ileti: ELLE_SURE_UZUN, alan: 'bitis' });
});

test('adet: boş giriş, nedensiz hurda ve hurdasız neden reddedilir', () => {
  assert.equal(elleAdetIhlali({ saglam: 5, hurda: 0, hurdaNedeniId: null }), null);
  assert.equal(elleAdetIhlali({ saglam: 0, hurda: 2, hurdaNedeniId: 3 }), null);
  assert.deepEqual(elleAdetIhlali({ saglam: 0, hurda: 0, hurdaNedeniId: null }), { ileti: ELLE_BOS, alan: 'saglam' });
  assert.deepEqual(elleAdetIhlali({ saglam: 1, hurda: 2, hurdaNedeniId: null }), { ileti: ELLE_HURDA_NEDENI, alan: 'hurdaNedeniId' });
  assert.deepEqual(elleAdetIhlali({ saglam: 1, hurda: 0, hurdaNedeniId: 3 }), { ileti: ELLE_NEDEN_FAZLA, alan: 'hurdaNedeniId' });
});

test('adım: yalnız başlamamış, istasyonlu, fason olmayan adıma giriş', () => {
  assert.equal(elleAdimIhlali({ durum: 'bekliyor', fason: false, istasyonId: 1 }), null);
  assert.equal(elleAdimIhlali({ durum: 'calisiyor', fason: false, istasyonId: 1 }), ELLE_ACIK_ADIM);
  assert.equal(elleAdimIhlali({ durum: 'tamam', fason: false, istasyonId: 1 }), ELLE_BITMIS_ADIM);
  assert.equal(elleAdimIhlali({ durum: 'bekliyor', fason: true, istasyonId: null }), ELLE_FASON);
  assert.equal(elleAdimIhlali({ durum: 'bekliyor', fason: false, istasyonId: null }), ELLE_ISTASYONSUZ);
});
