import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { binde, kararPayi, type KararNeti, type KararTasimasi } from './kurallar.ts';
import type { LotPayi } from './red-paylari-kurallar.ts';
import {
  type BekleyenSatiri, fasondanKirmizi, gkkRediHaric, islereBol, type KaliteliNet, kirmiziNedenleri, retSonrasiCikan, stoktaBulunamayan,
} from './uygunsuzluk-kapanisi-kurallar.ts';

// 5383 T20: kapanan uygunsuzluğun parçasından ne kadarı yeniden karar bekler (saf).
const [A, B] = [1, 2];
const adet = (n: number): bigint => BigInt(n) * 1000n;
const satir = (konumId: number, miktar: number, o: { serbest?: number; partiId?: number; emri?: number } = {}): BekleyenSatiri =>
  ({ konumId, partiId: o.partiId ?? 1, miktar: String(miktar), serbest: String(o.serbest ?? miktar), partiEmriId: o.emri ?? null });
const net = (konumId: number, uretimEmriId: number, n: number, o: { yolda?: number; partiId?: number; yerinde?: boolean } = {}): KararNeti =>
  ({ konumId, partiId: o.partiId ?? 1, uretimEmriId, net: String(n), yurutulen: String(n), yolda: String(o.yolda ?? 0), yerinde: o.yerinde ?? true });
const yol = (konumId: number, hedefKonumId: number): KararTasimasi => ({ konumId, partiId: 1, hedefKonumId, hedefPartiId: 1, uretimEmriId: null });
const sade = (m: ReadonlyMap<number, bigint>) => Object.fromEntries([...m].map(([is, x]) => [is, Number(x) / 1000]));
const bulunamayan = (satirlar: BekleyenSatiri[], netler: KararNeti[], isler: Record<number, number>, tasimalar: KararTasimasi[] = []) =>
  sade(stoktaBulunamayan(satirlar, netler, tasimalar, new Map(Object.entries(isler).map(([is, n]) => [Number(is), adet(n)]))));

describe('Reddedildikten sonra hurdaya çıkan parça (saf)', () => {
  const l = (...x: [number, number][]) => x.map(([an, n]) => ({ an: BigInt(an), miktar: adet(n) }));
  const cikan = (retler: [number, number][], islenmis: number, ...cikanlar: [number, number][]): number => Number(retSonrasiCikan(l(...retler), adet(islenmis), l(...cikanlar))) / 1000;
  test('yalnız kendinden önce verilmiş, parçaya işlenmemiş retten düşer', () => {
    assert.deepEqual([cikan([[1, 5]], 0, [2, 3]), cikan([[1, 5]], 0, [2, 3], [3, 4]), cikan([[2, 5]], 0, [1, 3]), cikan([[1, 5]], 5, [2, 3]), cikan([[1, 5]], 3, [2, 3])], [3, 5, 0, 0, 2]);
  });
  test('sonraki ret önceki çıkışla düşmez; işlenmiş olan ilk retlerindir', () => {
    assert.deepEqual([cikan([[1, 4], [3, 6]], 4, [2, 3]), cikan([[1, 4], [3, 6]], 4, [2, 3], [4, 1]), cikan([[1, 4], [3, 6]], 0, [2, 5])], [0, 1, 4]);
  });
  test('aynı anda verilen ret çıkıştan öncedir; sıralama verilişe bakmaz', () => {
    assert.deepEqual([cikan([[1, 4]], 0, [1, 2]), cikan([[3, 6], [1, 4]], 4, [4, 1], [2, 3])], [2, 1]);
  });
});

describe('İşin stokta bulunamayan karar bekleyeni (saf)', () => {
  test('stokta duranı düşer; hepsi duruyorsa iş listede yoktur', () => {
    assert.deepEqual(bulunamayan([satir(10, 3)], [net(10, A, 3)], { [A]: 5 }), { [A]: 2 });
    assert.deepEqual(bulunamayan([satir(10, 5)], [net(10, A, 5)], { [A]: 5 }), {});
    assert.deepEqual(bulunamayan([], [net(10, A, 5)], { [A]: 5 }), { [A]: 5 }, 'hepsi uygunsuzlukta');
  });
  test('aynı parça iki işe sayılmaz; ortak satırda iş kendi payını bulur', () => {
    assert.deepEqual(bulunamayan([satir(10, 4)], [net(10, A, 3), net(10, B, 3)], { [A]: 3, [B]: 3 }), { [B]: 2 }, 'stokta 6 beklerken 4 duruyor');
    assert.deepEqual(bulunamayan([satir(10, 3, { emri: B }), satir(20, 3, { emri: A })], [net(10, B, 3), net(20, A, 3)], { [A]: 4, [B]: 4 }), { [A]: 1, [B]: 1 });
  });
  test('taşınmış parça vardığı yerde, yoldaki teslim gönderenin satırında bulunur', () => {
    assert.deepEqual(bulunamayan([satir(20, 4)], [net(10, A, 4)], { [A]: 5 }, [yol(10, 20)]), { [A]: 1 });
    assert.deepEqual(bulunamayan([satir(10, 5, { serbest: 2 })], [net(10, A, 2, { yolda: 3 })], { [A]: 6 }), { [A]: 1 });
  });
  test('tek iş için kararın bulacağından (kararPayi) artandır', () => {
    let x = 5383;
    const zar = (n: number): number => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 2147483648) * n); };
    for (let i = 0; i < 2000; i += 1) {
      const satirlar = [10, 20, 30].slice(0, 1 + zar(3)).map((k) => { const m = 1 + zar(8); return satir(k, m, { serbest: zar(4) === 0 ? zar(m + 1) : m }); });
      const netler = [10, 20, 30].flatMap((k) => (zar(2) === 0 ? [] : [net(k, A, zar(9) - 1, { yerinde: zar(2) === 0 })]));
      const tasimalar = zar(2) === 0 ? [] : [yol([10, 20, 30][zar(3)]!, [10, 20, 30][zar(3)]!)];
      const bekleyen = 1 + zar(12);
      const bulunan = kararPayi(satirlar, netler, tasimalar, A, adet(bekleyen)).reduce((t, s) => t + s.alinan, 0n);
      const ne = JSON.stringify({ satirlar, netler, tasimalar, bekleyen });
      assert.deepEqual(bulunamayan(satirlar, netler, { [A]: bekleyen }, tasimalar), bulunan === adet(bekleyen) ? {} : { [A]: bekleyen - Number(bulunan) / 1000 }, ne);
      assert.ok(bulunan <= satirlar.reduce((t, s) => t + binde(s.serbest), 0n), ne);
    }
  });
});

describe('Uygunsuzluktaki payların işlere bölünmesi (saf)', () => {
  const pay = (ad: string, uretimEmriId: number | null, n: number, o: Partial<LotPayi> = {}): LotPayi & { ad: string } => ({
    ad, tur: 'uygunsuzluk', sahip: 'orn', onceki: 'karar_bekliyor', uretimEmriId, neden: null, konumId: 10, statuId: null, partiId: 1, miktar: adet(n), ...o,
  });
  const bol = (paylar: (LotPayi & { ad: string })[], haklar: Record<number, number>, netler: KararNeti[] = [], lotunIsi: Record<number, number> = {}) => {
    const { verilen, kalan } = islereBol(paylar, new Map(Object.entries(haklar).map(([is, n]) => [Number(is), adet(n)])), netler, new Map(Object.entries(lotunIsi).map(([p, is]) => [Number(p), is])));
    const toplam = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, p) => t + p.miktar, 0n);
    assert.equal(toplam(verilen) + toplam(kalan), toplam(paylar), 'pay kaybolmaz');
    assert.ok(verilen.every((v) => v.uretimEmriId === paylar.find((p) => p.ad === v.ad)!.uretimEmriId), 'payın kendi işi değişmez');
    return [verilen.map((p) => `${p.ad} ${Number(p.miktar) / 1000} iş ${p.is}`), kalan.map((p) => `${p.ad} ${Number(p.miktar) / 1000}`)];
  };

  test('pay işinin hakkı kadar verilir, artanı kalır', () => {
    assert.deepEqual(bol([pay('a', A, 3), pay('b', B, 4)], { [A]: 2, [B]: 9 }), [['a 2 iş 1', 'b 4 iş 2'], ['a 1']]);
    assert.deepEqual(bol([pay('a', A, 3)], {}), [[], ['a 3']]);
  });
  test('işi yazılmadan alınmış pay, önce durduğu yerde parçası sayılmış işe, sonra lotun işine gider', () => {
    assert.deepEqual(bol([pay('a', null, 5)], { [A]: 2, [B]: 9 }, [net(10, B, 5)], { 1: A }), [['a 5 iş 2'], []]);
    assert.deepEqual(bol([pay('a', null, 5)], { [A]: 2, [B]: 9 }, [net(10, B, 5, { partiId: 2 })], { 1: A }), [['a 2 iş 1'], ['a 3']], 'başka lotun parçası bu lotta aranmaz');
    assert.deepEqual(bol([pay('a', null, 5)], { [B]: 9 }, [net(20, B, 5)]), [['a 5 iş 2'], []], 'lotun başka yerinde sayılmış');
    assert.deepEqual(bol([pay('a', null, 5)], { [B]: 9 }, [net(10, B, -5)]), [[], ['a 5']]);
  });
  test('parça başına yuvarlamadan artan kırıntı paydan ayrılmaz', () => {
    const p = { ...pay('a', A, 5), miktar: 5001n };
    const bolunen = (kirinti: bigint) => islereBol([p], new Map([[A, adet(5)]]), [], new Map(), kirinti);
    assert.deepEqual([bolunen(2n).verilen.map((x) => x.miktar), bolunen(2n).kalan], [[5001n], []]);
    assert.deepEqual([bolunen(0n).verilen.map((x) => x.miktar), bolunen(0n).kalan.map((x) => x.miktar)], [[5000n], [1n]]);
  });
  test('adı yazılı pay, hakkı ona gelmeyen işsiz paydan önce karşılanır', () => {
    assert.deepEqual(bol([pay('işsiz', null, 3), pay('adlı', A, 3)], { [A]: 4 }, [net(10, A, 6)]), [['adlı 3 iş 1', 'işsiz 1 iş 1'], ['işsiz 2']]);
  });
});

describe('İşin kırmızı payı neden kırmızı (saf; 5401)', () => {
  const [KENDI, ALIS] = [1, 2];
  const pay = (n: number, o: Partial<LotPayi> = {}): LotPayi => ({ tur: 'baska', sahip: null, onceki: null, uretimEmriId: null, neden: 'diger', konumId: 10, statuId: 5, partiId: ALIS, miktar: adet(n), ...o });
  const uygunsuz = (n: number, onceki: LotPayi['onceki'], o: Partial<LotPayi> = {}): LotPayi => pay(n, { tur: 'uygunsuzluk', sahip: 'orn', onceki, neden: null, ...o });
  const net = (n: Partial<KaliteliNet> & { adet: number }): KaliteliNet => ({ konumId: 10, partiId: ALIS, uretimEmriId: A, kalite: 'red', net: String(n.adet), yurutulen: '0', yolda: '0', yerinde: false, ...n });
  interface Burada { adina?: number; duran?: number; konumId?: number; partiId?: number }
  const neden = (yerler: Burada[], paylar: LotPayi[], netler: KaliteliNet[] = [], bekleyen: { satirlar: number; netler: KaliteliNet[] } = { satirlar: 0, netler: [] }) => {
    const x = kirmiziNedenleri(yerler.map((y) => ({ konumId: y.konumId ?? 10, partiId: y.partiId ?? ALIS, adina: adet(y.adina ?? 0), duran: adet(y.duran ?? 0) })), paylar, netler,
      { satirlar: [{ konumId: 10, partiId: ALIS, miktar: String(bekleyen.satirlar), serbest: '0' }], netler: bekleyen.netler }, A, new Map([[KENDI, A], [ALIS, null]]));
    return [x.kararli, x.kararla, x.girerken, x.uygunsuzlukta].map((m) => Number(m) / 1000);
  };

  test('kararla, girerken ve başka nedenle kırmızı olan ayrılır; uygunsuzluktaki payı bunların içinde değildir', () => {
    assert.deepEqual(neden([{ adina: 8 }], [uygunsuz(2, 'serbest', { uretimEmriId: A }), pay(2, { neden: 'ilk_parca' }), pay(1, { neden: 'olcum' }), pay(1), pay(2, { neden: 'lot_reddi' })]), [6, 3, 1, 2]);
    assert.deepEqual(neden([{ adina: 3 }], [pay(3, { tur: 'sayim', neden: null })]), [3, 0, 0, 0], 'sayımda bulunan');
    assert.deepEqual(neden([{ adina: 5, duran: 3 }], [uygunsuz(2, 'sartli', { uretimEmriId: A }), uygunsuz(3, 'karar_bekliyor', { uretimEmriId: A })]), [0, 0, 0, 2], 'beklerken alınan bekleyendedir');
  });
  test('teslim alınmadan sayıldığı için lotsuz duran kırmızı, kararla kırmızıdır: uygunsuzluk lotla açılır', () => {
    assert.deepEqual(kirmiziNedenleri([{ konumId: 10, partiId: null, adina: adet(3), duran: 0n }], [], [], { satirlar: [], netler: [] }, A, new Map()), { kararli: adet(3), kararla: adet(3), girerken: 0n, uygunsuzlukta: 0n });
  });
  test('işi yazılmadan uygunsuzluğa alınan, işin orada duran bütün payından bulunur', () => {
    assert.deepEqual(neden([{}], [uygunsuz(3, 'serbest')], [net({ adet: 3, kalite: 'serbest' })]), [0, 0, 0, 3]);
    assert.deepEqual(neden([{}], [uygunsuz(5, 'serbest')], [net({ adet: 2, kalite: 'serbest' }), net({ adet: 3, kalite: 'serbest', uretimEmriId: B })]), [0, 0, 0, 2], 'ötekiler başka işindir');
    assert.deepEqual(neden([{ adina: 1 }], [uygunsuz(1, 'serbest', { uretimEmriId: A }), uygunsuz(5, 'serbest')], [net({ adet: 3, kalite: 'serbest' }), net({ adet: 1 })]), [0, 0, 0, 4], 'adı yazılı olanla birlikte');
    assert.deepEqual(neden([{ partiId: KENDI }], [uygunsuz(5, 'serbest', { partiId: KENDI })]), [0, 0, 0, 5], 'işin kendi lotunda hepsi onundur');
  });
  test('sayım azaltılınca işin adıyla yer değiştirmiş işsiz pay işin kendi kırmızısı sayılmaz', () => {
    const paylar = [uygunsuz(2, 'serbest'), uygunsuz(1, 'karar_bekliyor'), pay(1, { neden: 'ilk_parca' })];
    assert.deepEqual(neden([{ adina: 4, duran: 1 }], paylar, [net({ adet: 4 })]), [1, 1, 0, 2]);
    assert.deepEqual(neden([{ adina: 2, duran: 0 }], paylar, [net({ adet: 2 })]), [1, 1, 0, 1]);
  });
  test('kimin olduğu bilinmeyen bekleyen ya da reddedilmiş varken işsiz pay işin serbesti sayılmaz', () => {
    const sayan = [net({ adet: 7, kalite: 'karar_bekliyor' }), net({ adet: -5 })];
    assert.deepEqual(neden([{}], [uygunsuz(5, 'serbest'), uygunsuz(2, 'karar_bekliyor')], sayan, { satirlar: 2, netler: [net({ adet: -1 })] }), [0, 0, 0, 0], 'kalan ikisi bekleyendir');
    assert.deepEqual(neden([{}], [uygunsuz(5, 'serbest'), uygunsuz(2, 'karar_bekliyor')], sayan, { satirlar: 2, netler: [net({ adet: 2, uretimEmriId: B })] }), [0, 0, 0, 2], 'bekleyen öteki işindir');
    assert.deepEqual(neden([{}], [uygunsuz(5, 'serbest'), pay(2, { neden: 'ilk_parca' })], sayan), [0, 0, 0, 0], 'kalan ikisi reddedilmiştir');
    assert.deepEqual(neden([{}], [uygunsuz(5, 'serbest'), pay(2, { neden: 'ilk_parca' })], [...sayan, net({ adet: 2, uretimEmriId: B })]), [0, 0, 0, 2], 'reddedilen öteki işindir');
  });
  test('başka yerin ve başka işin kırmızısı sayılmaz', () => {
    const red = pay(3, { neden: 'ilk_parca' });
    assert.deepEqual(neden([{ adina: 1 }], [red]), [1, 1, 0, 0]);
    assert.deepEqual(neden([{ adina: 3, konumId: 20 }], [red, uygunsuz(3, 'serbest')], [net({ adet: 3, konumId: 20 })]), [0, 0, 0, 0]);
    assert.deepEqual(neden([{ adina: 1 }, { adina: 2, konumId: 20 }], [red, pay(2, { konumId: 20 })]), [3, 1, 2, 0]);
  });
});

test('fason dönüşünün kırmızısı: girişinde hatalı bulunan ve aynı satırda kontrol bekleyen düşülür, eksiye inmez', () => {
  const a = (miktar: number, gkkRed: number, redDuran = miktar) => ({ miktar: adet(miktar), gkkRed: adet(gkkRed), redDuran: adet(redDuran) });
  assert.deepEqual(gkkRediHaric([a(8, 3), a(2, 5)]), [{ miktar: adet(5), gkkRed: adet(3), redDuran: adet(5) }, { miktar: 0n, gkkRed: adet(5), redDuran: 0n }]);
  assert.deepEqual([fasondanKirmizi([a(8, 3), a(2, 0)], 0n), fasondanKirmizi([a(8, 3)], adet(4)), fasondanKirmizi([a(8, 3)], adet(9)), fasondanKirmizi([], 0n)].map(Number), [7000, 1000, 0, 0]);
});
