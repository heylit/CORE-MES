import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KmKaliteBilgisi, KmKaliteBilgisiAlanlari } from '#paylasilan/sozlesme/kalite-merkezi-td-kalite-bilgisi.ts';

// 4524 D3: tedarikçi kalite bilgisi (kalite_merkezi_td_kalite_bilgisi) ve kopyalanan eski kayıtların defteri.
const SECIM = `b.kritiklik, b.yetkili_distributor AS "yetkiliDistributor", b.sertifikalar, b.sertifika_bitisi::text AS "sertifikaBitisi",
  b.son_denetim::text AS "sonDenetim", b.kalite_irtibati AS "kaliteIrtibati", b.flow_down_notu AS "flowDownNotu", b.kaynak, b.kisi_id AS "kisiId", ${zamanMetni('b.zaman')} AS zaman, b.surum`;

// Kişi adı servis katmanında kisiler/disari.ts'ten eklenir (kural m).
export function bilgi(db: Db, firmaId: number): Promise<Omit<KmKaliteBilgisi, 'kisiAdi'> | null> {
  return db.tek(`SELECT ${SECIM} FROM kalite_merkezi_td_kalite_bilgisi b WHERE b.firma_id = $1`, [firmaId]);
}

// Onaylı listenin firma geneli alanları için: satırı olan bütün firmalar.
export function bilgiler(db: Db): Promise<(KmKaliteBilgisiAlanlari & { firmaId: number })[]> {
  return db.sorgu(
    `SELECT firma_id AS "firmaId", kritiklik, yetkili_distributor AS "yetkiliDistributor", sertifikalar, sertifika_bitisi::text AS "sertifikaBitisi",
            son_denetim::text AS "sonDenetim", kalite_irtibati AS "kaliteIrtibati", flow_down_notu AS "flowDownNotu"
     FROM kalite_merkezi_td_kalite_bilgisi ORDER BY firma_id`,
  );
}

export function eskiKayitlar(db: Db, firmaId: number): Promise<{ kimlik: string; ad: string }[]> {
  return db.sorgu(
    `SELECT k.kayit_kimligi AS kimlik, coalesce(nullif(btrim(b.govde->>'kod'), ''), nullif(btrim(b.govde->>'ad'), ''), k.kayit_kimligi) AS ad
     FROM kalite_merkezi_td_kalite_bilgisi_kaynagi k
     LEFT JOIN kalite_merkezi_belge b ON b.koleksiyon = 'sup' AND b.kimlik = k.kayit_kimligi
     WHERE k.firma_id = $1 ORDER BY k.kayit_kimligi`,
    [firmaId],
  );
}

export async function kopyalandiMi(db: Db, kimlik: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM kalite_merkezi_td_kalite_bilgisi_kaynagi WHERE kayit_kimligi = $1 LIMIT 1', [kimlik])) !== null;
}

const DEGERLER = (a: KmKaliteBilgisiAlanlari) =>
  [a.kritiklik, a.yetkiliDistributor, a.sertifikalar, a.sertifikaBitisi, a.sonDenetim, a.kaliteIrtibati, a.flowDownNotu];

// İlk kayıt: satır yoksa eklenir; varsa null döner (araya başkası girdi, 409).
export async function ekle(db: Db, firmaId: number, a: KmKaliteBilgisiAlanlari, kisiId: number, kaynak: 'elle' | 'gecis' = 'elle'): Promise<number | null> {
  const r = await db.tek<{ surum: number }>(
    `INSERT INTO kalite_merkezi_td_kalite_bilgisi
       (firma_id, kritiklik, yetkili_distributor, sertifikalar, sertifika_bitisi, son_denetim, kalite_irtibati, flow_down_notu, kaynak, kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $10, $9) ON CONFLICT (firma_id) DO NOTHING RETURNING surum`,
    [firmaId, ...DEGERLER(a), kisiId, kaynak],
  );
  return r?.surum ?? null;
}

// Sürümlü güncelleme; sürüm tutmazsa null (409).
export async function guncelle(db: Db, firmaId: number, a: KmKaliteBilgisiAlanlari, kisiId: number, surum: number): Promise<number | null> {
  const r = await db.tek<{ surum: number }>(
    `UPDATE kalite_merkezi_td_kalite_bilgisi SET kritiklik = $2, yetkili_distributor = $3, sertifikalar = $4, sertifika_bitisi = $5, son_denetim = $6,
       kalite_irtibati = $7, flow_down_notu = $8, kaynak = 'elle', kisi_id = $9, zaman = clock_timestamp(), surum = surum + 1
     WHERE firma_id = $1 AND surum = $10 RETURNING surum`,
    [firmaId, ...DEGERLER(a), kisiId, surum],
  );
  return r?.surum ?? null;
}

export async function satirVarMi(db: Db, firmaId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM kalite_merkezi_td_kalite_bilgisi WHERE firma_id = $1', [firmaId])) !== null;
}

export async function kaynakEkle(db: Db, kimlik: string, firmaId: number): Promise<void> {
  await db.sorgu('INSERT INTO kalite_merkezi_td_kalite_bilgisi_kaynagi (kayit_kimligi, firma_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kimlik, firmaId]);
}
