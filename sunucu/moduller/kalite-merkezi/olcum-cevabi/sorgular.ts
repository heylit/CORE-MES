import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KmOlcumCevabi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-cevabi.ts';

// Ölçümü hesaba katan her okuma bu süzgeçten geçer: "yanlış yazdım" denen ölçüm hiçbir hesapta sayılmaz.
const DUSTU = (o: string) => `EXISTS (SELECT 1 FROM kalite_merkezi_olcum_cevabi sc WHERE sc.olcum_id = ${o}.id AND sc.cevap = 'yanlis-yazim')`;
export const SAYILAN = (o: string) => `NOT ${DUSTU(o)}`;
// Karar kapısının okuması düşürüleni işaretiyle alır: balonun son ölçümü düştüyse yerine eskisi geçmez, balon yeniden ölçülür.
export const DUSEN_ISARETI = (o: string) => `${DUSTU(o)} AS dustu`;
// Aynı kural numunede: balonun yalnız son düşürülenden sonraki ölçümleri gelir. Parçalar ayrıdır (paylasilan/olcum-gecerliligi.ts): düşürülen
// ölçüm, başka parçanın sırası yazılı ölçümünü hesaptan düşürmez.
export const DUSENDEN_SONRA = (o: string) => `NOT EXISTS (SELECT 1 FROM kalite_merkezi_olcum dy JOIN kalite_merkezi_olcum_cevabi dc ON dc.olcum_id = dy.id AND dc.cevap = 'yanlis-yazim'
    WHERE dy.numune_id = ${o}.numune_id AND dy.balon_id = ${o}.balon_id AND (dy.zaman, dy.id) > (${o}.zaman, ${o}.id)
      AND (${o}.parca_sirasi IS NULL OR (dy.parca_sirasi = ${o}.parca_sirasi AND dy.parti IS NOT DISTINCT FROM ${o}.parti)))`;

// Kararı verilmiş ölçüm: numunesi ya da adımının ilk parçası bu ölçümden sonra karara bağlanmıştır. Adımı yazılmamış numunesiz ölçüm, emrin
// herhangi bir ilk parça kararıyla kapanmış sayılır: hangi kararın onu gördüğü bilinmez, imzalanmış veri değişmesin. Adımı başlamadan ölçülen
// numunenin ölçümü adımsızdır; numunenin op numarası kararın adımınınkiyle kıyaslanır (kararın op numarası uretim-emirleri'nden gelir).
const kararli = (p: number) => `(EXISTS (SELECT 1 FROM kalite_merkezi_numune_karari nk WHERE nk.numune_id = o.numune_id)
    OR EXISTS (SELECT 1 FROM kalite_merkezi_ilk_parca_karari ik WHERE ik.uretim_emri_id = o.uretim_emri_id AND ik.son_olcum_id >= o.id
         AND (ik.is_emri_id IS NULL OR ik.is_emri_id = o.is_emri_id OR (o.is_emri_id IS NULL AND (o.numune_id IS NULL OR EXISTS (
           SELECT 1 FROM unnest($${String(p)}::int[], $${String(p + 1)}::int[]) AS ka(is_emri_id, op_no) JOIN kalite_merkezi_numune kn ON kn.op_no = ka.op_no
            WHERE ka.is_emri_id = ik.is_emri_id AND kn.id = o.numune_id))))))`;
// Alet izinden önceki ölçümler sorulmaz: kurulum günü liste eski sınır dışılarla dolardı.
const bekleyen = (p: number) => `NOT o.uygun AND o.iz_tutuldu AND NOT EXISTS (SELECT 1 FROM kalite_merkezi_olcum_cevabi c WHERE c.olcum_id = o.id) AND NOT ${kararli(p)}`;

export interface KararOpu { isEmriId: number; opNo: number }
const kararOplari = (k: readonly KararOpu[]): [number[], number[]] => [k.map((x) => x.isEmriId), k.map((x) => x.opNo)];
// Adımsız numuneli sınır dışı ölçümlerden sonra verilmiş ilk parça kararlarının adımları.
export async function kararAdimlari(db: Db): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT ik.is_emri_id AS id FROM kalite_merkezi_olcum o
       JOIN kalite_merkezi_ilk_parca_karari ik ON ik.uretim_emri_id = o.uretim_emri_id AND ik.son_olcum_id >= o.id AND ik.is_emri_id IS NOT NULL
      WHERE NOT o.uygun AND o.iz_tutuldu AND o.is_emri_id IS NULL AND o.numune_id IS NOT NULL`)).map((s) => s.id);
}

export interface BekleyenOlcum {
  id: number; uretimEmriId: number; opNo: number | null; balonNo: number; nominal: string; alt: string | null; ust: string | null;
  deger: string | null; nitel: 'gecer' | 'gecmez' | null; kaynak: 'operator' | 'kalite' | 'cmm'; kisiId: number; zaman: string; yanlisSayisi: number;
}
// En eski önce: sınırı aşan listede yeni gelen, bekleyeni dışarıda bırakmaz.
export function bekleyenler(db: Db, sinir: number, kararlar: readonly KararOpu[]): Promise<BekleyenOlcum[]> {
  return db.sorgu(
    `SELECT o.id::int AS id, o.uretim_emri_id AS "uretimEmriId", n.op_no AS "opNo", b.no AS "balonNo", b.nominal, b.alt::text AS alt, b.ust::text AS ust,
            o.deger::text AS deger, o.nitel, o.kaynak, o.kisi_id AS "kisiId", ${zamanMetni('o.zaman')} AS zaman,
            (SELECT count(*)::int FROM kalite_merkezi_olcum y JOIN kalite_merkezi_olcum_cevabi c ON c.olcum_id = y.id AND c.cevap = 'yanlis-yazim'
              WHERE y.uretim_emri_id = o.uretim_emri_id AND y.balon_id = o.balon_id AND y.kisi_id = o.kisi_id) AS "yanlisSayisi"
       FROM kalite_merkezi_olcum o JOIN kalite_merkezi_balon b ON b.id = o.balon_id LEFT JOIN kalite_merkezi_numune n ON n.id = o.numune_id
      WHERE ${bekleyen(2)} ORDER BY o.id LIMIT $1`,
    [sinir, ...kararOplari(kararlar)],
  );
}

export async function bekleyenSayisi(db: Db, emirIdler: readonly number[], kararlar: readonly KararOpu[]): Promise<number> {
  return (await db.tek<{ adet: number }>(
    `SELECT count(*)::int AS adet FROM kalite_merkezi_olcum o WHERE o.uretim_emri_id = ANY($1::int[]) AND ${bekleyen(2)}`, [emirIdler, ...kararOplari(kararlar)]))!.adet;
}

export interface CevapDurumu { id: number; cevap: KmOlcumCevabi | null; bekliyor: boolean }
export function cevapDurumlari(db: Db, idler: readonly number[], kararlar: readonly KararOpu[]): Promise<CevapDurumu[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT o.id::int AS id, (SELECT c.cevap FROM kalite_merkezi_olcum_cevabi c WHERE c.olcum_id = o.id) AS cevap, (${bekleyen(2)}) IS TRUE AS bekliyor
       FROM kalite_merkezi_olcum o WHERE o.id = ANY($1::bigint[])`, [idler, ...kararOplari(kararlar)]);
}

// Karar ekranında görünen düşürülmüş değerler: karar verilmemiş işin ölçümleri, eskiden yeniye. İlk parçada başka opun numunesi sayılmaz.
export interface YanlisYazim { balonId: number; deger: string | null; nitel: 'gecer' | 'gecmez' | null; kisiId: number; zaman: string }
export function yanlisYazimlar(db: Db, g: { numuneId: number } | { uretimEmriId: number; opNo: number }, kararlar: readonly KararOpu[]): Promise<YanlisYazim[]> {
  const [sart, p] = 'numuneId' in g ? ['o.numune_id = $1', [g.numuneId]] : ['o.uretim_emri_id = $1 AND (n.id IS NULL OR n.op_no = $2)', [g.uretimEmriId, g.opNo]];
  return db.sorgu(
    `SELECT o.balon_id AS "balonId", o.deger::text AS deger, o.nitel, o.kisi_id AS "kisiId", ${zamanMetni('o.zaman')} AS zaman
       FROM kalite_merkezi_olcum o JOIN kalite_merkezi_olcum_cevabi c ON c.olcum_id = o.id AND c.cevap = 'yanlis-yazim'
       LEFT JOIN kalite_merkezi_numune n ON n.id = o.numune_id
      WHERE ${sart} AND NOT ${kararli(p.length + 1)} ORDER BY o.id`, [...p, ...kararOplari(kararlar)]);
}

export interface CevaplanacakOlcum { id: number; uretimEmriId: number; numuneId: number | null; kaynak: 'operator' | 'kalite' | 'cmm'; kisiId: number }
export function olcumBul(db: Db, id: number): Promise<CevaplanacakOlcum | null> {
  return db.tek(
    `SELECT o.id::int AS id, o.uretim_emri_id AS "uretimEmriId", o.numune_id::int AS "numuneId", o.kaynak, o.kisi_id AS "kisiId"
       FROM kalite_merkezi_olcum o WHERE o.id = $1`, [id]);
}

export async function cevapEkle(db: Db, g: { olcumId: number; cevap: KmOlcumCevabi; kisiId: number }): Promise<boolean> {
  return (await db.tek(
    'INSERT INTO kalite_merkezi_olcum_cevabi (olcum_id, cevap, kisi_id) VALUES ($1, $2, $3) ON CONFLICT (olcum_id) DO NOTHING RETURNING olcum_id',
    [g.olcumId, g.cevap, g.kisiId],
  )) !== null;
}
