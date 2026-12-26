import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirSayim } from '../uretim-emirleri/disari.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';
import { sartliFasonOrtami, type Cevap, type Emir, type EmirGirdisi } from './sartli-fason-ortak.test.ts';

// 5228, 5229: girdisiz rotada bölünen işin parçası üst işin lotunda kalır; kol ikinci fasondan da kendi adıyla duran kadarını döndürür, öteki partinin
// ve üst işin aynı lottaki parçasına dokunmaz. OP 10 istasyon, OP 20 ve OP 30 fason, sonda istasyon. Veriler uydurmadır (ORN-).
for (const bolum of [1, 2, 3, 4] as const) describe(`stok: bölünen işin art arda iki fasonu (gerçek PostgreSQL), ${String(bolum)}. bölüm`, { timeout: 240_000 }, () => {
  const { o, ekle, istek, kisi, uretilen, cevir, firma, firmaKonumu, olur, hizmetSiparisi, muayene, yerde, denge, oda, statu } = sartliFasonOrtami(`stok_kol_iki_fason_${String(bolum)}`);
  type Kol = Emir & { adet: number };
  const adimi = (id: number, op: number): Promise<number> => ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, op]);
  const kolu = async (e: Emir, id: number, adet: number): Promise<Kol> => ({ ...e, id, op20: (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [id]))?.id ?? 0, op30: await adimi(id, 30), adet });
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const dagit = async (e: Emir, adetler: number[]): Promise<Kol[]> => {
    const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surum(e.id), partiler: adetler.map((adet) => ({ adet })) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return Promise.all(c.govde.altEmirIdleri.map((id, i) => kolu(e, id, adetler[i]!)));
  };
  const is = async (g: Partial<EmirGirdisi> = {}): Promise<Emir & { firmalar: [number, number] }> => {
    const firmalar: [number, number] = [g.firma ?? await firma(), await firma()];
    return { ...await uretilen({ rota: 'girdisiz', model: 'rota', ...g, firma: firmalar[0], ikinciFirma: g.ikinciFirma ?? firmalar[1] }, 10, 0), firmalar };
  };
  const gonder = async (id: number, isEmriId: number, adet: number, tasinamayan = 0): Promise<number> => {
    const c = await istek<{ tasinamayan: number | null; hareketId: number }>('yonetici', 'POST', `/adimli-emirler/${String(id)}/is-emirleri/${String(isEmriId)}/fason-gidis`, { adet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.tasinamayan ?? 0, tasinamayan);
    return c.govde.hareketId;
  };
  const kabul = async (e: Emir, isEmriId: number, adet: number, ek: object = {}): Promise<Cevap> => istek('yonetici', 'POST', '/stok/mal-kabul', {
    tur: 'satin_alma', satirlar: [{ malzemeId: e.malzeme, miktar: String(adet), siparisSatirId: await hizmetSiparisi(), fasonIsi: { isEmriId, ...ek } }],
  });
  const don = async (e: Emir, isEmriId: number, adet: number, model: 'rota' | 'karantina' = 'rota'): Promise<void> => {
    await olur(kabul(e, isEmriId, adet));
    if (model === 'karantina') await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(isEmriId)}/karar`, { serbest: adet }));
  };
  const git = async (e: Emir, isEmriId: number, adet: number, model: 'rota' | 'karantina' = 'rota'): Promise<void> => { await gonder(e.id, isEmriId, adet); await don(e, isEmriId, adet, model); };
  // GKK'sız adım elle tamamlanır; karantinada kalite kararı tamamlar. Biten adım bölünen kollara geçmez.
  const bitir = async (e: Emir, isEmriId: number, model: 'rota' | 'karantina' = 'rota'): Promise<void> => {
    if (model === 'rota') await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(isEmriId)}/fason-tamamla`, {}));
  };
  // Kabuldeki parça işin adıyla rafa ya da istasyona gönderilir, teslim alınır.
  const teslimEt = async (e: Emir, hedef: { konumId: number } | { istasyonId: number }, adet: number): Promise<void> => {
    const y = (await o().sahip.tek<{ id: number; statu: number | null }>("SELECT konum_id AS id, statu_id AS statu FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.parti_id = $2 AND k.tur = 'kabul' AND b.miktar > 0", [e.malzeme, e.parti]))!;
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(adet * e.birim), statuId: y.statu, partiId: e.parti, kaliteDurumu: 'serbest', kaynak: { konumId: y.id }, hedef, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(adet * e.birim) }));
  };
  const rafa = (e: Emir, konumId: number, adet: number): Promise<void> => teslimEt(e, { konumId }, adet);
  // Parça adımın istasyonunda sayılır, adım biter.
  const icAdim = async (e: Emir, op: number, adet: number): Promise<number> => {
    const y = (await o().sahip.tek<{ konum: number; istasyon: number }>(`SELECT k.id AS konum, m.istasyon_id AS istasyon FROM uretim_emirleri_is_emri i JOIN makine m ON m.id = i.makine_id JOIN stok_konum k ON k.istasyon_id = m.istasyon_id
      WHERE i.uretim_emri_id = $1 AND i.op_no = $2`, [e.id, op]))!;
    await teslimEt(e, { istasyonId: y.istasyon }, adet);
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    await o().vt.tx((db) => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez' }));
    await o().vt.tx((db) => emirBitir(db, operator, e.id, undefined));
    return y.konum;
  };
  const kabulde = (e: Emir): Promise<unknown> => yerde(e, { tur: 'kabul' }, e.parti);
  // Partiler ikinci firmada: ilk fasondan dönmüş, ikinciye gitmiş.
  const ikincide = async (g: Partial<EmirGirdisi> = {}): Promise<{ e: Awaited<ReturnType<typeof is>>; a: Kol; b: Kol }> => {
    const e = await is(g);
    const [a, b] = await dagit(e, [6, 4]);
    for (const k of [a!, b!]) await git(k, k.op20, k.adet);
    for (const k of [a!, b!]) await gonder(k.id, k.op30, k.adet);
    return { e, a: a!, b: b! };
  };

  if (bolum === 1) {
    for (const model of ['rota', 'karantina'] as const) {
      test(`1, 2 (${model}): iki parti üç fasona da gider, döner`, async () => {
        const e = await is({ model, ucuncuFirma: await firma() });
        const kollar = await dagit(e, [6, 4]);
        for (const op of [20, 30, 40]) for (const k of kollar) await git(k, await adimi(k.id, op), k.adet, model);
        assert.deepEqual(await kabulde(e), { serbest: 10 });
        await denge();
      });
      for (const kolOnce of [true, false]) test(`3 (${model}): kol ve ana iş ikinci fasondan döner, ${kolOnce ? 'kol' : 'ana iş'} önce`, async () => {
        const e = await is({ model });
        const b = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 40, surum: await surum(e.id) });
        assert.equal(b.durum, 200, JSON.stringify(b.govde));
        const kol = await kolu(e, b.govde.altEmirId, 4);
        const sirali = kolOnce ? [kol, { ...e, adet: 6 }] : [{ ...e, adet: 6 }, kol];
        for (const k of sirali) await git(k, k.op20, k.adet, model);
        for (const k of sirali) await gonder(k.id, k.op30, k.adet);
        for (const k of sirali) await don(k, k.op30, k.adet, model);
        assert.deepEqual(await kabulde(e), { serbest: 10 });
        await denge();
      });
      test(`5 (${model}): kolun kolu da ikinci fasondan döner`, async () => {
        const e = await is({ model });
        const [a, b] = await dagit(e, [6, 4]);
        const kollar = [...await dagit(a!, [4, 2]), b!];
        for (const op of ['op20', 'op30'] as const) for (const k of kollar) await git(k, k[op], k.adet, model);
        assert.deepEqual(await kabulde(e), { serbest: 10 });
        await denge();
      });
    }

    test('4: iki parti aynı firmadayken her biri yalnız kendi kalanını döndürür', async () => {
      const { e, a, b } = await ikincide();
      await don(a, a.op30, 2);
      await don(b, b.op30, 4);
      assert.equal((await kabul(b, b.op30, 1)).durum, 400, 'b bitti, a\'nın parçası alınmaz');
      const fazla = await kabul(a, a.op30, 5);
      assert.equal(fazla.durum, 409);
      assert.match(fazla.govde.mesaj ?? '', /firmada 4 adet görünüyor/);
      await don(a, a.op30, 4);
      assert.deepEqual(await yerde(e, { firma: e.firmalar[1] }, e.parti), {});
      await denge();
    });

    test('6: kaynağında muayeneli ikinci fasonda hasarlı parça firmadan bir kez düşer', async () => {
      const e = await is({ fasonEk: { donusKontrolu: 'adet_hasar' } });
      const [a, b] = await dagit(e, [6, 4]);
      for (const k of [a!, b!]) { await git(k, k.op20, k.adet); await gonder(k.id, k.op30, k.adet); }
      await olur(kabul(a!, a!.op30, 5, { hasarAdet: 1 }));
      assert.deepEqual(await yerde(e, { firma: e.firmalar[1] }, e.parti), { serbest: 4 }, 'b\'nin dördü durur');
      await olur(kabul(b!, b!.op30, 4));
      assert.deepEqual([await yerde(e, { firma: e.firmalar[1] }, e.parti), await kabulde(e)], [{}, { serbest: 9 }]);
      await denge();
    });

    test('7: ikinci gidiş 6\'dan 4\'e düzeltilir, 2\'si döner; yeniden gidince 6\'sı da döner', async () => {
      const e = await is();
      const [a] = await dagit(e, [6, 4]);
      await git(a!, a!.op20, 6);
      const h = await gonder(a!.id, a!.op30, 6);
      const hedef = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
      await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(a!.id)}/is-emirleri/${String(a!.op30)}/fason-gidis/${String(h)}/duzelt`, { dogruAdet: 4, gerekce: 'ORN', hedefKonumId: hedef }));
      assert.deepEqual([await yerde(e, { firma: e.firmalar[1] }, e.parti), await kabulde(e)], [{ serbest: 4 }, { serbest: 2 }]);
      await git(a!, a!.op30, 2);
      await don(a!, a!.op30, 4);
      assert.deepEqual(await kabulde(e), { serbest: 6 });
      await denge();
    });
  } else if (bolum === 2) {
    for (const emirsiz of [false, true]) for (const kalite of ['sartli', 'red'] as const) test(`8: parça firmadayken ${kalite} olursa ${emirsiz ? 'işi yazılmasa da ' : ''}parti kendi adedini döndürür`, async () => {
      const { e, a, b } = await ikincide();
      const yolda = await firmaKonumu(e.firmalar[1], 'yolda');
      await cevir({ ...a, parti: e.parti }, yolda, 'serbest', kalite, 2, emirsiz);
      await don(b, b.op30, 4);
      assert.deepEqual(await yerde(e, { firma: e.firmalar[1] }, e.parti), { serbest: 4, [kalite]: 2 }, 'b serbestini aldı');
      await don(a, a.op30, 6);
      assert.deepEqual(await yerde(e, { firma: e.firmalar[1] }, e.parti), {});
      await denge();
    });

    test('10: kolun adıyla rafa kaldırılan parça ikinci fasona gider; aynı raftaki öteki partinin parçası kalır', async () => {
      const e = await is();
      const [a, b] = await dagit(e, [6, 4]);
      const raf = await oda();
      for (const k of [a!, b!]) { await git(k, k.op20, k.adet); await rafa(k, raf, k.adet); }
      await gonder(b!.id, b!.op30, 4);
      assert.deepEqual(await yerde(e, { konum: raf }), { serbest: 6 });
      await git(a!, a!.op30, 6);
      await don(b!, b!.op30, 4);
      assert.deepEqual([await yerde(e, { konum: raf }), await kabulde(e)], [{}, { serbest: 10 }]);
      await denge();
    });

    test('10: raftaki parçasının bir kısmı reddedilen parti yalnız kendi sağlamını gönderir, öteki partininkini almaz', async () => {
      const e = await is();
      const [a, b] = await dagit(e, [6, 4]);
      const raf = await oda();
      for (const k of [a!, b!]) { await git(k, k.op20, k.adet); await rafa(k, raf, k.adet); }
      await cevir({ ...a!, parti: e.parti }, raf, 'serbest', 'red', 2);
      await gonder(a!.id, a!.op30, 6, 2);
      assert.deepEqual(await yerde(e, { konum: raf }), { serbest: 4, red: 2 }, 'b\'nin dördü durur');
      await git(b!, b!.op30, 4);
      assert.deepEqual([await yerde(e, { konum: raf }), await kabulde(e)], [{ red: 2 }, { serbest: 4 }]);
      await denge();
    });
  } else if (bolum === 3) {
    test('12: iki parti aynı anda döner', async () => {
      const { e, a, b } = await ikincide();
      const c = await Promise.all([kabul(a, a.op30, 6), kabul(b, b.op30, 4)]);
      assert.deepEqual(c.map((x) => x.durum), [200, 200], JSON.stringify(c.map((x) => x.govde)));
      assert.deepEqual(await kabulde(e), { serbest: 10 });
      await denge();
    });

    test('13: firmada başka işin aynı kartı durursa ona dokunulmaz', async () => {
      const { e, a, b } = await ikincide();
      const x = await is({ firma: e.firmalar[1] });
      await gonder(x.id, x.op20, 10);
      await don(a, a.op30, 6);
      await don(b, b.op30, 4);
      assert.equal((await kabul(a, a.op30, 1)).durum, 400);
      assert.deepEqual(await yerde(x, { firma: e.firmalar[1] }, x.parti), { serbest: 10 });
      await denge();
    });

    test('9: firmadan firmaya aktarılan partinin sağlamı ikinci firmadan döner, hurdası ilk firmadan bir kez düşer', async () => {
      const e = await is({ gkksiz: true, model: undefined });
      const [a, b] = await dagit(e, [6, 4]);
      for (const k of [a!, b!]) await gonder(k.id, k.op20, k.adet);
      for (const [k, hurdaAdet] of [[a!, 1], [b!, 0]] as const) await olur(istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: k.op20, saglamAdet: k.adet - hurdaAdet, hurdaAdet }));
      assert.deepEqual([await yerde(e, { firma: e.firmalar[0] }, e.parti), await yerde(e, { firma: e.firmalar[1] }, e.parti)], [{}, { serbest: 9 }]);
      for (const [k, hurdaAdet] of [[a!, 1], [b!, 0]] as const) {
        await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/is-emirleri/${String(k.op20)}/fason-tamamla`, {}));
        await muayene(k, k.adet - hurdaAdet, hurdaAdet);
        // Parça aktarımla zaten ikinci firmadadır; gidiş kaydı onu yeniden taşımaz.
        await gonder(k.id, k.op30, k.adet - hurdaAdet, k.adet - hurdaAdet);
      }
      await don(a!, a!.op30, 5);
      await don(b!, b!.op30, 4);
      assert.deepEqual(await yerde(e, { firma: e.firmalar[1] }, e.parti), {});
      await denge();
    });

    test('9: doğrudan sevkle üç firmayı gezen parti son firmadan döner', async () => {
      const son = await firma();
      const e = await is({ fasonEk: { donusKontrolu: 'adet_hasar' }, ucuncuFirma: son });
      const kollar = await dagit(e, [6, 4]);
      for (const k of kollar) await gonder(k.id, k.op20, k.adet);
      for (const op of ['op20', 'op30'] as const) for (const k of kollar) await olur(kabul(k, k[op], k.adet, { dogrudanSevk: true }));
      assert.deepEqual(await yerde(e, { firma: son }, e.parti), { serbest: 10 });
      for (const k of kollar) await don(k, await adimi(k.id, 40), k.adet);
      assert.deepEqual([await yerde(e, { firma: son }, e.parti), await kabulde(e)], [{}, { serbest: 10 }]);
      await denge();
    });

    // 5229: iş ilk fasondan dönüp kabulde dururken bölünürse kol üst işin adıyla duran parçayı alır, kendi adıyla geri getirir.
    for (const model of ['rota', 'karantina'] as const) {
      test(`5229 (${model}): ilk fasondan sonra bölünen işin partileri sonraki iki fasona da gider, döner`, async () => {
        const e = await is({ model, ucuncuFirma: await firma() });
        await git(e, e.op20, 10, model);
        await bitir(e, e.op20, model);
        const [a, b] = await dagit(e, [6, 4]);
        for (const op of [30, 40]) for (const k of [a!, b!]) await git(k, await adimi(k.id, op), k.adet, model);
        assert.deepEqual(await kabulde(e), { serbest: 10 });
        await denge();
      });
      test(`5229 (${model}): bölünmüş partinin yeniden bölünmesi`, async () => {
        const e = await is({ model, ucuncuFirma: await firma() });
        const [a, b] = await dagit(e, [6, 4]);
        for (const k of [a!, b!]) { await git(k, k.op20, k.adet, model); await bitir(k, k.op20, model); }
        const kollar = [...await dagit(a!, [4, 2]), b!];
        for (const op of [30, 40]) for (const k of kollar) await git(k, await adimi(k.id, op), k.adet, model);
        assert.deepEqual(await kabulde(e), { serbest: 10 });
        await denge();
      });
    }
  } else {
    test('5229: kol yalnız geri getirdiği kadarını alır; öteki partinin kabuldeki parçası kalır', async () => {
      const e = await is({ ucuncuFirma: await firma() });
      await git(e, e.op20, 10);
      await bitir(e, e.op20);
      const [a, b] = await dagit(e, [6, 4]);
      await gonder(a!.id, a!.op30, 6);
      await don(a!, a!.op30, 2);
      const op40 = await adimi(a!.id, 40);
      await git(a!, op40, 2);
      assert.deepEqual(await kabulde(e), { serbest: 6 }, 'b\'nin 4\'ü ve a\'nın son fasondan dönen 2\'si');
      await don(a!, a!.op30, 4);
      await git(a!, op40, 4);
      for (const op of [30, 40]) await git(b!, await adimi(b!.id, op), 4);
      assert.deepEqual(await kabulde(e), { serbest: 10 });
      await denge();
    });

    for (const model of ['rota', 'karantina'] as const) for (const once of [true, false]) {
      test(`iki fasonun arasında iç adım (${model}, ${once ? 'ilk fasondan önce' : 'ilk fasondan sonra'} bölünen): kol istasyondan ikinci fasona gider, döner`, async () => {
        const e = await is({ model, araAdim: true });
        const ilk = async (k: Emir, adet: number): Promise<void> => { await git(k, k.op20, adet, model); await bitir(k, k.op20, model); };
        if (!once) await ilk(e, 10);
        const [a, b] = await dagit(e, [6, 4]);
        if (once) for (const k of [a!, b!]) await ilk(k, k.adet);
        const ist = await icAdim(a!, 30, 6);
        await icAdim(b!, 30, 4);
        const op40 = (k: Kol): Promise<number> => adimi(k.id, 40);
        await gonder(b!.id, await op40(b!), 4);
        assert.deepEqual(await yerde(e, { konum: ist }), { serbest: 6 }, 'a\'nın parçası istasyonda kalır');
        await gonder(a!.id, await op40(a!), 6);
        for (const k of [a!, b!]) await don(k, await op40(k), k.adet, model);
        assert.deepEqual(await kabulde(e), { serbest: 10 });
        await denge();
      });
    }

    test('aynı firmaya üç kez giden partilerden, kalitesi firmada değişen de yalnız kendi kadarını döndürür', async () => {
      const f = await firma();
      const e = await is({ firma: f, ikinciFirma: f, ucuncuFirma: f });
      const [a, b] = await dagit(e, [6, 4]);
      for (const op of [20, 30, 40]) {
        for (const k of [a!, b!]) await gonder(k.id, await adimi(k.id, op), k.adet);
        if (op === 20) await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'sartli', 10, true);
        await don(a!, await adimi(a!.id, op), 6);
        assert.equal((await kabul(a!, await adimi(a!.id, op), 1)).durum, 400);
        await don(b!, await adimi(b!.id, op), 4);
      }
      assert.deepEqual([await yerde(e, { firma: f }, e.parti), await kabulde(e)], [{}, { sartli: 10 }]);
      await denge();
    });

    for (const rota of ['girdisiz', 'girdili'] as const) test(`5229: raftan alıp rafa getiren kol (${rota === 'girdili' ? 'satın alma lotu' : 'işin kendi lotu'}) sonraki fasona da gider`, async () => {
      adimStatusuCozucusuKaydet(async (_db, g) => (rota === 'girdili' ? statu.get(g.opNo === 10 ? 10 : 20) : statu.get(g.opNo)) ?? null);
      const e = await is({ rota, ucuncuFirma: await firma() });
      const raf = await oda();
      await git(e, e.op20, 10);
      await bitir(e, e.op20);
      await rafa(e, raf, 10);
      const kollar = await dagit(e, [6, 4]);
      for (const op of [30, 40]) for (const k of kollar) {
        await git(k, await adimi(k.id, op), k.adet);
        await rafa(k, raf, k.adet);
      }
      assert.deepEqual([await yerde(e, { konum: raf }), await kabulde(e)], [{ serbest: 10 * e.birim }, {}]);
      await denge();
    });
  }
});
