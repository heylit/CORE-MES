import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import type { Db } from './cekirdek/db.ts';
import { kayitNoktasi } from './cekirdek/db.ts';
import { fasonGkkKarariVer } from './moduller/kalite-merkezi/fason-giris.ts';
import { sayimCozumKapsaminda } from './moduller/recete-rota/disari.ts';
import { adimCozumuKapsami, fasonDonenKartlari, fasonGkkDurumu, fasonGkkOzeti } from './moduller/stok/disari.ts';
import type { DalAdimi } from './moduller/stok/elle-payi-ortak.test.ts';
import { fasonOrtami, type FasonIsi } from './moduller/stok/elle-payi-fason-ortak.test.ts';
import { uretimEmriAc } from './moduller/uretim-emirleri/disari.ts';

// 5170: fason dönüşünün kalite kararı, adımın durumu ve özeti rotayı çağrı süresince bir kez okur. Yazılan stok, adım, bildirim ve cevap
// belleksizle birebir aynıdır; bellek çağrıyla biter. Veriler uydurmadır.
interface Karar { serbest?: number; sartli?: number; red?: number }
const ROTA_OKUMASI = /FROM rota_adimi\b/;
const UC_ADIM: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }];
const DORT_ADIM: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }];
const ALTI_ADIM: DalAdimi[] = [{ op: 10, ham: '5' }, ...[20, 30, 40, 50, 60].map((op) => ({ op }))];
const DALLI: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 15, dal: 'A', oncul: [10] }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [15, 20] }, { op: 40, oncul: [30] }];

class GeriAl extends Error {}

describe('fason kalite kararının çözüm kapsamı (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = fasonOrtami('fason_karar_kapsami');
  const { o, say, gidis, donusYazildi } = t;
  before(() => t.karantinaAc());
  afterEach(() => { adimCozumuKapsami(sayimCozumKapsaminda); });

  // Dönen kart rotaya göre yarı mamul ya da üründür.
  const dondu = async (x: FasonIsi, adet: number): Promise<void> =>
    donusYazildi(x, adet, { malzemeId: (await t.tx((db) => fasonDonenKartlari(db, [x.isEmriId]))).get(x.isEmriId)! });
  const donmus = async (g: Parameters<typeof t.isKur>[0] = {}, adet = 9, donen = adet): Promise<FasonIsi> => {
    const x = await t.isKur({ kontrol: 'karantina', ...g });
    const fasonOp = g.fasonOp ?? 20;
    for (const op of (g.adimlar ?? UC_ADIM).map((a) => a.op).filter((op) => op < fasonOp)) await say(x.k.id, adet, 0, op);
    assert.equal(await gidis(x, adet), 0);
    await dondu(x, donen);
    return x;
  };
  const ver = (db: Db, x: FasonIsi, g: Karar) => fasonGkkKarariVer(db, t.kim('yonetici'), x.isEmriId, { serbest: 0, sartli: 0, red: 0, not: null, ...g });
  // İşlem nesnesi bellek anahtarıdır; sarmalanmaz, sorguları yerinde sayılır.
  const say_ = (db: Db): { sqller: string[]; rota: () => number } => {
    const sqller: string[] = [], hedef = db as { sorgu: Db['sorgu']; tek: Db['tek'] }, [sorgu, tek] = [hedef.sorgu, hedef.tek];
    hedef.sorgu = async (sql, deger) => { sqller.push(sql); return sorgu.call(db, sql, deger) as never; };
    hedef.tek = async (sql, deger) => { sqller.push(sql); return tek.call(db, sql, deger) as never; };
    return { sqller, rota: () => sqller.filter((s) => ROTA_OKUMASI.test(s)).length };
  };
  // Geri alınan koşu kimlikleri ilerletir ve saat ilerler: ikisi dışında her sütun karşılaştırılır.
  const ZAMAN = /^\d{4}-\d{2}-\d{2}T/;
  const TABLOLAR = ['stok_hareketi', 'stok_bakiye', 'stok_rezerve', 'stok_parti', 'recete_rota_statu', 'uretim_emri', 'uretim_emirleri_is_emri', 'uretim_sayimi', 'uretim_olayi', 'bildirim_kaydi'];
  const yazilan = async (db: Db): Promise<Record<string, unknown>> => {
    const iz: Record<string, unknown> = {};
    for (const tablo of TABLOLAR) iz[tablo] = (await db.sorgu<{ s: Record<string, unknown> }>(`SELECT to_jsonb(x) - 'id' AS s FROM ${tablo} x ORDER BY id`))
      .map(({ s }) => Object.fromEntries(Object.entries(s).filter(([, d]) => typeof d !== 'string' || !ZAMAN.test(d))));
    return iz;
  };
  // Karar önce belleksiz koşar ve geri alınır, sonra bellekli yazılır; yazılanlar ve cevap aynıdır.
  const kiyasla = async (x: FasonIsi, g: Karar): Promise<{ cevap: unknown; belleksiz: number; bellekli: number; rota: number }> => {
    const kos = async (db: Db) => {
      const l = say_(db);
      const r = await kayitNoktasi(db, () => ver(db, x, g));
      const [sorgu, rota] = [l.sqller.length, l.rota()];
      return { sorgu, rota, iz: { cevap: r.tamam ? r.deger : `ret: ${r.hata.message}`, ozet: await fasonGkkOzeti(db, x.isEmriId), ...await yazilan(db) } };
    };
    let once: Awaited<ReturnType<typeof kos>> | undefined;
    adimCozumuKapsami((_db, is) => is());
    await assert.rejects(t.tx(async (db) => { once = await kos(db); throw new GeriAl(); }), GeriAl);
    adimCozumuKapsami(sayimCozumKapsaminda);
    const sonra = await t.tx(kos);
    const zamansiz = (iz: object): unknown => JSON.parse(JSON.stringify(iz, (ad, deger: unknown) => (ad === 'zaman' ? null : deger)));
    assert.deepEqual(zamansiz(sonra.iz), zamansiz(once!.iz), JSON.stringify(g));
    return { cevap: (sonra.iz as { cevap: unknown }).cevap, belleksiz: once!.sorgu, bellekli: sonra.sorgu, rota: sonra.rota };
  };

  for (const [ad, g, kararlar] of [
    ['KA-1 düz rota: hepsi serbest', {}, [{ serbest: 9 }]],
    ['KA-1 düz rota: önce beşi, sonra kalanı', {}, [{ serbest: 5 }, { serbest: 4 }]],
    ['KA-1 düz rota: serbest, şartlı ve red tek istekte', {}, [{ serbest: 4, sartli: 3, red: 2 }]],
    ['KA-1 düz rota: hepsi red', {}, [{ red: 9 }]],
    ['KA-2 kesirli kilo: beş red, dört serbest', { birAdet: '0.333', stok: '3' }, [{ red: 5 }, { serbest: 4 }]],
    ['KA-2 kesirli kilo: tek tek dokuz karar', { birAdet: '0.333', stok: '3' }, Array.from({ length: 9 }, (_, i) => (i % 3 === 1 ? { red: 1 } : { serbest: 1 }))],
    ['KA-3 dal içindeki fason', { adimlar: DALLI, fasonOp: 15 }, [{ serbest: 5 }, { serbest: 2, red: 2 }]],
    ['KA-3 dalların birleştiği fason', { adimlar: DALLI, fasonOp: 30 }, [{ serbest: 5 }, { sartli: 2, red: 2 }]],
    ['KA-14 son adım fason', { fasonOp: 30 }, [{ serbest: 4 }, { serbest: 3, red: 2 }]],
    ['KA-14 fasonun arkasında iki adım', { adimlar: DORT_ADIM }, [{ serbest: 6, red: 3 }]],
  ] as [string, Parameters<typeof donmus>[0], Karar[]][]) test(ad, async () => {
    const x = await donmus(g);
    let olcum: Awaited<ReturnType<typeof kiyasla>> | undefined;
    for (const karar of kararlar) olcum = await kiyasla(x, karar);
    assert.deepEqual(olcum!.cevap, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
    assert.ok(olcum!.bellekli < olcum!.belleksiz, JSON.stringify(olcum));
  });

  test('KA-4 üretim lotlu iş', async () => {
    const x = await t.isKur({ kontrol: 'karantina' });
    const lot = await t.uretimLotuKoy(x, '45', 9);
    await t.lotaSay(x, lot.id, 9);
    assert.equal(await gidis(x, 9), 0);
    await donusYazildi(x, 9);
    await kiyasla(x, { serbest: 5 });
    assert.deepEqual((await kiyasla(x, { sartli: 2, red: 2 })).cevap, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
  });
  test('KA-4 partilere dağıtılmış işin her partisi', async () => {
    const x = await t.isKur({ kontrol: 'karantina' });
    await say(x.k.id, 9);
    for (const [i, id] of (await t.dagit(x.k.id, [4, 5])).entries()) {
      const y = { ...x, isEmriId: await t.adimi(id, 20) }, adet = [4, 5][i]!;
      assert.equal(await gidis(y, adet), 0);
      await donusYazildi(y, adet);
      await kiyasla(y, { serbest: 2 });
      assert.deepEqual((await kiyasla(y, { serbest: adet - 3, red: 1 })).cevap, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
    }
  });
  test('KA-5 malzemesi elle verilmiş iş', async () => {
    const x = await t.isKur({ kontrol: 'karantina' });
    await t.verildi(x.k, '20');
    await say(x.k.id, 9);
    assert.equal(await gidis(x, 9), 0);
    await donusYazildi(x, 9);
    await kiyasla(x, { serbest: 4 });
    assert.deepEqual((await kiyasla(x, { serbest: 3, red: 2 })).cevap, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
  });
  test('KA-6 ayrı GKK adımı olan eski emir: karar tamamlanmadan önce ve sonra', async () => {
    const x = await donmus({ kontrol: 'eski' });
    assert.deepEqual((await kiyasla(x, { serbest: 5 })).cevap, { bekleyenAdet: 4, adimKapandi: false, acikKaldi: null });
    assert.equal(await t.tamamla(x), 200);
    assert.deepEqual((await kiyasla(x, { serbest: 3, red: 1 })).cevap, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
  });
  test('KA-7, KA-13 bekleyeni aşan karar reddedilir, hiçbir satır yazılmaz; aynı işlemde sonraki okuma günceldir', async () => {
    const x = await donmus();
    const once = await t.tx(yazilan);
    for (const g of [{ serbest: 10 }, { serbest: 6, red: 4 }]) assert.match(String((await kiyasla(x, g)).cevap), /^ret: /);
    assert.deepEqual(await t.tx(yazilan), once);
    await t.tx(async (db) => {
      assert.equal((await kayitNoktasi(db, () => ver(db, x, { serbest: 6, red: 4 }))).tamam, false);
      assert.deepEqual(await fasonGkkDurumu(db, x.isEmriId), { bekleyenAdet: 9, kabulAdet: 0, redAdet: 0 });
      await ver(db, x, { serbest: 6 });
      assert.deepEqual(await fasonGkkDurumu(db, x.isEmriId), { bekleyenAdet: 3, kabulAdet: 6, redAdet: 0 });
    });
  });
  test('KA-8 aynı işe iki karar aynı anda: toplam bekleyeni aşamaz', async () => {
    const x = await donmus();
    const sonuclar = await Promise.allSettled([t.tx((db) => ver(db, x, { serbest: 6 })), t.tx((db) => ver(db, x, { red: 6 }))]);
    assert.deepEqual(sonuclar.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal((await t.tx((db) => fasonGkkDurumu(db, x.isEmriId))).bekleyenAdet, 3);
  });
  test('KA-9, KA-15 karardan sonra aynı işlemde durum ve özet yeni sayıları verir', async () => {
    const x = await donmus();
    await t.tx(async (db) => {
      await ver(db, x, { serbest: 3 });
      await ver(db, x, { sartli: 2, red: 1 });
      const { son: _, ...ozet } = await fasonGkkOzeti(db, x.isEmriId);
      assert.deepEqual(ozet, { bekleyenAdet: 3, serbest: 3, sartli: 2, red: 1, redDonen: 0, ncrSerbest: 0 });
    });
  });
  // Kısmi kararda bir, adımı bitiren kararda üç, karma kararda beş kapsam açılır; her kapsam rotanın içeriğini ve operasyonlarını birer kez okur.
  test('KA-10, KA-11 karar kapsam başına rotayı bir kez okur; rota uzayınca artmaz', async () => {
    for (const adimlar of [UC_ADIM, ALTI_ADIM]) {
      for (const [karar, kapsam, sinir] of [[{ serbest: 5 }, 1, 115], [{ serbest: 9 }, 3, 285], [{ serbest: 4, sartli: 3, red: 2 }, 5, 450]] as [Karar, number, number][]) {
        const { cevap: _, ...olcum } = await kiyasla(await donmus({ adimlar }), karar);
        assert.equal(olcum.rota, 2 * kapsam, JSON.stringify(olcum));
        assert.ok(olcum.bellekli <= sinir, JSON.stringify(olcum));
      }
    }
  });
  test('KA-17 aynı ürünün iki revizyonlu iki emri: her karar kendi emrinin revizyonuyla hesaplar', async () => {
    const x = await donmus({ stok: '65' });
    const { no, eski, proje, makine } = (await o().sahip.tek<{ no: number; eski: number; proje: number; makine: number }>(
      `SELECT u.malzeme_no AS no, u.kaynak_rota_revizyonu_id AS eski, u.proje_id AS proje, i.makine_id AS makine
         FROM uretim_emri u JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = u.id AND i.op_no = 30 WHERE u.id = $1`, [x.k.id]))!;
    const yururluge = async (id: number): Promise<void> => {
      for (const adim of ["durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now()", "durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true", "durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now()"])
        await o().sahip.sorgu(`UPDATE rota_revizyonu SET ${adim} WHERE id = $1`, [id, t.yonetici()]);
    };
    await yururluge(eski);
    const yeni = (await o().sahip.tek<{ id: number }>("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'B', $2) RETURNING id", [no, t.yonetici()]))!.id;
    await o().sahip.sorgu(`INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad)
      SELECT $1, malzeme_id, op_no, sira, operasyon_tipi_id, ad FROM rota_adimi WHERE revizyon_id = $2 AND op_no < 30`, [yeni, eski]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli' WHERE id = $1", [eski]);
    await yururluge(yeni);
    // Yeni revizyonda fason son adımdır: karar yarı mamulü değil ürünü serbest bırakır.
    const id = (await t.tx((db) => uretimEmriAc(db, t.kim('planlama'), {
      malzemeNo: no, adet: 4, teslim: null, kaynakRotaRevizyonId: yeni, projeId: proje,
      isEmirleri: [t.adim(1, makine), { ...t.adim(2, makine), kaynak: { tur: 'fason', id: x.firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 }],
    }))).uretimEmriId;
    const y = { ...x, k: { ...x.k, id }, isEmriId: await t.adimi(id, 20) };
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) VALUES ($1, $2, '5')", [await t.adimi(id, 10), x.k.ham]);
    await say(id, 4);
    assert.equal(await gidis(y, 4), 0);
    await dondu(y, 4);
    await kiyasla(x, { serbest: 5 });
    await kiyasla(y, { serbest: 2 });
    assert.deepEqual((await kiyasla(x, { serbest: 2, red: 2 })).cevap, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
    assert.deepEqual((await kiyasla(y, { serbest: 1, red: 1 })).cevap, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
  });
});
