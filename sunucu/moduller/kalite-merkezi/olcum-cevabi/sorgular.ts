import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KmOlcumCevabi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-cevabi.ts';

// Ölçümü hesaba katan her okuma bu süzgeçten geçer: "yanlış yazdım" denen ölçüm hiçbir hesapta sayılmaz.
export const SAYILAN = (o: string) => `NOT EXISTS (SELECT 1 FROM kalite_merkezi_olcum_cevabi sc WHERE sc.olcum_id = ${o}.id AND sc.cevap = 'yanlis-yazim')`;

// Kararı verilmiş ölçüm: numunesi ya da adımının ilk parçası bu ölçümden sonra karara bağlanmıştır. Adımı yazılmamış numunesiz ölçüm, emrin
// herhangi bir ilk parça kararıyla kapanmış sayılır: hangi kararın onu gördüğü bilinmez, imzalanmış veri değişmesin.
const KARARLI = `(EXISTS (SELECT 1 FROM kalite_merkezi_numune_karari nk WHERE nk.numune_id = o.numune_id)
    OR EXISTS (SELECT 1 FROM kalite_merkezi_ilk_parca_karari ik WHERE ik.uretim_emri_id = o.uretim_emri_id AND ik.son_olcum_id >= o.id
         AND (ik.is_emri_id IS NULL OR ik.is_emri_id = o.is_emri_id OR (o.is_emri_id IS NULL AND o.numune_id IS NULL))))`;
// Alet izinden önceki ölçümler sorulmaz: kurulum günü liste eski sınır dışılarla dolardı.
const BEKLEYEN = `NOT o.uygun AND o.iz_tutuldu AND NOT EXISTS (SELECT 1 FROM kalite_merkezi_olcum_cevabi c WHERE c.olcum_id = o.id) AND NOT ${KARARLI}`;

export interface BekleyenOlcum {
  id: number; uretimEmriId: number; opNo: number | null; balonNo: number; nominal: string; alt: string | null; ust: string | null;
  deger: string | null; nitel: 'gecer' | 'gecmez' | null; kaynak: 'operator' | 'kalite' | 'cmm'; kisiId: number; zaman: string; yanlisSayisi: number;
}
// En eski önce: sınırı aşan listede yeni gelen, bekleyeni dışarıda bırakmaz.
export function bekleyenler(db: Db, sinir: number): Promise<BekleyenOlcum[]> {
  return db.sorgu(
    `SELECT o.id::int AS id, o.uretim_emri_id AS "uretimEmriId", n.op_no AS "opNo", b.no AS "balonNo", b.nominal, b.alt::text AS alt, b.ust::text AS ust,
            o.deger::text AS deger, o.nitel, o.kaynak, o.kisi_id AS "kisiId", ${zamanMetni('o.zaman')} AS zaman,
            (SELECT count(*)::int FROM kalite_merkezi_olcum y JOIN kalite_merkezi_olcum_cevabi c ON c.olcum_id = y.id AND c.cevap = 'yanlis-yazim'
              WHERE y.uretim_emri_id = o.uretim_emri_id AND y.balon_id = o.balon_id AND y.kisi_id = o.kisi_id) AS "yanlisSayisi"
       FROM kalite_merkezi_olcum o JOIN kalite_merkezi_balon b ON b.id = o.balon_id LEFT JOIN kalite_merkezi_numune n ON n.id = o.numune_id
      WHERE ${BEKLEYEN} ORDER BY o.id LIMIT $1`,
    [sinir],
  );
}

export interface CevapDurumu { id: number; cevap: KmOlcumCevabi | null; bekliyor: boolean }
export function cevapDurumlari(db: Db, idler: readonly number[]): Promise<CevapDurumu[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT o.id::int AS id, (SELECT c.cevap FROM kalite_merkezi_olcum_cevabi c WHERE c.olcum_id = o.id) AS cevap, (${BEKLEYEN}) IS TRUE AS bekliyor
       FROM kalite_merkezi_olcum o WHERE o.id = ANY($1::bigint[])`, [idler]);
}

// Karar ekranında görünen düşürülmüş değerler: karar verilmemiş işin ölçümleri, eskiden yeniye. İlk parçada başka opun numunesi sayılmaz.
export interface YanlisYazim { balonId: number; deger: string | null; nitel: 'gecer' | 'gecmez' | null; kisiId: number; zaman: string }
export function yanlisYazimlar(db: Db, g: { numuneId: number } | { uretimEmriId: number; opNo: number }): Promise<YanlisYazim[]> {
  const [sart, p] = 'numuneId' in g ? ['o.numune_id = $1', [g.numuneId]] : ['o.uretim_emri_id = $1 AND (n.id IS NULL OR n.op_no = $2)', [g.uretimEmriId, g.opNo]];
  return db.sorgu(
    `SELECT o.balon_id AS "balonId", o.deger::text AS deger, o.nitel, o.kisi_id AS "kisiId", ${zamanMetni('o.zaman')} AS zaman
       FROM kalite_merkezi_olcum o JOIN kalite_merkezi_olcum_cevabi c ON c.olcum_id = o.id AND c.cevap = 'yanlis-yazim'
       LEFT JOIN kalite_merkezi_numune n ON n.id = o.numune_id
      WHERE ${sart} AND NOT ${KARARLI} ORDER BY o.id`, p);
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
