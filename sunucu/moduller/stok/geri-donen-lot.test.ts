// 5586: istasyondan geri dönen hammadde lotu bölünüp yeniden gönderilince işin eksisi, dönenin tamamıyla kapanır. Ölçü: yer yer stok, lot akışı
// açıkken de kapalıyken de aynıdır; akış kapalıyken dönen ve giden parça tek alış lotundadır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kararEksisiOrtami, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';

// say: iş sayar. ver: depodaki alış lotundan gönderilir. don: istasyondaki lottan depoya döner. lot: dönmüş lottan gönderilir. Son sayı alınandır.
type Adim = readonly ['say', number] | readonly ['ver' | 'don' | 'lot', number, number];
const DIZILER: readonly (readonly [string, readonly Adim[], readonly number[]])[] = [
  ['bir kısmı gider, tam alınır', [['ver', 5, 5], ['don', 5, 5], ['say', 4], ['lot', 3, 3]], [35, 1, 4]],
  ['bir kısmı gider, eksik alınır', [['ver', 5, 5], ['don', 5, 5], ['say', 4], ['lot', 3, 1]], [35, 1, 4]],
  ['bütünü gider, eksik alınır', [['ver', 5, 5], ['don', 5, 5], ['say', 4], ['lot', 5, 1]], [35, 1, 4]],
  ['iki kez bölünür', [['ver', 6, 6], ['don', 6, 6], ['say', 3], ['lot', 2, 1], ['lot', 1, 1]], [35, 2, 3]],
  ['dönen durur, alış lotundan yenisi gider', [['ver', 5, 5], ['don', 5, 5], ['say', 4], ['ver', 3, 3]], [35, 1, 4]],
];

describe('geri dönen lotun bölünmesi (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = kararEksisiOrtami('geri_donen_lot');
  const akis = (acik: boolean) => t.o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', $1, (SELECT min(id) FROM kisi)) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", [String(acik)]);
  const lotu = async (hm: number, konum: number, enAz: number, numarali: boolean): Promise<number> => (await t.o().vt.tek<{ p: number }>(
    `SELECT b.parti_id::int AS p FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.statu_id IS NULL AND b.miktar >= $3 AND (p.refakat_partisi_id IS NOT NULL OR NOT $4) ORDER BY b.miktar, p.id LIMIT 1`, [hm, konum, enAz, numarali]))!.p;
  const stok = async (hm: number, e: Emir, kaynak: Yer): Promise<number[]> => {
    await t.denge();
    const m = (await t.o().vt.tek<{ k: number; h: number; i: number }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE konum_id = $2), 0)::float8 AS k, COALESCE(sum(miktar) FILTER (WHERE konum_id = $3 AND statu_id IS NULL), 0)::float8 AS h,
              COALESCE(sum(miktar) FILTER (WHERE konum_id = $3 AND statu_id IS NOT NULL), 0)::float8 AS i FROM stok_bakiye WHERE malzeme_id = $1`, [hm, kaynak.konum, e.ist.konum]))!;
    return [m.k, m.h, m.i];
  };
  const kos = async (acik: boolean, kaynak: Yer, adimlar: readonly Adim[]): Promise<number[]> => {
    await akis(acik);
    await t.yeniFreze();
    const e = await t.emirAc(9, { hamYeri: kaynak }), hm = t.yer.hm;
    await t.basla(e.id);
    for (const a of adimlar) {
      if (a[0] === 'say') { await t.say(e.id, a[1]); continue; }
      const [nereden, nereye] = a[0] === 'don' ? [e.ist, kaynak] : [kaynak, e.ist];
      const partiId = a[0] === 'ver' ? e.parti : await lotu(hm, nereden.konum, a[1], acik);
      await t.alindi(await t.gonder(e, a[1], { statuId: null, partiId, kaynak: { konumId: nereden.konum }, hedef: { konumId: nereye.konum } }), a[2]);
    }
    return stok(hm, e, kaynak);
  };
  for (const yer of ['depo', 'istasyon'] as const) for (const [ad, adimlar, beklenen] of DIZILER) {
    test(`${ad} (${yer})`, async () => {
      const kaynak = yer === 'depo' ? t.yer.depo : await t.istasyon('talasli');
      const kapali = await kos(false, kaynak, adimlar);
      assert.deepEqual([kapali, await kos(true, kaynak, adimlar)], [beklenen, beklenen]);
    });
  }
  // İki iş aynı alış lotunu paylaşır: birinin geri döndürdüğü, ötekinin eksisini kapatmaz; kendi eksisini kapatır.
  test('başka işin geri döndürdüğü malzeme bu işin eksisini kapatmaz', async () => {
    const olcu = async (acik: boolean): Promise<number[][]> => {
      await akis(acik);
      await t.yeniFreze();
      const kaynak = t.yer.depo, a = await t.emirAc(9, { hamYeri: kaynak }), hm = t.yer.hm, b = await t.emirAc(9, { parti: a.parti });
      const git = async (e: Emir, m: number, alinan: number, partiId: number, donus = false) => t.alindi(await t.gonder(e, m, {
        statuId: null, partiId, kaynak: { konumId: (donus ? e.ist : kaynak).konum }, hedef: { konumId: (donus ? kaynak : e.ist).konum } }), alinan);
      await t.basla(a.id);
      await t.basla(b.id);
      await git(a, 5, 5, a.parti);
      await git(a, 5, 5, await lotu(hm, a.ist.konum, 5, acik), true);
      await t.say(b.id, 3);
      await git(b, 2, 1, a.parti);
      const once = [await stok(hm, a, kaynak), await stok(hm, b, kaynak)];
      await t.say(a.id, 3);
      await git(a, 2, 1, await lotu(hm, kaynak.konum, 5, acik));
      return [...once, await stok(hm, a, kaynak), await stok(hm, b, kaynak)];
    };
    const kapali = await olcu(false);
    assert.deepEqual([kapali, await olcu(true)], [[[39, 0, 0], [39, -2, 3], [35, 1, 3], [35, -2, 3]], kapali]);
  });
  // Depodaki numaralı lotlar, doğuş sırasıyla.
  const depodakiler = async (hm: number, konum: number): Promise<number[]> => (await t.o().vt.sorgu<{ m: number }>(
    'SELECT b.miktar::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.miktar > 0 AND p.refakat_partisi_id IS NOT NULL ORDER BY p.id', [hm, konum])).map((x) => x.m);
  test('eksi önce geri dönen lottan kapanır, yeni gönderilenin eksik alınan kalanı yerinde durur; başka işin dönen lotuna dokunulmaz', async () => {
    await akis(true);
    await t.yeniFreze();
    const kaynak = t.yer.depo, b = await t.emirAc(9, { hamYeri: kaynak }), hm = t.yer.hm, a = await t.emirAc(9, { parti: b.parti });
    const ver = async (e: Emir, m: number, alinan: number) => t.alindi(await t.gonder(e, m, { statuId: null, partiId: a.parti, kaynak: { konumId: kaynak.konum }, hedef: { konumId: e.ist.konum } }), alinan);
    for (const [e, m] of [[b, 4], [a, 5]] as const) {
      await t.basla(e.id);
      await ver(e, m, m);
      await t.alindi(await t.gonder(e, m, { statuId: null, partiId: await lotu(hm, e.ist.konum, m, true), kaynak: { konumId: e.ist.konum }, hedef: { konumId: kaynak.konum } }), m);
    }
    await t.say(a.id, 2);
    await ver(a, 3, 1);
    assert.deepEqual([await depodakiler(hm, kaynak.konum), await stok(hm, a, kaynak)], [[4, 3, 2], [37, 1, 2]]);
  });
  // Dört iş tek alış lotundan alıp döndürmüştür; dördünün teslimi aynı anda alınır. Hiçbiri ötekinin lotunu kilitlemez.
  test('aynı alış lotundan alan işlerin teslimleri aynı anda alınınca birbirini kilitlemez', async () => {
    await akis(true);
    const kilitlenme = async () => (await t.o().vt.tek<{ d: number }>('SELECT deadlocks::int AS d FROM pg_stat_database WHERE datname = current_database()'))!.d;
    const isinLotu = async (hm: number, konum: number, e: Emir) => (await t.o().vt.tek<{ p: number }>(
      `SELECT b.parti_id::int AS p FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
        WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.statu_id IS NULL AND b.miktar >= 5 AND r.uretim_emri_id = $3`, [hm, konum, e.id]))!.p;
    const ilk = await kilitlenme();
    for (let tur = 0; tur < 4; tur += 1) {
      await t.yeniFreze();
      const depo = t.yer.depo, a = await t.emirAc(9, { hamYeri: depo }), hm = t.yer.hm, isler = [a];
      for (let i = 0; i < 3; i += 1) isler.push(await t.emirAc(9, { parti: a.parti }));
      const git = (e: Emir, m: number, partiId: number, nereden: number, nereye: number) => t.gonder(e, m, { statuId: null, partiId, kaynak: { konumId: nereden }, hedef: { konumId: nereye } });
      const teslimler = [];
      for (const e of isler) {
        await t.basla(e.id);
        await t.alindi(await git(e, 5, a.parti, depo.konum, e.ist.konum), 5);
        await t.alindi(await git(e, 5, await isinLotu(hm, e.ist.konum, e), e.ist.konum, depo.konum), 5);
        await t.say(e.id, 4);
      }
      for (const e of isler) teslimler.push(await git(e, 3, await isinLotu(hm, depo.konum, e), depo.konum, e.ist.konum));
      const cevaplar = await Promise.all(teslimler.map((x) => t.istek('alan', 'POST', `/stok/teslimler/${String(x.id)}/teslim-al`, { surum: x.surum, alinan: '1' })));
      assert.deepEqual(cevaplar.map((c) => c.durum), [200, 200, 200, 200]);
      const [d] = await stok(hm, a, depo);
      assert.deepEqual([d, ...await Promise.all(isler.map(async (e) => (await stok(hm, e, depo)).slice(1)))], [20, [1, 4], [1, 4], [1, 4], [1, 4]]);
    }
    // Sunucu sayacı en geç bir saniyede yazar.
    await new Promise((r) => { setTimeout(r, 1500); });
    assert.equal(await kilitlenme() - ilk, 0);
  });
});
