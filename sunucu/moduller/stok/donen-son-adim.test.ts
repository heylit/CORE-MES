import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirSayim } from '../uretim-emirleri/disari.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz, URETIM_SAYIMI } from './sorgular.ts';
import { sartliFasonOrtami, type Cevap, type Emir } from './sartli-fason-ortak.test.ts';

// 5231: girdisiz rotada fasondan dönen parça stoktadır; son adımın sayımı onu yeni ürün olarak ikinci kez yazmaz. Veriler uydurmadır (ORN-).
for (const bolum of ['ilk', 'son'] as const) describe(`stok: fasondan dönen parça son adımda bir kez sayılır (gerçek PostgreSQL), ${bolum} yarı`, { timeout: 240_000 }, () => {
  const { o, ekle, istek, kisi, uretilen, firma, olur, hizmetSiparisi, yerde, denge, oda } = sartliFasonOrtami(`stok_donen_son_adim_${bolum}`);
  type Kol = Emir & { adet: number };
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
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
  // Bir fasonlu iş: OP 10 istasyon, OP 20 fason, OP 30 (son) istasyon.
  type Model = 'rota' | 'karantina';
  const tekFason = async (model: Model, ara = false): Promise<Emir> => uretilen({ rota: 'girdisiz', model, firma: await firma(), ...(ara ? { araAdim: true as const } : {}) }, 10, 0);
  const parti = async (e: Emir, id: number, adet: number): Promise<Kol> => ({ ...e, id, op20: (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [id]))?.id ?? 0, adet });
  const bolunmus = async (e: Emir, adetler: number[]): Promise<Kol[]> => {
    const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surum(e.id), partiler: adetler.map((adet) => ({ adet })) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return Promise.all(c.govde.altEmirIdleri.map((id, i) => parti(e, id, adetler[i]!)));
  };
  const donmus = async (k: Emir, adet: number, model: Model): Promise<void> => { await git(k, k.op20, adet, model); await bitir(k, k.op20, model); };
  const sonIstasyon = async (k: Emir, op = 30): Promise<{ konum: number; istasyon: number }> => (await o().sahip.tek<{ konum: number; istasyon: number }>(
    `SELECT k.id AS konum, m.istasyon_id AS istasyon FROM uretim_emirleri_is_emri i JOIN makine m ON m.id = i.makine_id JOIN stok_konum k ON k.istasyon_id = m.istasyon_id WHERE i.uretim_emri_id = $1 AND i.op_no = $2`, [k.id, op]))!;
  const istasyona = async (k: Emir, adet: number, op = 30): Promise<void> => teslimEt(k, { istasyonId: (await sonIstasyon(k, op)).istasyon }, adet);
  // Partiler aynı anda çalışsın diye son adım aynı istasyonun kendi tezgahına alınır.
  const ayriTezgah = async (k: Emir): Promise<void> => {
    const { istasyon } = await sonIstasyon(k);
    const makine = await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`SDA${String(k.id)}`, istasyon]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 30', [k.id, makine]);
  };
  const baslat = async (k: Emir): Promise<void> => { const op = await kisi('operator'); await o().vt.tx((db) => emirBaslat(db, op, k.id)); };
  const say = async (k: Emir, adet: number, tur: 'saglam' | 'hurda' = 'saglam'): Promise<void> => { const op = await kisi('operator'); const govde = sayimGovdesi.parse({ tur, adet, ...(tur === 'hurda' ? { hurdaNedeniId: await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'") } : {}) }); await o().vt.tx((db) => emirSayim(db, op, k.id, govde, { ilkParca: 'gerekmez' })); };
  const kapat = async (k: Emir): Promise<void> => { const op = await kisi('operator'); await o().vt.tx((db) => emirBitir(db, op, k.id, undefined)); };
  const sayKapat = async (k: Emir, adet: number): Promise<void> => { await baslat(k); await say(k, adet); await kapat(k); };
  // Ailenin ürününün stoktaki toplamı, konum başına.
  const stokta = async (e: Emir): Promise<Record<string, number>> => Object.fromEntries((await o().vt.sorgu<{ tur: string; m: string }>(
    `SELECT k.tur, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id JOIN uretim_emri e ON e.id = p.uretim_emri_id
      WHERE b.malzeme_id = $1 AND (e.id = $2 OR e.ust_emir_id = $2 OR e.ust_emir_id IN (SELECT id FROM uretim_emri WHERE ust_emir_id = $2)) GROUP BY 1 HAVING sum(b.miktar) <> 0`, [e.malzeme, e.id])).map((x) => [x.tur, Number(x.m)]));

  const toplam = async (e: Emir): Promise<number> => Object.values(await stokta(e)).reduce((t, x) => t + x, 0);
  const kabulKonumu = (): Promise<number> => ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  // Teslimi yola çıkarır; dönen işlev teslim alır.
  const yolla = async (e: Emir, konumId: number, hedef: { konumId: number } | { istasyonId: number }, adet: number): Promise<() => Promise<void>> => {
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(adet), statuId: null, partiId: e.parti, kaliteDurumu: 'serbest', kaynak: { konumId }, hedef, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    return () => olur(istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(adet) }));
  };

  if (bolum === 'ilk') {
    for (const model of ['rota', 'karantina'] as const) {
      for (const teslimli of [false, true]) {
        const yer = teslimli ? 'teslim alınıp' : 'kabulde dururken';
        test(`1 (${model}): bölünmemiş işin dönen parçası ${yer} sayılır`, async () => {
          const e = await tekFason(model);
          await donmus(e, 10, model);
          if (teslimli) await istasyona(e, 10);
          await sayKapat(e, 10);
          assert.deepEqual(await stokta(e), { istasyon: 10 });
          await denge();
        });
        for (const once of [true, false]) test(`1, 4, 5 (${model}): fasondan ${once ? 'önce' : 'sonra'} bölünen partiler ${yer} sayılır`, async () => {
          const e = await tekFason(model);
          if (!once) await donmus(e, 10, model);
          const kollar = await bolunmus(e, [6, 4]);
          if (once) for (const k of kollar) await donmus(k, k.adet, model);
          if (teslimli) for (const k of kollar) await istasyona(k, k.adet);
          await sayKapat(kollar[1]!, 4);
          assert.deepEqual(await stokta(e), teslimli ? { istasyon: 10 } : { istasyon: 4, kabul: 6 }, 'öteki partinin parçası yerinde');
          await sayKapat(kollar[0]!, 6);
          assert.deepEqual(await stokta(e), { istasyon: 10 });
          await denge();
        });
      }
      test(`2 (${model}): 4'ü teslim alınmış, 6'sı kabulde duran iş iki parçada sayılır`, async () => {
        const e = await tekFason(model);
        await donmus(e, 10, model);
        await istasyona(e, 4);
        await baslat(e);
        await say(e, 6);
        assert.deepEqual(await stokta(e), { istasyon: 6, kabul: 4 });
        await say(e, 4);
        assert.deepEqual(await stokta(e), { istasyon: 10 });
        await denge();
      });
      for (const bolun of [false, true]) test(`3 (${model}): rafa kaldırılmış dönüş, ${bolun ? 'bölünmüş' : 'bölünmemiş'} iş`, async () => {
        const e = await tekFason(model);
        const raf = await oda();
        const isler: Kol[] = bolun ? await bolunmus(e, [6, 4]) : [{ ...e, adet: 10 }];
        for (const k of isler) { await donmus(k, k.adet, model); await rafa(k, raf, k.adet); }
        for (const k of isler) await sayKapat(k, k.adet);
        assert.deepEqual(await stokta(e), { istasyon: 10 });
        await denge();
      });
      for (const teslimli of [false, true]) for (const bolun of [false, true]) test(`6 (${model}): ${bolun ? 'bölünmüş' : 'bölünmemiş'} işte ${teslimli ? 'teslim alınıp' : 'kabulden'} sayılan geri alınır, yeniden sayılır`, async () => {
        const e = await tekFason(model);
        const [k, b] = bolun ? await bolunmus(e, [6, 4]) : [{ ...e, adet: 10 } as Kol];
        for (const x of b === undefined ? [k!] : [k!, b]) { await donmus(x, x.adet, model); if (teslimli) await istasyona(x, x.adet); }
        const n = k!.adet;
        await baslat(k!);
        for (const fark of [n, -2, 2, -n, 1, n - 1]) {
          await say(k!, fark);
          assert.equal(await toplam(e), 10, `fark ${String(fark)}`);
          await denge();
        }
        await kapat(k!);
        assert.deepEqual(await stokta(e), b === undefined || teslimli ? { istasyon: 10 } : { istasyon: 6, kabul: 4 });
      });
      test(`8 (${model}): dönenden fazla sayılan yalnız fazlası kadar yeni ürün yazar`, async () => {
        const e = await tekFason(model);
        await donmus(e, 10, model);
        await istasyona(e, 10);
        await baslat(e);
        await say(e, 10);
        await say(e, 1);
        assert.deepEqual(await stokta(e), { istasyon: 11 });
        await denge();
      });
    }
  } else {
    test('5: kolun kolu ve ana iş ile kol', async () => {
      const e = await tekFason('rota');
      const [a, b] = await bolunmus(e, [6, 4]);
      const kollar = [...await bolunmus(a!, [4, 2]), b!];
      for (const k of kollar) { await donmus(k, k.adet, 'rota'); if (k.adet === 2) await istasyona(k, 2); }
      for (const k of kollar) await sayKapat(k, k.adet);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });

    for (const model of ['rota', 'karantina'] as const) for (const teslimli of [false, true]) test(`12 (${model}): üste katılan kolun dönen parçası üst işin son adımında bir kez sayılır (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
      const e = await tekFason(model);
      const b = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum: await surum(e.id) });
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      for (const k of [await parti(e, b.govde.altEmirId, 4), { ...e, adet: 6 }]) await donmus(k, k.adet, model);
      if (teslimli) await istasyona(e, 10);
      await baslat(e);
      for (const fark of [7, 3, -10, 10]) { await say(e, fark); assert.equal(await toplam(e), 10, `fark ${String(fark)}`); }
      await kapat(e);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });

    test('7: biten parça rafa gidip istasyona geri gelirse sonraki sayım onu sayılmamış sanmaz', async () => {
      const e = await tekFason('rota');
      await donmus(e, 10, 'rota');
      await istasyona(e, 4);
      await baslat(e);
      await say(e, 4);
      const raf = await oda();
      const s = await sonIstasyon(e);
      await (await yolla(e, s.konum, { konumId: raf }, 4))();
      await (await yolla(e, raf, { istasyonId: s.istasyon }, 4))();
      await say(e, 6);
      assert.deepEqual(await stokta(e), { istasyon: 10 }, 'kabuldeki 6 alınır');
      await denge();
    });

    test('9: karar bekleyen dönüş son adımı durdurur; reddedilen parça sayılmaz, şartlı şartlı kalır', async () => {
      const e = await tekFason('karantina');
      await gonder(e.id, e.op20, 10);
      await olur(kabul(e, e.op20, 10));
      await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest: 6 }));
      await istasyona(e, 6);
      await assert.rejects(async () => { await baslat(e); await say(e, 6); });
      await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest: 1, sartli: 2, red: 1 }));
      await baslat(e);
      await say(e, 9);
      assert.deepEqual(await yerde(e, { konum: (await sonIstasyon(e)).konum }), { serbest: 7, sartli: 2 });
      assert.equal(await toplam(e), 10, 'reddedilen bir parça yerinde');
      await denge();
    });

    for (const once of [true, false]) for (const fazla of [0, 1, 3]) test(`10: fasondan ${once ? 'önce' : 'sonra'} bölünen iki parti aynı anda ${String(10 + fazla)} sayar`, async () => {
      const e = await tekFason('rota');
      if (!once) await donmus(e, 10, 'rota');
      const kollar = await bolunmus(e, [6, 4]);
      for (const k of kollar) { if (once) await donmus(k, k.adet, 'rota'); await ayriTezgah(k); await baslat(k); }
      await Promise.all(kollar.map((k, i) => say(k, k.adet + [fazla - (fazla >> 1), fazla >> 1][i]!)));
      assert.deepEqual(await stokta(e), { istasyon: 10 + fazla });
      await denge();
    });

    test('8: üst işin elindekinden sayan kolların saydığı, kolun kolundan yukarı, üst işin payından düşer', async () => {
      const e = await tekFason('rota');
      await donmus(e, 10, 'rota');
      const [a, b] = await bolunmus(e, [6, 4]);
      const [c, d] = await bolunmus(a!, [4, 2]);
      for (const [k, adet] of [[c!, 4], [d!, 2], [b!, 5]] as const) { await ayriTezgah(k); await baslat(k); await say(k, adet); }
      assert.deepEqual(await stokta(e), { istasyon: 11 });
      for (const [k, adet] of [[c!, 4], [d!, 2], [b!, 5]] as const) await say(k, -adet);
      assert.equal(await toplam(e), 10);
      await denge();
    });

    test('8: fasondan sonra bölünen işte biri 4, öteki 7 sayar: biri yenidir', async () => {
      const e = await tekFason('rota');
      await donmus(e, 10, 'rota');
      const [a, b] = await bolunmus(e, [6, 4]);
      await sayKapat(b!, 4);
      await baslat(a!);
      await say(a!, 7);
      assert.deepEqual(await stokta(e), { istasyon: 11 });
      await say(a!, -7);
      await say(a!, 6);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });

    test('kol önce kendi adıyla raftakini, sonra üst işin kabuldekini alır', async () => {
      const e = await tekFason('rota');
      await donmus(e, 10, 'rota');
      const [a, b] = await bolunmus(e, [6, 4]);
      const raf = await oda();
      await rafa(b!, raf, 2);
      await sayKapat(b!, 4);
      assert.deepEqual(await stokta(e), { istasyon: 4, kabul: 6 });
      await sayKapat(a!, 6);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });

    for (const teslimli of [false, true]) for (const hurdaOnce of [true, false]) test(`hurda ${hurdaOnce ? 'önce' : 'sonra'}, parça ${teslimli ? 'istasyonda' : 'kabulde'}: hurda sayılan parça sağlam sayımda kullanılmaz`, async () => {
      const e = await tekFason('rota');
      await donmus(e, 10, 'rota');
      if (teslimli) await istasyona(e, 10);
      await baslat(e);
      if (hurdaOnce) await say(e, 1, 'hurda');
      await say(e, 8);
      if (!hurdaOnce) await say(e, 1, 'hurda');
      await say(e, 1);
      assert.equal(await toplam(e), 10);
      await say(e, 1);
      assert.equal(await toplam(e), 11, 'onuncu sağlam yeni üründür');
      await say(e, -2);
      assert.equal(await toplam(e), 10);
      await denge();
    });

    for (const bolun of [false, true]) test(`teslim yoldayken sayılan ${bolun ? 'bölünmüş' : 'bölünmemiş'} iş teslim alınınca iki kez yazılmaz; sayım yoldayken geri de alınır`, async () => {
      const e = await tekFason('rota');
      const isler = bolun ? await bolunmus(e, [6, 4]) : [{ ...e, adet: 10 }];
      for (const k of isler) await donmus(k, k.adet, 'rota');
      const yolda = [];
      for (const k of isler) yolda.push(await yolla(k, await kabulKonumu(), { istasyonId: (await sonIstasyon(k)).istasyon }, k.adet));
      for (const k of isler) {
        await ayriTezgah(k);
        await baslat(k);
        for (const fark of [k.adet, -k.adet, k.adet]) { await say(k, fark); assert.equal(await toplam(e), 10); }
      }
      for (const al of yolda) await al();
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      for (const k of isler) { await say(k, -1); await say(k, 1); }
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });

    test('parça işin başka istasyonuna teslim alınmışsa oradan alınır, geri almada oraya döner', async () => {
      const e = await tekFason('rota');
      await donmus(e, 10, 'rota');
      await teslimEt(e, { istasyonId: e.ist.id }, 10);
      await baslat(e);
      await say(e, 10);
      const son = (await sonIstasyon(e)).konum;
      assert.deepEqual([await yerde(e, { konum: son }), await yerde(e, { konum: e.ist.konum })], [{ serbest: 10 }, {}]);
      await say(e, -3);
      assert.deepEqual([await yerde(e, { konum: son }), await yerde(e, { konum: e.ist.konum })], [{ serbest: 7 }, { serbest: 3 }]);
      await denge();
    });

    for (const teslimli of [false, true]) test(`güncellemeden önce iki kez yazılmış sayım geri alınır, yeniden sayılır (parça ${teslimli ? 'istasyonda' : 'rafta'})`, async () => {
      const e = await tekFason('rota');
      await donmus(e, 10, 'rota');
      if (teslimli) await istasyona(e, 10); else await rafa(e, await oda(), 10);
      await baslat(e);
      const eski = async (adet: number): Promise<void> => {
        const op = (await kisi('operator')).id;
        await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet) SELECT i.uretim_emri_id, i.id, $2, m.istasyon_id, 'saglam', $3 FROM uretim_emirleri_is_emri i JOIN makine m ON m.id = i.makine_id WHERE i.uretim_emri_id = $1 AND i.op_no = 30", [e.id, op, adet]);
        const konum = (await sonIstasyon(e)).konum;
        await o().vt.tx(async (db) => {
          await hareketYaz(db, hareket({ tur: 'giris', malzemeId: e.malzeme, miktar: String(adet), kisiId: op, partiId: e.parti, partiSecimi: 'giris', hedefKonumId: konum, hedefStatuId: null,
            hedefKaliteDurumu: 'serbest', girisKaynagi: 'uretim', uretimEmriId: e.id, aciklama: `${URETIM_SAYIMI}ORN · OP 30` }));
          await bakiyeDegistir(db, { malzemeId: e.malzeme, konumId: konum, partiId: e.parti, statuId: null, kaliteDurumu: 'serbest', fark: BigInt(adet) * 1000n });
        });
      };
      await eski(6);
      assert.equal(await toplam(e), 16);
      await say(e, 4);
      assert.equal(await toplam(e), 16, 'yeni sayılan dört ikinci kez yazılmaz');
      await say(e, -10);
      assert.equal(await toplam(e), 10);
      await say(e, 10);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });

    test('6: iki yerden alınmış sayımın bir kısmı geri alınınca en son alınan yerine döner', async () => {
      const e = await tekFason('rota');
      const raf = await oda();
      await donmus(e, 10, 'rota');
      await rafa(e, raf, 4);
      await baslat(e);
      await say(e, 10);
      await say(e, -4);
      assert.deepEqual(await stokta(e), { istasyon: 6, oda: 4 });
      await say(e, -2);
      assert.deepEqual(await stokta(e), { istasyon: 4, oda: 4, kabul: 2 });
      await say(e, 6);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });

    for (const teslimli of [false, true]) test(`6: istasyondan çıkmış parçanın sayımı geri alınmaz (${teslimli ? 'istasyonda' : 'kabulden'} sayılan)`, async () => {
      const e = await tekFason('rota');
      await donmus(e, 10, 'rota');
      if (teslimli) await istasyona(e, 10);
      await baslat(e);
      await say(e, 10);
      await (await yolla(e, (await sonIstasyon(e)).konum, { konumId: await oda() }, 8))();
      await assert.rejects(say(e, -3), /8 adet teslim edildi/);
      await say(e, -2);
      assert.equal(await toplam(e), 10);
      await denge();
    });

    test('6: bölünen işte geri alınan parça kolun adıyla kalır, kardeş onu almaz', async () => {
      const e = await tekFason('rota');
      const [a, b] = await bolunmus(e, [6, 4]);
      for (const k of [a!, b!]) { await donmus(k, k.adet, 'rota'); await ayriTezgah(k); await baslat(k); }
      await say(a!, 6);
      await say(a!, -6);
      await say(b!, 4);
      assert.deepEqual(await stokta(e), { istasyon: 4, kabul: 6 });
      await say(a!, 6);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });

    test('7: rafa kalkmış bitmiş parça sonraki sayımda kullanılmaz; geri gelmiş bitmişle sayılmamış yan yana dururken de', async () => {
      const e = await tekFason('rota');
      const raf = await oda();
      await donmus(e, 10, 'rota');
      const s = await sonIstasyon(e);
      await baslat(e);
      await say(e, 6);
      await (await yolla(e, s.konum, { konumId: raf }, 6))();
      await say(e, 2);
      assert.deepEqual(await stokta(e), { istasyon: 2, oda: 6, kabul: 2 });
      await (await yolla(e, raf, { istasyonId: s.istasyon }, 6))();
      await istasyona(e, 2);
      await say(e, 2);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });

    for (const ayniRaf of [false, true]) test(`7: bitmiş 6 rafta, sayılmamış 4 ${ayniRaf ? 'aynı' : 'başka'} raftayken sayılan 4 bitmişten alınmaz`, async () => {
      const e = await tekFason('rota');
      const raf = await oda();
      const raf2 = ayniRaf ? raf : await oda();
      await donmus(e, 10, 'rota');
      await istasyona(e, 6);
      await baslat(e);
      await say(e, 6);
      const son = (await sonIstasyon(e)).konum;
      await (await yolla(e, son, { konumId: raf }, 6))();
      await rafa(e, raf2, 4);
      await say(e, 4);
      assert.deepEqual([await yerde(e, { konum: raf }), await yerde(e, { konum: son })], [{ serbest: 6 }, { serbest: 4 }]);
      await say(e, -4);
      assert.deepEqual(await yerde(e, { konum: raf2 }), { serbest: ayniRaf ? 10 : 4 });
      await denge();
    });

    test('8: bölünen işte kolun döndürdüğünden fazla saydığı yenidir, kardeşinki kabulde kalır', async () => {
      const e = await tekFason('rota');
      const [a, b] = await bolunmus(e, [6, 4]);
      for (const k of [a!, b!]) await donmus(k, k.adet, 'rota');
      await baslat(b!);
      await say(b!, 5);
      await kapat(b!);
      assert.deepEqual(await stokta(e), { istasyon: 5, kabul: 6 });
      await sayKapat(a!, 6);
      assert.deepEqual(await stokta(e), { istasyon: 11 });
      await denge();
    });

    for (const model of ['rota', 'karantina'] as const) test(`11 (${model}): fasondan sonra iki iç adım, yalnız sonuncusu stoğa bakar`, async () => {
      const e = await tekFason(model, true);
      await donmus(e, 10, model);
      await istasyona(e, 10);
      await sayKapat(e, 10);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await sayKapat(e, 10);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });
  }
});
