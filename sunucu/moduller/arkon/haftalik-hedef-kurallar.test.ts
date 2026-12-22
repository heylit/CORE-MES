import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { haftalikHedefSemasi } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { gunPaylari, kayittanSatirlar, gunlukHedefler, type GunlukHedefGirdisi, type GunlukHedefKaydi, type GunPayi } from './gunluk-hedef-kurallar.ts';
import { haftaninHedefi, type HaftaGunu, type HaftaIsi, type HaftalikHedefGirdisi } from './haftalik-hedef-kurallar.ts';

// 4712: haftanın hedefi. Kaynaklar ve işler uydurmadır.
const M1 = { tur: 'makine' as const, id: 1 };
const M2 = { tur: 'makine' as const, id: 2 };
const K7 = { tur: 'kisi' as const, id: 7 };
const pay = (isEmriId: number, kaynak: GunPayi['kaynak'], hedef: number | null, yapilan: number, neden: string | null = null): GunPayi => ({ isEmriId, kaynak, hedef, neden, yapilan });
const gun = (n: number, paylar: GunPayi[] = [], o: Partial<HaftaGunu> = {}): HaftaGunu =>
  ({ tarih: `2026-12-${String(20 + n)}`, gelecek: false, gunAlindi: true, paylar, kisiMakineleri: new Map(), ...o });
const is = (haftaBasiKalani: number, o: Partial<HaftaIsi> = {}): HaftaIsi => ({ emirId: 5, emirNo: 'ORN-UE-1', parca: 'ORN Parça', opNo: 10, opAd: 'Freze', haftaBasiKalani, ...o });
const bilgi = (kod: string) => ({ kod, ad: `${kod} adı`, istasyon: 'ORN İst', isMerkeziId: 1 });
const hafta = (gunler: HaftaGunu[], isler: [number, HaftaIsi][], o: Partial<HaftalikHedefGirdisi> = {}) => {
  const r = haftaninHedefi({
    ilkKayit: '2026-12-21', gunler, isler: new Map(isler), makineler: new Map([[1, bilgi('ORN-M1')], [2, bilgi('ORN-M2')], [3, bilgi('ORN-M3')]]), kisiler: new Map([[7, bilgi('ORN-7')], [8, bilgi('ORN-8')]]), ...o,
  });
  assert.equal(haftalikHedefSemasi.safeParse(r).success, true);
  return r;
};
const ozet = (h: { hedef: number | null; yapilan: number; hedefsiz: number }) => [h.hedef, h.yapilan, h.hedefsiz];
const satir = (r: ReturnType<typeof hafta>, tur: 'makine' | 'kisi', id: number) => r.kaynaklar.find((k) => k.tur === tur && k.id === id);

describe('haftanın üretim hedefi (4712)', () => {
  test('ertesi güne kalan parça iki günün hedefinde, haftanın hedefinde bir kez', () => {
    const r = hafta([gun(1, [pay(11, M1, 96, 60)]), gun(2, [pay(11, M1, 40, 40)])], [[11, is(100)]]);
    assert.deepEqual(r.gunler.map(ozet), [[96, 60, 0], [40, 40, 0]]);
    assert.deepEqual([...ozet(r), r.devreden], [100, 100, 0, 36]);
    assert.deepEqual([...ozet(satir(r, 'makine', 1)!), satir(r, 'makine', 1)!.devreden], [100, 100, 0, 36]);
    assert.deepEqual(r.eksikler, []);
  });

  test('kalanı aşmayan günler toplanır, devreden yok; oran %100\'ü aşabilir', () => {
    const r = hafta([gun(1, [pay(11, M1, 40, 50)]), gun(2, [pay(11, M1, 40, 45)])], [[11, is(500)]]);
    assert.deepEqual([...ozet(r), r.devreden], [80, 95, 0, 0]);
  });

  test('bölünmüş iş: hedef parçalarıyla, toplamda bir kez; başka makinede yapılan iş düzeyinde hedefli, makine satırında hedefsiz', () => {
    const r = hafta([gun(1, [pay(11, M1, 40, 35), pay(11, M2, 40, 25)]), gun(2, [pay(12, M1, 30, 0), pay(12, M2, null, 30)])], [[11, is(80)], [12, is(30)]]);
    assert.deepEqual(r.gunler.map(ozet), [[80, 60, 0], [30, 30, 0]]);
    assert.deepEqual(satir(r, 'makine', 1)!.gunler.map(ozet), [[40, 35, 0], [30, 0, 0]]);
    assert.deepEqual(satir(r, 'makine', 2)!.gunler.map(ozet), [[40, 25, 0], [null, 0, 30]]);
    assert.deepEqual(r.eksikler.map((x) => [x.isEmriId, x.kaynak, x.hedef, x.yapilan]), [[11, 'ORN-M1, ORN-M2', 80, 60]]);
  });

  test('hedefi olmayan iş ve gün orana girmez: null ve neden, sıfır ya da yüzde yok', () => {
    const r = hafta([
      gun(1, [pay(11, M1, 50, 50), pay(12, M2, null, 58, 'Çevrim süresi yok')]),
      gun(2, [pay(13, M1, null, 12)]),
      gun(3, [pay(11, M1, null, 9)], { gunAlindi: false }),
      gun(4),
      gun(5, [], { gelecek: true, gunAlindi: false }),
    ], [[11, is(100)], [12, is(90)], [13, is(90)]]);
    assert.deepEqual(r.gunler.map((g) => [g.hal, ...ozet(g), g.neden]), [
      ['kayit', 50, 50, 58, null], ['plansiz', null, 0, 12, 'Planda iş yok'], ['kayit-yok', null, 0, 9, 'Kayıt yok'], ['plansiz', null, 0, 0, 'Planda iş yok'], ['gelecek', null, 0, 0, null],
    ]);
    assert.deepEqual(ozet(r), [50, 50, 79]);
    const m2 = satir(r, 'makine', 2)!;
    assert.deepEqual([m2.hedef, m2.gunler[0]?.neden, m2.gunler[1]?.neden, m2.gunler[2]?.neden], [null, 'Çevrim süresi yok', 'Planda iş yok', 'Kayıt yok']);
    assert.equal(satir(r, 'makine', 3), undefined, 'haftada işi olmayan makine gelmez');
  });

  test('hiç kayıt olmayan hafta: hedef null, yapılan adet yine görünür', () => {
    const r = hafta([gun(1, [pay(11, M1, null, 30)], { gunAlindi: false }), gun(2, [pay(11, M1, null, 20)], { gunAlindi: false })], [[11, is(100)]]);
    assert.deepEqual([...ozet(r), r.devreden, r.eksikler], [null, 0, 50, 0, []]);
    assert.deepEqual(r.gunler.map((g) => g.hedefsiz), [30, 20]);
  });

  test('kişi satırı: kendi işleri ve o gün atandığı makinenin işleri; atama değişince yeni makineninki', () => {
    const r = hafta([
      gun(1, [pay(11, M1, 40, 40), pay(12, M2, 10, 5), pay(13, K7, 8, 6)], { kisiMakineleri: new Map([[7, [1]]]) }),
      gun(2, [pay(11, M1, 40, 40), pay(12, M2, 10, 5)], { kisiMakineleri: new Map([[7, [2]]]) }),
    ], [[11, is(500)], [12, is(500)], [13, is(500)]]);
    const k = satir(r, 'kisi', 7)!;
    assert.deepEqual(k.gunler.map(ozet), [[48, 46, 0], [10, 5, 0]]);
    assert.deepEqual([k.hedef, k.makineler], [58, ['ORN-M1', 'ORN-M2']]);
    assert.equal(satir(r, 'kisi', 8), undefined);
    assert.equal(r.hedef, 108, 'makine ve kişi görünümü toplanmaz');
  });

  test('eksikler: en büyük eksik önce, en çok altı; hedefi olmayan günde yapılan işi eksik göstermez', () => {
    const isler = Array.from({ length: 8 }, (_, i) => i + 1);
    const r = hafta([gun(1, [...isler.map((i) => pay(i, M1, 10 * i, 0)), pay(20, M2, 50, 0)]), gun(2, [pay(20, M2, null, 50)])], [...isler.map((i): [number, HaftaIsi] => [i, is(500)]), [20, is(50)]]);
    assert.deepEqual(r.eksikler.map((x) => x.isEmriId), [8, 7, 6, 5, 4, 3]);
  });

  test('gün payları Günlük hedef\'in geçmiş gün satırlarıyla aynı toplamı verir; iptal iş ve pasif makine yok', () => {
    const ms = (sa: number) => Date.parse('2026-12-21T00:00:00+03:00') + sa * 3_600_000;
    const adim = (kaynak: GunPayi['kaynak'] | null, durum: 'calisiyor' | 'iptal' = 'calisiyor') =>
      ({ emirNo: 'ORN-UE-1', parcaNo: null, parcaAd: null, opNo: 10, opAd: 'Freze', durum, baslama: ms(8), ayarDk: 0, birimDk: 5, cevrimdeParca: 1, adet: 500, kaynak });
    const g: GunlukHedefGirdisi = {
      tarih: '2026-12-21', gunBasi: ms(0), gunSonu: ms(24), an: ms(40), makineler: new Map([[1, bilgi('ORN-M1')], [2, bilgi('ORN-M2')]]), kisiler: new Map([[7, bilgi('ORN-7')]]), takvimler: new Map(),
      planYerleri: [], adimlar: new Map([[11, adim(M1)], [12, adim(M2)], [13, adim(M1, 'iptal')], [14, adim({ tur: 'makine', id: 9 })]]),
      oncekiIyi: new Map(), gunIyi: new Map([[11, 30], [12, 12], [13, 9], [14, 4]]), makineIyi: new Map([[11, new Map([[1, 10], [2, 20]])]]), kisiMakineleri: new Map([[7, [1, 2]]]),
    };
    const kayit = (isEmriId: number, kaynakId: number, hedef: number | null, tur: GunlukHedefKaydi['tur'] = 'planlanan'): GunlukHedefKaydi => ({ kaynakTur: 'makine', kaynakId, isEmriId, tur, hedef, neden: hedef === null ? 'Çevrim süresi yok' : null });
    const kayitlar = [kayit(11, 1, 35, 'kesin'), kayit(11, 1, 40), kayit(12, 2, 9, 'kesin'), kayit(13, 1, 25), kayit(14, 9, 5)];
    const paylar = gunPaylari(g, kayitlar);
    assert.deepEqual(paylar.map((p) => [p.isEmriId, p.kaynak.id, p.hedef, p.yapilan]), [[11, 1, 40, 10], [11, 2, null, 20], [12, 2, null, 12]]);
    const satirlar = kayittanSatirlar(g, gunlukHedefler(g), kayitlar, true);
    for (const id of [1, 2]) {
      const s = satirlar.find((x) => x.tur === 'makine' && x.id === id)!;
      const kendi = paylar.filter((p) => p.kaynak.id === id);
      assert.deepEqual([kendi.reduce((t, p) => t + (p.hedef ?? 0), 0), kendi.reduce((t, p) => t + p.yapilan, 0)], [s.planlanan ?? 0, s.yapilan]);
    }
  });
});
