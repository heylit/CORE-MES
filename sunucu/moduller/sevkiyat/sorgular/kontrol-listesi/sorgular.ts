import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KontrolMaddesi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import { BIZIM_ARAC, FIRMA_ALDI } from '../../sorgular.ts';

export const maddeKilidi = (db: Db): Promise<void> => islemKilidiAl(db, 'sevkiyat-kontrol-maddeleri');
export const etkinMaddeler = (db: Db): Promise<KontrolMaddesi[]> =>
  db.sorgu<KontrolMaddesi>('SELECT id, metin FROM sevkiyat_kontrol_maddesi WHERE kaldirildi IS NULL ORDER BY sira, id');
export async function maddeleriYaz(db: Db, kisiId: number, f: { kalan: { id: number; sira: number }[]; yeni: { metin: string; sira: number }[]; kaldirilan: number[] }): Promise<void> {
  if (f.kaldirilan.length > 0) await db.sorgu('UPDATE sevkiyat_kontrol_maddesi SET kaldirildi = now(), kaldiran_kisi_id = $2 WHERE id = ANY($1::int[])', [f.kaldirilan, kisiId]);
  if (f.kalan.length > 0) {
    await db.sorgu('UPDATE sevkiyat_kontrol_maddesi m SET sira = x.sira FROM unnest($1::int[], $2::int[]) AS x(id, sira) WHERE m.id = x.id AND m.sira <> x.sira',
      [f.kalan.map((k) => k.id), f.kalan.map((k) => k.sira)]);
  }
  if (f.yeni.length > 0) {
    await db.sorgu('INSERT INTO sevkiyat_kontrol_maddesi (metin, sira, ekleyen_kisi_id) SELECT x.metin, x.sira, $3 FROM unnest($1::text[], $2::int[]) AS x(metin, sira)',
      [f.yeni.map((m) => m.metin), f.yeni.map((m) => m.sira), kisiId]);
  }
}

export interface KontrolKaydiYazisi {
  anahtar: string; gun: string; maddeler: { metin: string; isaretli: boolean }[]; eksik: number; not: string | null; kisiId: number; teslimdenSonra: boolean;
  isIdleri: readonly number[]; kalemIdleri: readonly number[];
}
export async function kontrolKaydiEkle(db: Db, k: KontrolKaydiYazisi): Promise<void> {
  const { id } = (await db.tek<{ id: string }>(
    `INSERT INTO sevkiyat_kontrol_kaydi (anahtar, sefer_gunu, maddeler, eksik, not_metni, kisi_id, teslimden_sonra)
     VALUES ($1, $2::date, $3::jsonb, $4, $5, $6, $7) RETURNING id::text AS id`,
    [k.anahtar, k.gun, JSON.stringify(k.maddeler), k.eksik, k.not, k.kisiId, k.teslimdenSonra]))!;
  await db.sorgu(
    `INSERT INTO sevkiyat_kontrol_bagi (kayit_id, is_id, kalem_id)
     SELECT $1::bigint, x, NULL::int FROM unnest($2::int[]) AS x UNION ALL SELECT $1::bigint, NULL::int, x FROM unnest($3::int[]) AS x`,
    [id, [...k.isIdleri], [...k.kalemIdleri]]);
}

export interface KontrolDurumuSatiri {
  isId: number | null; kalemId: number | null; anahtar: string; eksik: number | null; maddeler: { metin: string; isaretli: boolean }[] | null;
  gun: string; not: string | null; kisiId: number | null; zaman: string | null; teslimdenSonra: boolean | null;
}
const TESIS_GUNU = (z: string): string => `(${z} AT TIME ZONE 'Europe/Istanbul')::date`;
// Haberi kapanmamış teslimlerin işleri ve kalemleri.
export const acikHaberliler = (db: Db): Promise<{ isId: number | null; kalemId: number | null }[]> =>
  db.sorgu(
    `WITH a AS (SELECT anahtar FROM sevkiyat_kontrol_haberi WHERE kapandi IS NULL)
     SELECT g.is_id AS "isId", g.kalem_id AS "kalemId" FROM a JOIN sevkiyat_kontrol_kaydi k USING (anahtar) JOIN sevkiyat_kontrol_bagi g ON g.kayit_id = k.id
     UNION SELECT l.is_id, l.kalem_id FROM a JOIN sevkiyat_kontrol_listesiz l USING (anahtar)`);

// Geçerli kayıt, bugünkü sefer gününe ait son kayıttır: iş başka güne kalınca ya da yapılamayıp dönünce eski liste sayılmaz. Kapıdan alımda
// kayıt kalemin bugünkü çıkışından öncekiyse (çıkış geri alınıp yeniden yapılmış) sayılmaz.
const durumSorgusu = (isKosulu: string, kalemKosulu: string): string => `
  WITH h AS (
    SELECT i.id AS is_id, NULL::int AS kalem_id, i.tarih AS gun,
           (SELECT max(d.sonuc_zamani) FROM sevkiyat_plan_duragi d WHERE d.is_id = i.id AND d.sonuc = 'yapilamadi') AS en_az
      FROM sevkiyat_isi i WHERE i.iptal_edildi IS NULL AND i.durum IN ('yolda', 'tamamlandi') AND ${isKosulu}
    UNION ALL
    SELECT NULL::int, b.id, ${TESIS_GUNU('b.depo_zamani')}, b.depo_zamani FROM sevkiyat_bekleyen b WHERE ${FIRMA_ALDI} AND ${kalemKosulu})
  SELECT h.is_id AS "isId", h.kalem_id AS "kalemId", COALESCE(k.anahtar, l.anahtar) AS anahtar, h.gun::text AS gun, k.eksik, k.maddeler, k.not_metni AS "not",
         k.kisi_id AS "kisiId", ${zamanMetni('k.zaman')} AS zaman, k.teslimden_sonra AS "teslimdenSonra"
    FROM h
    LEFT JOIN LATERAL (
      SELECT k.* FROM sevkiyat_kontrol_bagi g JOIN sevkiyat_kontrol_kaydi k ON k.id = g.kayit_id
       WHERE (g.is_id = h.is_id OR g.kalem_id = h.kalem_id) AND k.sefer_gunu = h.gun AND (h.en_az IS NULL OR k.zaman >= h.en_az)
       ORDER BY k.id DESC LIMIT 1) k ON true
    LEFT JOIN sevkiyat_kontrol_listesiz l ON l.is_id = h.is_id OR l.kalem_id = h.kalem_id
   WHERE k.id IS NOT NULL OR l.id IS NOT NULL
   ORDER BY h.is_id, h.kalem_id`;
// İş, sefer gününe ya da teslim edildiği güne göre gelir: Sevkiyat işleri biten işi teslim gününde gösterir.
export const araliktakiDurumlar = (db: Db, baslangic: string, bitis: string): Promise<KontrolDurumuSatiri[]> =>
  db.sorgu<KontrolDurumuSatiri>(durumSorgusu(
    `(i.tarih BETWEEN $1::date AND $2::date OR (i.durum = 'tamamlandi' AND ${TESIS_GUNU('i.durum_zamani')} BETWEEN $1::date AND $2::date))`,
    `${TESIS_GUNU('b.depo_zamani')} BETWEEN $1::date AND $2::date`), [baslangic, bitis]);
export const kontrolDurumlari = (db: Db, isIdleri: readonly number[], kalemIdleri: readonly number[]): Promise<KontrolDurumuSatiri[]> =>
  db.sorgu<KontrolDurumuSatiri>(durumSorgusu('i.id = ANY($1::int[])', 'b.id = ANY($2::int[])'), [[...isIdleri], [...kalemIdleri]]);
export const anahtarinKayitlari = (db: Db, anahtar: string): Promise<{ isId: number | null; kalemId: number | null }[]> =>
  db.sorgu(
    `SELECT g.is_id AS "isId", g.kalem_id AS "kalemId" FROM sevkiyat_kontrol_bagi g JOIN sevkiyat_kontrol_kaydi k ON k.id = g.kayit_id WHERE k.anahtar = $1
     UNION SELECT is_id, kalem_id FROM sevkiyat_kontrol_listesiz WHERE anahtar = $1`, [anahtar]);

export const listesizYaz = (db: Db, anahtar: string, h: { isId: number | null; kalemId: number | null }): Promise<unknown> =>
  db.sorgu('INSERT INTO sevkiyat_kontrol_listesiz (anahtar, is_id, kalem_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [anahtar, h.isId, h.kalemId]);
export const listesiziSil = (db: Db, h: { isId: number | null; kalemId: number | null }): Promise<unknown> =>
  db.sorgu('DELETE FROM sevkiyat_kontrol_listesiz WHERE is_id = $1 OR kalem_id = $2', [h.isId, h.kalemId]);

// Dönen true ise haber yeni açıldı (ya da kapanmışken yeniden açıldı); açık haber ikinci kez bildirilmez.
export const haberAc = async (db: Db, anahtar: string): Promise<boolean> =>
  (await db.tek<{ anahtar: string }>(
    `INSERT INTO sevkiyat_kontrol_haberi AS x (anahtar) VALUES ($1)
     ON CONFLICT (anahtar) DO UPDATE SET acildi = now(), kapandi = NULL WHERE x.kapandi IS NOT NULL RETURNING anahtar`, [anahtar])) !== null;
export const haberKapat = async (db: Db, anahtar: string): Promise<boolean> =>
  (await db.tek<{ anahtar: string }>('UPDATE sevkiyat_kontrol_haberi SET kapandi = now() WHERE anahtar = $1 AND kapandi IS NULL RETURNING anahtar', [anahtar])) !== null;

export interface KontrolKalemi { id: number; kaynak: string; uretimEmriId: number | null; firmaId: number | null; gun: string; bizimArac: boolean }
// Araç planı olmadan çıkmış kalemler. kilitle: listesi yazılırken çıkışın geri alınması bekler.
export const alinanKalemler = (db: Db, idler: readonly number[], kilitle = false): Promise<KontrolKalemi[]> =>
  db.sorgu<KontrolKalemi>(
    `SELECT b.id, b.kaynak, b.uretim_emri_id AS "uretimEmriId", b.firma_id AS "firmaId", ${TESIS_GUNU('b.depo_zamani')}::text AS gun, ${BIZIM_ARAC}
       FROM sevkiyat_bekleyen b WHERE b.id = ANY($1::int[]) AND ${FIRMA_ALDI} ORDER BY b.id ${kilitle ? 'FOR UPDATE' : ''}`, [[...idler]]);
// Çıkışında liste sorulan kalem: araç planında olmayan gidiş.
export const kapidanGiden = (db: Db, kalemId: number): Promise<Omit<KontrolKalemi, 'gun' | 'bizimArac'>[]> =>
  db.sorgu(
    `SELECT id, kaynak, uretim_emri_id AS "uretimEmriId", firma_id AS "firmaId" FROM sevkiyat_bekleyen
      WHERE id = $1 AND is_id IS NULL AND yon = 'gidis' AND kaldirildi IS NULL`, [kalemId]);
// Haberde yazılacak yer: giden malın noktası (aktarmada alış) ve irsaliyesi.
export const islerinYerleri = (db: Db, isIdleri: readonly number[]): Promise<{ durak: string | null; firmaId: number | null; belgeNo: string | null }[]> =>
  db.sorgu(
    `SELECT n.ad AS durak, COALESCE(b.firma_id, n.firma_id) AS "firmaId", i.belge_no AS "belgeNo" FROM sevkiyat_isi i
       LEFT JOIN sevkiyat_noktasi n ON n.id = CASE WHEN i.tur = 'aktarma' THEN i.alis_noktasi_id ELSE i.birakis_noktasi_id END
       LEFT JOIN LATERAL (SELECT firma_id FROM sevkiyat_bekleyen WHERE is_id = i.id ORDER BY id LIMIT 1) b ON true
      WHERE i.id = ANY($1::int[]) ORDER BY i.id`, [[...isIdleri]]);
// İşin listesinin sorulduğu durak: aktarmada malın yüklendiği alış, ötekilerde bırakış. aracId null: iş plansız kapatılmıştır (ya da son
// onaylı planında yapılamamış, sonra elle kapatılmıştır); durağı yoktur.
export interface KontrolIsi {
  id: number; tur: 'teslimat' | 'alim' | 'aktarma'; durum: string; tarih: string; noktaId: number | null; aracId: number | null; seferNo: number | null;
  // Evrak ve araç işinde kontrol edilecek mal yoktur.
  malsiz: boolean;
}
export const kontrolIsleri = (db: Db, idler: readonly number[]): Promise<KontrolIsi[]> =>
  db.sorgu<KontrolIsi>(
    `SELECT i.id, i.tur, i.durum, to_char(i.tarih, 'YYYY-MM-DD') AS tarih, CASE WHEN i.tur = 'aktarma' THEN i.alis_noktasi_id ELSE i.birakis_noktasi_id END AS "noktaId",
            durak.arac_id AS "aracId", durak.sefer_no AS "seferNo",
            EXISTS (SELECT 1 FROM sevkiyat_bekleyen b WHERE b.is_id = i.id AND b.elle_turu IN ('evrak', 'arac')) AS malsiz
       FROM sevkiyat_isi i LEFT JOIN LATERAL (
            SELECT d.arac_id, d.sefer_no FROM sevkiyat_plan_duragi d JOIN sevkiyat_plani p ON p.id = d.plan_id
               JOIN sevkiyat_plan_araci pa ON pa.plan_id = d.plan_id AND pa.arac_id = d.arac_id AND pa.sefer_no = d.sefer_no
              WHERE d.is_id = i.id AND (p.onaylandi IS NOT NULL OR pa.onaylandi IS NOT NULL) AND p.tarih = i.tarih AND d.sonuc IS DISTINCT FROM 'yapilamadi' LIMIT 1) durak ON true
      WHERE i.id = ANY($1::int[]) AND i.iptal_edildi IS NULL ORDER BY i.id`, [[...idler]]);
