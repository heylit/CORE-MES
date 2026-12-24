import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IsHedefi, KaynakHedefi } from './sozlesme/gunluk-hedef.ts';
import { cevrimSuresiSn, hedefSayaci, HEDEF_YOK_ILETISI, panoOzeti, uretimHedefi, type UretimHedefiGirdisi } from './uretim-hedefi.ts';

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

describe('hedefle karşılaştırılan yapılan (4953)', () => {
  const is = (isEmriId: number, planlanan: number | null, yapilan: number, ek: Partial<IsHedefi> = {}): IsHedefi => ({
    isEmriId, emirNo: 'ORN-UE-1', parcaNo: null, parcaAd: null, opNo: 10, opAd: 'Freze', planBaslangic: null, planBitis: null, durum: 'calisiyor', baslama: null,
    planlanan, kesin: null, yapilan, planaGore: null, planDisi: false, neden: null, ...ek,
  });
  const satir = (tur: KaynakHedefi['tur'], id: number, isler: IsHedefi[]): KaynakHedefi => ({
    tur, id, kod: `ORN-${String(id)}`, ad: 'ORN', istasyon: null, isMerkeziId: null, vardiya: null, vardiyaDk: null, planlanan: null, kesin: null,
    yapilan: isler.reduce((t, i) => t + i.yapilan, 0), planaGore: null, doluluk: null, makineler: [], isler, neden: null,
  });
  const ozet = (kaynaklar: KaynakHedefi[]) => panoOzeti({ makine: null, sapma: null, hazirlik: null, bakim: null, hedef: { kaynaklar } }).hedef;

  test('93 parçanın 90ı plan dışı işten: yapılan 3 / 305, 90 ayrı', () => {
    assert.deepEqual(ozet([satir('makine', 1, [is(1, 305, 3), is(2, null, 90, { planDisi: true, kesin: 95 })])]), { planlanan: 305, yapilan: 3, planDisi: 90, hedefsiz: 0 });
  });

  test('plandakinden başka makinede yapılan parça plan dışı değildir; satırında da öyle', () => {
    const l = [satir('makine', 1, [is(1, null, 60, { planDisi: true, kesin: 80 })]), satir('makine', 2, [is(1, 80, 0)])];
    assert.deepEqual(ozet(l), { planlanan: 80, yapilan: 60, planDisi: 0, hedefsiz: 0 });
    const t = hedefSayaci(l, 'makine', (i) => i.kesin ?? i.planlanan)(l[0]!.isler);
    assert.deepEqual([t.kesin, t.yapilan, t.planDisi], [80, 60, 0]);
  });

  test('planda olup hedefi çıkmayan işin adedi orana girmez, plan dışı da denmez; yalnız kişiye planlı iş makine hedefini şişirmez', () => {
    assert.deepEqual(ozet([satir('makine', 1, [is(1, 100, 10), is(2, null, 5)])]), { planlanan: 100, yapilan: 10, planDisi: 0, hedefsiz: 5 });
    const kisiye = [satir('makine', 1, [is(1, 100, 10), is(3, null, 7, { planDisi: true })]), satir('kisi', 7, [is(3, 50, 0)])];
    assert.deepEqual(ozet(kisiye), { planlanan: 100, yapilan: 10, planDisi: 0, hedefsiz: 7 });
  });

  test('plan dışı işin önde olması plandaki işin gerisini gizlemez; kesin toplamına da girmez', () => {
    const l = [satir('makine', 1, [is(1, 50, 5, { kesin: 45, planaGore: -20 }), is(2, null, 90, { planDisi: true, kesin: 95, planaGore: 30 })])];
    const t = hedefSayaci(l, 'makine')(l[0]!.isler);
    assert.deepEqual([t.planaGore, t.kesin], [-20, 45]);
  });

  test('yalnız plan dışı üretimde planlanan null, yapılan 0', () => {
    assert.deepEqual(ozet([satir('makine', 1, [is(2, null, 90, { planDisi: true })])]), { planlanan: null, yapilan: 0, planDisi: 90, hedefsiz: 0 });
  });
});
