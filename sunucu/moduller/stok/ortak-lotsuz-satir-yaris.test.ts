import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import type { Teslim } from './karar-eksisi-ortak.test.ts';
import { ortakLotsuzOrtami } from './ortak-lotsuz-satir-ortak.test.ts';
import { teslimAl } from './servis/uretim.ts';
import * as sorgular from './sorgular.ts';

// Paketler ayrı veritabanında koşar; süre sınırı paket başınadır.
for (const paket of ['teslim', 'kol'] as const) describe(`stok: ortak lotsuz satırda aynı anda koşan işler, ${paket} (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const { yer, alindi, basla, bitir, denge, emirAc, gonder, kisi, o, op10, say, statu, tx, lotsuzGetir, ortak, net, satir, ACIK, KAPALI, YERINDE, LOTLU, kollu, ustSayar, iptal, freze } = ortakLotsuzOrtami(`stokortakyaris_${paket}`);

  // Stok satırları tutulurken iki iş kilitte buluşur; sonra ikisi de koşar.
  const birlikte = async (isler: (() => Promise<unknown>)[]): Promise<void> => {
    let sonuc: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      sonuc = Promise.allSettled(isler.map((x) => x()));
      await kilitteBekleyenler(o().sahip, pid, 1);
    });
    for (const x of await sonuc!) assert.equal(x.status, 'fulfilled', x.status === 'rejected' ? String(x.reason) : '');
  };
  const al = async (t: Teslim, miktar: number): Promise<void> => { const alan = await kisi('yonetici'); await tx((db) => teslimAl(db, alan, t.id, { surum: t.surum, alinan: String(miktar) })); };
  const turlar = [0, 1, 2, 3, 4, 5, 6, 7];
  if (paket === 'teslim') {
  test('K24a: satır yokken iki emrin kapanışı aynı anda; ikisi de kapanır', async () => {
    for (const i of turlar) {
      const x = await ortak(2, 2);
      assert.equal(await satir(), null);
      const isler = [() => al(x.a.t, 2), () => al(x.c.ham, 2)];
      if (i % 4 < 2) await birlikte(i % 2 === 0 ? isler : isler.reverse()); else await Promise.all((i % 2 === 0 ? isler : isler.reverse()).map((f) => f()));
      assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [KAPALI(2), LOTLU(2), null], String(i));
      await denge();
    }
  });
  test('satır yokken de bir yerin eksisini aynı anda iki iş kapatmaz: ikincisi birincinin bitmesini bekler', async () => {
    const x = await ortak(2, 2);
    let ikinci: Promise<unknown> | undefined;
    await tx(async (db) => {
      await islemKilidiAl(db, `stok_eksi_kapanis:${String(yer.freze.konum)}:${String(statu.get(10))}`, yer.hm);
      ikinci = al(x.a.t, 2);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      assert.deepEqual(await net(x.a.e), ACIK(2));
    });
    await ikinci;
    assert.deepEqual([await net(x.a.e), await net(x.c.e)], [KAPALI(2), YERINDE(2)]);
  });
  test('K13: A nın kapanışı ile C nin sayımı aynı anda; kilitlenme yok, toplam doğru', async () => {
    for (const i of turlar) {
      const x = await ortak(2, 3);
      const once = (await denge()).toplam;
      await basla(x.c.e.id);
      const isler = [() => al(x.a.t, 2), () => say(x.c.e.id, 3)];
      await birlikte(i % 2 === 0 ? isler : isler.reverse());
      assert.deepEqual([(await net(x.a.e)).op20[0]! + (await net(x.a.e)).op20[1]!, (await denge()).toplam], [2, once]);
    }
  });
  test('K24b: kolun katılması ya da iptali ile üstün teslimi aynı anda; eksi bir kez kapanır, iş düşmez', async () => {
    for (const i of turlar) {
      const { e, kol } = await kollu();
      await alindi(await gonder(e, 2, { uretimEmriId: kol[0]! }), 2);
      const t = await gonder(e, 2);
      await basla(e.id);
      await say(e.id, 4);
      if (i % 2 === 0) await basla(kol[0]!);
      const isler = [() => al(t, 2), async () => { await (i % 2 === 0 ? bitir(kol[0]!) : iptal(kol[0]!)); }];
      await birlikte(i % 4 < 2 ? isler : isler.reverse());
      const s = await freze();
      const topla = (op: number) => s.filter((x) => x[0] === op).reduce((n, x) => n + Number(x[2]), 0);
      assert.deepEqual([topla(10), topla(20)], [0, 4]);
      assert.ok(s.every((x) => x[1] === 'lotsuz' || Number(x[2]) > 0), JSON.stringify(s));
      await denge();
    }
  });
  }

  if (paket === 'kol') {
  test('birleşme planı olmayan kolun iptali ile üstün sayımı aynı anda; eksi bir kez kapanır, toplam doğru', async () => {
    // Bu iki iş ayrılanın taşınmasında birbirini kilitleyebilir (kapanıştan bağımsız): düşen iş, ekrandaki gibi yeniden denenir.
    const yinele = (f: () => Promise<unknown>) => async (): Promise<unknown> => { try { return await f(); } catch { return f(); } };
    for (const i of turlar) {
      const { e, kol } = await kollu();
      await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = NULL WHERE id = $1', [kol[0]]);
      await alindi(await gonder(e, 2), 2);
      await alindi(await gonder(e, 2, { uretimEmriId: kol[0]! }), 2);
      await basla(e.id);
      const isler = [yinele(() => iptal(kol[0]!)), yinele(() => say(e.id, 4))];
      await birlikte(i % 2 === 0 ? isler : isler.reverse());
      const s = await freze();
      const topla = (op: number) => s.filter((x) => x[0] === op).reduce((n, x) => n + Number(x[2]), 0);
      assert.deepEqual([topla(10), topla(20)], [0, 4], JSON.stringify(s));
      await denge();
    }
  });
  test('K24c: aynı üstün iki kolu aynı anda döner', async () => {
    for (const i of turlar) {
      const { e, kol } = await kollu([1, 1]);
      await ustSayar(e, kol, [1, 1]);
      const isler = kol.map((k) => () => iptal(k));
      const r = await Promise.allSettled((i % 2 === 0 ? isler : isler.reverse()).map((f) => f()));
      for (const x of r) assert.equal(x.status, 'fulfilled', x.status === 'rejected' ? String(x.reason) : '');
      assert.deepEqual(await freze(), [[20, 'lotlu', 4]]);
      await denge();
    }
  });
  const sayarak = async (f: (db: Db) => Promise<unknown>): Promise<number> => {
    let s = 0;
    await tx(async (db) => f(new Proxy(db, { get: (h, ad, alici) => {
      const d = Reflect.get(h, ad, alici) as unknown;
      return typeof d !== 'function' ? d : (...y: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...z: unknown[]) => unknown).apply(h, y); };
    } })));
    return s;
  };
  test('K15: satırdaki öteki emir sayısı sorgu sayısını artırmaz; kapanmış eski eksi aday olmaz', async () => {
    const olc = async (oteki: number): Promise<number> => {
      const x = await ortak(2, 3);
      for (let i = 1; i < oteki; i += 1) { const e = await emirAc(1, { hamYeri: yer.depo }); await op10(e, 1); await lotsuzGetir(e, 1); }
      const alan = await kisi('yonetici');
      const s = await sayarak((db) => teslimAl(db, alan, x.a.t.id, { surum: x.a.t.surum, alinan: '2' }));
      assert.deepEqual(await net(x.a.e), KAPALI(2));
      assert.deepEqual(await sorgular.emirlerinEksiYerleri(o().vt, [x.a.e.id], yer.hm, [x.a.e.id]), []);
      return s;
    };
    assert.equal(await olc(5), await olc(1));
  });
  }
});
