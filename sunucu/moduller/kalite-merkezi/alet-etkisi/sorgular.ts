import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

export interface EtkiAraligi { kayitId: number; aletId: number; tarih: string; oncekiUygun: string | null; sonrakiUygun: string | null }
export interface EtkiSayimi {
  kayitId: number; olcum: number; aletsiz: number; izsiz: number; sonOlcumId: number | null;
  gerekce: string | null; kisiId: number | null; zaman: string | null;
}

// Aralığın uç günleri tesisin saatiyle bütündür. Aletin ölçümleri sonraki uygun kayda kadar şüphelidir: uygunsuz sonuç geç girilirse aradaki
// ölçümler de alınmıştır. Aletsiz ölçüm yalnız uygunsuz güne kadar sayılır, yoksa liste her gün büyürdü. CMM'nin aleti kendisidir, aletsiz sayılmaz.
const GUN_BASI = (gun: string) => `(${gun}::timestamp AT TIME ZONE 'Europe/Istanbul')`;
const ARALIKLAR = `unnest($1::int[], $2::int[], $3::date[], $4::date[], $5::date[]) AS a(kayit_id, alet_id, tarih, onceki, sonraki)`;
const BASTAN = `(a.onceki IS NULL OR o.zaman >= ${GUN_BASI('a.onceki')})`;
// Karar, verildiği andaki aralığın başından öncesini örtmez: önceki uygun kayıt sonradan iptal edilirse aralık geriye uzar.
const KARARLI = (ek: string) => `EXISTS (SELECT 1 FROM kalite_merkezi_alet_etkisi_karari e WHERE e.kalibrasyon_kaydi_id = a.kayit_id
    AND (e.onceki_uygun IS NULL OR o.zaman >= ${GUN_BASI('e.onceki_uygun')})${ek})`;
const ALETLI = `(o.olcu_aleti_id = a.alet_id AND ${BASTAN} AND (a.sonraki IS NULL OR o.zaman < ${GUN_BASI('(a.sonraki + 1)')}) AND NOT ${KARARLI(' AND o.id <= e.son_olcum_id')})`;
// Önceki uygun kaydı olmayan alette aletsiz ölçüm sayılmaz: aralığın başı bilinmez, bütün geçmiş sayılırdı. Karar verilmiş aralıkta sonra gelen
// aletsiz ölçüm de sayılmaz: alet seçmek zorunlu değildir, her aletsiz ölçüm işi yeniden açardı.
const ALETSIZ = `(o.olcu_aleti_id IS NULL AND o.kaynak <> 'cmm' AND a.onceki IS NOT NULL AND o.zaman >= ${GUN_BASI('a.onceki')} AND o.zaman < ${GUN_BASI('(a.tarih + 1)')} AND NOT ${KARARLI('')})`;
const ETKIDEN = `(${ALETLI} OR (o.iz_tutuldu AND ${ALETSIZ}))`;
const parametreler = (a: readonly EtkiAraligi[]) => [a.map((x) => x.kayitId), a.map((x) => x.aletId), a.map((x) => x.tarih), a.map((x) => x.oncekiUygun), a.map((x) => x.sonrakiUygun)];

export function etkiSayimlari(db: Db, araliklar: readonly EtkiAraligi[]): Promise<EtkiSayimi[]> {
  return db.sorgu(
    `SELECT a.kayit_id AS "kayitId", x.olcum, y.aletsiz, y.izsiz, greatest(x.son, y.son)::int AS "sonOlcumId",
            k.gerekce, k.kisi_id AS "kisiId", ${zamanMetni('k.zaman')} AS zaman
       FROM ${ARALIKLAR}
       LEFT JOIN LATERAL (SELECT gerekce, kisi_id, zaman FROM kalite_merkezi_alet_etkisi_karari
         WHERE kalibrasyon_kaydi_id = a.kayit_id ORDER BY id DESC LIMIT 1) k ON true
       CROSS JOIN LATERAL (SELECT count(*)::int AS olcum, max(o.id) AS son FROM kalite_merkezi_olcum o WHERE ${ALETLI}) x
       CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE o.iz_tutuldu)::int AS aletsiz, count(*) FILTER (WHERE o.iz_tutuldu IS NULL)::int AS izsiz,
           max(o.id) FILTER (WHERE o.iz_tutuldu) AS son FROM kalite_merkezi_olcum o WHERE ${ALETSIZ}) y`,
    parametreler(araliklar),
  );
}

// Verilen emirlerin, uygunsuz çıkan aletle alınmış ve kararı verilmemiş ölçümleri; aletsiz ölçüm sayılmaz, hangi aletle alındığı bilinmez.
export function emirlerinEtkisi(db: Db, araliklar: readonly EtkiAraligi[], emirIdler: readonly number[]): Promise<{ kayitId: number; olcum: number }[]> {
  return db.sorgu(
    `SELECT a.kayit_id AS "kayitId", count(*)::int AS olcum FROM ${ARALIKLAR} JOIN kalite_merkezi_olcum o ON o.uretim_emri_id = ANY($6::int[]) AND ${ALETLI}
      GROUP BY a.kayit_id ORDER BY a.kayit_id`, [...parametreler(araliklar), emirIdler]);
}

export interface EtkiOlcumu {
  id: number; aletli: boolean; uretimEmriId: number; balonNo: number; nominal: string; deger: string | null; nitel: 'gecer' | 'gecmez' | null;
  uygun: boolean; kaynak: 'operator' | 'kalite' | 'cmm'; kisiId: number; zaman: string;
}
export function etkiOlcumleri(db: Db, aralik: EtkiAraligi, sinir: number): Promise<EtkiOlcumu[]> {
  return db.sorgu(
    `SELECT o.id::int AS id, o.olcu_aleti_id IS NOT NULL AS aletli, o.uretim_emri_id AS "uretimEmriId", b.no AS "balonNo", b.nominal,
            o.deger::text AS deger, o.nitel, o.uygun, o.kaynak, o.kisi_id AS "kisiId", ${zamanMetni('o.zaman')} AS zaman
       FROM ${ARALIKLAR}
       JOIN kalite_merkezi_olcum o ON ${ETKIDEN}
       JOIN kalite_merkezi_balon b ON b.id = o.balon_id
      ORDER BY o.olcu_aleti_id IS NULL, o.uygun, o.zaman DESC, o.id DESC LIMIT $6`,
    [...parametreler([aralik]), sinir],
  );
}

// Kişinin gördüğü son ölçüm bu etkinin henüz karara bağlanmamış ölçümlerinden olmalı.
export async function olcumEtkidenMi(db: Db, aralik: EtkiAraligi, olcumId: number): Promise<boolean> {
  return (await db.tek(
    `SELECT 1 AS var FROM ${ARALIKLAR} JOIN kalite_merkezi_olcum o ON o.id = $6 AND ${ETKIDEN}`,
    [...parametreler([aralik]), olcumId],
  )) !== null;
}

// Aynı görüntüye ikinci karar yazılmaz.
export async function kararEkle(db: Db, g: { kayitId: number; sonOlcumId: number; oncekiUygun: string | null; gerekce: string; kisiId: number }): Promise<boolean> {
  return (await db.tek(
    `INSERT INTO kalite_merkezi_alet_etkisi_karari (kalibrasyon_kaydi_id, son_olcum_id, onceki_uygun, gerekce, kisi_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (kalibrasyon_kaydi_id, son_olcum_id) DO NOTHING RETURNING id`,
    [g.kayitId, g.sonOlcumId, g.oncekiUygun, g.gerekce, g.kisiId],
  )) !== null;
}
