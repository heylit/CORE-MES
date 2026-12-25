import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Teslim } from './karar-eksisi-ortak.test.ts';
import { gizliParcaOrtami } from './gizli-parca-ortak.test.ts';

// 5048: senaryo gizli-parca-ortak'tadır.
describe('5048: başka işin eksisinin örttüğü parça (gerçek PostgreSQL)', () => {
  const { HALLER, kur, alindi, ayir, basla, bYolla, cYolla, depoda, eksiliB, emirAc, emirsiz, istek, lotsuzParcali, o, oldu, olur, pay, ret, saglam, satir, say, statu, yer, yeniFreze } = gizliParcaOrtami('stokgizliparca');

  for (const hal of Object.keys(HALLER)) for (const once of ['B', 'C'] as const) test(`${once === 'B' ? 'T1' : 'T2'} ${hal}: önce ${once} gönderir; ikisi de gider, B'nin eksisi kapanır`, async () => {
    const { b, c, depo } = await kur(hal);
    let bt: Teslim;
    if (once === 'B') { bt = await oldu(bYolla(b)); await alindi(await oldu(cYolla(c)), 3); } else { await alindi(await oldu(cYolla(c)), 3); bt = await oldu(bYolla(b)); }
    await alindi(bt, 3);
    assert.deepEqual([await pay(b.id), (await satir()) ?? 0, await depoda() - depo], [[0, 0], 0, 3]);
    await saglam();
  });

  test("T3: C 3 parçasından 2'sini gönderir; biri yerinde, B'nin eksisi 3", async () => {
    const { b, c } = await kur('V1 kendi ürettiği');
    await alindi(await oldu(cYolla(c, 2)), 2);
    assert.deepEqual([(await pay(b.id))[1], await satir()], [3, -2]);
    await ret(cYolla(c, 2));
    await oldu(cYolla(c, 1));
    await saglam();
  });
  test('T4, T14, T16: C payından fazlasını, D hiç gönderemez; C aynı parçayı ikinci kez gönderemez', async () => {
    const { c } = await kur('V1 kendi ürettiği');
    const d = await emirAc(3);
    await ret(cYolla(c, 4)); await ret(cYolla(d.id, 1));
    await oldu(cYolla(c)); await ret(cYolla(c)); await ret(cYolla(d.id, 1));
    await saglam();
  });
  test('T5: iş yazılmadan gönderim gizli parçayı almaz', async () => {
    await kur('V1 kendi ürettiği');
    await ret(cYolla(null, 3));
    await saglam();
  });
  test("T6, T17: C'nin gönderimi yoldayken B'nin parçası gelir, sonra gönderim iptal olur; B 0, satırda C'nin 3'ü", async () => {
    const { b, c } = await kur('V1 kendi ürettiği');
    const ct = await oldu(cYolla(c));
    await alindi(await oldu(bYolla(b)), 3);
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(ct.id)}/iptal-et`, { surum: ct.surum }));
    assert.deepEqual([await pay(b.id), await pay(c), await satir()], [[0, 0], [3, 0], 3]);
    await saglam();
  });
  test("T7: C gönderdikten sonra sayar; eksi C'nin adınadır, B'ninkiyle karışmaz", async () => {
    const { b, c } = await kur('V1 kendi ürettiği');
    await alindi(await oldu(cYolla(c)), 3);
    await basla(c); await say(c, 3);
    assert.deepEqual([(await pay(b.id))[1], (await pay(c))[1]], [3, 3]);
    await saglam();
  });
  test('T8: aynı anda C ile B, sonra C ile C; parça bir kez gider', async () => {
    const x = await kur('V1 kendi ürettiği');
    assert.deepEqual((await Promise.all([cYolla(x.c), bYolla(x.b)])).map((r) => r.durum), [200, 200]);
    const y = await kur('V1 kendi ürettiği');
    const iki = (await Promise.all([cYolla(y.c), cYolla(y.c)])).map((r) => r.durum).sort((a, z) => a - z);
    assert.equal(iki[0], 200);
    assert.ok(iki[1] === 400 || iki[1] === 409, String(iki[1]));
    await saglam();
  });
  test("T9: ayrılmamış sahipsiz 3 B'nin eksiğini bugünkü gibi kapatır", async () => {
    await yeniFreze(); await emirsiz(3);
    const b = await eksiliB();
    assert.deepEqual([(await pay(b.id))[1], await satir()], [0, null]);
    await saglam();
  });
  test("T14, T16: satırda C2'nin gizli parçası da dururken C1 payından fazlasını ve yoldakini ikinci kez gönderemez", async () => {
    await yeniFreze();
    const [c1, c2] = [(await lotsuzParcali(3)).e.id, (await lotsuzParcali(3)).e.id];
    await eksiliB(6);
    assert.equal(await satir(), null);
    await ret(cYolla(c1, 4));
    await oldu(cYolla(c1, 3));
    await ret(cYolla(c1, 1));
    await oldu(cYolla(c2, 3));
    await saglam();
  });
  for (const hal of ['V1 kendi ürettiği', 'V2 ayrılmış, sahibi yazılmamış', 'V4 bitmiş işin, onayla verilmiş']) test(`T1 ${hal}: D aynı parçayı ayırmışken de C 3 gönderir, D gönderemez`, async () => {
    const { b, c } = await kur(hal);
    const d = (await emirAc(5)).id;
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 5)', [yer.hm, statu.get(10), d]);
    await ret(cYolla(d, 1)); await ret(cYolla(c, 4));
    await alindi(await oldu(cYolla(c)), 3);
    await alindi(await oldu(bYolla(b)), 3);
    assert.deepEqual([await pay(b.id), (await satir()) ?? 0], [[0, 0], 0]);
    await saglam();
  });
  test("T1: satırda C2'nin parçasından 2'si görünürken yalnız ayrılanı olan C 3'ünü gönderir", async () => {
    await yeniFreze(); await emirsiz(3);
    const c = (await emirAc(3)).id;
    await ayir(c, 3);
    const c2 = (await lotsuzParcali(3)).e.id;
    await eksiliB(4);
    assert.equal(await satir(), 2);
    await ret(cYolla(c, 4));
    await oldu(cYolla(c)); await oldu(cYolla(c2));
    await saglam();
  });
  test("T15: C1 ve C2'nin 3'er parçası gizli, D 2 eksik; aynı anda herkes yalnız kendi 3'ünü gönderir", async () => {
    await yeniFreze();
    const [c1, c2] = [(await lotsuzParcali(3)).e.id, (await lotsuzParcali(3)).e.id];
    const [b, d] = [await eksiliB(3), await eksiliB(2)];
    assert.deepEqual((await Promise.all([cYolla(c1), cYolla(c2)])).map((r) => r.durum), [200, 200]);
    await ret(cYolla(c1, 1)); await ret(cYolla(c2, 1));
    assert.deepEqual([(await pay(b.id))[1], (await pay(d.id))[1]], [3, 2]);
    await saglam();
  });
});
