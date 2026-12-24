import type { Db } from '#cekirdek/db.ts';
import { kararEksisiOrtami, type Emir, type Teslim } from './karar-eksisi-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';

// 4940: iki emrin lotsuz parçası aynı istasyonda, aynı satırda durur. A parçasını (OP 10) teslim almadan OP 20'de saymış, eksiye düşmüştür;
// C, hammaddesi gelmeden OP 10'da saydığı lotsuz parçasını aynı istasyona getirmiştir. Veriler uydurmadır (ORN-).
// Testleri iki dosyadadır: ortak-lotsuz-satir (tek tek) ve ortak-lotsuz-satir-yaris (aynı anda). describe içinde bir kez çağrılır.
export function ortakLotsuzOrtami(onek: string) {
  const t = kararEksisiOrtami(onek);
  const { yer, alindi, basla, emirAc, gonder, istek, kisiler, kolAyir, makineEkle, o, olur, op10, say, statu, surumu, tx, yeniFreze } = t;

  // Aynı istasyonda aynı anda birden çok iş açık kalabilsin.
  const ayriMakine = async (id: number): Promise<unknown> => o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no IN (20, 30)', [id, await makineEkle(yer.freze.id)]);
  const lotsuzGetir = async (c: Emir, adet: number): Promise<void> => alindi(await gonder({ ...c, parti: 0 }, adet, { partiId: null }), adet);
  // A: `alinan`ı teslim alınmış, `adet` sayılmış. Dönen teslim yoldaki kalandır.
  const eksili = async (adet: number, alinan = 0): Promise<{ e: Emir; t: Teslim }> => {
    const e = await emirAc(adet);
    await op10(e, adet);
    if (alinan > 0) await alindi(await gonder(e, alinan), alinan);
    const t = await gonder(e, adet - alinan);
    await ayriMakine(e.id);
    await basla(e.id);
    await say(e.id, adet);
    return { e, t };
  };
  // C: hammaddesi yolda, parçası lotsuz. ham: hammaddesinin teslimi.
  const lotsuzParcali = async (adet: number): Promise<{ e: Emir; ham: Teslim }> => {
    const e = await emirAc(adet, { hamYeri: yer.depo });
    const ham = await gonder(e, adet, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id } });
    await op10(e, adet);
    await lotsuzGetir(e, adet);
    await ayriMakine(e.id);
    return { e, ham };
  };
  const ortak = async (a: number, c: number) => { await yeniFreze(); return { a: await eksili(a), c: await lotsuzParcali(c) }; };
  // Emrin hareketlerinden net: frezedeki OP 10, bütün yerlerdeki OP 20, her biri [lotlu, lotsuz]; kendi istasyonundaki lotsuz hammadde.
  const net = async (e: Emir | number) => {
    const [id, ist] = typeof e === 'number' ? [e, 0] : [e.id, e.ist.konum];
    const l = await o().vt.sorgu<{ yer: string; l: boolean; m: string }>(
      `SELECT CASE WHEN statu = $3 AND konum = $4 THEN 'op10' WHEN statu = $5 THEN 'op20' WHEN statu IS NULL AND konum = $6 THEN 'ham' END AS yer, lotlu AS l, sum(m)::text AS m FROM (
         SELECT hedef_konum_id AS konum, hedef_statu_id AS statu, parti_id IS NOT NULL AS lotlu, miktar AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND hedef_konum_id IS NOT NULL
         UNION ALL SELECT kaynak_konum_id, kaynak_statu_id, parti_id IS NOT NULL, -miktar FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND kaynak_konum_id IS NOT NULL) x
        GROUP BY 1, 2`, [id, yer.hm, statu.get(10), yer.freze.konum, statu.get(20), ist]);
    const al = (y: string) => [true, false].map((lotlu) => Number(l.find((x) => x.yer === y && x.l === lotlu)?.m ?? 0));
    return { op10: al('op10'), op20: al('op20'), ham: al('ham')[1]! };
  };
  // Lotsuz OP 10 satırı; satır yoksa null.
  const satir = async (): Promise<number | null> => {
    const b = await o().vt.tek<{ m: string }>("SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND parti_id IS NULL AND kalite_durumu = 'serbest'", [yer.hm, yer.freze.konum, statu.get(10)]);
    return b === null ? null : Number(b.m);
  };
  // Emirsiz giriş (sayım fazlası) ya da çıkış: lotsuz OP 10 satırı değişir, emirlerin neti değişmez.
  const emirsiz = async (fark: number): Promise<void> => {
    const kisiId = kisiler.get('yonetici')!;
    const [konumId, statuId, miktar] = [yer.freze.konum, statu.get(10)!, String(Math.abs(fark))];
    await tx(async (db) => {
      await sorgular.hareketYaz(db, hareket(fark > 0
        ? { tur: 'sayim_fazla', malzemeId: yer.hm, miktar, kisiId, hedefKonumId: konumId, hedefStatuId: statuId }
        : { tur: 'sayim_eksik', malzemeId: yer.hm, miktar, kisiId, kaynakKonumId: konumId, kaynakStatuId: statuId }));
      await bakiyeDegistir(db, { malzemeId: yer.hm, konumId, partiId: null, statuId, fark: BigInt(fark) * 1000n });
    });
  };
  const durumYaz = (id: number, durum: string) => o().sahip.tx(async (db: Db) => {
    await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await db.sorgu(`UPDATE uretim_emri SET durum = $2, bitis = CASE WHEN $2 = 'bitti' THEN now() END, saglam_adet = CASE WHEN $2 = 'bitti' THEN adet END, iptal = CASE WHEN $2 = 'iptal' THEN now() END WHERE id = $1`, [id, durum]);
    await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  });
  const ACIK = (n: number) => ({ op10: [0, -n], op20: [0, n], ham: 0 });
  const KAPALI = (n: number) => ({ op10: [0, 0], op20: [n, 0], ham: 0 });
  const YERINDE = (n: number) => ({ op10: [0, n], op20: [0, 0], ham: -n });
  const LOTLU = (n: number) => ({ op10: [n, 0], op20: [0, 0], ham: 0 });
  const hareketSayisi = async (): Promise<number> => Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_hareketi WHERE malzeme_id = $1', [yer.hm]))!.n);

  // Üst, açık kolun payını da saymış: kolun payı kadar eksi üsttedir, kolun lotu istasyondadır.
  const kollu = async (kollar: readonly number[] = [2], adimlar: 3 | 4 = 3) => {
    await yeniFreze();
    const e = await emirAc(4, adimlar === 4 ? { adimlar } : {});
    await op10(e, 4);
    const kol: number[] = [];
    for (const n of kollar) kol.push(await kolAyir(e.id, n, adimlar * 10));
    return { e, kol };
  };
  const ustSayar = async (e: Emir, kol: readonly number[], pay: readonly number[]): Promise<void> => {
    const ustun = 4 - pay.reduce((x, n) => x + n, 0);
    await alindi(await gonder(e, ustun), ustun);
    for (const [i, id] of kol.entries()) await alindi(await gonder(e, pay[i]!, { uretimEmriId: id }), pay[i]!);
    await basla(e.id);
    await say(e.id, 4);
  };
  const iptal = async (id: number) => olur(istek('yonetici', 'POST', `/adimli-emirler/${String(id)}/iptal`, { surum: await surumu(id) }));
  const freze = async () => (await o().vt.sorgu<{ s: number; l: boolean; m: string }>(
    'SELECT statu_id AS s, parti_id IS NOT NULL AS l, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 GROUP BY 1, 2 ORDER BY 1, 2', [yer.hm, yer.freze.konum])).map((x) => [x.s === statu.get(10) ? 10 : 20, x.l ? 'lotlu' : 'lotsuz', Number(x.m)]);
  return { ...t, ayriMakine, lotsuzGetir, eksili, lotsuzParcali, ortak, net, satir, emirsiz, durumYaz, ACIK, KAPALI, YERINDE, LOTLU, hareketSayisi, kollu, ustSayar, iptal, freze };
}
