import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';

// 4976: kolun iptali ayrılanını üstüne taşır. Üst önce kilitlenmezse iptal ayrılan satırını tutup üstü, üstün sayımı üstü tutup ayrılan
// satırını bekler; veritabanı birini düşürür ve kişi "Sistem şu an meşgul" görür. Veriler uydurmadır (ORN-).
describe('stok: kolun iptali ile üstün sayımı aynı anda (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, ayir, basla, bitir, denge, emirAc, gonder, istek, kolAyir, makineEkle, o, olur, op10, op30, say, statu, surumu, tx, yeniFreze } = kararEksisiOrtami('stokkoliptalkilidi');

  const plansiz = (kol: number) => o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = NULL WHERE id = $1', [kol]);
  // 4 parçalık emir; her kol 1 parça ve birleşme planı yok. Üst ile kolların parçası frezede, üst başlamış.
  const kollu = async (kolSayisi = 1) => {
    await yeniFreze();
    const e = await emirAc(4);
    await op10(e, 4);
    const kol: number[] = [];
    for (let i = 0; i < kolSayisi; i += 1) { kol.push(await kolAyir(e.id, 1)); await plansiz(kol[i]!); }
    await alindi(await gonder(e, 4 - kolSayisi), 4 - kolSayisi);
    for (const k of kol) await alindi(await gonder(e, 1, { uretimEmriId: k }), 1);
    await basla(e.id);
    return { e, kol };
  };
  // Hiç başlamamış emir ve plansız kolu: üst de iptal edilebilir.
  const baslamamis = async () => {
    await yeniFreze();
    const e = await emirAc(4);
    const kol = await kolAyir(e.id, 1, 30, 1);
    await plansiz(kol);
    return { e, kol };
  };
  const kolMakinesi = async (kol: number) => o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20', [kol, await makineEkle(yer.freze.id)]);
  const kolBasla = async (kol: number): Promise<void> => { await kolMakinesi(kol); await basla(kol); };
  const komut = async (id: number, yol: string, ek: object = {}) => istek('yonetici', 'POST', `/adimli-emirler/${String(id)}/${yol}`, { surum: await surumu(id), ...ek });
  const YOLLAR = {
    tek: async (id: number) => komut(id, 'iptal'),
    altlariyla: async (id: number) => komut(id, 'iptal', { altlariyla: true, altEmirIdleri: [] }),
    arsiv: async (id: number) => komut(id, 'arsive-al', { onay: true }),
  };
  const ayrilan = async (id: number, op = 10): Promise<number> =>
    Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND statu_id = $2', [id, statu.get(op)]))!.m);
  const durumu = async (id: number): Promise<string> => (await o().vt.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [id]))!.d;
  const alinabilir = (sorgu: string, id: number): Promise<boolean> => tx(async (db) => { await db.sorgu(`${sorgu} FOR UPDATE NOWAIT`, [id]); return true; }).catch(() => false);
  // Emir kilitliyken `is` başlar ve kilitte bekler; beklerken `bak` çalışır, sonra kilit açılır.
  const kilitliyken = async <T>(emirId: number, is: () => Promise<T>, bak: () => Promise<void>): Promise<T> => {
    let sonuc: Promise<T> | undefined;
    await tx(async (db: Db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [emirId]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      sonuc = is();
      await kilitteBekleyenler(o().sahip, pid, 1);
      await bak();
    });
    return sonuc!;
  };

  for (const [ad, yol] of Object.entries(YOLLAR)) {
    test(`${ad}: üst başka işteyken kolun iptali üstü bekler, beklerken ne kolu ne ayrılanı tutar`, async () => {
      const { e, kol: [kol] } = await kollu();
      // Arşive yalnız başlamış iş alınır.
      if (ad === 'arsiv') await kolBasla(kol!);
      const once = [await ayrilan(e.id), await ayrilan(kol!)];
      const c = await kilitliyken(e.id, () => yol(kol!), async () => {
        assert.deepEqual([await alinabilir('SELECT id FROM uretim_emri WHERE id = $1', kol!), await alinabilir('SELECT 1 FROM stok_rezerve WHERE uretim_emri_id = $1', kol!)], [true, true]);
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([once, await ayrilan(e.id), await ayrilan(kol!), await durumu(kol!)], [[3, 1], 4, 0, 'iptal']);
      await denge();
    });
  }
  // İki iş stok satırında buluşturulur, sonra birlikte bırakılır.
  const birlikte = async (isler: (() => Promise<unknown>)[]): Promise<void> => {
    let sonuc: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      sonuc = Promise.allSettled(isler.map((f) => f()));
      await kilitteBekleyenler(o().sahip, pid, 1);
    });
    for (const x of await sonuc!) assert.equal(x.status, 'fulfilled', x.status === 'rejected' ? String(x.reason) : '');
  };
  const turlar = [0, 1, 2, 3];
  test('üstün sayımı ile bir ya da iki kolun iptali, altlarıyla iptali ve arşive alınması aynı anda: hepsi ilk denemede geçer', async () => {
    for (const i of turlar) for (const [ad, yol] of Object.entries(YOLLAR)) {
      const { e, kol } = await kollu(i < 2 ? 1 : 2);
      if (ad === 'arsiv') for (const k of kol) await kolBasla(k);
      const isler = [...kol.map((k) => async () => olur(yol(k))), () => say(e.id, 4 - kol.length)];
      await birlikte(i % 2 === 0 ? isler : isler.reverse());
      assert.deepEqual([await ayrilan(e.id), await ayrilan(e.id, 20), ...await Promise.all(kol.map(durumu))], [kol.length, 4 - kol.length, ...kol.map(() => 'iptal')]);
      await denge();
    }
  });
  test('son adımda hatalı ayrılan, karar bekleyen parçanın kolu iptal edilmez, aynı anda üst sayılır', async () => {
    for (const i of turlar) {
      await yeniFreze();
      const e = await emirAc(4);
      await op10(e, 4);
      await alindi(await gonder(e, 4), 4);
      await basla(e.id);
      await say(e.id, 4);
      await op30(e.id, 2);
      const k = await ayir(e.id, 1);
      assert.equal((await o().vt.tek<{ b: number | null }>('SELECT birlesme_op_no AS b FROM uretim_emri WHERE id = $1', [k.kol]))!.b, null);
      const isler = [async () => { assert.equal((await YOLLAR.tek(k.kol)).durum, 409); }, () => say(e.id, 1)];
      await birlikte(i % 2 === 0 ? isler : isler.reverse());
      assert.notEqual(await durumu(k.kol), 'iptal');
      await denge();
    }
  });
  test('üst ile kolun iptali: üst önceyse açık kol iletisi alır, kol önceyse ikisi de geçer; altlarıyla iptalle aynı anda düşen iş iş kuralı iletisi alır', async () => {
    const { e: a, kol: ak } = await baslamamis();
    const ret = await YOLLAR.tek(a.id);
    assert.deepEqual([ret.durum, (ret.govde as { kod?: string }).kod], [409, 'CAKISMA']);
    await olur(YOLLAR.tek(ak));
    await olur(YOLLAR.tek(a.id));
    assert.deepEqual([await durumu(a.id), await durumu(ak)], ['iptal', 'iptal']);
    for (const i of turlar) {
      const { e, kol } = await baslamamis();
      const [s1, s2] = [await surumu(e.id), await surumu(kol)];
      const isler = [
        () => istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/iptal`, { surum: s1, altlariyla: true, altEmirIdleri: [kol] }),
        () => istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/iptal`, { surum: s2 }),
      ];
      const r = (await Promise.all((i % 2 === 0 ? isler : isler.reverse()).map((f) => f()))).map((x) => [x.durum, (x.govde as { kod?: string }).kod ?? null]).sort();
      assert.deepEqual([r[0], r[1]![0]], [[200, null], 409], JSON.stringify(r));
      assert.ok(['CAKISMA', 'ESKI_SURUM'].includes(String(r[1]![1])), JSON.stringify(r));
      assert.equal(await durumu(kol), 'iptal');
      await denge();
    }
  });
  test('kolun kolu iptal edilir, en üst iş aynı anda sayılır: ayrılan bir üste gider', async () => {
    for (const i of turlar) {
      await yeniFreze();
      const e = await emirAc(4, { adimlar: 4 });
      await op10(e, 4);
      const kol = await kolAyir(e.id, 2, 40);
      const torun = await kolAyir(kol, 1);
      for (const k of [torun, kol]) await plansiz(k);
      for (const [id, n] of [[e.id, 2], [kol, 1], [torun, 1]] as const) await alindi(await gonder(e, n, { uretimEmriId: id }), n);
      await basla(e.id);
      const isler = [async () => olur(YOLLAR.tek(torun)), () => say(e.id, 2)];
      await birlikte(i % 2 === 0 ? isler : isler.reverse());
      assert.deepEqual([await ayrilan(e.id), await ayrilan(kol), await ayrilan(torun), await durumu(torun)], [0, 2, 0, 'iptal']);
      await denge();
    }
  });
  // Üst burada sayımın aldığı kilitle tutulur. İptal daha güçlü kilit alır: üstün iptali sürerken kolun sayımı üstü bekler.
  test('üst başka işte sayılırken kolun sayımı ve bitişi üstü beklemez', async () => {
    const { e, kol: [kol] } = await kollu();
    await kolMakinesi(kol!);
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR NO KEY UPDATE', [e.id]);
      await basla(kol!);
      await say(kol!, 1);
      await bitir(kol!);
    });
    await denge();
  });
});
