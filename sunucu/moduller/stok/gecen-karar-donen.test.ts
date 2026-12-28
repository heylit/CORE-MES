import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { donenKaliteOrtami, type Hal, type Islem, type Yer } from './donen-kalite-ortak.test.ts';
import { op10Bekler } from './gecen-karar-ortak.test.ts';

// 5401 G31: hammaddesi tanımsız işin OP 10 kararını bekleyen parçası fasondan dönüp son adımda sayılır; ürüne serbest ya da şartlı girmez.
describe('5401 kararını beklerken fasona gidip dönen parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { o, baslat, donmus, isle } = donenKaliteOrtami('stok_gecen_donen');
  // Son adımın istasyonunda beklenen hâller; sayılmayan parça dönüşteki yerinde şartlıdır.
  const sirayla = async (yer: Yer, adimlar: readonly (readonly [Islem, Hal])[]): Promise<void> => {
    const e = await donmus({ sartli: 10 }, yer);
    await op10Bekler(o().sahip, e.id, 4);
    await baslat(e);
    for (const [islem, istasyonda] of adimlar) {
      const beklenen = Object.fromEntries(Object.entries(istasyonda).map(([k, n]) => [`istasyon ${k}`, n])), kalan = 10 - Object.values(istasyonda).reduce((t, n) => t + n, 0);
      if (kalan > 0) beklenen[`${yer} sartli`] = (beklenen[`${yer} sartli`] ?? 0) + kalan;
      assert.deepEqual(await isle(e, islem), beklenen, JSON.stringify(islem));
    }
  };
  for (const yer of ['kabul', 'istasyon', 'oda'] as const) {
    test(`dönen parça ${yer}: sayılırken bekler, retle kırmızı olur; sayım azaltılınca sayımdan önceki yerine ve hâline döner`, () => sirayla(yer, [
      [[10], { sartli: 6, karar_bekliyor: 4 }], [[-10], {}], [[5], { sartli: 5 }], [[5], { sartli: 6, karar_bekliyor: 4 }], ['ret', { sartli: 6, red: 4 }],
      [[-4], { sartli: 2, red: 4 }], [[-6], {}], [[10], { sartli: 6, red: 4 }],
    ]));
    test(`dönen parça ${yer}: önceki adımın onayı şartı kaldırmaz; sayım azaltılınca parça yerine döner`, () => sirayla(yer, [
      [[7], { sartli: 6, karar_bekliyor: 1 }], ['onay', { sartli: 7 }], [[3], { sartli: 10 }], [[-4], { sartli: 6 }], [[-6], {}], [[10], { sartli: 10 }],
    ]));
  }
  test('serbest ve şartlı dönmüş parça birlikte sayılır: onay serbest geleni serbest bırakır, şartlı geleni şartlı', async () => {
    const e = await donmus({ serbest: 3, sartli: 7 }, 'istasyon');
    await op10Bekler(o().sahip, e.id, 5);
    await baslat(e);
    for (const [islem, beklenen] of [
      [[10], { sartli: 5, karar_bekliyor: 5 }], ['onay', { serbest: 3, sartli: 7 }], [[-10], { serbest: 3, sartli: 7 }],
    ] as [Islem, Hal][]) assert.deepEqual(await isle(e, islem), Object.fromEntries(Object.entries(beklenen).map(([k, n]) => [`istasyon ${k}`, n])), JSON.stringify(islem));
  });
});
