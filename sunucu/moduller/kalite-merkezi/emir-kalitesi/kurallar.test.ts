import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KmNumuneKurali } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { KmEmirAdimi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { MuayenePlani } from '../kurallar.ts';
import {
  adimHali, kaliteIsiVar, kararinPaketi, lotHali, lotNumuneleri, lotOlcuSecimi, parcaYeriVar, partiHesabi, partiSayimlari, planEksigi, siradakiKaliteIsi, lotGecmisleri, uretimNumuneleri, type KaliteBalonu, type LotKarariOzeti, type PartiGirdisi, type ParcaOlcumu,
} from './kurallar.ts';

const balon = (id: number, ek: Partial<KaliteBalonu> = {}): KaliteBalonu => ({ id, no: id, kritik: false, sinif: null, alt: '9.95', ust: '10.05', ...ek });
const BALONLAR = [balon(1, { kritik: true }), balon(2, { sinif: 'SC' }), balon(3)];
const kural = (ne: KmNumuneKurali['ne'], ek: Partial<KmNumuneKurali> = {}): KmNumuneKurali => ({ kimlik: ne, ne, kim: ['operator'], balonlar: 'hepsi', ...ek });
const siralar = (n: { numuneler: { sira: number }[] }) => n.numuneler.map((x) => x.sira);
const olcum = (sira: number, balonId: number, deger = '10.00', parti: number | null = null): ParcaOlcumu => ({ parti, sira, balonId, deger, nitel: null });
const PLAN = { siniflar: [{ sinif: 'Kritik', n: 5, ac: 0 }, { sinif: 'Majör', n: 3, ac: 1 }, { sinif: 'Minör', n: 2, ac: 1 }] } as unknown as MuayenePlani;
const parti = (ek: Partial<PartiGirdisi> = {}) => partiHesabi({
  parti: { no: null, adet: 10, sayilan: 10 }, numuneler: uretimNumuneleri([kural('ilk'), kural('her', { n: 5 })], BALONLAR, 10), plan: null, kalite: false, basladi: true,
  balonlar: new Map(BALONLAR.map((b) => [b.id, b])), olcumler: [], sirasiz: [], karar: null, ...ek,
});
const tamParca = (sira: number, p: number | null = null) => BALONLAR.map((b) => olcum(sira, b.id, '10.00', p));

describe('5682 emrin kalite sayfası: hangi parçalar ölçülür', () => {
  test('üretim adımı: ilk, her n ve son parça; aynı parçada kurallar birleşir; süre, vardiya ve AQL parça söylemez', () => {
    const n = uretimNumuneleri([kural('ilk'), kural('her', { n: 5, balonlar: 'kritik' }), kural('son', { balonlar: [3] })], BALONLAR, 10);
    assert.deepEqual(siralar(n), [1, 5, 10]);
    assert.deepEqual(n.numuneler.map((x) => n.kumeler[x.kume]), [[1, 2, 3], [1], [1, 3]]);
    assert.deepEqual(siralar(uretimNumuneleri([kural('sure', { n: 60 }), kural('vardiya'), kural('aql')], BALONLAR, 10)), []);
    assert.deepEqual(siralar(uretimNumuneleri([kural('her', { n: 20 }), kural('son')], BALONLAR, 1)), [1], 'tek parçalık emir');
    assert.deepEqual(uretimNumuneleri([kural('ilk', { balonlar: [9] })], BALONLAR, 10).numuneler, [], 'ölçüsü olmayan kural parça istemez');
  });
  test('kontrol lotunun ölçüleri: kuralın seçimi geçer; sıkılaştırılmışta ve adımda karşılığı kalmamış seçimde bütün ölçüler istenir', () => {
    const s = (balonlar: KmNumuneKurali['balonlar'] | null, siki: boolean) => { const x = lotOlcuSecimi(balonlar === null ? undefined : { balonlar }, siki, BALONLAR); return [x.balonlar.map((b) => b.id), x.cikarilan]; };
    assert.deepEqual([s([3], false), s('kritik', false), s([9], false), s(null, true)], [[[3], false], [[1], false], [[1, 2, 3], false], [[1, 2, 3], false]]);
    assert.deepEqual([s([3], true), s([1, 2, 3], true), s('hepsi', true)], [[[1, 2, 3], true], [[1, 2, 3], false], [[1, 2, 3], false]]);
  });
  test('kontrol lotu: her sınıf kendi adedi kadar parçada; lottan büyük numune lota iner; plansız küçük lotta her parça', () => {
    const n = lotNumuneleri(PLAN, BALONLAR, 100);
    assert.deepEqual(n.numuneler.map((x) => [x.sira, n.kumeler[x.kume]]), [[1, [1, 2, 3]], [2, [1, 2, 3]], [3, [1, 2]], [4, [1]], [5, [1]]]);
    assert.deepEqual(siralar(lotNumuneleri(PLAN, BALONLAR, 1)), [1]);
    assert.deepEqual(siralar(lotNumuneleri(null, BALONLAR, 3)), [1, 2, 3]);
    const yuzde = { siniflar: [{ sinif: 'Kritik', n: 500, ac: 0 }] } as unknown as MuayenePlani;
    const cok = lotNumuneleri(yuzde, BALONLAR, 500);
    assert.deepEqual([cok.numuneler.length, cok.kumeler], [500, [[1]]], '%100 kritik ölçüde balon kümesi yinelenmez');
  });
});

describe('5682 partinin ölçüm sayacı', () => {
  test('eksik, tamam ve sınır dışı parça ayrılır; yapılan yalnız bütün ölçüsü girilmiş parçadır', () => {
    const p = parti({ olcumler: [...tamParca(1), olcum(5, 1, '10.30'), olcum(5, 2), olcum(5, 3), olcum(10, 1)] });
    assert.deepEqual(p.numuneler.map((n) => [n.hal, n.eksik]), [['tamam', 0], ['bozuk', 0], ['eksik', 2]]);
    assert.deepEqual([p.yapilan, p.sinirDisi, p.olculecek], [2, 1, 1]);
  });
  test('iyi parça bozuk parçayı örtmez; uygunluk bugünkü sınırdan hesaplanır', () => {
    assert.equal(parti({ olcumler: [olcum(1, 1, '10.30'), olcum(5, 1)] }).sinirDisi, 1);
    const dar = new Map(BALONLAR.map((b) => [b.id, b.id === 1 ? { ...b, ust: '9.99' } : b]));
    assert.equal(parti({ balonlar: dar, olcumler: tamParca(1) }).sinirDisi, 1);
  });
  test('üretimde yalnız sayılmış parça beklenir, ilk parça sayılmadan da; başlamamış adımda hiçbiri', () => {
    const bekleyen = (sayilan: number | null, basladi = true) => parti({ parti: { no: null, adet: 10, sayilan }, basladi }).olculecek;
    assert.deepEqual([bekleyen(null), bekleyen(4), bekleyen(5), bekleyen(10), bekleyen(10, false)], [1, 1, 2, 3, 0]);
    assert.equal(parti({ kalite: true, plan: PLAN, numuneler: lotNumuneleri(PLAN, BALONLAR, 10), parti: { no: null, adet: 10, sayilan: 0 } }).olculecek, 5, 'kalite adımına lot bütün gelir');
  });
  test('parçası yazılmamış ölçüm sayaca girmez ama o kadar parça yeniden istenmez', () => {
    const p = parti({ sirasiz: BALONLAR.map((b) => ({ parti: null, balonId: b.id, adet: 2 })) });
    assert.deepEqual([p.yapilan, p.olculecek], [0, 1]);
    assert.equal(parti({ sirasiz: [{ parti: null, balonId: 1, adet: 9 }] }).olculecek, 3, 'bir ölçünün fazlası ötekinin eksiğini kapatmaz');
  });
  test('partisi bilinmeyen sayım: sürerken yalnız söylenir, bitince partiler adedini aşmadan sayılmış olur; bölünmemişte ve tam bilinende değişmez', () => {
    const p = (no: number | null, sayilan: number | null, adet = 5) => ({ no, adet, sayilan });
    const s = (...g: Parameters<typeof partiSayimlari>) => { const x = partiSayimlari(...g); return [x.partisiz, x.partiler.map((y) => y.sayilan)]; };
    assert.deepEqual(s([p(1, 0), p(2, 2)], 10, false), [8, [0, 2]]);
    assert.deepEqual(s([p(1, 0), p(2, 2)], 10, true), [8, [5, 5]]);
    assert.deepEqual(s([p(1, 0), p(2, 2)], 3, true), [1, [1, 3]], 'erken biten adımda bilinmeyen adetten fazlası istenmez');
    assert.deepEqual(s([p(1, 4), p(2, 3)], 7, true), [0, [4, 3]]);
    assert.deepEqual(s([p(null, 7, 10)], 7, true), [0, [7]]);
  });

  test('parçanın yeri: parti o anki partilerden biri, sıra onun adedi içinde', () => {
    const l = [{ no: 1, adet: 5 }, { no: 2, adet: 3 }];
    assert.deepEqual([parcaYeriVar(l, 2, 3), parcaYeriVar(l, 2, 4), parcaYeriVar(l, 3, 1), parcaYeriVar(l, null, 1), parcaYeriVar([{ no: null, adet: 5 }], null, 5)], [true, false, false, false, true]);
  });

  test('kusur sayısı parçadır: aynı sınıftan iki ölçüsü sınır dışı parça bir kez sayılır, sınıflar karışmaz', () => {
    const iki = [...BALONLAR, balon(4, { kritik: true })];
    const p = parti({ kalite: true, plan: PLAN, balonlar: new Map(iki.map((b) => [b.id, b])), numuneler: lotNumuneleri(PLAN, iki, 10), olcumler: [olcum(1, 1, '11'), olcum(1, 4, '11'), olcum(2, 2, '11')] });
    assert.deepEqual(p.siniflar?.map((s) => [s.sinif, s.n, s.ac, s.bulunan]), [['Kritik', 5, 0, 1], ['Majör', 3, 1, 1], ['Minör', 2, 1, 0]]);
  });
  test('lot kuralında hiçbir ölçüsü seçilmeyen sınıf istenmedi sayılır, yine de ölçülüp sınır dışı çıkarsa yazılır; adımda ölçüsü olmayan sınıf sayısını korur', () => {
    const secilen = [BALONLAR[1]!, BALONLAR[2]!], ek = { kalite: true, plan: PLAN, istenen: secilen, numuneler: lotNumuneleri(PLAN, secilen, 10) };
    const s = (x: Partial<PartiGirdisi>) => parti({ ...ek, ...x }).siniflar?.map((c) => [c.sinif, c.n, c.bulunan]);
    assert.deepEqual(s({}), [['Kritik', null, null], ['Majör', 3, 0], ['Minör', 2, 0]]);
    assert.deepEqual(s({ olcumler: [olcum(1, 1, '11')] })?.[0], ['Kritik', null, 1]);
    assert.deepEqual(s({ balonlar: new Map(secilen.map((b) => [b.id, b])) })?.[0], ['Kritik', 5, 0], 'gözle bulunan kusur yazılabilsin');
  });
});

const hal = (ek: Partial<Parameters<typeof adimHali>[0]> = {}) => adimHali({ tur: 'uretim', balon: 3, planli: true, durduruldu: false, basladi: true, partiler: [parti()], ...ek });
const karar = (sonuc: 'Kabul' | 'Ret', no: number | null = null): LotKarariOzeti => ({ parti: no, no: 'LOT-1', sonuc, kisi: 'ORN', tarih: '2026-12-01' });

describe('5682 adımın hâli ve sıradaki iş', () => {
  test('hâl sırası: fason ve dış kontrol kendi yolunda; ret her şeyden önce; ölçü yoksa plan sorulmaz', () => {
    const lot = (k: LotKarariOzeti | null) => parti({ kalite: true, plan: PLAN, numuneler: lotNumuneleri(PLAN, BALONLAR, 1), parti: { no: null, adet: 1, sayilan: 0 }, olcumler: tamParca(1), karar: k });
    assert.deepEqual([
      hal({ tur: 'fason' }).hal, hal({ tur: 'muayene' }).hal, hal({ balon: 0, planli: false }).hal, hal({ planli: false }).hal, hal().hal, hal({ basladi: false, partiler: [parti({ basladi: false })] }).hal,
      hal({ tur: 'kalite', partiler: [lot(null)] }).hal, hal({ tur: 'kalite', partiler: [lot(karar('Kabul'))] }).hal, hal({ tur: 'kalite', partiler: [lot(karar('Kabul')), lot(null)] }).hal,
      hal({ tur: 'kalite', partiler: [lot(karar('Kabul')), lot(karar('Ret'))] }).hal, hal({ tur: 'kalite', durduruldu: true, partiler: [lot(null)] }).hal,
    ], ['gkk', 'muayene', 'olcu-yok', 'plan-yok', 'olculecek', 'sirada', 'karar', 'kabul', 'karar', 'ret', 'durduruldu']);
    assert.equal(hal({ partiler: [parti({ olcumler: [1, 5, 10].flatMap((s) => tamParca(s)) })] }).hal, 'olculdu');
    assert.equal(hal({ partiler: [parti({ parti: { no: null, adet: 10, sayilan: 1 }, olcumler: tamParca(1) })] }).hal, 'suruyor', 'sırası gelen ölçüldü, kalanı sayılmadı');
  });
  test('sıradaki iş: önce bitmemiş adımın işi; bitmiş adımın ölçülmemiş parçası en son; ölçüsü olmayan parçada resim', () => {
    const a = (opNo: number, h: KmEmirAdimi['hal'], durum: KmEmirAdimi['durum'] = 'bekliyor', halAdedi: number | null = null) => ({ opNo, hal: h, durum, halAdedi });
    const is = (l: ReturnType<typeof a>[], olcu = 3) => { const i = siradakiKaliteIsi(olcu, l); return [i.kod, i.opNo, i.adet, kaliteIsiVar(i)]; };
    assert.deepEqual(is([a(10, 'olculecek', 'tamam', 4), a(20, 'plan-yok')]), ['plan-yok', 20, null, true]);
    assert.deepEqual(is([a(10, 'olculecek', 'tamam', 4), a(20, 'sirada')]), ['olculmedi', 10, 4, true]);
    assert.deepEqual(is([a(10, 'olculdu', 'tamam'), a(20, 'olculecek', 'calisiyor', 2)]), ['olculecek', 20, 2, true]);
    assert.deepEqual(is([a(10, 'olculdu', 'tamam'), a(20, 'karar', 'tamam')]), ['karar', 20, null, true]);
    assert.deepEqual(is([a(10, 'olcu-yok')], 0), ['olcu-yok', null, null, true]);
    assert.deepEqual(is([a(10, 'olculdu', 'tamam'), a(20, 'kabul', 'tamam')]), ['bitti', null, null, false]);
    assert.deepEqual(is([a(10, 'sirada'), a(20, 'gkk')]), ['uretim', null, null, false]);
    assert.deepEqual(is([a(20, 'gkk')], 0), ['uretim', null, null, false], 'yalnız fasonu olan emir ölçü beklemez');
    assert.deepEqual([planEksigi({ olcu: 0, planli: 0, olculen: 2 }), planEksigi({ olcu: 3, planli: 1, olculen: 2 }), planEksigi({ olcu: 3, planli: 2, olculen: 2 }), planEksigi({ olcu: 0, planli: 0, olculen: 0 })], [true, true, false, false]);
  });
  test('emrin lot hâli: kalite adımı yok, terminale gitmedi, verilmedi, kabul, ret', () => {
    const a = (kararlar: (LotKarariOzeti | null)[], terminalde = true, tur: KmEmirAdimi['tur'] = 'kalite') => ({ tur, terminalde, partiler: kararlar.map((k) => parti({ karar: k })) });
    assert.deepEqual([
      lotHali([a([null], true, 'uretim')]), lotHali([a([null], false)]), lotHali([a([null])]), lotHali([a([karar('Kabul'), null])]), lotHali([a([karar('Kabul'), karar('Ret')])]),
    ].map((l) => [l.hal, l.kararli, l.toplam]), [['adim-yok', 0, 0], ['gonderilmedi', 0, 1], ['verilmedi', 0, 1], ['kabul', 1, 2], ['ret', 2, 2]]);
  });
});

describe('5682 terminalin lot kararı', () => {
  test('paket anahtarı terminalin yazdığı biçimdir', () => {
    assert.deepEqual(kararinPaketi('tmi-ie-12:1764500000000'), { isEmriId: 12, parti: null });
    assert.deepEqual(kararinPaketi('tmi-ie-12-p2:1764500000000'), { isEmriId: 12, parti: 2 });
    assert.deepEqual([kararinPaketi('tmi-12:1'), kararinPaketi(null), kararinPaketi('x-tmi-ie-12:1')], [null, null, null]);
  });
  test('partinin son kararı geçer; öteki partinin kararı karışmaz; bozuk kayıt atlanır', () => {
    const k = (anahtar: string, no: string, sonuc: string, tarih = '2026-12-01') => ({ kaynakAnahtari: anahtar, no, karar: sonuc, tarih, muayeneci: 'ORN' });
    const m = lotGecmisleri([k('tmi-ie-7-p1:3', 'LOT-26-10', 'Kabul'), k('tmi-ie-7-p1:1', 'LOT-26-9', 'Ret'), k('tmi-ie-7-p2:1', 'LOT-26-11', 'Ret'), k('tmi-ie-7-p2:1', 'LOT-26-12', 'Beklemede'), k('elle', 'LOT-26-13', 'Kabul')]);
    assert.deepEqual([...m.keys()], [7]);
    assert.deepEqual(m.get(7)!.map(({ karar: x }) => [x.parti, x.no, x.sonuc]).sort(), [[1, 'LOT-26-10', 'Kabul'], [2, 'LOT-26-11', 'Ret']]);
  });
});
