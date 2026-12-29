import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 5444: fason dönüşü yalnız firmadan taşıdığı parçayı yeni hâle geçirir ya da sarf eder; aynı lotun aynı yerde duran, firmaya hiç gitmemiş
// parçası olduğu gibi kalır. Veriler uydurmadır (ORN-).
type Satir = [hal: number | null, kalite: KaliteDurumu, adet: number];

describe('fason dönüşü yalnız döneni çevirir (gerçek PostgreSQL)', { timeout: 400_000 }, () => {
  const { d, o, ekle, istek, uretilen, cevir, firma, firmaKonumu, gonder, olur, donus, muayene, denge, statu } = sartliFasonOrtami('stok_fason_donus_secimi');
  const konum = async (tur: 'karantina' | 'kabul'): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE tur = $1 AND aktif ORDER BY id LIMIT 1', [tur]))!.id;
  // Yerdeki parça: OP hâli (10, 20), kalite, adet.
  const yerde = async (e: Emir, konumId: number, partiId: number | null = e.parti): Promise<Satir[]> => (await o().vt.sorgu<{ s: number | null; k: KaliteDurumu; m: string }>(
    `SELECT statu_id AS s, kalite_durumu AS k, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND ($3::int IS NULL OR parti_id = $3) AND statu_id IS NOT NULL AND miktar <> 0
      ORDER BY statu_id, kalite_durumu::text`, [e.malzeme, konumId, partiId])).map((x) => [[...statu].find(([, id]) => id === x.s)?.[0] ?? null, x.k, Number(x.m) / e.birim]);
  async function yolla(e: Emir, adet: number, kaliteDurumu: KaliteDurumu, hedef: number, kaynak = e.ist.konum, partiId = e.parti): Promise<void> {
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(adet * e.birim), statuId: e.statu, partiId, kaliteDurumu, kaynak: { konumId: kaynak }, hedef: { konumId: hedef }, uretimEmriId: e.id,
      kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(adet * e.birim) }));
  }
  const firmadaRed = async (e: Emir, f: number, adet: number): Promise<void> => {
    const yer = (await o().vt.tek<{ id: number }>('SELECT b.konum_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.parti_id = $1 AND k.firma_id = $2 AND b.miktar > 0', [e.parti, f]))!.id;
    await cevir(e, yer, 'serbest', 'red', adet);
  };
  // OP 20'nin çıktı kartı: kalite ve adet.
  const cikti = async (e: Emir): Promise<[string, number][]> => (await o().vt.sorgu<{ k: string; m: number }>(
    'SELECT b.kalite_durumu AS k, b.miktar::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND p.uretim_emri_id = $2 AND b.miktar <> 0 ORDER BY 1',
    [d.ym, e.id])).map((x) => [x.k, x.m]);
  // 7 sağlam ve gitmeyecek 3 parça; üçü karantinaya alınır.
  async function kur(kalite: 'red' | 'karar_bekliyor', serbest = 7): Promise<{ e: Emir; k: number; f: number }> {
    const [f, k] = [await firma(), await konum('karantina')];
    const e = await uretilen({ firma: f, model: 'karantina' }, serbest, 0, { [kalite]: 3 });
    await yolla(e, 3, kalite, k);
    return { e, k, f };
  }
  const karar = (e: Emir, serbest: number): Promise<void> => olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest }));

  test('gitmemiş kırmızı aynı karantinada: dönenlerin hepsi OP 20 hâline geçer, kırmızı OP 10 hâlinde kalır; karar yalnız dönenleri serbest bırakır', async () => {
    const { e, k } = await kur('red');
    await gonder(e, 7);
    await olur(donus(e, 7));
    assert.deepEqual(await yerde(e, k), [[10, 'red', 3], [20, 'karar_bekliyor', 7]]);
    await karar(e, 7);
    assert.deepEqual([await yerde(e, k), await yerde(e, await konum('kabul'))], [[[10, 'red', 3]], [[20, 'serbest', 7]]]);
    // Kırmızı sonradan serbest kalınca fasondan geçmemiş parçadır; fasona gönderilebilir.
    await cevir(e, k, 'red', 'serbest', 3);
    assert.deepEqual(await yerde(e, k), [[10, 'serbest', 3]]);
    await denge();
  });
  test('parça parça dönüş (1, 2, 4): her dönüşten sonra dönen kadar parça OP 20 hâlindedir', async () => {
    const { e, k } = await kur('red');
    await gonder(e, 7);
    let toplam = 0;
    for (const n of [1, 2, 4]) {
      await olur(donus(e, n));
      toplam += n;
      assert.deepEqual(await yerde(e, k), [[10, 'red', 3], [20, 'karar_bekliyor', toplam]]);
    }
    await denge();
  });
  test('gitmemiş parça kararını bekliyorsa adetler hâllere doğru dağılır', async () => {
    const { e, k } = await kur('karar_bekliyor');
    await gonder(e, 7);
    await olur(donus(e, 7));
    assert.deepEqual(await yerde(e, k), [[10, 'karar_bekliyor', 3], [20, 'karar_bekliyor', 7]]);
    await denge();
  });
  test('firmada kırmızıya çevrilip dönen OP 20 hâlinde kırmızıdır, gitmemiş kırmızı OP 10 hâlinde kalır', async () => {
    const { e, k, f } = await kur('red');
    await gonder(e, 7);
    await firmadaRed(e, f, 2);
    await olur(donus(e, 7));
    assert.deepEqual(await yerde(e, k), [[10, 'red', 3], [20, 'karar_bekliyor', 5], [20, 'red', 2]]);
    await denge();
  });
  test('çıktı kartı olan adım: sarf dönen parçadan düşer, gitmemiş kırmızı durur, çıktı kırmızı olmaz', async () => {
    d.cevrim = 'cikti';
    const { e, k } = await kur('red');
    await gonder(e, 7);
    await olur(donus(e, 7, d.ym));
    assert.deepEqual(await yerde(e, k), [[10, 'red', 3]]);
    assert.deepEqual(await cikti(e), [['karar_bekliyor', 7]]);
    await denge();
  });
  test('çıktı kartı olan adımda firmadaki 2 kırmızı döner: ikisi girdi kartında kırmızı kalır, 5 çıktı karar bekler', async () => {
    d.cevrim = 'cikti';
    const { e, k, f } = await kur('red');
    await gonder(e, 7);
    await firmadaRed(e, f, 2);
    await olur(donus(e, 7, d.ym));
    assert.deepEqual([(await yerde(e, k)).reduce((t, x) => t + (x[1] === 'red' ? x[2] : 100), 0), await cikti(e)], [5, [['karar_bekliyor', 5]]]);
    await denge();
  });
  test('aynı karantinada başka işin aynı lottan kırmızısı olduğu gibi kalır', async () => {
    const { e: a, k, f } = await kur('red');
    const e = await uretilen({ firma: f, model: 'karantina', ist: a.ist, parti: a.parti }, 10, 0);
    await gonder(e, 10);
    await olur(donus(e, 10));
    assert.deepEqual(await yerde(e, k), [[10, 'red', 3], [20, 'karar_bekliyor', 10]]);
    await denge();
  });
  for (const kalite of ['red', 'karar_bekliyor'] as const) test(`iki lotlu iş: gitmemiş lot (${kalite}) karantinada kalır, dönen lot çevrilir`, async () => {
    const [f, k] = [await firma(), await konum('karantina')];
    const e = await uretilen({ firma: f, model: 'karantina', ikiLot: true }, 9, 0);
    // İlk lot 2 adet, ikincisi 7; ilk lotun ikisi gitmez.
    const ikinci = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [e.malzeme]);
    await cevir(e, e.ist.konum, 'serbest', kalite, 2);
    await yolla(e, 2, kalite, k);
    await gonder(e, 7);
    await olur(donus(e, 7));
    assert.deepEqual([await yerde(e, k), await yerde(e, k, ikinci)], [[[10, kalite, 2]], [[20, 'karar_bekliyor', 7]]]);
    await denge();
  });
  test('iki lot birlikte döner: her lot kendi miktarıyla çevrilir, gitmemiş kırmızı kalır', async () => {
    const k = await konum('karantina');
    const e = await uretilen({ firma: await firma(), model: 'karantina', ikiLot: true }, 9, 0);
    // İlk lot 2 adet, ikincisi 7; ikincinin biri kırmızı.
    const ikinci = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [e.malzeme]);
    await cevir({ ...e, parti: ikinci }, e.ist.konum, 'serbest', 'red', 1);
    await yolla(e, 1, 'red', k, e.ist.konum, ikinci);
    await gonder(e, 8);
    for (const n of [3, 5]) await olur(donus(e, n));
    assert.deepEqual([await yerde(e, k), await yerde(e, k, ikinci)], [[[20, 'karar_bekliyor', 2]], [[10, 'red', 1], [20, 'karar_bekliyor', 6]]]);
    await denge();
  });
  test('iki lot birlikte döner, ilk lotun gitmemiş parçası da kararını bekler: her lottan yalnız dönen kadarı çevrilir', async () => {
    const k = await konum('karantina');
    const e = await uretilen({ firma: await firma(), model: 'karantina', ikiLot: true }, 9, 0);
    // İlk lot 2 adet, ikincisi 7; ilk lotun biri gitmez.
    const ikinci = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [e.malzeme]);
    await cevir(e, e.ist.konum, 'serbest', 'karar_bekliyor', 1);
    await yolla(e, 1, 'karar_bekliyor', k);
    await gonder(e, 8);
    await olur(donus(e, 8));
    assert.deepEqual([await yerde(e, k), await yerde(e, k, ikinci)], [[[10, 'karar_bekliyor', 1], [20, 'karar_bekliyor', 1]], [[20, 'karar_bekliyor', 7]]]);
    await denge();
  });
  // Kaynağında muayeneli dönüş parçanın kendi kalitesiyle kabule girer; orada gitmemiş şartlı parça durur.
  for (const cevrim of ['statu', 'cikti'] as const) for (const sevk of [false, true]) test(`kaynağında muayeneli dönüş (${cevrim}${sevk ? ', doğrudan sonraki firmaya' : ''}): gitmemiş şartlı değil dönen serbest işlenir`, async () => {
    d.cevrim = cevrim;
    const [f, kabul] = [await firma(), await konum('kabul')];
    const sonraki = await firma();
    const e = await uretilen({ firma: f, gkksiz: true, ...(sevk ? { model: 'rota' as const, ikinciFirma: sonraki } : {}) }, 7, 3);
    await yolla(e, 3, 'sartli', kabul);
    await gonder(e, 7);
    if (!sevk) await muayene(e, 7);
    await olur(donus(e, 7, cevrim === 'cikti' ? d.ym : e.malzeme, e.op20, sevk ? { dogrudanSevk: true } : {}));
    assert.deepEqual(await yerde(e, kabul), [[10, 'sartli', 3], ...(cevrim === 'statu' && !sevk ? [[20, 'serbest', 7]] : [])]);
    if (cevrim === 'cikti') assert.deepEqual(await cikti(e), [['serbest', 7]]);
    if (sevk && cevrim === 'statu') assert.deepEqual(await yerde(e, await firmaKonumu(sonraki, 'yolda')), [[20, 'serbest', 7]]);
    await denge();
  });
});
