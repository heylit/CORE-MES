import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';

describe('5500: reddedilmiş lot bölünür', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_ret_dizi');
  const adimi = async (e: number, op: number) => (await t.s().tek<{ id: number; ist: number }>('SELECT id, istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!;

  // Reddedilmiş lot bölünür, her iş kendi parçasının kararını verir. M3: kol ayır, A1:1 birinci koldan 1 ayır, D5: 5 ve 3 dağıt, K1:3 birinci
  // işin kabulü (0 ana iş), T1:3 OP 20 sayımı.
  const DIZILER: readonly [string, Record<string, number>][] = [
    ['M3 K0:5', { 'ana OP10': 5, 'ana OP10 red': 3 }],
    ['M3 K0:5 T0:5 K1:3 T1:3', { 'ana OP20': 5, 'k1 OP20': 3 }],
    ['M3 K1:3 K0:5', { 'ana OP10': 5, 'k1 OP10': 3 }],
    ['M3 K1:3', { 'ana OP10 red': 5, 'k1 OP10': 3 }],
    ['M3 K0:2 K1:3 T1:3 K0:3 T0:5', { 'ana OP20': 5, 'k1 OP20': 3 }],
    ['D5 K1:5 T1:5', { 'ana OP10 red': 3, 'k1 OP20': 5 }],
    ['D5 K2:3', { 'ana OP10 red': 5, 'k2 OP10': 3 }],
    ['D5 K2:3 K1:5 T1:5 T2:3', { 'k1 OP20': 5, 'k2 OP20': 3 }],
    ['M3 M4 K0:1 K2:4 T0:1 T2:4', { 'ana OP10 red': 3, 'ana OP20': 1, 'k2 OP20': 4 }],
    ['M4 A1:1 K1:3', { 'ana OP10 red': 5, 'k1 OP10': 3 }],
    ['M4 A1:1 K1:3 T1:3 K0:4 K2:1', { 'ana OP10': 4, 'k1 OP20': 3, 'k2 OP10': 1 }],
    ['M4 A1:1 K2:1 K0:4', { 'ana OP10': 4, 'ana OP10 red': 3, 'k2 OP10': 1 }],
  ];
  for (const r of [DUZ, ONCULLU]) for (const [dizi, beklenen] of DIZILER) test(`${r.ad} rota: 8 parçanın lotu reddedilir, ${dizi}: kabul edilen, kararı verenindir`, async () => {
    const x = await t.isAcMiktarla(r, '40');
    t.adla(x.id, 'ana');
    await t.s().sorgu('UPDATE uretim_emri SET adet = 8 WHERE id = $1', [x.id]);
    await t.say(x, x.id, 10, 8, 8);
    const isler = [x.id], ret = `ORN-R${String(x.id)}`;
    const karar = async (n: number, adet: number) => { const k = await adimi(isler[n]!, 20); return { uretimEmriId: isler[n]!, isEmriId: k.id, istasyonId: k.ist, kisiId: t.yonetici(), adet: String(adet) }; };
    const kolu = (id: number): void => { isler.push(t.adla(id, `k${String(isler.length)}`)); };
    const g = await karar(0, 8);
    await t.tx((db) => istasyonLotKarari(db, { ...g, karar: 'ret', lotNo: ret }));
    for (const o of dizi.split(' ')) {
      const [bas, son] = o.split(':'), n = Number(bas!.slice(1)), adet = Number(son);
      await t.olay(x, o, async () => {
        if (o.startsWith('M')) kolu(await t.kolAyirOlcusuz(x.id, 2, n, 40));
        else if (o.startsWith('A')) kolu(await t.kolAyirOlcusuz(isler[n]!, 2, adet, 30));
        else if (o.startsWith('D')) (await t.dagitOlcusuz(x.id, [n, 8 - n])).forEach(kolu);
        else if (o.startsWith('T')) await t.olcusuzSay(isler[n]!, 20, adet);
        else {
          const k = await karar(n, adet);
          await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...k, lotNo: `ORN-Y${o}`, redler: [ret] }));
        }
      }, 8);
    }
    assert.deepEqual(await t.tablo(x), beklenen);
  });
});
