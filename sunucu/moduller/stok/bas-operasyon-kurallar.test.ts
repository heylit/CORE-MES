// 5487: malzemesiz ilk operasyonun kararını ham maddeye bölen saf kurallar. Miktarlar binde.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { birakilanOnce, type HamSatiri, kararaAyir, kusurunHammaddesi, saglamaDusen } from './bas-operasyon-kurallar.ts';
import { oncesiStoksuz, parcaninHammaddesi, parcasiYok } from './kurallar.ts';

const s = (partiId: number, miktar: number, kaliteDurumu: HamSatiri['kaliteDurumu'] = 'serbest', konumId = 1): HamSatiri => ({ konumId, partiId, kaliteDurumu, miktar: BigInt(miktar) });
const kisa = (l: readonly (HamSatiri & { karar?: unknown })[]): unknown[] => l.map((x) => [x.partiId, x.kaliteDurumu, Number(x.miktar), ...(x.karar === undefined ? [] : [x.karar])]);

describe('5487 adımın parçası stokta nerede başlar', () => {
  // [önceki adımlar, onlarda parça var mı, adımın girdisi var mı, öncül (dallı)] -> [parçası yok, öncesi stoksuz]
  const DURUMLAR: [string, number[], boolean[], boolean, number[] | null, boolean, boolean][] = [
    ['ilk adım, malzemesi var', [], [], true, null, false, false],
    ['ilk adım, malzemesi yok', [], [], false, null, true, false],
    ['ikinci malzemesiz adım', [10], [false], false, null, true, true],
    ['malzemenin yazılı olduğu ikinci adım', [10], [false], true, null, false, true],
    ['parça önceki adımdan gelir', [10], [true], false, null, false, false],
    ['malzemesiz adımın arkasında parça gelir', [10, 20], [false, true], false, null, false, false],
    ['dallı rotada karar öncüllerdendir', [10], [false], false, [10], false, false],
  ];
  for (const [ad, oncekiOpNolari, oncekiParcali, girdili, onculOpNolari, yok, stoksuz] of DURUMLAR) test(ad, () => {
    const b = { oncekiOpNolari, oncekiParcali, girdiler: girdili ? ['ham'] : [], onculOpNolari };
    assert.deepEqual([parcasiYok(b), oncesiStoksuz(b)], [yok, stoksuz]);
  });
});

describe('5487 parçanın ham maddesi, planın hangi kalemi', () => {
  type Plan = Parameters<typeof parcaninHammaddesi>[0];
  const sarf = (malzemeId: number, ek: Partial<Plan['sarflar'][number]> = {}): Plan['sarflar'][number] => ({ malzemeId, statuId: null, miktar: 1n, ...ek });
  const giris = { malzemeId: null, miktar: 1n }, cevirme = { malzemeId: 7, kaynakStatuId: null, hedefStatuId: 3, miktar: 1n };
  const DURUMLAR: [string, Plan, number | undefined][] = [
    ['ürün girerken ilk girdi; ötekiler yan malzeme', { sarflar: [sarf(1), sarf(2)], cevirme: null, giris }, 1],
    ['ara adımda çevrilen; bütün sarflar yan malzeme', { sarflar: [sarf(2)], cevirme, giris: null }, 7],
    ['önceki adımdan gelen parça ham madde değil', { sarflar: [sarf(1, { statuId: 3, tasinan: true }), sarf(2)], cevirme: null, giris }, undefined],
    ['çıktı kartlı adımdan gelen, statüsüz parça da', { sarflar: [sarf(1, { tasinan: true })], cevirme: null, giris }, undefined],
    ['önceki adımın parçasını çeviren', { sarflar: [], cevirme: { ...cevirme, kaynakStatuId: 2, tasinan: true }, giris: null }, undefined],
    ['girdisi olmayan adım', { sarflar: [], cevirme: null, giris }, undefined],
    ['parçası ilerlemeyen adımın yan malzemesi', { sarflar: [sarf(2)], cevirme: null, giris: null }, undefined],
  ];
  for (const [ad, plan, beklenen] of DURUMLAR) test(ad, () => { assert.equal(parcaninHammaddesi(plan)?.malzemeId, beklenen); });
});

describe('5487 kararı ham maddeye bölen kurallar', () => {
  test('kusurlu parçanın ham maddesi yukarı yuvarlanır; hepsiyse hepsidir, hiçbir zaman miktarı aşmaz', () => {
    const pay = (bekleyen: bigint, red: bigint, adet: bigint, miktar: bigint) => { const p = kusurunHammaddesi({ bekleyen, red }, adet, miktar); return [p.bekleyen, p.red]; };
    assert.deepEqual(pay(4000n, 0n, 20_000n, 20_000n), [4000n, 0n]);
    // Parça başına 0,333 kg; 20 parça 6,660 kg.
    assert.deepEqual(pay(4000n, 1000n, 20_000n, 6660n), [1332n, 333n]);
    assert.deepEqual(pay(1000n, 0n, 3000n, 1000n), [334n, 0n]);
    assert.deepEqual(pay(3000n, 0n, 3000n, 1000n), [1000n, 0n]);
    assert.deepEqual(pay(5000n, 0n, 3000n, 1000n), [1000n, 0n]);
    assert.deepEqual([pay(0n, 0n, 3000n, 1000n), pay(1000n, 0n, 0n, 1000n)], [[0n, 0n], [0n, 0n]]);
  });

  test('sayımı geri alınan parçadan kalan kırmızı ham madde önce alınır; yerine en son seçilen sağlam satır düşer', () => {
    const secilen = [s(1, 10_000), s(2, 10_000)];
    const { satirlar, alinan } = birakilanOnce(secilen, [s(1, 4000, 'red')], 4000n);
    assert.deepEqual([kisa(satirlar), alinan], [[[1, 'serbest', 10_000], [2, 'serbest', 6000], [1, 'red', 4000]], 4000n]);
    // Seçilen satırlar değişmez.
    assert.equal(secilen[1]!.miktar, 10_000n);
  });
  test('kalan kırmızı istenenden çoksa istenen kadar, seçilenden çoksa seçilen kadar alınır', () => {
    assert.deepEqual([kisa(birakilanOnce([s(1, 10_000)], [s(1, 9000, 'red')], 4000n).satirlar)], [[[1, 'serbest', 6000], [1, 'red', 4000]]]);
    const hepsi = birakilanOnce([s(1, 3000)], [s(1, 9000, 'red')], 4000n);
    assert.deepEqual([kisa(hepsi.satirlar), hepsi.alinan], [[[1, 'red', 3000]], 3000n]);
  });
  test('kırmızı satır zaten seçilmişse bir daha eklenmez; başka lotun ya da yerin kırmızısı eklenir', () => {
    const var_ = birakilanOnce([s(1, 6000), s(1, 4000, 'red')], [s(1, 4000, 'red')], 4000n);
    assert.deepEqual([kisa(var_.satirlar), var_.alinan], [[[1, 'serbest', 6000], [1, 'red', 4000]], 4000n]);
    const kismen = birakilanOnce([s(1, 8000), s(1, 1000, 'red')], [s(1, 4000, 'red')], 4000n);
    assert.deepEqual([kisa(kismen.satirlar), kismen.alinan], [[[1, 'serbest', 5000], [1, 'red', 1000], [1, 'red', 3000]], 4000n]);
    const fazla = birakilanOnce([s(1, 8000), s(1, 1000, 'red')], [s(1, 3000, 'red')], 5000n);
    assert.deepEqual([kisa(fazla.satirlar), fazla.alinan], [[[1, 'serbest', 6000], [1, 'red', 1000], [1, 'red', 2000]], 3000n], 'satırda duran kadar');
    const baska = birakilanOnce([s(1, 6000), s(1, 4000, 'red')], [s(2, 2000, 'red')], 4000n);
    assert.deepEqual([kisa(baska.satirlar), baska.alinan], [[[1, 'serbest', 6000], [1, 'red', 2000], [2, 'red', 2000]], 2000n]);
  });
  test('yerine alınan önce işin bırakmadığı kırmızıdan düşer, seçilme sırası ne olursa olsun; yetmezse sağlamdan', () => {
    for (const secilen of [[s(1, 4000), s(2, 4000, 'red')], [s(2, 4000, 'red'), s(1, 4000)]]) {
      assert.deepEqual(kisa(birakilanOnce(secilen, [s(1, 3000, 'red')], 3000n).satirlar).sort(), [[1, 'red', 3000], [1, 'serbest', 4000], [2, 'red', 1000]]);
      assert.deepEqual(kisa(birakilanOnce(secilen, [s(1, 6000, 'red')], 6000n).satirlar).sort(), [[1, 'red', 6000], [1, 'serbest', 2000]]);
    }
    // Hepsi başkasının kırmızısı: yerine işin bıraktığı geçer, ikisi birden alınmaz.
    assert.deepEqual(kisa(birakilanOnce([s(2, 4000, 'red')], [s(1, 4000, 'red')], 4000n).satirlar), [[1, 'red', 4000]]);
    // Aynı satırda işin bıraktığından fazlası lotun kendi kırmızısıdır, o da verilir.
    assert.deepEqual(kisa(birakilanOnce([s(1, 5000, 'red')], [s(1, 2000, 'red'), s(3, 1000, 'red')], 3000n).satirlar), [[1, 'red', 4000], [3, 'red', 1000]]);
  });
  test('seçilenin toplamı hiçbir durumda değişmez; işin bıraktığı, istenen ve duran kadar alınır', () => {
    const N = [0, 1, 2, 3];
    for (const saglam of N) for (const kendi of N) for (const baskasi of N) for (const birakilan of N) for (const istenen of [1, 2, 4, 9]) for (const ters of [false, true]) {
      const secilen = [s(1, saglam), s(1, kendi, 'red'), s(2, baskasi, 'red')].filter((x) => x.miktar > 0n);
      if (ters) secilen.reverse();
      const toplam = saglam + kendi + baskasi, { satirlar, alinan } = birakilanOnce(secilen, birakilan === 0 ? [] : [s(1, birakilan, 'red')], BigInt(istenen));
      const ad = JSON.stringify({ saglam, kendi, baskasi, birakilan, istenen, ters }), adet = (parti: number, kalite: string): number => satirlar.reduce((t, x) => (x.partiId === parti && x.kaliteDurumu === kalite ? t + Number(x.miktar) : t), 0);
      assert.equal(satirlar.reduce((t, x) => t + Number(x.miktar), 0), toplam, ad);
      assert.equal(Number(alinan), Math.min(istenen, toplam, birakilan), ad);
      // Sağlamdan ancak verilecek başka kırmızı kalmayınca düşer.
      if (adet(1, 'serbest') < saglam) assert.equal(adet(1, 'red') + adet(2, 'red'), Math.max(Math.min(kendi, birakilan), Number(alinan)), ad);
    }
  });
  test('teslim alınmadan kullanılanın örtülü payı satırdan çok kalmaz', () => {
    const { satirlar } = birakilanOnce([{ ...s(1, 10_000), ortulu: 9000n }], [s(1, 4000, 'red')], 4000n);
    assert.deepEqual(satirlar.map((x) => x.ortulu), [6000n, undefined]);
  });

  test('en iyi satırdan başlayarak önce reddedilen, sonra bekleyen ayrılır; pay satırlar boyunca bir kez dağıtılır', () => {
    const ayir = kararaAyir({ red: 3000n, bekleyen: 4000n });
    assert.deepEqual(kisa(ayir(s(1, 5000))), [[1, 'serbest', 3000, 'red'], [1, 'serbest', 2000, 'karar_bekliyor']]);
    assert.deepEqual(kisa(ayir(s(2, 5000, 'sartli'))), [[2, 'sartli', 3000, null], [2, 'sartli', 2000, 'karar_bekliyor']]);
    assert.deepEqual(kisa(ayir(s(3, 5000))), [[3, 'serbest', 5000, null]]);
  });
  test('kırmızı satır kararı üstlenmez; pay arkasından gelen satıra ve eksiye kalır', () => {
    const ayir = kararaAyir({ red: 3000n, bekleyen: 4000n });
    assert.deepEqual(kisa(ayir(s(1, 1000))), [[1, 'serbest', 1000, 'red']]);
    assert.deepEqual(kisa(ayir(s(1, 5000, 'red'))), [[1, 'red', 5000, null]]);
    assert.deepEqual(kisa(ayir({ konumId: 1, partiId: null, miktar: 7000n } as unknown as HamSatiri)).map((x) => (x as unknown[]).slice(2)), [[1000, null], [2000, 'red'], [4000, 'karar_bekliyor']]);
  });
  test('pay yoksa satır bölünmez', () => {
    assert.deepEqual(kisa(kararaAyir({ red: 0n, bekleyen: 0n })(s(1, 5000))), [[1, 'serbest', 5000, null]]);
  });
});

describe('5487 sağlam sayılana düşen kırmızı ham madde', () => {
  const b = (partiId: number | null, miktar: number): { partiId: number | null; miktar: bigint } => ({ partiId, miktar: BigInt(miktar) });
  const lotsuz: HamSatiri = { konumId: 1, partiId: null, kaliteDurumu: 'red', miktar: 2000n };
  const DURUMLAR: [string, HamSatiri[], ReturnType<typeof b>[], number, number][] = [
    ['işlerin bıraktığından seçilen kadar', [s(1, 10_000), s(1, 1000, 'red')], [b(1, 4000)], 0, 1000],
    ['lotun kendi kalite kararıyla kırmızı olanı sayılmaz', [s(1, 6000, 'red')], [b(1, 4000)], 0, 4000],
    ['iş kırmızı bırakmadıysa sıfır', [s(1, 6000, 'red')], [], 0, 0],
    ['reddedilenin yerine alınan dışındadır', [s(1, 6000, 'red')], [b(1, 6000)], 4000, 2000],
    ['hepsi reddedilenin yerineyse sıfır', [s(1, 4000, 'red')], [b(1, 6000)], 4000, 0],
    ['başka lotun bıraktığı bu satırlara yazılmaz', [s(1, 4000, 'red')], [b(2, 4000)], 0, 0],
    ['lot lot toplanır; lotsuz satır kendi payıyla', [s(1, 4000, 'red'), s(2, 3000, 'red'), lotsuz], [b(1, 1000), b(2, 9000), b(null, 2000)], 0, 6000],
    ['bir lotun iki yerdeki kırmızısı birlikte sayılır', [s(1, 2000, 'red'), s(1, 2000, 'red', 2)], [b(1, 3000)], 0, 3000],
    ['serbest ve bekleyen satır sayılmaz', [s(1, 4000), s(1, 4000, 'karar_bekliyor')], [b(1, 4000)], 0, 0],
    ['işlerin bıraktığından çok harcanmış lot ötekinin payını azaltmaz', [s(1, 2000, 'red'), s(2, 3000, 'red')], [b(1, -5000), b(2, 3000)], 0, 3000],
  ];
  for (const [ad, satirlar, birakilan, alinan, beklenen] of DURUMLAR) test(ad, () => { assert.equal(saglamaDusen(satirlar, birakilan, BigInt(alinan)), BigInt(beklenen)); });
});
