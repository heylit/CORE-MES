import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

export interface EtkiAraligi { kayitId: number; aletId: number; tarih: string; oncekiUygun: string | null }
export interface EtkiSayimi {
  kayitId: number; olcum: number; aletsiz: number; izsiz: number; sonOlcumId: number | null;
  gerekce: string | null; kisiId: number | null; zaman: string | null;
}

// Aralığın iki günü de tesisin saatiyle bütündür. CMM'nin aleti kendisidir, aletsiz sayılmaz.
// Karardan sonra yalnız bu aletle yazılan ölçüm sayılır: alet seçmek zorunlu değildir, gün içinde her aletsiz ölçüm işi yeniden açardı.
const GUN_BASI = (gun: string) => `(${gun}::timestamp AT TIME ZONE 'Europe/Istanbul')`;
const ARALIKLAR = `unnest($1::int[], $2::int[], $3::date[], $4::date[]) AS a(kayit_id, alet_id, tarih, onceki)`;
const ARALIKTA = `(a.onceki IS NULL OR o.zaman >= ${GUN_BASI('a.onceki')}) AND o.zaman < ${GUN_BASI('(a.tarih + 1)')} AND o.id > coalesce(k.son_olcum_id, 0)`;
const SON_KARAR = `LEFT JOIN LATERAL (SELECT son_olcum_id, gerekce, kisi_id, zaman FROM kalite_merkezi_alet_etkisi_karari
    WHERE kalibrasyon_kaydi_id = a.kayit_id ORDER BY son_olcum_id DESC LIMIT 1) k ON true`;
const ETKIDEN = `(o.olcu_aleti_id = a.alet_id OR (o.olcu_aleti_id IS NULL AND o.kaynak <> 'cmm' AND o.iz_tutuldu AND a.onceki IS NOT NULL AND k.son_olcum_id IS NULL))`;
const parametreler = (a: readonly EtkiAraligi[]) => [a.map((x) => x.kayitId), a.map((x) => x.aletId), a.map((x) => x.tarih), a.map((x) => x.oncekiUygun)];

// Önceki uygun kaydı olmayan alette aletsiz ölçüm sayılmaz: aralığın başı bilinmez, bütün geçmiş sayılırdı.
export function etkiSayimlari(db: Db, araliklar: readonly EtkiAraligi[]): Promise<EtkiSayimi[]> {
  return db.sorgu(
    `SELECT a.kayit_id AS "kayitId", x.olcum, y.aletsiz, y.izsiz, greatest(x.son, y.son)::int AS "sonOlcumId",
            k.gerekce, k.kisi_id AS "kisiId", ${zamanMetni('k.zaman')} AS zaman
       FROM ${ARALIKLAR} ${SON_KARAR}
       CROSS JOIN LATERAL (SELECT count(*)::int AS olcum, max(o.id) AS son FROM kalite_merkezi_olcum o
         WHERE o.olcu_aleti_id = a.alet_id AND ${ARALIKTA}) x
       CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE o.iz_tutuldu)::int AS aletsiz, count(*) FILTER (WHERE o.iz_tutuldu IS NULL)::int AS izsiz,
           max(o.id) FILTER (WHERE o.iz_tutuldu) AS son FROM kalite_merkezi_olcum o
         WHERE o.olcu_aleti_id IS NULL AND o.kaynak <> 'cmm' AND a.onceki IS NOT NULL AND k.son_olcum_id IS NULL AND ${ARALIKTA}) y`,
    parametreler(araliklar),
  );
}

export interface EtkiOlcumu {
  id: number; aletli: boolean; uretimEmriId: number; balonNo: number; nominal: string; deger: string | null; nitel: 'gecer' | 'gecmez' | null;
  uygun: boolean; kaynak: 'operator' | 'kalite' | 'cmm'; kisiId: number; zaman: string;
}
export function etkiOlcumleri(db: Db, aralik: EtkiAraligi, sinir: number): Promise<EtkiOlcumu[]> {
  return db.sorgu(
    `SELECT o.id::int AS id, o.olcu_aleti_id IS NOT NULL AS aletli, o.uretim_emri_id AS "uretimEmriId", b.no AS "balonNo", b.nominal,
            o.deger::text AS deger, o.nitel, o.uygun, o.kaynak, o.kisi_id AS "kisiId", ${zamanMetni('o.zaman')} AS zaman
       FROM ${ARALIKLAR} ${SON_KARAR}
       JOIN kalite_merkezi_olcum o ON ${ARALIKTA}
        AND ${ETKIDEN}
       JOIN kalite_merkezi_balon b ON b.id = o.balon_id
      ORDER BY o.olcu_aleti_id IS NULL, o.uygun, o.zaman DESC, o.id DESC LIMIT $5`,
    [...parametreler([aralik]), sinir],
  );
}

// Kişinin gördüğü son ölçüm bu etkinin henüz karara bağlanmamış ölçümlerinden olmalı.
export async function olcumEtkidenMi(db: Db, aralik: EtkiAraligi, olcumId: number): Promise<boolean> {
  return (await db.tek(
    `SELECT 1 AS var FROM ${ARALIKLAR} ${SON_KARAR} JOIN kalite_merkezi_olcum o ON o.id = $5 AND ${ARALIKTA}
        AND ${ETKIDEN}`,
    [...parametreler([aralik]), olcumId],
  )) !== null;
}

// Aynı görüntüye ikinci karar yazılmaz.
export async function kararEkle(db: Db, g: { kayitId: number; sonOlcumId: number; gerekce: string; kisiId: number }): Promise<boolean> {
  return (await db.tek(
    `INSERT INTO kalite_merkezi_alet_etkisi_karari (kalibrasyon_kaydi_id, son_olcum_id, gerekce, kisi_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (kalibrasyon_kaydi_id, son_olcum_id) DO NOTHING RETURNING id`,
    [g.kayitId, g.sonOlcumId, g.gerekce, g.kisiId],
  )) !== null;
}
