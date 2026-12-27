import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { baskaIsOrtami, onayi, type Istek } from './baska-is-hammaddesi-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { bakiyeKilitle } from './sorgular.ts';

// 5279: onay ile yazma arasında pay değişirse; aynı malzemeyi iki kişi gönderirse; sorulan miktar, gönderimden sonra paydan gerçekten eksilen midir.
describe('stok: başka iş için getirilen hammadde, eşzamanlılık (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { denge, elleGonder, getir, gitti, ham, hepsiAlindi, isler, istasyon, o, payi, sorulan, yeniLot, yer } = baskaIsOrtami('stok_baska_is_yaris');
  // İki gönderim de satırın kilidinde bekletilir, sonra birlikte bırakılır.
  const birlikte = async (a: Emir, l: readonly (() => ReturnType<typeof elleGonder>)[]) => {
    let birak = (): void => undefined;
    const kapi = new Promise<void>((r) => { birak = r; });
    let tutuldu: (pid: number) => void = () => undefined;
    const hazir = new Promise<number>((r) => { tutuldu = r; });
    const tutan = o().vt.tx(async (db) => { await bakiyeKilitle(db, yer.hm, a.ist.konum, a.parti, null, 'serbest'); tutuldu((await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid); await kapi; });
    const pid = await hazir;
    const isteklerin = l.map((f) => f());
    await kilitteBekleyenler(o().sahip, pid, l.length);
    birak();
    await tutan;
    return Promise.all(isteklerin);
  };
  test('iki kişi A nın aynı dördünü onayla B ve C için gönderir: biri gider, öteki yeterli yok der', async () => {
    const [a, b, c] = await isler([4, 4, 4]) as [Emir, Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    const x = (e: Emir): Istek => ({ kaynak: a.ist, hedef: e.ist, parti: a.parti, miktar: '4', is: e, onay: [{ uretimEmriId: a.id, miktar: '4' }] });
    const s = await birlikte(a, [() => elleGonder(x(b)), () => elleGonder(x(c))]);
    assert.deepEqual(s.map((y) => y.durum).sort(), [200, 400], JSON.stringify(s));
    assert.match(s.find((y) => y.durum === 400)!.mesaj, /gönderilemez/);
    await hepsiAlindi();
    assert.deepEqual(await ham(a.ist), []);
    await denge();
  });
  test('ortak dört için iki kişi aynı anda gönderir: ikincisi, birincinin aldığını görür ve A nın dördünü sorar', async () => {
    const [a, b, c] = await isler([4, 4, 4]) as [Emir, Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    await getir(a.ist, null, a.parti, 4);
    const s = await birlikte(a, [b, c].map((e) => () => elleGonder({ kaynak: a.ist, hedef: e.ist, parti: a.parti, miktar: '4', is: e })));
    assert.deepEqual(s.map((y) => y.durum).sort(), [200, 409], JSON.stringify(s));
    assert.deepEqual(s.find((y) => y.durum === 409)!.soru!.map((y) => [y.uretimEmriId, y.miktar]), [[a.id, '4']]);
  });
  test('pencere açıkken pay artarsa eski onay yetmez, yeni miktar sorulur; azalırsa eski onay yeter', async () => {
    const [a, b, c] = await isler([6, 9, 9]) as [Emir, Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    await getir(a.ist, null, a.parti, 2);
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '6', is: b };
    const ilk = await elleGonder(x);
    await sorulan(ilk, [a, 4]);
    gitti(await elleGonder({ ...x, hedef: c.ist, miktar: '2', is: c }));
    await getir(a.ist, a, a.parti, 2);
    const ikinci = await elleGonder({ ...x, onay: onayi(ilk) });
    await sorulan(ikinci, [a, 6]);
    await getir(a.ist, null, a.parti, 1);
    gitti(await elleGonder({ ...x, onay: onayi(ikinci) }));
    assert.equal(await payi(a.ist, a, a.parti), 1);
    // Başka işin onayı bu işe geçmez.
    await sorulan(await elleGonder({ ...x, miktar: '1', onay: [{ uretimEmriId: b.id, miktar: '9' }] }), [a, 1]);
  });
  // Rastgele getirme ve gönderme: sorulan iş ve miktarlar, gönderimden sonra payların okunuşundan çıkan farkla aynıdır.
  for (const tohum of [1, 2, 3, 4]) test(`sorulan, paydan gerçekten eksilendir (tohum ${String(tohum)})`, async () => {
    let x = tohum * 7919;
    const sec = (n: number): number => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor(x / 65536) % n; };
    const l = await isler([3 + sec(5), 2 + sec(6), 4 + sec(4)], { ayni: true });
    const ist = l[0]!.ist;
    const lotlar = [l[0]!.parti, await yeniLot()];
    const hedef = await istasyon('talasli');
    const paylar = async (): Promise<Map<number, number>> => new Map(await Promise.all(l.map(async (e): Promise<[number, number]> => {
      let t = 0;
      for (const p of lotlar) t += await payi(ist, e, p);
      return [e.id, t];
    })));
    let soru = 0;
    for (let i = 0; i < 18; i += 1) {
      const is = [...l, null][i < 3 ? i : sec(4)]!;
      const parti = lotlar[sec(2)]!;
      if (i < 4 || sec(3) === 0) { await getir(ist, is, parti, 1 + sec(6)); continue; }
      const duran = (await o().sahip.tek<{ m: number }>(`SELECT (COALESCE((SELECT sum(miktar) FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND statu_id IS NULL), 0)
          - COALESCE((SELECT sum(miktar) FROM stok_teslim WHERE malzeme_id = $1 AND kaynak_konum_id = $2 AND parti_id = $3 AND durum = 'yolda'), 0))::float8 AS m`, [yer.hm, ist.konum, parti]))!.m;
      if (duran === 0) continue;
      const g: Istek = { kaynak: ist, hedef, parti, miktar: String(1 + sec(duran)), is };
      const once = await paylar();
      const s = await elleGonder(g);
      if (s.soru !== null) { soru += 1; gitti(await elleGonder({ ...g, onay: onayi(s) })); } else gitti(s);
      const sonra = await paylar();
      const eksilen = [...once].filter(([e, m]) => e !== is?.id && m > sonra.get(e)!).map(([e, m]) => [e, m - sonra.get(e)!]);
      assert.deepEqual((s.soru ?? []).map((y) => [y.uretimEmriId, Number(y.miktar)]).sort(([p], [q]) => p! - q!), eksilen.sort(([p], [q]) => p! - q!), `adım ${String(i)}: ${JSON.stringify({ g: { ...g, is: is?.id, kaynak: 0, hedef: 0 }, once: [...once], sonra: [...sonra] })}`);
      if (sec(2) === 0) await hepsiAlindi();
    }
    assert.ok(soru > 0, 'en az bir gönderim sorulmalı');
    await hepsiAlindi();
    await denge();
  });
});
