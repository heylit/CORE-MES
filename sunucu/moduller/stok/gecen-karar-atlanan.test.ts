import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';

// 5401: OP 10'un kararını bekleyen parça, OP 20 hiç ya da eksik sayılmışken OP 30'da sayılır. Stokta hem OP 10'da durur hem üründedir; OP 20'nin yeri
// eksidedir. Karar ikisinde de işler.
type Olay = readonly [op: number, ne: number | 'onay' | 'ret', bekler?: true];
// Adımların parçası, teslim alınmadan sayılanın eksisi düşülmüş. OP 30 son adımsa parçası üründür, dört adımlı rotada OP 30'un hâlinde durur.
type Is = Emir & { op30Konumu: number } & Readonly<Record<'op10' | 'op20' | 'op30', () => Promise<number[]>>>;
describe('5401 ara adımı sayılmadan ilerlemiş parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ac, adimaSay, defter, istasyon, kararVer, kisi, lotun, statu, tx, urunu, yer, yerdeki } = gecenKararOrtami('stok_gecen_atlanan');
  const isAc = async (adimlar?: 4): Promise<Is> => {
    const op30 = await istasyon('talasli'), e = await ac({ op30, opler: [10, 20, 30], ...(adimlar === undefined ? {} : { adimlar }) }), yerler = [e.ist.konum, yer.freze.konum, op30.konum];
    return { ...e, op30Konumu: op30.konum, op10: () => yerdeki(yerler, 10), op20: () => yerdeki(yerler, 20), op30: () => (adimlar === undefined ? urunu(e) : yerdeki(yerler, 30)) };
  };
  // Her olaydan sonra OP 30'un [serbest, bekleyen, red] adedi. Döner: son kararın uyarısı.
  const yurut = async (e: Is, olaylar: readonly (readonly [Olay, readonly number[]])[]): Promise<string> => {
    let uyari = '';
    for (const [i, [[op, ne, bekler], op30]] of olaylar.entries()) {
      if (typeof ne === 'number') await adimaSay(e, op, ne, bekler); else uyari = await kararVer(e, op, ne);
      assert.deepEqual(await e.op30(), op30, `${String(i + 1)}. olay: OP ${String(op)} ${String(ne)}`);
      await defter();
    }
    return uyari;
  };
  const YOK = [0, 0, 0];
  // OP 10'da 3 sağlam, 2 bekleyen; OP 20'de verilen kadar sayılır.
  const basla = async (...op20: readonly Olay[]): Promise<Is> => {
    const e = await isAc();
    await yurut(e, ([[10, 3], [10, 2, true], ...op20] as Olay[]).map((o) => [o, YOK]));
    return e;
  };

  for (const [ad, op20, gec] of [['hiç sayılmamış', [], 5], ['eksik sayılmış', [[20, 1]], 4]] as [string, Olay[], number][]) {
    test(`ara adım ${ad}: ret ürünü de bulur; sonradan sayılınca ve sayımlar geri alınınca parça kendi hâlinde kalır`, async () => {
      const e = await basla(...op20);
      await yurut(e, [[[30, 5], [3, 2, 0]], [[10, 'ret'], [3, 0, 2]]]);
      assert.deepEqual(await lotun(e.parti), [3, 0, 2], 'OP 10');
      await yurut(e, [[[20, gec], [3, 0, 2]], [[30, -5], YOK], [[20, -5], YOK]]);
      assert.deepEqual(await lotun(e.parti), [3, 0, 2], 'OP 10');
    });
    test(`ara adım ${ad}: son adımın sayımı retten hemen sonra geri alınınca kırmızı parça serbest dönmez`, async () => {
      const e = await basla(...op20);
      await yurut(e, [[[30, 5], [3, 2, 0]], [[10, 'ret'], [3, 0, 2]], [[30, -2], [1, 0, 2]], [[30, -3], YOK]]);
      assert.deepEqual(await lotun(e.parti), [3, 0, 2], 'OP 10');
    });
    test(`ara adım ${ad}: onay ürünü serbest bırakır`, async () => {
      const e = await basla(...op20);
      await yurut(e, [[[30, 5], [3, 2, 0]], [[10, 'onay'], [5, 0, 0]], [[20, gec], [5, 0, 0]], [[30, -5], YOK], [[20, -5], YOK]]);
      assert.deepEqual(await lotun(e.parti), [5, 0, 0], 'OP 10');
    });
  }
  test('ara adımın da kararı beklenirken: her karar kendi parçasını bulur', async () => {
    const a = await basla([20, 1, true]), b = await basla([20, 1, true]);
    await yurut(a, [[[30, 5], [2, 3, 0]], [[10, 'ret'], [2, 1, 2]], [[20, 'onay'], [3, 0, 2]]]);
    await yurut(b, [[[30, 5], [2, 3, 0]], [[20, 'ret'], [2, 2, 1]], [[10, 'ret'], [2, 0, 3]]]);
  });
  test('son adım da kararını bekler: onun onayı reddedilmiş parçayı serbest bırakmaz', async () => {
    const e = await basla();
    await yurut(e, [[[30, 5, true], [0, 5, 0]], [[10, 'ret'], [0, 3, 2]], [[30, 'onay'], [3, 0, 2]]]);
  });
  test('ara adımın eksisi karardan önce stok sayımıyla kapatılmış: ret ürünü yine bulur', async () => {
    const e = await isAc();
    await yurut(e, [[[10, 3], YOK], [[10, 2, true], YOK], [[30, 5], [3, 2, 0]]]);
    const kisiId = (await kisi('yonetici')).id, satir = { malzemeId: yer.hm, konumId: e.op30Konumu, partiId: null, statuId: statu.get(20)! };
    await tx(async (db) => {
      await sorgular.hareketYaz(db, hareket({ tur: 'sayim_fazla', malzemeId: satir.malzemeId, miktar: '5', kisiId, hedefKonumId: satir.konumId, hedefStatuId: satir.statuId }));
      await bakiyeDegistir(db, { ...satir, kaliteDurumu: 'serbest', fark: 5000n });
    });
    await yurut(e, [[[10, 'ret'], [3, 0, 2]]]);
  });

  for (const adimlar of [undefined, 4] as const) describe(`ara adım geç ya da hiç sayılmamış, sonraki adım azaltılmış, OP 30 ${adimlar === undefined ? 'son' : 'ara'} adım`, () => {
    // OP 10'da 4 sağlam 4 bekleyen. OP 30'un 8'inden serbest 4'ü geri alınır, OP 20 de serbesti alır: bekleyen 4 parça iki yerde görünür.
    const ikiYerde = async (): Promise<Is> => {
      const e = await isAc(adimlar);
      await yurut(e, [[[10, 4], YOK], [[10, 4, true], YOK], [[30, 8], [4, 4, 0]], [[30, -4], [0, 4, 0]], [[20, 4], [0, 4, 0]]]);
      return e;
    };
    test('ret: reddedilenin hangisi olduğu bilinmez, ikisi de kırmızıdır; sayımı azaltılıp yeniden girilen serbesttir', async () => {
      const e = await ikiYerde(), uyari = await yurut(e, [[[10, 'ret'], [0, 0, 4]]]);
      assert.equal(uyari, `4 adet ${adimlar === undefined ? 'ürün' : 'parça'} daha kırmızıya alındı: reddedilen o olabilir, sayımlardan bilinmiyor. Sağlamsa sayımını azaltıp yeniden girin.`);
      assert.deepEqual([await e.op10(), await e.op20()], [[0, 0, 4], YOK]);
      await yurut(e, [[[30, -4], YOK], [[30, 4], [4, 0, 0]]]);
      assert.deepEqual([await e.op10(), await e.op20()], [[0, 0, 4], YOK]);
    });
    test('onay: ikisi de serbesttir', async () => {
      const e = await ikiYerde();
      assert.equal(await yurut(e, [[[10, 'onay'], [4, 0, 0]]]), '');
      assert.deepEqual([await e.op10(), await e.op20()], [[4, 0, 0], YOK]);
    });
    test('açık eksiyi kapatarak dönen reddedilmiş parça serbest kalmaz', async () => {
      const e = await isAc(adimlar);
      await yurut(e, [[[10, 1], YOK], [[10, 2, true], YOK], [[30, 3], [1, 2, 0]], [[20, 3], [1, 2, 0]], [[10, 'ret'], [1, 0, 2]], [[30, -2], [0, 0, 1]], [[30, -1], YOK]]);
      assert.deepEqual(await e.op20(), [1, 0, 2], 'OP 20');
    });
    test('hiç sayılmamış ara adımdan dönen parça iki yerde görünmez: açık eksiyi kapatır, ara adım sayılınca kendi hâlinde geçer', async () => {
      const a = await isAc(adimlar);
      await yurut(a, [[[10, 1], YOK], [[10, 2, true], YOK], [[30, 3], [1, 2, 0]], [[10, 'ret'], [1, 0, 2]], [[30, -2], [0, 0, 1]]]);
      assert.deepEqual([await a.op10(), await a.op20()], [[1, 0, 2], [-1, 0, 0]]);
      await yurut(a, [[[30, -1], YOK]]);
      assert.deepEqual([await a.op10(), await a.op20()], [[1, 0, 2], YOK]);
      await yurut(a, [[[20, 3], YOK]]);
      assert.deepEqual([await a.op10(), await a.op20()], [YOK, [1, 0, 2]]);
      const b = await isAc(adimlar);
      await yurut(b, [[[10, 4, true], YOK], [[30, 3], [0, 3, 0]], [[30, -3], YOK]]);
      assert.deepEqual([await b.op10(), await b.op20()], [[0, 4, 0], YOK]);
    });
  });

  // 5563 (gölge): yukarıdaki sayımlarda bekleyen ya da kırmızı düşülen girdi, aynı işin ürün girişine dönüşüm satırıyla bağlanmıştır.
  test('5563 tutulan girdinin sarfı ürün girişine dönüşüm satırıyla bağlanır', async () => {
    const [d] = await tx((db) => db.sorgu<{ n: number; bozuk: number }>(
      `SELECT count(*)::int AS n,
              (count(*) FILTER (WHERE c.kaynak_kalite_durumu = 'serbest' OR c.cikis_nedeni <> 'uretime_sarf' OR g.giris_kaynagi <> 'uretim' OR c.uretim_emri_id IS DISTINCT FROM g.uretim_emri_id OR x.urun_miktari > g.miktar))::int AS bozuk
         FROM stok_tutan_donusum x JOIN stok_hareketi c ON c.id = x.cikis_hareket_id JOIN stok_hareketi g ON g.id = x.giris_hareket_id`));
    assert.ok(d!.n > 0, 'en az bir dönüşüm satırı yazılmış olmalı');
    assert.equal(d!.bozuk, 0);
  });
});
