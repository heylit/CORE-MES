import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { disDonus, planlananGidis, sondakiDisAdimlar, type DisZincirAdimi } from './kurallar.ts';

// 5217: kayıtlı dönüşü olmayan son dış adım (ilk canlıya almaya dek hepsi) gün sayısından hesaplanır.
const SAAT = 3_600_000, GUN = 24 * SAAT, SIMDI = Date.parse('2030-01-10T09:00:00+03:00');
const adim = (id: number, x: Partial<DisZincirAdimi> = {}): DisZincirAdimi => ({
  id, sira: id, fasonFirmaId: null, terminGun: null, durum: 'bekliyor', tur: 'rota', gidis: null, siparisGelisi: null, tahminGun: null, ...x,
});
const ic = adim(1), fason = (x: Partial<DisZincirAdimi> = {}) => adim(2, { fasonFirmaId: 5, terminGun: 4, ...x });
// Dönüş, şimdiden gün olarak; iç iş 1 yarın biter.
const f = (adimlar: DisZincirAdimi[], bitis: number | null = SIMDI + GUN) => {
  const d = disDonus(adimlar, sondakiDisAdimlar(adimlar)[0]!, () => bitis, SIMDI, 7);
  return d === null ? null : [(d.an - SIMDI) / GUN, d.siparisten];
};

describe('5217: kayıtsız dış dönüş', () => {
  test('öncülün bitişinden gün sayısı kadar sonra; muayene günü eklenir, gün yoksa tahmin, o da yoksa varsayılan', () => {
    assert.deepEqual(f([ic, fason()]), [5, false]);
    assert.deepEqual(f([ic, fason({ kontrolBeklemeGun: 2 })]), [7, false]);
    assert.deepEqual(f([ic, fason({ terminGun: null, tahminGun: 3 })]), [4, false]);
    assert.deepEqual(f([ic, fason({ terminGun: null })]), [8, false]);
    assert.equal(f([ic, fason()], null), null, 'öncülün yeri yok');
    assert.deepEqual(f([ic, fason(), adim(3, { fasonFirmaId: 6, terminGun: 2 })]), [7, false], 'art arda iki fason');
  });
  test('siparişteki dönüş günü çıkıştan sonraysa esastır, önceyse sayılmaz', () => {
    assert.deepEqual(f([ic, fason({ siparisGelisi: SIMDI + 3 * GUN })]), [3, true]);
    assert.deepEqual(f([ic, fason({ siparisGelisi: SIMDI + GUN / 2 })]), [5, false]);
  });
  test('firmadaki parça gidişten sayılır, süresi geçmişse bugün döner; sipariş günü o gün bitene dek geçerlidir', () => {
    const biten = adim(1, { durum: 'tamam', bitis: new Date(SIMDI - 9 * GUN).toISOString() });
    const g = (gun: number, siparis: number | null = null) => f([biten, fason({ durum: 'calisiyor', gidis: SIMDI - gun * GUN, siparisGelisi: siparis === null ? null : SIMDI + siparis })]);
    assert.deepEqual([g(1), g(6), g(1, 2 * GUN), g(1, -SAAT), g(1, -GUN)], [[3, false], [0, false], [2, true], [1 / 24, true], [3, false]]);
  });
  test('dış kontrolün beklemesi başladıysa geçen gün düşer', () => {
    const biten = adim(1, { fasonFirmaId: 5, durum: 'tamam', bitis: new Date(SIMDI - GUN).toISOString() });
    assert.deepEqual(f([biten, adim(2, { kontrolDisi: true, terminGun: 3 })]), [2, false]);
  });
  test('ardında açık iç iş kalan ya da bitmiş dış adım son değildir; iki dalın ikisi de dışarıda bitebilir', () => {
    const son = (l: DisZincirAdimi[]) => sondakiDisAdimlar(l).map((x) => x.id);
    assert.deepEqual([son([ic, fason(), adim(3)]), son([ic, fason({ durum: 'tamam' })]), son([ic, fason(), adim(3, { durum: 'tamam' })])], [[], [], [2]]);
    assert.deepEqual(son([ic, fason({ onculler: [{ id: 1 }] } as Partial<DisZincirAdimi>), adim(3, { fasonFirmaId: 6, onculler: [{ id: 1 }] } as Partial<DisZincirAdimi>)]), [2, 3]);
  });
});

describe('5657: dış işin planlanan gidişi', () => {
  // Bağ türü verilmeyen adım bekleyendir; dallı rotada öncüller açık yazılır.
  const d = (id: number, x: Partial<DisZincirAdimi> = {}, onculler: number[] | null = null) =>
    ({ ...adim(id, x), bagimlilik: 'bekleyen' as const, devirAdedi: null, onculler: onculler?.map((o) => ({ id: o, tur: 'bekleyen' as const, devirAdedi: null })) ?? null });
  const g = (adimlar: ReturnType<typeof d>[], id: number, yerler: Record<number, string>) => planlananGidis(adimlar, adimlar.find((x) => x.id === id)!, (n) => yerler[n] ?? null);
  const [E, G] = ['2030-01-11T08:00:00.000Z', '2030-01-12T08:00:00.000Z'];
  test('E14: iki öncüllüde en geçi, biri yersizse boş; art arda ikincide ve öncülsüzde boş', () => {
    const dalli = [d(1), d(2, {}, []), d(3, { fasonFirmaId: 5 }, [1, 2])];
    assert.equal(g(dalli, 3, { 1: G, 2: E }), G);
    assert.equal(g(dalli, 3, { 1: G }), null);
    assert.equal(g([d(1), d(2, { fasonFirmaId: 5 }), d(3, { fasonFirmaId: 6 })], 3, { 1: E }), null);
    assert.equal(g([d(1, { fasonFirmaId: 5 }), d(2)], 1, { 2: E }), null);
  });
  test('iptal edilen öncülün yerine onun öncülü sorulur; biten öncülün planı durur', () => {
    assert.equal(g([d(1), d(2, { durum: 'iptal' }), d(3, { fasonFirmaId: 5 })], 3, { 1: E, 2: G }), E);
    assert.equal(g([d(1, { durum: 'tamam' }), d(2, { fasonFirmaId: 5 })], 2, { 1: E }), E);
  });
});
