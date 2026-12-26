import assert from 'node:assert/strict';
import { beforeEach } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { kararEksisiOrtami, sahipsizBirak, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';
import { kaynakPaylari } from './servis/rezerv-emri.ts';

// 4980: bölünen işin payı testlerinin (kol-payi, kol-payi-sira, kol-payi-okuma) ortak kurulumu; her dosya kendi veritabanını açar. Rota: OP 10
// (emrin istasyonu), OP 20 ve OP 30 freze. Kolun parçası bölündüğü emrin adıyla durur; aynı lotta başka emrin parçası da olabilir. Veriler
// uydurmadır (ORN-).
export function kolPayiOrtami(ad: string) {
  const ortam = kararEksisiOrtami(ad);
  const { yer, alindi, basla, bitir, durum, ekle, emirAc, gonder, istasyon, istek, kisi, kisiler, makineEkle, o, olur, say, statu, tx, yeniFreze } = ortam;
  beforeEach(yeniFreze);

  const lotAc = async (konum: number, miktar: number): Promise<number> => {
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: String(miktar), konumId: konum }] }));
    return ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
  };
  // Aynı istasyonda birden çok iş açık kalabilsin.
  const ayriMakine = async (id: number, ist: Yer): Promise<void> => {
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [id, await makineEkle(ist.id)]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no IN (20, 30)', [id, await makineEkle(yer.freze.id)]);
  };
  const isAc = async (adet: number, ist: Yer, parti: number): Promise<Emir> => { const e = await emirAc(adet, { ist, parti }); await ayriMakine(e.id, ist); await basla(e.id); return e; };
  // İki lot: ilkinde A'nın 2, B'nin 1 parçası; ikincisinde A'nın 2 parçası. Hepsi frezede teslim alınmış, iki iş de OP 20'de açık.
  const ikiLot = async (bAdet = 1, ikinci = 2) => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 2 + bAdet), await lotAc(ist.konum, ikinci)];
    const [a, b] = [await isAc(2 + ikinci, ist, l1), await isAc(bAdet, ist, l1)];
    await say(a.id, 2);
    await say(b.id, bAdet);
    await say(a.id, ikinci);
    for (const e of [a, b]) await bitir(e.id);
    return { a, b, l1, l2, ist };
  };
  const frezede = async () => {
    const x = await ikiLot();
    await alindi(await gonder(x.a, 2, { partiId: x.l1 }), 2);
    await alindi(await gonder(x.b, 1, { partiId: x.l1 }), 1);
    await alindi(await gonder(x.a, 2, { partiId: x.l2 }), 2);
    for (const e of [x.a, x.b]) await basla(e.id);
    return x;
  };
  // Ailenin (iş ve kolları) frezedeki OP 10 neti, lot başına; sıfır olan gelmez.
  const netler = async (emirler: readonly number[], konum = yer.freze.konum): Promise<[number | null, number][]> =>
    (await o().vt.sorgu<{ p: number | null; m: string }>(
      `SELECT parti AS p, sum(m)::text AS m FROM (
         SELECT COALESCE(hedef_parti_id, parti_id) AS parti, miktar AS m FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) AND malzeme_id = $2 AND hedef_konum_id = $3 AND hedef_statu_id = $4
         UNION ALL SELECT parti_id, -miktar FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) AND malzeme_id = $2 AND kaynak_konum_id = $3 AND kaynak_statu_id = $4) x
        GROUP BY 1 HAVING sum(m) <> 0 ORDER BY 1`, [[...emirler], yer.hm, konum, statu.get(10)])).map((x) => [x.p, Number(x.m)]);
  // Satırın payları: [emir, miktar], emirsiz kalan null.
  const paylar = async (partiId: number, konumId = yer.freze.konum, kaliteDurumu: KaliteDurumu = 'serbest'): Promise<[number | null, number][]> => {
    const b = await o().vt.tek<{ m: string }>('SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND statu_id = $4 AND kalite_durumu = $5', [yer.hm, konumId, partiId, statu.get(10), kaliteDurumu]);
    const y = await o().vt.tek<{ m: string }>("SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_teslim WHERE durum = 'yolda' AND malzeme_id = $1 AND kaynak_konum_id = $2 AND parti_id = $3 AND kalite_durumu = $4", [yer.hm, konumId, partiId, kaliteDurumu]);
    const k = { malzemeId: yer.hm, statuId: statu.get(10)!, konumId, partiId, kaliteDurumu, serbest: String(Number(b?.m ?? 0) - Number(y!.m)) };
    if (Number(k.serbest) <= 0) return [];
    return (await kaynakPaylari(o().vt, [k]))(k).filter((x) => x.miktar > 0n).map((x) => [x.uretimEmriId, Number(x.miktar) / 1000]);
  };
  const girdi = async (): Promise<number[]> => (await durum()).girdi;
  // Emrin sarfındaki ya da çevirmesindeki hareket sayısı, satır (lot) başına en çok bir.
  const sonHareketler = (once: number) => o().vt.sorgu<{ e: number; p: number | null; m: string }>(
    'SELECT uretim_emri_id AS e, parti_id AS p, miktar::text AS m FROM stok_hareketi WHERE id > $1 AND malzeme_id = $2 AND kaynak_statu_id = $3 ORDER BY id', [once, yer.hm, statu.get(10)]);
  const sonId = () => ekle('SELECT COALESCE(max(id), 0)::int AS id FROM stok_hareketi');
  const kartAc = (emir: number, partiId: number) => ekle(
    'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id', [emir, 50 + partiId, yer.hm, partiId, kisiler.get('yonetici')]);
  // Kartı okutularak sayılan parçanın çıktığı lotlar: [lot, miktar].
  const kartla = async (emir: number, adet: number, refakatPartisiId: number): Promise<[number | null, number][]> => {
    const [op, once] = [await kisi('operator'), await sonId()];
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, emir, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId }), { ilkParca: 'gerekmez' })));
    return (await sonHareketler(once)).map((x) => [x.p, Number(x.m)]);
  };
  const durumYaz = (id: number, d: 'iptal' | 'bitti') => o().sahip.tx(async (db: Db) => {
    await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await db.sorgu("UPDATE uretim_emri SET durum = $2, bitis = CASE WHEN $2 = 'bitti' THEN now() END, saglam_adet = CASE WHEN $2 = 'bitti' THEN adet END, iptal = CASE WHEN $2 = 'iptal' THEN now() END WHERE id = $1", [id, d]);
    await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  });

  // İş iptal olur, yerde kalan parçası hiçbir işin olmaz.
  const sahipsizIptal = async (id: number): Promise<void> => { await durumYaz(id, 'iptal'); await sahipsizBirak(o().vt, id, kisiler.get('yonetici')!); };
  // İlk lotta hiçbir işin olmayan 1 parça, ikinci lotta A'nın 2 parçası daha var.
  const artikli = async () => { const x = await frezede(); await sahipsizIptal(x.b.id); return x; };
  // Aynı anda koşan iki iş: "yeniden sayın" ya da kilit reddi kabuldür, tekrarında geçer.
  const birlikte = async (isler: readonly (() => Promise<unknown>)[]): Promise<void> => {
    const c = await Promise.allSettled(isler.map((f) => f()));
    for (const [i, x] of c.entries()) if (x.status === 'rejected') { assert.match(String(x.reason), /yeniden|meşgul/); await isler[i]!(); }
  };

  return { ...ortam, lotAc, ayriMakine, isAc, ikiLot, frezede, netler, paylar, girdi, sonHareketler, sonId, kartAc, kartla, durumYaz, sahipsizIptal,
    artikli, birlikte };
}
