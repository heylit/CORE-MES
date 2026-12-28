import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import { donenlerinEksisiniKapat } from './servis/teslim.ts';

// Rota: OP 10 torna, OP 20 freze. Frezede sahipsiz hammadde vardır; işin parçası teslim alınmadan OP 20'de hurda çıkar.
describe('stok: işin parçası yoldayken hurda hammaddeden düşmez (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const t = kapaliEmirOrtami('stok_hurda_yoldaki');
  const { yer, alindi, ayir, basla, bitir, denge, emirAc, gonder, karar, kolAyir, lotAc, makineEkle, o, op10, reworkYap, say, statu } = t;
  type Emir = Awaited<ReturnType<typeof emirAc>>;
  // Frezede duran: [hammadde, OP 10 parçası, OP 20 parçası].
  const frezede = async (): Promise<number[]> => {
    const m = new Map((await o().vt.sorgu<{ s: number | null; m: number }>('SELECT statu_id AS s, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 GROUP BY statu_id', [yer.hm, yer.freze.konum])).map((x) => [x.s, x.m]));
    return [null, statu.get(10)!, statu.get(20)!].map((s) => m.get(s) ?? 0);
  };
  const tamam = async (beklenen: number[], ad?: string): Promise<void> => { assert.deepEqual(await frezede(), beklenen, ad); await denge(); };
  const kur = async (adet = 8, ham = 3, g: { birim?: string } = {}): Promise<Emir> => {
    const e = await emirAc(adet, g);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no IN (20, 30)', [e.id, await makineEkle(yer.freze.id)]);
    await op10(e, adet);
    if (ham > 0) await lotAc(yer.freze.konum, ham);
    return e;
  };
  const al = async (g: Awaited<ReturnType<typeof gonder>>, n: number): Promise<void> => { await alindi(g, n); await o().vt.tx((db) => donenlerinEksisiniKapat(db)); };
  const hurdaKarari = async (id: number, n: number): Promise<void> => { await karar(await ayir(id, n), 'hurda'); };

  for (const yol of ['doğrudan', 'kalite kararıyla'] as const) for (const ham of [3, 0]) test(`${yol} hurda, istasyonda ${ham} hammadde: gelmeyen parçadan düşer, teslimle kapanır`, async () => {
    const e = await kur(8, ham);
    const g = await gonder(e, 8);
    await basla(e.id);
    if (yol === 'doğrudan') await say(e.id, 2, 'hurda'); else await hurdaKarari(e.id, 2);
    await tamam([ham, -2, 0]);
    await al(g, 8);
    await say(e.id, 6);
    await bitir(e.id);
    await tamam([ham, 0, 6]);
  });
  test('parça daha gönderilmemişken de aynı; yalnız sağlam kalanlar gönderilince artan satır kalmaz', async () => {
    const e = await kur();
    await basla(e.id);
    await say(e.id, 2, 'hurda');
    await tamam([3, -2, 0]);
    await al(await gonder(e, 6), 6);
    await say(e.id, 6);
    await bitir(e.id);
    await tamam([3, 0, 6]);
  });
  test('gelen, yoldaki ve onları aşan hurda sırayla parçadan, eksiden ve hammaddeden düşer', async () => {
    const e = await kur();
    await al(await gonder(e, 7), 7);
    const g = await gonder(e, 1);
    await basla(e.id);
    await say(e.id, 6);
    await say(e.id, 3, 'hurda');
    await tamam([2, -1, 6]);
    await al(g, 1);
    await tamam([2, 0, 6]);
  });
  test('gelenin hepsi sayılmışken fazla hurda hammaddeden (STK-U3), hammadde yoksa sayılmış parçadan düşer', async () => {
    for (const ham of [3, 0]) {
      await t.yeniFreze();
      const e = await kur(8, ham);
      await al(await gonder(e, 8), 8);
      await basla(e.id);
      await say(e.id, 8);
      await say(e.id, 1, 'hurda');
      await tamam(ham === 0 ? [0, 0, 7] : [2, 0, 8]);
      await say(e.id, -1, 'hurda');
      await tamam([ham, 0, 8]);
    }
  });
  test('azaltılan hurda teslimden önce de sonra da aynı sonucu verir: önce yedekten düşen döner', async () => {
    for (const ham of [3, 1, 0]) for (const sira of ['önce', 'sonra']) {
      await t.yeniFreze();
      const e = await kur(8, ham);
      await al(await gonder(e, 7), 7);
      const g = await gonder(e, 1);
      await basla(e.id);
      await say(e.id, 6);
      await say(e.id, 3, 'hurda');
      if (sira === 'önce') await say(e.id, -1, 'hurda');
      await al(g, 1);
      if (sira === 'sonra') await say(e.id, -1, 'hurda');
      await tamam([ham, 0, 6], `${String(ham)} ${sira}`);
      await bitir(e.id);
    }
  });
  test('hurdanın hepsi teslimden önce ve sonra geri alınınca iz kalmaz', async () => {
    for (const sira of ['önce', 'sonra']) {
      await t.yeniFreze();
      const e = await kur();
      const g = await gonder(e, 8);
      await basla(e.id);
      await say(e.id, 2, 'hurda');
      if (sira === 'önce') await say(e.id, -2, 'hurda');
      await al(g, 8);
      if (sira === 'sonra') await say(e.id, -2, 'hurda');
      await tamam([3, 8, 0], sira);
    }
  });
  test('hammaddeden düşmüş eski kayıt yeni hurdayla birlikte geri alınınca hammadde yerine döner', async () => {
    const e = await kur();
    const g = await gonder(e, 8);
    await basla(e.id);
    // Ayrılanı okunmayan işte hurda hammaddeden düşer: düzeltmeden önceki kaydın aynısı.
    const ayrilan = (await o().sahip.tek<{ r: unknown }>('DELETE FROM stok_rezerve r WHERE uretim_emri_id = $1 AND statu_id = $2 RETURNING to_jsonb(r) AS r', [e.id, statu.get(10)]))!.r;
    await say(e.id, 2, 'hurda');
    assert.deepEqual(await frezede(), [1, 0, 0]);
    await o().sahip.sorgu('INSERT INTO stok_rezerve OVERRIDING SYSTEM VALUE SELECT (jsonb_populate_record(NULL::stok_rezerve, $1::jsonb)).*', [JSON.stringify(ayrilan)]);
    await say(e.id, 1, 'hurda');
    assert.deepEqual(await frezede(), [1, -1, 0]);
    await say(e.id, -3, 'hurda');
    await al(g, 8);
    await tamam([3, 8, 0]);
  });
  for (const birim of ['0.333', '3.333']) test(`küsuratlı miktar (${birim}): parçalar tek tek hurda edilir, hammadde değişmez, kırıntı kalmaz`, async () => {
    const e = await kur(3, 9, { birim });
    const hepsi = Number((Number(birim) * 3).toFixed(3));
    const g = await gonder(e, hepsi);
    await basla(e.id);
    for (let i = 0; i < 3; i++) await say(e.id, 1, 'hurda');
    await al(g, hepsi);
    await tamam([9, 0, 0]);
  });
  test('sağlam ve hurda karışık, aynı anda iki kayıt: hammaddeden yalnız işin parçasını aşan düşer', async () => {
    const e = await kur();
    const g = await gonder(e, 8);
    await basla(e.id);
    await say(e.id, 1, 'hurda');
    await say(e.id, 2);
    await Promise.all([say(e.id, 3, 'hurda'), say(e.id, 3, 'hurda')]);
    await tamam([2, -8, 2]);
    await al(g, 8);
    await tamam([2, 0, 2]);
  });
  test('fazla hurdadan sonra sağlam azaltılır: hammadde döner, hurda işin parçasından düşer', async () => {
    const e = await kur();
    await al(await gonder(e, 6), 6);
    const g = await gonder(e, 2);
    await basla(e.id);
    await say(e.id, 8);
    await say(e.id, 1, 'hurda');
    await tamam([2, -2, 8]);
    await say(e.id, -1);
    await al(g, 2);
    await tamam([3, 0, 7]);
  });
  test('hatalılar da sağlam sayılmışken hurda kararı verilir, sonra sağlam azaltılır: hammaddeye dokunulmaz', async () => {
    const e = await kur();
    const g = await gonder(e, 8);
    await basla(e.id);
    const k = await ayir(e.id, 2);
    await say(e.id, 8);
    await karar(k, 'hurda');
    await say(e.id, -1);
    await tamam([3, -9, 7]);
    await say(e.id, -1);
    await al(g, 8);
    await tamam([3, 0, 6]);
  });
  test('öteki işin parçasına ve ona ayrılmış hammaddeye dokunulmaz', async () => {
    const oteki = await kur(4, 0);
    await al(await gonder(oteki, 4), 4);
    const e = await kur();
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, statu_id, miktar) VALUES ($1, $2, NULL, 3)', [yer.hm, oteki.id]);
    const g = await gonder(e, 8);
    await basla(e.id);
    await say(e.id, 2, 'hurda');
    assert.deepEqual(await frezede(), [3, 2, 0]);
    await al(g, 8);
    await say(e.id, 6);
    await bitir(e.id);
    assert.deepEqual(await frezede(), [3, 4, 6]);
  });
  test('partilere bölünmüş işte her partinin hurdası kendi parçasından düşer', async () => {
    const e = await kur();
    const kol = await kolAyir(e.id, 4);
    const [g, g2] = [await gonder(e, 4), await gonder({ ...e, id: kol }, 4)];
    await basla(e.id);
    await say(e.id, 1, 'hurda');
    await basla(kol);
    await say(kol, 2, 'hurda');
    await tamam([3, -3, 0]);
    await al(g, 4);
    await al(g2, 4);
    await say(e.id, 3);
    await say(kol, 2);
    await tamam([3, 0, 5]);
  });
  test('rework sonrası tekrar edilen operasyonda da aynı', async () => {
    const e = await kur();
    const g = await gonder(e, 8);
    await basla(e.id);
    const k = await ayir(e.id, 2);
    await reworkYap(k, 2);
    await basla(k.kol);
    await say(k.kol, 1, 'hurda');
    await say(k.kol, 1);
    await al(g, 8);
    await say(e.id, 6);
    assert.deepEqual(await frezede(), [3, 0, 7]);
  });
  test('"Malzeme istasyonda yok" Durdurur iken parça gelmeden hurda reddedilir, hammadde yerine geçmez', async () => {
    const e = await kur();
    await gonder(e, 8);
    await basla(e.id);
    const satir = (d: string) => o().sahip.sorgu("UPDATE ayar SET deger = $1::jsonb WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'", [JSON.stringify(d)]);
    await satir('durdur');
    try {
      await assert.rejects(say(e.id, 1, 'hurda'), /istasyon/u);
      await assert.rejects(hurdaKarari(e.id, 1), /istasyon/u);
    } finally { await satir('gec'); }
    await tamam([3, 0, 0]);
  });
});
