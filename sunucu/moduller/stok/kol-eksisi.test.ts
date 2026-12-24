import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { kollarinDallari } from '../uretim-emirleri/disari.ts';
import { teslimAl } from './servis/uretim.ts';
import { kararEksisiOrtami, type Emir, type Teslim } from './karar-eksisi-ortak.test.ts';

// 4917: hammaddesi teslim alınmadan sayılan işte parçanın bir kısmı kolda (fason, vardiya, hatalı ayrılan) ilerler; üst emrin hammadde eksisi
// kolun parçasıyla da kapanır. Rota: OP 10 torna, OP 20 freze, OP 30. Hammadde lotu depodadır. Veriler uydurmadır (ORN-).
// Paketler ayrı veritabanında koşar; süre sınırı paket başınadır.
for (const paket of ['kapanis', 'sinir'] as const) describe(`stok: üst emrin eksisi kolun parçasıyla kapanır, ${paket} (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const { yer, alindi, ayir, basla, bitir, denge, dondu, emirAc, fasonFirma, fasondanDondu, girisKarari, gonder, hareketleri, istek, kisi, kisiler, kismiFason, kolAyir, o, olur, op10, say, statu, surumu, tx, urunuGonder, yeniFreze } = kararEksisiOrtami(`stokkoleksisi_${paket}`);

  // Hammadde istasyona yolda, `adet` parça sayılmış: istasyonda hammadde lotsuz eksi, OP 10 parçası lotsuz.
  const hammaddesizSay = async (adet: number, teslimler: readonly number[] = [adet], adimlar: 3 | 4 = 3): Promise<{ e: Emir; t: Teslim[] }> => {
    await yeniFreze();
    const e = await emirAc(adet, { hamYeri: yer.depo, ...(adimlar === 4 ? { adimlar } : {}) });
    const t: Teslim[] = [];
    for (const m of teslimler) t.push(await gonder(e, m, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id } }));
    await basla(e.id);
    await say(e.id, adet);
    await bitir(e.id);
    return { e, t };
  };
  // Hammaddenin istasyondaki [lotlu, lotsuz] miktarı ve ilerlemiş parça: [yer türü, OP, kalite, lot, miktar].
  const resim = async (e: Emir) => {
    const l = await o().vt.sorgu<{ k: number; t: string; s: number | null; q: string; l: boolean; m: string }>(
      `SELECT b.konum_id AS k, k.tur AS t, b.statu_id AS s, b.kalite_durumu AS q, b.parti_id IS NOT NULL AS l, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
        WHERE b.malzeme_id = $1 GROUP BY 1, 2, 3, 4, 5 ORDER BY 2, 3, 4, 5`, [yer.hm]);
    const ham = (lotlu: boolean) => l.filter((x) => x.k === e.ist.konum && x.s === null && x.l === lotlu).reduce((n, x) => n + Number(x.m), 0);
    const op = (s: number) => [...statu].find(([, id]) => id === s)?.[0];
    return { ham: [ham(true), ham(false)], parca: l.filter((x) => x.s !== null).map((x) => [x.t, op(x.s!), x.q, x.l ? 'lotlu' : 'lotsuz', Number(x.m)]) };
  };
  const cikislar = async () => (await o().vt.sorgu<{ e: number; n: string; l: boolean; ie: boolean; m: string }>(
    `SELECT h.uretim_emri_id AS e, h.cikis_nedeni AS n, h.parti_id IS NOT NULL AS l, h.is_emri_id IS NOT NULL AS ie, sum(h.miktar)::text AS m FROM stok_hareketi h
      WHERE h.malzeme_id = $1 AND h.tur = 'cikis' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3`, [yer.hm]))
    .map((x) => [x.e, x.n, x.l ? 'lotlu' : 'lotsuz', x.ie, Number(x.m)]);

  const OP10 = (m: number, lot = 'lotlu') => ['istasyon', 10, 'serbest', lot, m];
  const OP20 = (m: number, lot = 'lotlu') => ['istasyon', 20, 'serbest', lot, m];
  const BEKLEYEN = (m: number, lot = 'lotlu') => ['karantina', 20, 'karar_bekliyor', lot, m];
  // Vardiya kolu parçasını üstünden teslim alıp OP 20'de sayar; katılmaz.
  const vardiyaKolu = async (e: Emir, adet: number, sayilan = adet, birlesme = 30): Promise<number> => {
    const kol = await kolAyir(e.id, adet, birlesme);
    await alindi(await gonder({ ...e, id: kol }, adet, { partiId: null }), adet);
    await basla(kol);
    if (sayilan > 0) await say(kol, sayilan);
    return kol;
  };

  if (paket === 'kapanis') {
  test('K1, K3: parça dönmüş, karar beklerken hammadde gelir; eksi kapanır, bekleyen parça lotuna kavuşur ve giriş kontrolünde kalır', async () => {
    for (const karar of ['serbest', 'sartli', 'red'] as const) {
      const { e, t } = await hammaddesizSay(4);
      const kol = await kismiFason(e.id, 1, await fasonFirma());
      await dondu(kol, 1);
      assert.deepEqual((await resim(e)).ham, [0, -4]);
      const bekleyen = async () => (await olur(istek<{ fason: { uretimEmriId?: number; fasonIsEmriId: number }[] }>('yonetici', 'GET', '/kalite-merkezi/giris/bekleyenler'))).fason;
      const once = await bekleyen();
      await alindi(t[0]!, 4);
      assert.deepEqual(await resim(e), { ham: [0, 0], parca: [['istasyon', 10, 'serbest', 'lotlu', 3], ['karantina', 20, 'karar_bekliyor', 'lotlu', 1]] });
      assert.deepEqual(await bekleyen(), once);
      await girisKarari(kol, { [karar]: 1 });
      const s = await resim(e);
      assert.deepEqual([s.ham, s.parca.every((x) => x[3] === 'lotlu')], [[0, 0], true], karar);
      await denge();
    }
  });
  test('K2: parça firmadayken hammadde gelir; kalan pay dönüşte kapanır', async () => {
    const { e, t } = await hammaddesizSay(4);
    const kol = await kismiFason(e.id, 1, await fasonFirma());
    await alindi(t[0]!, 4);
    assert.deepEqual((await resim(e)).ham, [1, -1]);
    await dondu(kol, 1);
    assert.deepEqual(await resim(e), { ham: [0, 0], parca: [['istasyon', 10, 'serbest', 'lotlu', 3], ['karantina', 20, 'karar_bekliyor', 'lotlu', 1]] });
    await denge();
  });
  test('K9: vardiya kolu saymış, katılmamış; hammadde gelince kolun ürünü kolun adıyla lotlanır', async () => {
    const { e, t } = await hammaddesizSay(4);
    const kol = await kolAyir(e.id, 2);
    await alindi(await gonder({ ...e, id: kol }, 2, { partiId: null }), 2);
    await basla(kol);
    await say(kol, 2);
    const once = (await hareketleri([kol])).length;
    await alindi(t[0]!, 4);
    assert.deepEqual(await resim(e), { ham: [0, 0], parca: [['istasyon', 10, 'serbest', 'lotlu', 2], ['istasyon', 20, 'serbest', 'lotlu', 2]] });
    assert.equal((await hareketleri([kol])).length - once, 2);
    await denge();
  });
  test('K4: karar verilmiş, kol katılmışken hammadde gelince de kapanır', async () => {
    const { e, t } = await hammaddesizSay(4);
    const kol = await kismiFason(e.id, 1, await fasonFirma());
    await dondu(kol, 1);
    await girisKarari(kol, { serbest: 1 });
    await alindi(t[0]!, 4);
    const s = await resim(e);
    assert.deepEqual([s.ham, s.parca.map((x) => x.slice(1))], [[0, 0], [[10, 'serbest', 'lotlu', 3], [20, 'serbest', 'lotlu', 1]]]);
  });
  test('K5, A5: hammadde parça parça gelir; önce üstün kendi parçası, sonra kolunki lotlanır, kalan yeni lotu bekler', async () => {
    const { e, t } = await hammaddesizSay(4, [3, 1]);
    const kol = await kismiFason(e.id, 2, await fasonFirma());
    await dondu(kol, 2);
    await alindi(t[0]!, 3);
    assert.deepEqual(await resim(e), { ham: [0, -1], parca: [OP10(2), BEKLEYEN(1, 'lotsuz'), BEKLEYEN(1)] });
    await alindi(t[1]!, 1);
    assert.deepEqual(await resim(e), { ham: [0, 0], parca: [OP10(2), BEKLEYEN(2)] });
    await denge();
  });
  test('K6: iki fason kolundan döneni hemen, firmadaki dönünce kapanır', async () => {
    const { e, t } = await hammaddesizSay(4);
    const firma = await fasonFirma();
    const [a, b] = [await kismiFason(e.id, 1, firma), await kismiFason(e.id, 1, firma)];
    await dondu(a, 1);
    await alindi(t[0]!, 4);
    assert.deepEqual((await resim(e)).ham, [1, -1]);
    await dondu(b, 1);
    assert.deepEqual(await resim(e), { ham: [0, 0], parca: [OP10(2), BEKLEYEN(2)] });
  });
  test('K7: kolun kolunun parçası da üstün eksisini kapatır', async () => {
    const { e, t } = await hammaddesizSay(4, [4], 4);
    const kol = await kolAyir(e.id, 3, 40);
    const alt = await kismiFason(kol, 1, await fasonFirma());
    await dondu(alt, 1);
    await alindi(t[0]!, 4);
    assert.deepEqual(await resim(e), { ham: [0, 0], parca: [OP10(3), BEKLEYEN(1)] });
    await denge();
  });
  test('K8, H4: kolun kendi eksisini bekleyen parçası kolundur; lotlar gelince iki eksi de kapanır', async () => {
    const { e, t } = await hammaddesizSay(4);
    // Kol 2 parçayı almadan sayar: OP 10 hâlinde kolun kendi eksisi doğar, üstün 4 parçası istasyonundadır.
    const kol = await kolAyir(e.id, 2);
    const g = await gonder({ ...e, id: kol }, 2, { partiId: null });
    await basla(kol);
    await say(kol, 2);
    await alindi(t[0]!, 4);
    const s = await resim(e);
    assert.deepEqual([s.ham, s.parca.filter((x) => x[1] === 20)], [[2, -2], [OP20(2, 'lotsuz')]]);
    await alindi(g, 2);
    assert.deepEqual(await resim(e), { ham: [0, 0], parca: [OP10(2), OP20(2)] });
    await denge();
  });
  test('A2: kolun kendi hammadde eksisi üstün adıyla gelen hammaddeyle kapanmaz', async () => {
    await yeniFreze();
    const e = await emirAc(4, { hamYeri: yer.depo });
    const kol = await kolAyir(e.id, 2, 20, 1, e.ist);
    const t = await gonder(e, 2, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id } });
    for (const id of [kol, e.id]) { await basla(id); await say(id, 2); }
    assert.deepEqual((await resim(e)).ham, [0, -4]);
    const once = await hareketleri([kol]);
    await alindi(t, 2);
    assert.deepEqual([(await resim(e)).ham, await hareketleri([kol])], [[0, -2], once]);
  });
  test('A1: hammaddeyi kendisi harcamış kolun parçası üstün eksisine kullanılmaz', async () => {
    await yeniFreze();
    const e = await emirAc(4, { hamYeri: yer.depo });
    const kol = await kolAyir(e.id, 2, 20, 1, e.ist);
    const t = await gonder(e, 2, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id } });
    for (const id of [kol, e.id]) { await basla(id); await say(id, 2); }
    // Üstün parçası yoldadır: karşılık olarak yalnız kolunki görünür.
    await gonder(e, 2, { partiId: null });
    const once = await hareketleri([kol]);
    await alindi(t, 2);
    assert.deepEqual([(await resim(e)).ham, await hareketleri([kol])], [[2, -4], once]);
  });
  }

  if (paket === 'sinir') {
  test('A4: iptal edilen kolun duran lotsuz parçası üstündür, eksi onunla kapanır', async () => {
    const { e, t } = await hammaddesizSay(4);
    const kol = await kolAyir(e.id, 2);
    await alindi(await gonder({ ...e, id: kol }, 2, { partiId: null }), 2);
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/iptal`, { surum: await surumu(kol) }));
    await alindi(t[0]!, 4);
    const s = await resim(e);
    assert.deepEqual([s.ham, s.parca.every((x) => x[3] === 'lotlu')], [[0, 0], true]);
  });
  test('kolun hatalı ayırdığı parça yeni kolda dururken lot gelir: o parça da lotuna kavuşur', async () => {
    const { e, t } = await hammaddesizSay(4);
    const kol = await vardiyaKolu(e, 2, 1);
    const { kol: yeni } = await ayir(kol, 1);
    // Kolun son adımında ayrılan parçanın kolu üste bağlıdır; parçayı ilk kol getirdiği için pay yine ilk kolun dalından düşer.
    assert.equal((await o().vt.tek<{ u: number }>('SELECT ust_emir_id AS u FROM uretim_emri WHERE id = $1', [yeni]))!.u, e.id);
    assert.deepEqual(await tx((db) => kollarinDallari(db, [e.id])), [{ emirId: kol, dalId: kol }, { emirId: yeni, dalId: kol }]);
    await alindi(t[0]!, 4);
    const s = await resim(e);
    assert.deepEqual([s.ham, s.parca.filter((x) => x[3] === 'lotsuz')], [[0, 0], []]);
    await denge();
  });
  test('K10: kolun hurda ettiği parçanın çıkışı kolun adıyla lotlanır', async () => {
    const hurda = await hammaddesizSay(4);
    const k1 = await vardiyaKolu(hurda.e, 2, 0);
    await say(k1, 1, 'hurda');
    await alindi(hurda.t[0]!, 4);
    assert.deepEqual([(await resim(hurda.e)).ham, await cikislar()], [[0, 0], [[k1, 'fire', 'lotlu', true, 1]]]);
    await denge();
  });
  test('K12: aynı malzemede öteki emrin eksisine, parçasına ve lotuna dokunulmaz', async () => {
    const { e, t } = await hammaddesizSay(4);
    const y = await emirAc(3, { hamYeri: yer.depo });
    await op10(y, 3);
    const yKol = await kismiFason(y.id, 1, await fasonFirma());
    await dondu(yKol, 1);
    const kol = await kismiFason(e.id, 1, await fasonFirma());
    await dondu(kol, 1);
    const [once, yHam] = [await hareketleri([y.id, yKol]), (await resim(y)).ham];
    await alindi(t[0]!, 4);
    assert.deepEqual([(await resim(e)).ham, (await resim(y)).ham, await hareketleri([y.id, yKol])], [[0, 0], yHam, once]);
  });
  test('H1: kolun etiketli parçası lotsuz kalır, etiketi ve eksi değişmez', async () => {
    const { e, t } = await hammaddesizSay(4);
    const kol = await vardiyaKolu(e, 2);
    await o().sahip.sorgu(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
       VALUES ('ORN-UET-1', $1, $2, $3, NULL, $4, $5, 20, 30, NULL, false, 2, $6)`, [randomUUID(), yer.freze.konum, yer.hm, statu.get(20), kol, kisiler.get('yonetici')]);
    const etiket = () => o().vt.sorgu('SELECT * FROM stok_uretim_etiketi WHERE malzeme_id = $1', [yer.hm]);
    const once = await etiket();
    await alindi(t[0]!, 4);
    assert.deepEqual([await resim(e), await etiket()], [{ ham: [2, -2], parca: [OP10(2), OP20(2, 'lotsuz')] }, once]);
  });
  test('H2: kolun parçası yoldayken eksi açık kalır, teslim alınınca kapanır; lot artığı başka yere gitmişse açık kalır', async () => {
    for (const kacti of [false, true]) {
      const { e, t } = await hammaddesizSay(4, [4], 4);
      const kol = await vardiyaKolu(e, 2, 2, 40);
      const yolda = await urunuGonder(kol, 2, yer.depo);
      await alindi(t[0]!, 4);
      assert.deepEqual((await resim(e)).ham, [2, -2]);
      if (kacti) await alindi(await gonder(e, 2, { statuId: null, uretimEmriId: null, hedef: { istasyonId: yer.kalite.id } }), 2);
      await alindi(yolda, 2);
      assert.deepEqual((await resim(e)).ham, kacti ? [0, -2] : [0, 0]);
    }
  });
  test('kolun yoldaki ürünü lotlardan sonra gelince üstün eksisi kapanır', async () => {
    const { e, t } = await hammaddesizSay(4, [4], 4);
    const kol = await kolAyir(e.id, 3, 40);
    const g = await gonder({ ...e, id: kol }, 3, { partiId: null });
    await basla(kol);
    await say(kol, 3);
    await bitir(kol);
    const yolda = await urunuGonder(kol, 3, yer.depo);
    await alindi(t[0]!, 4);
    await alindi(g, 3);
    assert.deepEqual((await resim(e)).ham, [3, -3]);
    await alindi(yolda, 3);
    const s = await resim(e);
    assert.deepEqual([s.ham, s.parca.every((x) => x[3] === 'lotlu')], [[0, 0], true]);
  });
  test('H7: kapanıştan sonra lottan ürüne ve üründen lota gidilir, serbest miktar değişmez', async () => {
    const { e, t } = await hammaddesizSay(4);
    const kol = await kismiFason(e.id, 1, await fasonFirma());
    await dondu(kol, 1);
    const serbest = async () => (await olur(istek<{ satir: { serbest: string } }>('yonetici', 'GET', `/stok/malzemeler/${String(yer.hm)}`))).satir.serbest;
    const once = await serbest();
    await alindi(t[0]!, 4);
    assert.equal(await serbest(), once);
    const iz = await olur(istek<{ emirler: number[]; hareketler: { uretimEmriId: number | null; hedefStatuId?: number | null }[] }>('yonetici', 'GET', `/stok/partiler/${String(e.parti)}/iz`));
    assert.deepEqual([e.id, kol].map((x) => iz.emirler.includes(x)), [true, true]);
    const urunler = await o().vt.sorgu<{ p: number | null }>('SELECT DISTINCT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL', [yer.hm]);
    assert.deepEqual(urunler, [{ p: e.parti }]);
  });
  test('K15: eksisi kapanmış teslim reddedilemez ve iptal edilemez', async () => {
    const { e, t } = await hammaddesizSay(4);
    const kol = await kismiFason(e.id, 1, await fasonFirma());
    await dondu(kol, 1);
    await alindi(t[0]!, 4);
    const once = await resim(e);
    const c = await istek('yonetici', 'POST', `/stok/teslimler/${String(t[0]!.id)}/iptal-et`, { surum: t[0]!.surum + 1 });
    assert.deepEqual([c.durum, await resim(e)], [409, once]);
  });

  // Stok satırları tutulurken iki iş kilitte buluşur; sonra ikisi de koşar.
  const birlikte = async (adet: number, isler: () => Promise<unknown>[]): Promise<void> => {
    let sonuc: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      sonuc = Promise.allSettled(isler());
      await kilitteBekleyenler(o().sahip, pid, adet);
    });
    for (const x of await sonuc!) assert.equal(x.status, 'fulfilled', x.status === 'rejected' ? String(x.reason) : '');
  };
  const al = async (t: Teslim, miktar: number): Promise<void> => { const alan = await kisi('yonetici'); await tx((db) => teslimAl(db, alan, t.id, { surum: t.surum, alinan: String(miktar) })); };
  test('A3, K14: teslim ile giriş kararı, kolun katılması ya da dönüşü aynı anda; eksi bir kez kapanır, iş düşmez', async () => {
    for (const ne of ['karar', 'katilma', 'donus'] as const) for (const ters of [false, true]) {
      const { e, t } = await hammaddesizSay(4);
      const kol = ne === 'katilma' ? await vardiyaKolu(e, 1) : await kismiFason(e.id, 1, await fasonFirma());
      if (ne === 'karar') await dondu(kol, 1);
      const oteki = async (): Promise<void> => {
        if (ne === 'karar') await girisKarari(kol, { serbest: 1 });
        else if (ne === 'katilma') await bitir(kol);
        else await olur(fasondanDondu(kol, 1));
      };
      const isler = [() => al(t[0]!, 4), oteki];
      await birlikte(1, () => (ters ? isler.reverse() : isler).map((x) => x()));
      const s = await resim(e);
      assert.ok(s.ham[0]! + s.ham[1]! === 0 && s.ham[1]! >= -1, `${ne} ${JSON.stringify(s)}`);
      assert.equal(s.parca.reduce((n, x) => n + Number(x[4]), 0), 4);
      if (ne !== 'donus') assert.deepEqual(s.ham, [0, 0], ne);
      await denge();
    }
  });
  test('A3: iki kolun parçası aynı anda ilerler; aynı eksi iki kez kapanmaz', async () => {
    const { e, t } = await hammaddesizSay(4, [4], 4);
    const [a, b] = [await vardiyaKolu(e, 2, 2, 40), await vardiyaKolu(e, 1, 1, 40)];
    const yolda = [await urunuGonder(a, 2, yer.depo), await urunuGonder(b, 1, yer.depo)] as const;
    await alindi(t[0]!, 4);
    assert.deepEqual((await resim(e)).ham, [3, -3]);
    await Promise.all([al(yolda[0], 2), al(yolda[1], 1)]);
    const s = await resim(e);
    assert.equal(s.ham[0]! + s.ham[1]!, 0);
    assert.equal(s.parca.filter((x) => x[3] === 'lotsuz').reduce((n, x) => n + Number(x[4]), 0) + s.ham[1]!, 0);
    await denge();
  });
  test('K16: kolu olmayan emirde sorgu en çok bir artar, kol sayısıyla artmaz', async () => {
    const olc = async (kol: number): Promise<number> => {
      const { t, e } = await hammaddesizSay(8);
      const firma = kol > 0 ? await fasonFirma() : 0;
      for (let i = 0; i < kol; i += 1) await kismiFason(e.id, 1, firma);
      const alan = await kisi('yonetici');
      let s = 0;
      await tx(async (db) => {
        const sayan = new Proxy(db, { get: (h, ad, alici) => {
          const d = Reflect.get(h, ad, alici) as unknown;
          return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        } });
        await teslimAl(sayan, alan, t[0]!.id, { surum: t[0]!.surum, alinan: '8' });
      });
      return s;
    };
    const [bir, bes] = [await olc(1), await olc(5)];
    assert.equal(bes, bir);
  });
  }
});
