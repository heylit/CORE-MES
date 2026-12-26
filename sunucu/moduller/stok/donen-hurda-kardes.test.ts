import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { donenParcaOrtami, type Kol } from './donen-parca-ortak.test.ts';

// 5235: bölünmüş işte hurda, istasyonda kardeş partinin getirdiği parçadan düşmez. Veriler uydurmadır (ORN-).
describe('stok: hurda kardeşin dönen parçasından düşmez (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { tekFason, bolunmus, donmus, ayriTezgah, istasyona, baslat, hurda, stokta, say, denge, karar, hatali, hazir, ekle, kabulKonumu, sonIstasyon, o, toplam, rafa, oda } = donenParcaOrtami('stok_donen_hurda_kardes');

  // Aile parçası istasyonda tek satırdadır; satırda kardeşin getirdiği de durur.
  for (const [ad, ilk, sonra, beklenen] of [
    ['bir hurda', 1, 6, { kabul: 3 }], ['hepsi hurda', 4, 6, {}], ['kardeş sonra sağlam sayar', 4, 0, { istasyon: 6 }],
  ] as const) {
    test(`6: hurda, istasyonda kardeşin getirdiği parçadan düşmez; ${ad}`, async () => {
      const e = await tekFason('rota');
      const [alti, dort] = await bolunmus(e, [6, 4]) as [Kol, Kol];
      for (const k of [alti, dort]) { await donmus(k, k.adet, 'rota'); await ayriTezgah(k); }
      await istasyona(alti, 6);
      for (const k of [alti, dort]) await baslat(k);
      assert.equal(await hurda(dort, ilk), null);
      assert.deepEqual(await stokta(e), { istasyon: 6, ...(ilk < 4 ? { kabul: 4 - ilk } : {}) });
      if (sonra > 0) assert.equal(await hurda(alti, sonra), null); else await say(alti, 6);
      assert.deepEqual(await stokta(e), beklenen);
      await denge();
    });
  }
  test('6: kardeşin hatalı kolu onun parçasını hurda sayınca öteki kolun hurdası eksik düşmez', async () => {
    const e = await tekFason('rota');
    const [alti, dort] = await bolunmus(e, [6, 4]) as [Kol, Kol];
    for (const k of [alti, dort]) { await donmus(k, k.adet, 'rota'); await ayriTezgah(k); await istasyona(k, k.adet); await baslat(k); }
    await karar(await hatali(alti.id, 2), 'hurda');
    assert.deepEqual(await stokta(e), { istasyon: 8 });
    assert.equal(await hurda(dort, 4), null);
    assert.equal(await hurda(alti, 4), null);
    assert.deepEqual(await stokta(e), {});
    await denge();
  });
  test('6: kardeşin istasyonda bitirdiği parça bir kez ayrılır; öteki kolun oraya getirdiği düşer', async () => {
    const e = await tekFason('rota');
    const [alti, dort] = await bolunmus(e, [6, 4]) as [Kol, Kol];
    for (const k of [alti, dort]) { await donmus(k, k.adet, 'rota'); await ayriTezgah(k); await istasyona(k, k.adet); await baslat(k); }
    await say(alti, 6);
    assert.equal(await hurda(dort, 4), null);
    assert.deepEqual(await stokta(e), { istasyon: 6 });
    await denge();
  });
  test('6: kolun hurdası önce kendi rafa kaldırdığından düşer, üst işin istasyondaki parçası kardeşlere kalır', async () => {
    const e = await hazir();
    await istasyona(e, 5);
    const [bes, uc, iki] = await bolunmus(e, [5, 3, 2]) as [Kol, Kol, Kol];
    await rafa(bes, await oda(), 5);
    for (const k of [bes, uc, iki]) { await ayriTezgah(k); await baslat(k); }
    assert.equal(await hurda(bes, 5), null);
    assert.deepEqual(await stokta(e), { istasyon: 5 });
    assert.equal(await hurda(uc, 3), null);
    assert.equal(await hurda(iki, 2), null);
    assert.deepEqual(await stokta(e), {});
    await denge();
  });
  test('6: kardeşin fazla sayımı sürerken girilen hurda, o sayım düzeltilince düşer', async () => {
    const e = await hazir();
    const [bes, uc, iki] = await bolunmus(e, [5, 3, 2]) as [Kol, Kol, Kol];
    for (const k of [bes, uc, iki]) { await ayriTezgah(k); await baslat(k); }
    await say(bes, 6);
    await say(iki, 2);
    await hurda(uc, 3);
    assert.equal(await toplam(e), 8);
    await say(bes, -1);
    assert.equal(await toplam(e), 7);
    await denge();
  });
  test('8: hurda satırları tek sırayla kilitler; kabuldekini beklerken istasyondakini tutmaz', async () => {
    const e = await hazir();
    await istasyona(e, 3);
    await baslat(e);
    const satir = async (konum: number): Promise<number> => ekle('SELECT id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND miktar > 0', [e.malzeme, konum, e.parti]);
    const [kabuldeki, istasyondaki] = [await satir(await kabulKonumu()), await satir((await sonIstasyon(e)).konum)];
    assert.ok(kabuldeki < istasyondaki);
    let bekleyen: Promise<string | null> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE id = $1 FOR UPDATE', [kabuldeki]);
      bekleyen = hurda(e, 5);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      while ((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n === 0) await setImmediate();
      await db.sorgu('SELECT id FROM stok_bakiye WHERE id = $1 FOR UPDATE NOWAIT', [istasyondaki]);
    });
    assert.equal(await bekleyen, null);
    assert.equal(await toplam(e), 5);
  });
});
