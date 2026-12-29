import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { azalisEngeli, azalisPayi, kaliteKarisik } from './azalis-kurallar.ts';
import { ayrilanEngeli, ayrilanUyarisi, eksiOnceGeriCevir, kaliteTavanlariyla, sayimAzalisPlani } from './kurallar.ts';

describe('sayı azaltmada parçanın kalitesi (5345; saf)', () => {
  const b = (n: number): bigint => BigInt(Math.round(n * 1000));
  type Netler = [konum: number, emir: number, net: number, yolda?: number, yerinde?: boolean][];
  // Yer 1 istasyondur, iş 1 azaltılandır. duran: istasyondaki satırlar; bekleyen ve red: işlerin yer başına neti; sayilan: [bekleyen, red].
  const pay = (g: { sayim: KaliteDurumu; duran: [KaliteDurumu, number][]; bekleyen?: Netler; red?: Netler; sayilan: [number, number]; pay?: number; yansimayan?: number; birim?: number; istenen?: number; paylar?: [emir: number, miktar: number][] }) => {
    const birim = g.birim ?? 1;
    const netler = (l: Netler = []) => l.map(([konumId, uretimEmriId, net, yolda = 0, yerinde = konumId === 1]) => ({ konumId, uretimEmriId, net: String(net), yolda: String(yolda), yerinde }));
    return azalisPayi({
      sayim: g.sayim, konumId: 1, emirler: [1], duran: g.duran.map(([kaliteDurumu, m]) => ({ kaliteDurumu, serbest: String(m) })), netler: { bekleyen: netler(g.bekleyen), red: netler(g.red) },
      sayilan: { bekleyen: b(g.sayilan[0] * birim), red: b(g.sayilan[1] * birim) }, pay: b(g.pay ?? g.duran.reduce((t, [, m]) => t + m, 0)), yansimayan: b(g.yansimayan ?? 0), parca: b(birim), ...(g.istenen !== undefined && { istenen: b(g.istenen) }), ...(g.paylar && { paylar: g.paylar.map(([uretimEmriId, m]) => ({ uretimEmriId, miktar: b(m) })) }),
    });
  };
  const RED: Netler = [[1, 1, 6]];
  test('tek kalitede hesap okunmaz', () => {
    const d = (...l: KaliteDurumu[]) => l.map((kaliteDurumu) => ({ kaliteDurumu, serbest: '1' }));
    assert.deepEqual([kaliteKarisik('serbest', d('serbest', 'sartli')), kaliteKarisik('serbest', d('red')), kaliteKarisik('sartli', d('karar_bekliyor')), kaliteKarisik('karar_bekliyor', d('karar_bekliyor')), kaliteKarisik('karar_bekliyor', d('serbest'))],
      [false, true, true, false, true]);
    assert.equal(kaliteKarisik('serbest', [{ kaliteDurumu: 'red', serbest: '0' }]), false);
  });
  test('sayılmış red hiçbir azaltmaya, sayılmış bekleyen onaylı azaltmaya verilmez', () => {
    const duran: [KaliteDurumu, number][] = [['red', 6], ['karar_bekliyor', 5], ['serbest', 2]];
    const g = { duran, red: RED, bekleyen: [[1, 1, 5]] as Netler, sayilan: [5, 6] as [number, number] };
    assert.equal(pay({ ...g, sayim: 'karar_bekliyor' }).alinabilen, 5000n);
    assert.equal(pay({ ...g, sayim: 'serbest' }).alinabilen, 2000n);
    assert.equal(pay({ ...g, sayim: 'sartli' }).alinabilen, 2000n);
  });
  test('kalitesi sonradan değişmiş parça geri alınabilir', () => {
    assert.equal(pay({ sayim: 'serbest', duran: [['serbest', 4], ['red', 2], ['karar_bekliyor', 1]], red: [[1, 1, 2]], bekleyen: [[1, 1, 1]], sayilan: [0, 0] }).alinabilen, 7000n);
    assert.equal(pay({ sayim: 'serbest', duran: [['serbest', 4], ['red', 2]], sayilan: [0, 0] }).alinabilen, 6000n, 'işin adı yazılmadan değişmiş');
    assert.equal(pay({ sayim: 'karar_bekliyor', duran: [['serbest', 3], ['karar_bekliyor', 2]], bekleyen: [[1, 1, 2]], sayilan: [5, 0] }).alinabilen, 5000n, 'bekleyen sayılmış, sonra serbest bırakılmış');
    assert.equal(pay({ sayim: 'karar_bekliyor', duran: [['serbest', 3], ['karar_bekliyor', 2]], bekleyen: [[1, 1, 2]], sayilan: [5, 0], yansimayan: 3 }).alinabilen, 2000n, 'stoğa yansımamış sayım öteki parçadan düşmez');
  });
  test('bekleyen eksik görünse de azaltılana yerindeki bekleyen yetiyorsa öteki parça dönmez, yetmeyeni kadar döner (5401)', () => {
    const ilk = (istenen: number) => pay({ sayim: 'karar_bekliyor', duran: [['serbest', 3], ['karar_bekliyor', 3]], bekleyen: [[1, 1, 3]], sayilan: [5, 0], istenen }).tavanlar[1]!.enCok;
    assert.deepEqual([ilk(1), ilk(3), ilk(4), ilk(5)], [0n, 0n, 1000n, 2000n]);
  });
  test('öteki işin aynı lottaki parçası ne pay ne neden olur', () => {
    const p = pay({ sayim: 'karar_bekliyor', duran: [['red', 6], ['karar_bekliyor', 4]], red: RED, bekleyen: [[1, 2, 4], [2, 1, 5, 0, false]], sayilan: [5, 6], pay: 6 });
    assert.deepEqual([p.alinabilen, p.yolda, p.bekleyenAyrilan], [0n, 0n, 5000n]);
  });
  test('öteki işin adıyla kalitesi değişen parça, onun payını aşan kadar azaltanındır', () => {
    // İki iş 5'er saydı, 7'si iş 2'nin adıyla redde çevrildi: 2'si iş 1'indir.
    const g = { sayim: 'serbest' as const, duran: [['serbest', 3], ['red', 7]] as [KaliteDurumu, number][], red: [[1, 2, 7]] as Netler, sayilan: [0, 0] as [number, number], pay: 5 };
    const p = pay({ ...g, paylar: [[1, 5], [2, 5]] });
    assert.deepEqual([p.alinabilen, p.tavanlar[0]!.enCok], [5000n, 2000n]);
    assert.equal(pay(g).alinabilen, 3000n, 'pay bilinmiyorsa yalnız duran serbest');
    // Biri kesin iş 1'indir ama hangisi olduğu bilinmez: iş 2'nin sayılmış parçası alınmasın diye ikisi de alınmaz.
    const iki = pay({ ...g, duran: [['red', 5], ['karar_bekliyor', 5]], bekleyen: [[1, 2, 5]], red: [[1, 2, 5]], paylar: [[1, 5], [2, 5]] });
    assert.deepEqual([iki.alinabilen, iki.tavanlar.map((x) => x.enCok)], [0n, [0n, 0n]]);
  });
  test('duran karşılığı olmayan pay alınabilir sayılmaz', () => {
    // İş 1'in 5 parçası adı yazılmadan gitmiş; istasyondaki 6 red iş 2'nindir.
    assert.equal(pay({ sayim: 'serbest', duran: [['red', 6]], red: [[1, 2, 6]], sayilan: [0, 0], pay: 5, paylar: [[1, 5], [2, 6]] }).alinabilen, 0n);
  });
  test('neden: yoldakini geri çekmek yetiyorsa o, yetmiyorsa ayrılan, hiç ayrılan yoksa sayıldığı istasyon', () => {
    const engel = (bekleyen: Netler, duran: number, gereken: number) => {
      const p = pay({ sayim: 'karar_bekliyor', duran: [['red', 6], ['karar_bekliyor', duran]], red: RED, bekleyen, sayilan: [5, 6] });
      return azalisEngeli(p, { sayim: 'karar_bekliyor', gereken: b(gereken), ayrilan: 0n, parca: 1000n });
    };
    assert.deepEqual(engel([[1, 1, 0, 5]], 0, 1), { yolda: 5n });
    assert.deepEqual(engel([[1, 1, 0, 2], [2, 1, 3, 0, false]], 0, 3), { ayrilan: 5n });
    assert.deepEqual(engel([[1, 1, 2], [2, 1, 3, 0, true]], 2, 3), { buradan: 2n });
    assert.deepEqual(engel([[1, 1, 5]], 0, 1), { ayrilan: 5n }, 'işin adı yazılmadan gönderilmiş');
    assert.equal(engel([[1, 1, 2, 3]], 2, 2), null);
  });
  test('yuvarlama farkı ne ret doğurur ne öteki kaliteden parça alır; adet tam yazılır', () => {
    // 100 parça x 0,3333: stokta 33,33, sayıdan 33,30 ya da 33,40.
    const p = (parca: bigint, sayilan: bigint) => azalisPayi({
      sayim: 'serbest', konumId: 1, emirler: [1], duran: [{ kaliteDurumu: 'red', serbest: '33.33' }, { kaliteDurumu: 'serbest', serbest: '0.333' }],
      netler: { bekleyen: [], red: [{ konumId: 1, uretimEmriId: 1, net: '33.33', yolda: '0', yerinde: true }] }, sayilan: { bekleyen: 0n, red: sayilan }, pay: 33_663n, yansimayan: 0n, parca,
    });
    for (const [parca, sayilan] of [[333n, 33_300n], [334n, 33_400n]] as const) {
      assert.equal(p(parca, sayilan).alinabilen, 333n);
      assert.equal(azalisEngeli(p(parca, sayilan), { sayim: 'serbest', gereken: parca, ayrilan: 33_330n, parca }), null);
      assert.deepEqual(azalisEngeli(p(parca, sayilan), { sayim: 'serbest', gereken: 2n * parca, ayrilan: 33_330n, parca }), { ayrilan: 100n });
    }
  });
  test('tavan seçimde kalite başına düşer, iç içe tavanların küçüğü uygulanır', () => {
    const tavanlar = [{ kapsar: (k: KaliteDurumu) => k === 'red', enCok: 1000n }, { kapsar: (k: KaliteDurumu) => k !== 'karar_bekliyor', enCok: 2000n }];
    const al = kaliteTavanlariyla(tavanlar);
    assert.deepEqual([al('red', 3000n), al('red', 1n), al('serbest', 3000n), al('sartli', 1n), al('karar_bekliyor', 9000n)], [1000n, 0n, 1000n, 0n, 9000n]);
    const satir = (kaliteDurumu: KaliteDurumu, serbest: string) => ({ partiId: 1, kaliteDurumu, serbest });
    assert.deepEqual(eksiOnceGeriCevir([satir('red', '6'), satir('karar_bekliyor', '2'), satir('serbest', '4')], 9000n, 0n, undefined, kaliteTavanlariyla(tavanlar)).map((x) => [x.kaliteDurumu, x.miktar]),
      [['red', 1000n], ['karar_bekliyor', 2000n], ['serbest', 1000n]]);
    const bakiye = (kaliteDurumu: KaliteDurumu, miktar: string) => ({ partiId: 1, statuId: 20, kaliteDurumu, miktar, ayrilan: '0' });
    assert.equal(sayimAzalisPlani(1000n, 20, [bakiye('red', '6')], [], 'serbest', [{ kapsar: (k) => k === 'red', enCok: 0n }]), null);
    assert.deepEqual(sayimAzalisPlani(1000n, 20, [bakiye('red', '6'), bakiye('sartli', '1')], [], 'serbest', [{ kapsar: (k) => k === 'red', enCok: 0n }])?.geriAlinacaklar.map((x) => x.kaliteDurumu), ['sartli']);
  });
  test('iletiler', () => {
    assert.equal(ayrilanEngeli(10, { yolda: 5n }), 'OP 10: kalite kararı bekleyen 5 adet yolda; sayıyı azaltmak için önce teslimi geri çekin.');
    assert.equal(ayrilanUyarisi(null, { yolda: 5n }), 'kalite kararı bekleyen 5 adet yolda olduğu için stokta işlenmiş kaldı.');
  });
});
