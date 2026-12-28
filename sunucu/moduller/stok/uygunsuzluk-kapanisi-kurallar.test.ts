import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { binde, kararPayi, type KararNeti, type KararTasimasi } from './kurallar.ts';
import type { LotPayi } from './red-paylari-kurallar.ts';
import { type BekleyenSatiri, fasondanKirmizi, gkkRediHaric, islereBol, retSonrasiCikan, stoktaBulunamayan } from './uygunsuzluk-kapanisi-kurallar.ts';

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
  test('adı yazılı pay, hakkı ona gelmeyen işsiz paydan önce karşılanır', () => {
    assert.deepEqual(bol([pay('işsiz', null, 3), pay('adlı', A, 3)], { [A]: 4 }, [net(10, A, 6)]), [['adlı 3 iş 1', 'işsiz 1 iş 1'], ['işsiz 2']]);
  });
});

test('fason dönüşünün kırmızısı: girişinde hatalı bulunan ve aynı satırda kontrol bekleyen düşülür, eksiye inmez', () => {
  const a = (miktar: number, gkkRed: number, redDuran = miktar) => ({ miktar: adet(miktar), gkkRed: adet(gkkRed), redDuran: adet(redDuran) });
  assert.deepEqual(gkkRediHaric([a(8, 3), a(2, 5)]), [{ miktar: adet(5), gkkRed: adet(3), redDuran: adet(5) }, { miktar: 0n, gkkRed: adet(5), redDuran: 0n }]);
  assert.deepEqual([fasondanKirmizi([a(8, 3), a(2, 0)], 0n), fasondanKirmizi([a(8, 3)], adet(4)), fasondanKirmizi([a(8, 3)], adet(9)), fasondanKirmizi([], 0n)].map(Number), [7000, 1000, 0, 0]);
});
