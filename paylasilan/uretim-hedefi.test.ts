import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cevrimSuresiSn, HEDEF_YOK_ILETISI, uretimHedefi, type UretimHedefiGirdisi } from './uretim-hedefi.ts';

const t = (ss: string): string => `2026-12-21T${ss}:00Z`;
// 08:00-16:00 vardiya, 12:00-12:30 mola: 450 dk net.
const VARDIYA: UretimHedefiGirdisi = {
  pencereler: [{ baslangic: t('08:00'), bitis: t('16:00') }],
  dusulenler: [{ baslangic: t('12:00'), bitis: t('12:30') }],
  baslama: null, kalanHazirlikDk: null, cevrimSn: 300, kalanAdet: null,
};

describe('üretim hedefi (4640)', () => {
  test('vardiya başında: net süre / çevrim, mola düşülür', () => {
    assert.deepEqual(uretimHedefi(VARDIYA), { hedef: 90, netDk: 450, hazirlikDk: 0, yapilan: 0, kalan: 90, planaGore: null });
  });

  test('mola düşülmezse (null) hedef büyür', () => {
    const r = uretimHedefi({ ...VARDIYA, dusulenler: null });
    assert.equal(r.hedef, 96);
  });

  test('iş vardiya ortasında başlarsa kalan vardiyadan hesaplanır', () => {
    const r = uretimHedefi({ ...VARDIYA, baslama: t('14:00') });
    assert.equal(r.hedef, 24);
  });

  test('hazırlık dahil: kalan hazırlık net süreden düşülür', () => {
    const r = uretimHedefi({ ...VARDIYA, baslama: t('14:00'), kalanHazirlikDk: 30 });
    assert.equal(r.hedef, 18);
    assert.equal(r.hedef === null ? null : r.hazirlikDk, 30);
  });

  test('hazırlık kalan süreden uzunsa hedef sıfırdır, eksiye düşmez', () => {
    const r = uretimHedefi({ ...VARDIYA, baslama: t('15:30'), kalanHazirlikDk: 90 });
    assert.equal(r.hedef, 0);
  });

  test('emrin kalanı hedefi sınırlar; yapılan kalana eklenir', () => {
    const r = uretimHedefi({ ...VARDIYA, kalanAdet: 10, yapilan: 5 });
    assert.equal(r.hedef, 15);
    assert.equal(r.hedef === null ? null : r.kalan, 10);
  });

  test('çevrimde birden çok parça hedefi katlar', () => {
    assert.equal(uretimHedefi({ ...VARDIYA, cevrimdeParca: 2 }).hedef, 180);
  });

  test('plana göre: geçen net süreye göre beklenenden önde ya da geride', () => {
    // 08:00-10:00 = 120 dk -> 24 beklenir.
    const geride = uretimHedefi({ ...VARDIYA, an: t('10:00'), yapilan: 20 });
    assert.equal(geride.hedef === null ? null : geride.planaGore, -4);
    const onde = uretimHedefi({ ...VARDIYA, an: t('10:00'), yapilan: 26 });
    assert.equal(onde.hedef === null ? null : onde.planaGore, 2);
  });

  test('plana göre hazırlığı ve molayı geçen süreden düşer', () => {
    // 08:00-12:45: 285 dk, mola 30, hazırlık 15 -> 240 dk -> 48.
    const r = uretimHedefi({ ...VARDIYA, kalanHazirlikDk: 15, an: t('12:45'), yapilan: 48 });
    assert.equal(r.hedef === null ? null : r.planaGore, 0);
  });

  test('hazırlık sürerken beklenen sıfırdır, önde görünmez', () => {
    const r = uretimHedefi({ ...VARDIYA, kalanHazirlikDk: 30, an: t('08:10'), yapilan: 0 });
    assert.equal(r.hedef === null ? null : r.planaGore, 0);
  });

  test('beklenen hedefi aşmaz: kalanı biten emirde geride en çok hedef kadardır', () => {
    const r = uretimHedefi({ ...VARDIYA, kalanAdet: 10, an: t('16:00'), yapilan: 0 });
    assert.equal(r.hedef === null ? null : r.planaGore, -10);
  });

  test('örtüşen pencereler bir kez sayılır', () => {
    const r = uretimHedefi({ ...VARDIYA, pencereler: [...VARDIYA.pencereler, { baslangic: t('09:00'), bitis: t('10:00') }] });
    assert.equal(r.hedef, 90);
  });

  test('iki vardiya (gün) toplanır', () => {
    const r = uretimHedefi({ ...VARDIYA, dusulenler: [], pencereler: [{ baslangic: t('08:00'), bitis: t('09:00') }, { baslangic: t('16:00'), bitis: t('17:00') }] });
    assert.equal(r.hedef, 24);
  });

  test('çevrim süresi yoksa hedef yok, nedeniyle', () => {
    assert.deepEqual(uretimHedefi({ ...VARDIYA, cevrimSn: null }), { hedef: null, neden: 'cevrim-yok', iletisi: HEDEF_YOK_ILETISI['cevrim-yok'] });
    assert.equal(uretimHedefi({ ...VARDIYA, cevrimSn: 0 }).hedef, null);
  });

  test('vardiya yoksa ya da iş vardiya bittikten sonra başladıysa hedef yok', () => {
    assert.deepEqual(uretimHedefi({ ...VARDIYA, pencereler: [] }), { hedef: null, neden: 'pencere-yok', iletisi: HEDEF_YOK_ILETISI['pencere-yok'] });
    assert.equal(uretimHedefi({ ...VARDIYA, baslama: t('17:00') }).hedef, null);
  });

  test('yalnız mola kalan pencerede hedef yok', () => {
    assert.equal(uretimHedefi({ ...VARDIYA, baslama: t('12:00'), pencereler: [{ baslangic: t('12:00'), bitis: t('12:30') }] }).hedef, null);
  });

  test('çevrim süresi: birim süre parça başına, çevrimdeki parça ile çarpılır; süre yoksa null', () => {
    assert.equal(cevrimSuresiSn(5, 4), 1200);
    assert.equal(cevrimSuresiSn(5, 0), 300);
    assert.equal(cevrimSuresiSn(null, 4), null);
  });
});
