import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { malzemeKartiIzParametreleri, type MalzemeKartiAnahtari, type MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';
import { DEPOSUZ_ELLE_TURLERI } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { ElleTuru, Tasima } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { DonusKalemi } from './kurallar.ts';
import type { DurakPaleti } from '#paylasilan/sozlesme/sevkiyat.ts';

// Saatler "SS:DD" metni, numeric alanlar metin, tarih "YYYY-AA-GG" döner; dönüşüm burada, kural serviste.

export interface NoktaSatiri {
  id: number; ad: string; tur: string; enlem: string; boylam: string; adres: string | null; durakSuresiDakika: number; aktif: boolean;
  firmaId: number | null; adresId: number | null; surum: number; elleKilometre: string | null; elleDakika: number | null;
}
const NOKTA_ALANLARI = `id, ad, tur, enlem, boylam, adres, durak_suresi_dakika AS "durakSuresiDakika", aktif, firma_id AS "firmaId", adres_id AS "adresId", surum, elle_kilometre AS "elleKilometre", elle_dakika AS "elleDakika"`;

export function noktalariGetir(db: Db): Promise<NoktaSatiri[]> {
  return db.sorgu<NoktaSatiri>(`SELECT ${NOKTA_ALANLARI} FROM sevkiyat_noktasi ORDER BY aktif DESC, (tur = 'fabrika') DESC, ad`);
}
export function noktaGetir(db: Db, id: number): Promise<NoktaSatiri | null> {
  return db.tek<NoktaSatiri>(`SELECT ${NOKTA_ALANLARI} FROM sevkiyat_noktasi WHERE id = $1`, [id]);
}
export function aktifFabrikaGetir(db: Db): Promise<NoktaSatiri | null> {
  return db.tek<NoktaSatiri>(`SELECT ${NOKTA_ALANLARI} FROM sevkiyat_noktasi WHERE tur = 'fabrika' AND aktif`);
}
export interface NoktaYazisi {
  ad: string; tur: string; enlem: number; boylam: number; adres: string | null; durakSuresiDakika: number; firmaId: number | null; adresId?: number | null;
  elleKilometre?: number | null; elleDakika?: number | null;
}
export async function noktaEkle(db: Db, n: NoktaYazisi): Promise<NoktaSatiri> {
  const satir = await db.tek<NoktaSatiri>(
    `INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, adres, durak_suresi_dakika, firma_id, adres_id, elle_kilometre, elle_dakika)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${NOKTA_ALANLARI}`,
    [n.ad, n.tur, n.enlem, n.boylam, n.adres, n.durakSuresiDakika, n.firmaId, n.adresId ?? null, n.elleKilometre ?? null, n.elleDakika ?? null],
  );
  return satir!;
}
// Sürüm tutmazsa (arada başkası değiştirdi) satır dönmez.
export function noktaGuncelle(db: Db, id: number, surum: number, n: NoktaYazisi): Promise<NoktaSatiri | null> {
  return db.tek<NoktaSatiri>(
    `UPDATE sevkiyat_noktasi SET ad = $2, tur = $3, enlem = $4, boylam = $5, adres = $6, durak_suresi_dakika = $7, firma_id = $8, adres_id = $10,
      elle_kilometre = $11, elle_dakika = $12, surum = surum + 1
      WHERE id = $1 AND surum = $9 RETURNING ${NOKTA_ALANLARI}`,
    [id, n.ad, n.tur, n.enlem, n.boylam, n.adres, n.durakSuresiDakika, n.firmaId, surum, n.adresId ?? null, n.elleKilometre ?? null, n.elleDakika ?? null],
  );
}
// 2133-1 b: firmanın bütün noktaları (pasif dahil; adres bağı pasifte de durur).
export function firmaninButunNoktalari(db: Db, firmaId: number): Promise<NoktaSatiri[]> {
  return db.sorgu<NoktaSatiri>(`SELECT ${NOKTA_ALANLARI} FROM sevkiyat_noktasi WHERE firma_id = $1 ORDER BY aktif DESC, id`, [firmaId]);
}
export async function aktifNoktaAdiVarMi(db: Db, ad: string): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM sevkiyat_noktasi WHERE aktif AND lower(ad) = lower($1)) AS "var"', [ad]);
  return satir?.var ?? false;
}
// Kendiliğinden açılan nokta: aynı anda açılan ikinci nokta (firma ya da fabrika tekliği, ad tekliği) eklenmez, null döner.
export function otomatikNoktaEkle(db: Db, n: NoktaYazisi): Promise<NoktaSatiri | null> {
  return db.tek<NoktaSatiri>(
    `INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, adres, durak_suresi_dakika, firma_id, adres_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING ${NOKTA_ALANLARI}`,
    [n.ad, n.tur, n.enlem, n.boylam, n.adres, n.durakSuresiDakika, n.firmaId, n.adresId ?? null],
  );
}
// Kaynaktan (firma kartı, fabrika ayarı) gelen konumun kopyası; değişmeyen satıra yazılmaz, sürüm de artmaz. Yer değişince elle yazılan yol eski yerindir, silinir.
export function noktaKonumunuYaz(
  db: Db, id: number, k: { enlem: number; boylam: number; adres: string | null; adresId: number | null },
): Promise<NoktaSatiri | null> {
  return db.tek<NoktaSatiri>(
    `UPDATE sevkiyat_noktasi SET enlem = $2, boylam = $3, adres = $4, adres_id = $5, surum = surum + 1,
      elle_kilometre = CASE WHEN (enlem, boylam) = ($2::numeric(9, 6), $3::numeric(9, 6)) THEN elle_kilometre END,
      elle_dakika = CASE WHEN (enlem, boylam) = ($2::numeric(9, 6), $3::numeric(9, 6)) THEN elle_dakika END
      WHERE id = $1 AND (enlem, boylam, adres, adres_id) IS DISTINCT FROM ($2::numeric(9, 6), $3::numeric(9, 6), $4::text, $5::int)
      RETURNING ${NOKTA_ALANLARI}`,
    [id, k.enlem, k.boylam, k.adres, k.adresId],
  );
}
// Kaldırılan adrese bağlı noktanın bağı çözülür; konum ve adres son kopya olarak kalır.
export async function noktaAdresBaginiCoz(db: Db, adresId: number): Promise<void> {
  await db.sorgu('UPDATE sevkiyat_noktasi SET adres_id = NULL, surum = surum + 1 WHERE adres_id = $1', [adresId]);
}
// İptal edilmemiş bir işte alış ya da bırakış noktası mı?
export async function noktaIsteKullaniliyor(db: Db, id: number): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM sevkiyat_isi WHERE iptal_edildi IS NULL AND (alis_noktasi_id = $1 OR birakis_noktasi_id = $1)) AS "var"', [id],
  );
  return satir?.var === true;
}
// Araç onaylıysa ya da eski düzende günün bütünü onaylandıysa rotası kapalıdır. Durak (d) kendi aracının satırına (pa) seferiyle bağlanır.
const ARAC_ONAYI = '(p.onaylandi IS NOT NULL OR pa.onaylandi IS NOT NULL)';
const DURAGIN_ARACI = 'pa.plan_id = d.plan_id AND pa.arac_id = d.arac_id AND pa.sefer_no = d.sefer_no';
// Araç aynı gün yeniden çıkabilir: yazılan ve planlanan hep son seferdir, öncekiler dönmüş ve değişmezdir.
const SON_SEFER = (t: string) => `${t}.sefer_no = (SELECT max(ss.sefer_no) FROM sevkiyat_plan_araci ss WHERE ss.plan_id = ${t}.plan_id AND ss.arac_id = ${t}.arac_id)`;
const TASLAK_DURAGI = `d.plan_id = p.id AND ${DURAGIN_ARACI} AND NOT ${ARAC_ONAYI}`;

// Bugün ve sonrası için onaylı araçların ya da noktanın geçtiği günler (açık soru 12). Fabrika her rotanın
// başı ve sonudur: fabrikada, rotası olan her onaylı gün sayılır.
export async function onayliPlanTarihleri(db: Db, hedef: { aracId: number } | { noktaId: number }): Promise<string[]> {
  const satirlar = 'aracId' in hedef
    ? await db.sorgu<{ tarih: string }>(
      `SELECT DISTINCT p.tarih FROM sevkiyat_plani p JOIN sevkiyat_plan_araci pa ON pa.plan_id = p.id
        WHERE ${ARAC_ONAYI} AND p.tarih >= current_date AND pa.arac_id = $1
          AND EXISTS (SELECT 1 FROM sevkiyat_plan_duragi d WHERE ${DURAGIN_ARACI})
        ORDER BY p.tarih`, [hedef.aracId])
    : await db.sorgu<{ tarih: string }>(
      `SELECT DISTINCT p.tarih FROM sevkiyat_plani p JOIN sevkiyat_plan_duragi d ON d.plan_id = p.id JOIN sevkiyat_plan_araci pa ON ${DURAGIN_ARACI}
         LEFT JOIN sevkiyat_isi i ON i.id = d.is_id
        WHERE ${ARAC_ONAYI} AND p.tarih >= current_date
          AND (i.alis_noktasi_id = $1 OR i.birakis_noktasi_id = $1
               OR EXISTS (SELECT 1 FROM sevkiyat_noktasi n WHERE n.id = $1 AND n.tur = 'fabrika' AND n.aktif))
        ORDER BY p.tarih`, [hedef.noktaId]);
  return satirlar.map((s) => s.tarih);
}

// İdari İşler'deki aracın onaylı seferi olup işi bitmemiş günleri: bütün işlerinin sonucu girilen araç dönmüştür, sayılmaz.
export async function idariAracinOnayliGunleri(db: Db, idariAracId: number, baslangic: string, bitis: string): Promise<string[]> {
  const satirlar = await db.sorgu<{ tarih: string }>(
    `SELECT DISTINCT p.tarih FROM sevkiyat_plani p JOIN sevkiyat_plan_araci pa ON pa.plan_id = p.id JOIN sevkiyat_araci a ON a.id = pa.arac_id
      WHERE a.idari_arac_id = $1 AND ${ARAC_ONAYI} AND p.tarih BETWEEN greatest($2::date, current_date) AND $3::date
        AND EXISTS (SELECT 1 FROM sevkiyat_plan_duragi d WHERE ${DURAGIN_ARACI} AND d.is_id IS NOT NULL AND d.sonuc IS NULL)
      ORDER BY p.tarih`, [idariAracId, baslangic, bitis]);
  return satirlar.map((s) => s.tarih);
}

export function noktaPasiflestir(db: Db, id: number): Promise<NoktaSatiri | null> {
  return db.tek<NoktaSatiri>(`UPDATE sevkiyat_noktasi SET aktif = false, surum = surum + 1 WHERE id = $1 RETURNING ${NOKTA_ALANLARI}`, [id]);
}

export interface AracSatiri {
  id: number; ad: string; tur: string; plaka: string | null; kapasiteKilogram: string; kapasitePalet: number;
  musaitBaslangic: string; musaitBitis: string;
  kilometreMaliyeti: string | null; saatMaliyeti: string | null; gunlukMaliyet: string | null; idariAracId: number | null; aktif: boolean; surum: number;
}
const ARAC_ALANLARI = `id, ad, tur, plaka, kapasite_kilogram AS "kapasiteKilogram", kapasite_palet AS "kapasitePalet",
  to_char(musait_baslangic, 'HH24:MI') AS "musaitBaslangic", to_char(musait_bitis, 'HH24:MI') AS "musaitBitis",
  kilometre_maliyeti AS "kilometreMaliyeti", saat_maliyeti AS "saatMaliyeti", gunluk_maliyet AS "gunlukMaliyet", idari_arac_id AS "idariAracId", aktif, surum`;

export function araclariGetir(db: Db): Promise<AracSatiri[]> {
  return db.sorgu<AracSatiri>(`SELECT ${ARAC_ALANLARI} FROM sevkiyat_araci ORDER BY aktif DESC, ad`);
}
export function aracGetir(db: Db, id: number): Promise<AracSatiri | null> {
  return db.tek<AracSatiri>(`SELECT ${ARAC_ALANLARI} FROM sevkiyat_araci WHERE id = $1`, [id]);
}
export interface AracYazisi {
  ad: string; tur: string; plaka: string | null; kapasiteKilogram: number; kapasitePalet: number; musaitBaslangic: string; musaitBitis: string;
  kilometreMaliyeti: number | null; saatMaliyeti: number | null; gunlukMaliyet: number | null; idariAracId: number | null;
}
const aracDegerleri = (a: AracYazisi) => [a.ad, a.tur, a.plaka, a.kapasiteKilogram, a.kapasitePalet, a.musaitBaslangic, a.musaitBitis, a.kilometreMaliyeti, a.saatMaliyeti, a.gunlukMaliyet, a.idariAracId];
// Benzersiz dizinlerle (sevkiyat_araci_ad, sevkiyat_araci_plaka) aynı karşılaştırma; hangi alanın çakıştığını söylemek için.
export async function aracCakismasi(db: Db, ad: string, plaka: string | null, haricId: number | null): Promise<{ ad: boolean; plaka: boolean }> {
  return (await db.tek<{ ad: boolean; plaka: boolean }>(
    `SELECT COALESCE(bool_or(lower(ad) = lower($1)), false) AS ad, COALESCE(bool_or(plaka IS NOT NULL AND upper(plaka) = upper($2)), false) AS plaka
     FROM sevkiyat_araci WHERE aktif AND ($3::int IS NULL OR id <> $3)`,
    [ad, plaka, haricId],
  ))!;
}
// İdari aracı tutan öteki aktif aracın adı.
export async function idariAraciTutan(db: Db, idariAracId: number, haricId: number | null): Promise<string | null> {
  return (await db.tek<{ ad: string }>('SELECT ad FROM sevkiyat_araci WHERE aktif AND idari_arac_id = $1 AND id IS DISTINCT FROM $2::int', [idariAracId, haricId]))?.ad ?? null;
}
export async function aracEkle(db: Db, a: AracYazisi): Promise<AracSatiri> {
  const satir = await db.tek<AracSatiri>(
    `INSERT INTO sevkiyat_araci (ad, tur, plaka, kapasite_kilogram, kapasite_palet, musait_baslangic, musait_bitis, kilometre_maliyeti, saat_maliyeti, gunluk_maliyet, idari_arac_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING ${ARAC_ALANLARI}`,
    aracDegerleri(a),
  );
  return satir!;
}
export function aracGuncelle(db: Db, id: number, surum: number, a: AracYazisi): Promise<AracSatiri | null> {
  return db.tek<AracSatiri>(
    `UPDATE sevkiyat_araci SET ad = $2, tur = $3, plaka = $4, kapasite_kilogram = $5, kapasite_palet = $6, musait_baslangic = $7, musait_bitis = $8,
       kilometre_maliyeti = $9, saat_maliyeti = $10, gunluk_maliyet = $11, idari_arac_id = $12, surum = surum + 1 WHERE id = $1 AND surum = $13 RETURNING ${ARAC_ALANLARI}`,
    [id, ...aracDegerleri(a), surum],
  );
}
export function aracPasiflestir(db: Db, id: number): Promise<AracSatiri | null> {
  return db.tek<AracSatiri>(`UPDATE sevkiyat_araci SET aktif = false, surum = surum + 1 WHERE id = $1 RETURNING ${ARAC_ALANLARI}`, [id]);
}

export interface IsSatiri {
  id: number; tarih: string; tur: string; alisNoktasiId: number | null; birakisNoktasiId: number | null;
  agirlikKilogram: string | null; paletSayisi: number | null; durakPaleti: DurakPaleti | null; durakSuresiDakika: number | null;
  alisEnErken: string | null; alisEnGec: string | null; birakisEnErken: string | null; birakisEnGec: string | null;
  belgeNo: string | null; aciklama: string | null; sabitAracId: number | null; iptalEdildi: boolean;
  istenenTarih: string; durum: string; yapilamadiSayisi: number; sonNot: string | null; sonYapilamadiTarihi: string | null; surum: number;
}
const IS_ALANLARI = `id, tarih, tur, alis_noktasi_id AS "alisNoktasiId", birakis_noktasi_id AS "birakisNoktasiId",
  NULLIF(agirlik_kilogram, 0) AS "agirlikKilogram", palet_sayisi AS "paletSayisi",
  CASE WHEN palet_grubu IS NOT NULL THEN json_build_object('grup', palet_grubu, 'toplam', palet_grubu_toplam, 'kalem', palet_grubu_kalem) END AS "durakPaleti", durak_suresi_dakika AS "durakSuresiDakika",
  to_char(alis_en_erken, 'HH24:MI') AS "alisEnErken", to_char(alis_en_gec, 'HH24:MI') AS "alisEnGec",
  to_char(birakis_en_erken, 'HH24:MI') AS "birakisEnErken", to_char(birakis_en_gec, 'HH24:MI') AS "birakisEnGec",
  belge_no AS "belgeNo", aciklama, sabit_arac_id AS "sabitAracId", iptal_edildi IS NOT NULL AS "iptalEdildi",
  istenen_tarih AS "istenenTarih", durum, surum,
  (SELECT count(DISTINCT (d.plan_id, d.arac_id, d.sefer_no))::int FROM sevkiyat_plan_duragi d WHERE d.is_id = sevkiyat_isi.id AND d.sonuc = 'yapilamadi') AS "yapilamadiSayisi",
  (SELECT d.sonuc_notu FROM sevkiyat_plan_duragi d WHERE d.is_id = sevkiyat_isi.id AND d.sonuc = 'yapilamadi' ORDER BY d.sonuc_zamani DESC LIMIT 1) AS "sonNot",
  (SELECT max(p.tarih) FROM sevkiyat_plan_duragi d JOIN sevkiyat_plani p ON p.id = d.plan_id WHERE d.is_id = sevkiyat_isi.id AND d.sonuc = 'yapilamadi') AS "sonYapilamadiTarihi"`;

// Günün sevkiyat listesi: o günün planındaki işler, o güne kadarki havuz (geciken ve yapılamayıp dönen dahil),
// bugünden önceki bir günün taslağında unutulmuş işler ve o gün elle kapatılanlar.
export function gununIsleri(db: Db, tarih: string): Promise<IsSatiri[]> {
  return db.sorgu<IsSatiri>(
    `SELECT ${IS_ALANLARI} FROM sevkiyat_isi
      WHERE iptal_edildi IS NULL AND (
        (durum = 'havuzda' AND tarih <= $1)
        OR (durum = 'planlandi' AND tarih < LEAST($1::date, current_date))
        OR (durum = 'tamamlandi' AND tarih = $1)
        OR id IN (SELECT d.is_id FROM sevkiyat_plan_duragi d JOIN sevkiyat_plani p ON p.id = d.plan_id WHERE p.tarih = $1 AND d.is_id IS NOT NULL)
      )
      ORDER BY istenen_tarih, id`,
    [tarih],
  );
}
// İstenen günü geçmiş, henüz yola çıkmamış iş; ekranın geciken kuralı (istemci isler.ts istenenGunuGecti) aynı işi sayar.
const GECIKEN_IS = "(durum IN ('havuzda', 'planlandi') AND istenen_tarih < current_date)";
// Bekleyen: bugüne kadarki havuz (gün listesindeki gibi); gecikmiş: GECIKEN_IS.
export async function ozetSay(db: Db): Promise<{ bekleyen: number; gecikmis: number }> {
  const satir = await db.tek<{ bekleyen: number; gecikmis: number }>(
    `SELECT count(*) FILTER (WHERE durum = 'havuzda' AND tarih <= current_date)::int AS bekleyen,
            count(*) FILTER (WHERE ${GECIKEN_IS})::int AS gecikmis
       FROM sevkiyat_isi WHERE iptal_edildi IS NULL`,
  );
  return satir!;
}
export function isGetir(db: Db, id: number): Promise<IsSatiri | null> {
  return db.tek<IsSatiri>(`SELECT ${IS_ALANLARI} FROM sevkiyat_isi WHERE id = $1`, [id]);
}
// Durum değişimi ve iptal işi kilitleyip yeniden okur: aynı işe aynı anda gelen ikinci komut ilkinin sonucunu görür (stok iki kez düşmez).
export function isKilitle(db: Db, id: number): Promise<IsSatiri | null> {
  return db.tek<IsSatiri>(`SELECT ${IS_ALANLARI} FROM sevkiyat_isi WHERE id = $1 FOR UPDATE`, [id]);
}
export interface IsYazisi {
  tarih: string; istenenTarih?: string; tur: string; alisNoktasiId: number | null; birakisNoktasiId: number | null; agirlikKilogram: number | null; paletSayisi: number | null;
  durakSuresiDakika: number | null; alisEnErken: string | null; alisEnGec: string | null; birakisEnErken: string | null; birakisEnGec: string | null;
  belgeNo: string | null; aciklama: string | null; sabitAracId: number | null;
}
// Sıfır kiloluk yük yoktur; sıfır yazılan ağırlık bilinmiyor diye saklanır.
const isDegerleri = (i: IsYazisi) => [i.tarih, i.istenenTarih ?? i.tarih, i.tur, i.alisNoktasiId, i.birakisNoktasiId, i.agirlikKilogram || null, i.paletSayisi, i.durakSuresiDakika,
  i.alisEnErken, i.alisEnGec, i.birakisEnErken, i.birakisEnGec, i.belgeNo, i.aciklama, i.sabitAracId];
export async function isEkle(db: Db, i: IsYazisi): Promise<IsSatiri> {
  const satir = await db.tek<IsSatiri>(
    `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, alis_noktasi_id, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, durak_suresi_dakika,
       alis_en_erken, alis_en_gec, birakis_en_erken, birakis_en_gec, belge_no, aciklama, sabit_arac_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING ${IS_ALANLARI}`,
    isDegerleri(i),
  );
  return satir!;
}
export function isGuncelle(db: Db, id: number, surum: number, i: IsYazisi, durakPaletiSil: boolean): Promise<IsSatiri | null> {
  return db.tek<IsSatiri>(
    `UPDATE sevkiyat_isi SET tarih = $2, istenen_tarih = $3, tur = $4, alis_noktasi_id = $5, birakis_noktasi_id = $6, agirlik_kilogram = $7,
       palet_sayisi = $8, durak_suresi_dakika = $9, alis_en_erken = $10, alis_en_gec = $11, birakis_en_erken = $12, birakis_en_gec = $13,
       belge_no = $14, aciklama = $15, sabit_arac_id = $16, surum = surum + 1,
       palet_grubu = CASE WHEN NOT $18 THEN palet_grubu END, palet_grubu_toplam = CASE WHEN NOT $18 THEN palet_grubu_toplam END,
       palet_grubu_kalem = CASE WHEN NOT $18 THEN palet_grubu_kalem END
     WHERE id = $1 AND iptal_edildi IS NULL AND surum = $17 RETURNING ${IS_ALANLARI}`,
    [id, ...isDegerleri(i), surum, durakPaletiSil],
  );
}
export function islerinBelgeNolari(db: Db, isIdleri: readonly number[]): Promise<{ id: number; belgeNo: string | null }[]> {
  if (isIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu('SELECT id, belge_no AS "belgeNo" FROM sevkiyat_isi WHERE id = ANY($1::int[]) ORDER BY id', [[...new Set(isIdleri)]]);
}
export function isBelgeNoYaz(db: Db, id: number, surum: number, belgeNo: string | null): Promise<IsSatiri | null> {
  return db.tek<IsSatiri>(
    `UPDATE sevkiyat_isi SET belge_no = $3, surum = surum + 1 WHERE id = $1 AND iptal_edildi IS NULL AND surum = $2 RETURNING ${IS_ALANLARI}`, [id, surum, belgeNo],
  );
}
// 4935: aynı durağın işleri kimlik sırasıyla kilitlenir; iki toplu yazım birbirini beklerken kilitlenmez.
export function isleriKilitle(db: Db, idler: readonly number[]): Promise<IsSatiri[]> {
  return db.sorgu<IsSatiri>(`SELECT ${IS_ALANLARI} FROM sevkiyat_isi WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`, [idler]);
}
// 4935: durağa girilen palet sayısı. Tek işli durakta sayı işin kendisindedir.
export function durakPaletiYaz(db: Db, idler: readonly number[], palet: number | null, grup: DurakPaleti | null): Promise<IsSatiri[]> {
  return db.sorgu<IsSatiri>(
    `UPDATE sevkiyat_isi SET palet_sayisi = $2, palet_grubu = $3, palet_grubu_toplam = $4, palet_grubu_kalem = $5, surum = surum + 1
      WHERE id = ANY($1::int[]) RETURNING ${IS_ALANLARI}`, [idler, palet, grup?.grup ?? null, grup?.toplam ?? null, grup?.kalem ?? null]);
}
export interface IsinKalemKaynagi { isId: number; kaynak: KalemKaynagi; uretimEmriId: number | null; firmaId: number | null }
// İşin kaleminin türü ve firması; kalemi olmayan (elle açılmış) iş gelmez. Ürünün firması boşsa emrin siparişindedir.
export function islerinKalemKaynaklari(db: Db, isIdleri: readonly number[]): Promise<IsinKalemKaynagi[]> {
  return db.sorgu<IsinKalemKaynagi>(
    `SELECT b.is_id AS "isId", b.kaynak, b.uretim_emri_id AS "uretimEmriId", COALESCE(b.firma_id, n.firma_id) AS "firmaId"
       FROM ${KALEM_KAYNAKLARI} WHERE b.is_id = ANY($1::int[]) ORDER BY b.id`, [isIdleri]);
}
// Aynı irsaliyeyle giden öteki işler: numara aynı ve bırakış noktası aynı (irsaliye tek adrese kesilir).
export async function ayniIrsaliyeninIsleri(db: Db, isId: number): Promise<{ id: number; belgeNo: string }[]> {
  return db.sorgu<{ id: number; belgeNo: string }>(
    `SELECT o.id, o.belge_no AS "belgeNo" FROM sevkiyat_isi i JOIN sevkiyat_isi o ON o.belge_no = i.belge_no AND o.birakis_noktasi_id = i.birakis_noktasi_id AND o.id <> i.id
      WHERE i.id = $1 AND i.tur <> 'alim' AND o.tur <> 'alim' AND o.iptal_edildi IS NULL ORDER BY o.id`, [isId]);
}
export function isIptalEt(db: Db, id: number): Promise<IsSatiri | null> {
  return db.tek<IsSatiri>(`UPDATE sevkiyat_isi SET iptal_edildi = now(), surum = surum + 1 WHERE id = $1 AND iptal_edildi IS NULL RETURNING ${IS_ALANLARI}`, [id]);
}
// İş o günün onaysız bir aracında mı.
export async function isTaslaktaMi(db: Db, planId: number, isId: number): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM sevkiyat_plan_duragi d, sevkiyat_plani p, sevkiyat_plan_araci pa WHERE ${TASLAK_DURAGI} AND p.id = $1 AND d.is_id = $2) AS "var"`, [planId, isId]);
  return satir?.var === true;
}
// Yalnız onaysız araçtan çıkar; onaylı araçtaki durak geçmiştir ve kalır.
export async function isiPlandanCikar(db: Db, isId: number): Promise<void> {
  await db.sorgu(
    `DELETE FROM sevkiyat_plan_duragi d USING sevkiyat_plani p, sevkiyat_plan_araci pa WHERE ${TASLAK_DURAGI} AND d.is_id = $1`, [isId],
  );
  await planlananlariEsitle(db);
}

// Bir işin bir anda tek taslağı olur: bu plana alınan iş öteki taslaklardan çıkar, o taslakların sürümü artar.
export async function isleriBaskaTaslaklardanCikar(db: Db, planId: number): Promise<void> {
  await db.sorgu(
    `WITH silinen AS (
       DELETE FROM sevkiyat_plan_duragi d USING sevkiyat_plani p, sevkiyat_plan_araci pa
        WHERE ${TASLAK_DURAGI} AND p.id <> $1
          AND d.is_id IN (SELECT is_id FROM sevkiyat_plan_duragi WHERE plan_id = $1 AND is_id IS NOT NULL AND sonuc IS NULL)
       RETURNING d.plan_id)
     UPDATE sevkiyat_plani SET surum = surum + 1 WHERE id IN (SELECT plan_id FROM silinen)`,
    [planId],
  );
}
// Başka günün aracına verilen işler önce eski gününün taslağından havuza alınır ki yeni günün listesine girsin.
export async function isleriBaskaGundenAl(db: Db, planId: number, isIdleri: readonly number[]): Promise<void> {
  await db.sorgu(
    `WITH silinen AS (
       DELETE FROM sevkiyat_plan_duragi d USING sevkiyat_plani p, sevkiyat_plan_araci pa
        WHERE ${TASLAK_DURAGI} AND p.id <> $1 AND d.is_id = ANY($2::int[])
       RETURNING d.plan_id)
     UPDATE sevkiyat_plani SET surum = surum + 1 WHERE id IN (SELECT plan_id FROM silinen)`,
    [planId, isIdleri],
  );
  await planlananlariEsitle(db);
}
// Onaysız araçtaki iş "planlandı" olur ve planın gününe taşınır; onaysız hiçbir araçta kalmayan planlanmış iş havuza döner.
export async function planlananlariEsitle(db: Db, plan?: { id: number; tarih: string }): Promise<void> {
  if (plan) {
    await db.sorgu(
      `UPDATE sevkiyat_isi SET tarih = $2, durum = 'planlandi', durum_zamani = CASE WHEN durum = 'planlandi' THEN durum_zamani ELSE now() END,
         surum = surum + CASE WHEN durum = 'planlandi' AND tarih = $2 THEN 0 ELSE 1 END
        WHERE durum IN ('havuzda', 'planlandi') AND id IN (
          SELECT d.is_id FROM sevkiyat_plan_duragi d, sevkiyat_plani p, sevkiyat_plan_araci pa WHERE ${TASLAK_DURAGI} AND p.id = $1 AND d.is_id IS NOT NULL)`,
      [plan.id, plan.tarih],
    );
  }
  await db.sorgu(
    `UPDATE sevkiyat_isi i SET durum = 'havuzda', durum_zamani = now(), surum = i.surum + 1
      WHERE i.durum = 'planlandi' AND NOT EXISTS (
        SELECT 1 FROM sevkiyat_plan_duragi d, sevkiyat_plani p, sevkiyat_plan_araci pa WHERE ${TASLAK_DURAGI} AND d.is_id = i.id)`,
  );
}
// İleri tarihli havuz işi verildiği aracın gününe çekilir; istenen günü değişmez.
export async function havuzIsleriniGuneCek(db: Db, isIdleri: readonly number[], tarih: string): Promise<void> {
  await db.sorgu("UPDATE sevkiyat_isi SET tarih = $2, surum = surum + 1 WHERE id = ANY($1::int[]) AND durum = 'havuzda' AND tarih > $2", [isIdleri, tarih]);
}
// Onayla araçlardaki işler "yolda" olur; onay kalkınca yeniden planlanmış olur.
// Durumu değişen işler döner.
// Onayda işe onaylayan yazılır, onay kalkınca silinir (931 b).
// haric: onayı yenilenen aracın eski işleri; durumları, sürümleri ve onaylayanları olduğu gibi kalır (5416).
export async function araclardakiIslerinDurumu(db: Db, planId: number, aracIdleri: readonly number[], durum: 'yolda' | 'planlandi', onaylayanKisiId: number | null, haric: readonly number[] = []): Promise<number[]> {
  const satirlar = await db.sorgu<{ id: number }>(
    `UPDATE sevkiyat_isi SET durum = $2, durum_zamani = now(), surum = surum + 1, onaylayan_kisi_id = $3
      WHERE id IN (SELECT is_id FROM sevkiyat_plan_duragi WHERE plan_id = $1 AND arac_id = ANY($4::int[]) AND ${SON_SEFER('sevkiyat_plan_duragi')} AND is_id IS NOT NULL AND is_id <> ALL($5::int[])) RETURNING id`,
    [planId, durum, durum === 'yolda' ? onaylayanKisiId : null, aracIdleri, haric],
  );
  return satirlar.map((s) => s.id);
}
// İşin onaylı araçtaki son durağı (iki uçlu işte iki satır): sonucu, aracı ve planı. Aynı gün önce bir araçta yapılamayıp ötekine verilen işte
// geçerli olan yapılamamış olmayandır. ileri: planın günü veritabanının bugününden sonra. yolda: araç yola çıktı ya da onay eski düzende bütün
// güne verildi (o günlerde yola çıkış yazılmadı).
export interface SonDurakSatiri { planId: number; aracId: number; seferNo: number; tarih: string; sonuc: 'tamamlandi' | 'yapilamadi' | null; ileri: boolean; yolda: boolean }
export function isinSonOnayliDuragi(db: Db, isId: number): Promise<SonDurakSatiri | null> {
  return db.tek<SonDurakSatiri>(
    `SELECT p.id AS "planId", d.arac_id AS "aracId", d.sefer_no AS "seferNo", to_char(p.tarih, 'YYYY-MM-DD') AS tarih, max(d.sonuc) AS sonuc, p.tarih > current_date AS ileri,
            bool_or(p.onaylandi IS NOT NULL OR pa.yola_cikis IS NOT NULL) AS yolda
       FROM sevkiyat_plan_duragi d JOIN sevkiyat_plani p ON p.id = d.plan_id JOIN sevkiyat_plan_araci pa ON ${DURAGIN_ARACI}
      WHERE d.is_id = $1 AND ${ARAC_ONAYI}
      GROUP BY p.id, p.tarih, d.arac_id, d.sefer_no ORDER BY p.tarih DESC, max(d.sonuc) IS NOT DISTINCT FROM 'yapilamadi', max(d.sonuc_zamani) DESC LIMIT 1`,
    [isId],
  );
}
export async function durakSonucunuYaz(db: Db, durak: Pick<SonDurakSatiri, 'planId' | 'aracId' | 'seferNo'>, isId: number, sonuc: 'tamamlandi' | 'yapilamadi' | null, not: string | null): Promise<void> {
  await db.sorgu(
    `UPDATE sevkiyat_plan_duragi SET sonuc = $3, sonuc_zamani = CASE WHEN $3::text IS NULL THEN NULL ELSE now() END, sonuc_notu = $4
      WHERE plan_id = $1 AND is_id = $2 AND arac_id = $5 AND sefer_no = $6`,
    [durak.planId, isId, sonuc, sonuc === null ? null : not, durak.aracId, durak.seferNo],
  );
}
// tarih verilirse iş o güne taşınır (elle kapatılan iş kapatıldığı günün listesinde görünür).
// sonucKisiId: sonucu yazan (tamamlandı ya da yapılamadı); yeniden açma ve geri almada boş. Havuza dönen iş artık onaylı planda değildir (931 b).
export function isDurumunuYaz(db: Db, id: number, durum: string, tarih: string | null, sonucKisiId: number | null): Promise<IsSatiri | null> {
  return db.tek<IsSatiri>(
    `UPDATE sevkiyat_isi SET durum = $2, durum_zamani = now(), tarih = COALESCE($3::date, tarih), surum = surum + 1, sonuc_kisi_id = $4,
       onaylayan_kisi_id = CASE WHEN $2 = 'havuzda' THEN NULL ELSE onaylayan_kisi_id END
      WHERE id = $1 AND iptal_edildi IS NULL RETURNING ${IS_ALANLARI}`,
    [id, durum, tarih, sonucKisiId],
  );
}
export interface DurakSonucuSatiri { aracId: number; seferNo: number; isId: number; sonuc: 'tamamlandi' | 'yapilamadi'; not: string | null }
export function planSonuclari(db: Db, planId: number): Promise<DurakSonucuSatiri[]> {
  return db.sorgu<DurakSonucuSatiri>(
    `SELECT DISTINCT ON (is_id, arac_id, sefer_no) arac_id AS "aracId", sefer_no AS "seferNo", is_id AS "isId", sonuc, sonuc_notu AS "not"
       FROM sevkiyat_plan_duragi WHERE plan_id = $1 AND sonuc IS NOT NULL ORDER BY is_id, arac_id, sefer_no, sira`,
    [planId],
  );
}

// onaylandi: eski düzende bütün güne verilmiş onay. Yeni onay aracın satırındadır (PlanAraciSatiri).
export interface PlanSatiri { id: number; tarih: string; amac: string; surum: number; onaylandi: string | null }
const PLAN_ALANLARI = `id, tarih, amac, surum, to_json(onaylandi) #>> '{}' AS onaylandi`;
export function planGetir(db: Db, tarih: string): Promise<PlanSatiri | null> {
  return db.tek<PlanSatiri>(`SELECT ${PLAN_ALANLARI} FROM sevkiyat_plani WHERE tarih = $1`, [tarih]);
}
// İlk yazmada plan oluşturulur; aynı günün planı arada oluşturulduysa null (çakışma).
export function planOlustur(db: Db, tarih: string, amac: string): Promise<PlanSatiri | null> {
  return db.tek<PlanSatiri>(`INSERT INTO sevkiyat_plani (tarih, amac) VALUES ($1, $2) ON CONFLICT (tarih) DO NOTHING RETURNING ${PLAN_ALANLARI}`, [tarih, amac]);
}
// Yazma komutlarında plan satırı kilitlenir: aynı günün planına aynı anda iki komut yazamaz.
// Plan yazmaları günler arasında da sıraya girer: bir günün kaydı işi öteki günlerin taslaklarından çıkarır; iki gün
// aynı anda kaydedilince ikisi de ötekinin yazmadığı hâli görür ve aynı iş iki taslağa, iki araca yazılırdı.
export async function planKilitle(db: Db, tarih: string): Promise<PlanSatiri | null> {
  await islemKilidiAl(db, 'sevkiyat-plan-yazma');
  return db.tek<PlanSatiri>(`SELECT ${PLAN_ALANLARI} FROM sevkiyat_plani WHERE tarih = $1 FOR UPDATE`, [tarih]);
}
export async function planSurumunuArtir(db: Db, planId: number, amac: string): Promise<void> {
  await db.sorgu('UPDATE sevkiyat_plani SET surum = surum + 1, amac = $2 WHERE id = $1', [planId, amac]);
}

export interface PlanAraciSatiri { aracId: number; seferNo: number; kilitli: boolean; soforKisiId: number | null; cikisSaati: string | null; yolaCikis: string | null; yolaCikaranKisiId: number | null; onaylandi: string | null }
// Aracın bütün seferleri, son sefer en sonda.
export function planSeferleri(db: Db, planId: number): Promise<PlanAraciSatiri[]> {
  return db.sorgu<PlanAraciSatiri>(`SELECT pa.arac_id AS "aracId", pa.sefer_no AS "seferNo", kilitli, sofor_kisi_id AS "soforKisiId", to_char(cikis_saati, 'HH24:MI') AS "cikisSaati",
       to_json(yola_cikis) #>> '{}' AS "yolaCikis", yola_cikaran_kisi_id AS "yolaCikaranKisiId", to_json(COALESCE(p.onaylandi, pa.onaylandi)) #>> '{}' AS onaylandi
       FROM sevkiyat_plan_araci pa JOIN sevkiyat_plani p ON p.id = pa.plan_id WHERE pa.plan_id = $1 ORDER BY pa.arac_id, pa.sefer_no`, [planId]);
}
// Araç başına son sefer.
export async function planAraclari(db: Db, planId: number): Promise<PlanAraciSatiri[]> {
  return [...new Map((await planSeferleri(db, planId)).map((a) => [a.aracId, a])).values()];
}
export async function seferEkle(db: Db, planId: number, onceki: Pick<PlanAraciSatiri, 'aracId' | 'seferNo' | 'soforKisiId'>): Promise<void> {
  await db.sorgu('INSERT INTO sevkiyat_plan_araci (plan_id, arac_id, sefer_no, sofor_kisi_id) VALUES ($1, $2, $3, $4)', [planId, onceki.aracId, onceki.seferNo + 1, onceki.soforKisiId]);
}
export async function seferSil(db: Db, planId: number, aracId: number, seferNo: number): Promise<void> {
  await db.sorgu('DELETE FROM sevkiyat_plan_araci WHERE plan_id = $1 AND arac_id = $2 AND sefer_no = $3', [planId, aracId, seferNo]);
}
// Günün başından dakika.
export async function simdikiDakika(db: Db): Promise<number> {
  return (await db.tek<{ dakika: number }>('SELECT (extract(epoch FROM now() - current_date::timestamptz) / 60)::float8 AS dakika'))!.dakika;
}
// Aracın şoförü ve çıkış saati; araçta iş yokken de yazılır.
export async function seferYaz(db: Db, planId: number, aracId: number, soforKisiId: number | null, cikisSaati: string | null): Promise<void> {
  await db.sorgu(
    `INSERT INTO sevkiyat_plan_araci (plan_id, arac_id, sefer_no, sofor_kisi_id, cikis_saati)
     VALUES ($1, $2, COALESCE((SELECT max(sefer_no) FROM sevkiyat_plan_araci WHERE plan_id = $1 AND arac_id = $2), 1), $3, $4)
     ON CONFLICT (plan_id, arac_id, sefer_no) DO UPDATE SET sofor_kisi_id = EXCLUDED.sofor_kisi_id, cikis_saati = EXCLUDED.cikis_saati`, [planId, aracId, soforKisiId, cikisSaati]);
}
// Onaylı planda INSERT tetikleyiciye takılır; var olan satır güncellenir.
export async function onayliSeferYaz(db: Db, planId: number, aracId: number, soforKisiId: number, cikisSaati: string | null): Promise<void> {
  await db.sorgu(`UPDATE sevkiyat_plan_araci SET sofor_kisi_id = $3, cikis_saati = $4 WHERE plan_id = $1 AND arac_id = $2 AND ${SON_SEFER('sevkiyat_plan_araci')}`, [planId, aracId, soforKisiId, cikisSaati]);
}
export async function yolaCikisYaz(db: Db, planId: number, aracId: number, kisiId: number | null): Promise<void> {
  await db.sorgu(
    `UPDATE sevkiyat_plan_araci SET yola_cikis = CASE WHEN $3::int IS NULL THEN NULL ELSE now() END, yola_cikaran_kisi_id = $3 WHERE plan_id = $1 AND arac_id = $2 AND ${SON_SEFER('sevkiyat_plan_araci')}`, [planId, aracId, kisiId]);
}
// Aracı en son yola çıkaran şoför. Çıkış geç yazılabildiğinden sıra planın günü ya da sefer no değil, çıkışın yazıldığı andır.
export function sonSoforler(db: Db): Promise<{ aracId: number; kisiId: number }[]> {
  return db.sorgu(`SELECT DISTINCT ON (arac_id) arac_id AS "aracId", sofor_kisi_id AS "kisiId" FROM sevkiyat_plan_araci
     WHERE yola_cikis IS NOT NULL ORDER BY arac_id, yola_cikis DESC`);
}
// Evrak ve araç işi depodan çıkmaz (kurallar.deposuzMu); aracın yola çıkması onu beklemez.
const DEPOLU = `(b.elle_turu = ANY('{${DEPOSUZ_ELLE_TURLERI.join(',')}}')) IS NOT TRUE`;
// Araçtaki gidiş kalemlerinden depo çıkışı bekleyenler; götürülemeyen iş havuza döndüğünden bu aracın yükü değildir. Kalemler kilitlenir: aynı anda geri alınan depo çıkışı araç yola çıktıktan sonra yazılamaz.
export async function aracinDepoBekleyeni(db: Db, planId: number, aracId: number): Promise<number> {
  const l = await db.sorgu<{ bekler: boolean }>(
    `SELECT b.depo_zamani IS NULL AS bekler FROM sevkiyat_bekleyen b
      WHERE b.yon = 'gidis' AND b.kaldirildi IS NULL AND ${DEPOLU} AND b.is_id IN (SELECT is_id FROM sevkiyat_plan_duragi WHERE plan_id = $1 AND arac_id = $2 AND ${SON_SEFER('sevkiyat_plan_duragi')} AND is_id IS NOT NULL AND sonuc IS DISTINCT FROM 'yapilamadi')
      ORDER BY b.id FOR UPDATE`, [planId, aracId]);
  return l.filter((x) => x.bekler).length;
}
// Planın araçlarında depo çıkışı bekleyen gidiş kalemi sayıları (kilitsiz, gösterim için).
export function depoBekleyenSayilari(db: Db, planId: number): Promise<{ aracId: number; sayi: number }[]> {
  return db.sorgu(
    `SELECT d.arac_id AS "aracId", count(DISTINCT b.id)::int AS sayi FROM sevkiyat_plan_duragi d JOIN sevkiyat_bekleyen b ON b.is_id = d.is_id
      WHERE d.plan_id = $1 AND ${SON_SEFER('d')} AND b.yon = 'gidis' AND b.kaldirildi IS NULL AND ${DEPOLU} AND b.depo_zamani IS NULL AND d.sonuc IS DISTINCT FROM 'yapilamadi' GROUP BY d.arac_id`, [planId]);
}
export async function aractaSonucVarMi(db: Db, planId: number, aracIdleri: readonly number[]): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM sevkiyat_plan_duragi WHERE plan_id = $1 AND arac_id = ANY($2::int[]) AND ${SON_SEFER('sevkiyat_plan_duragi')} AND sonuc IS NOT NULL) AS "var"`, [planId, aracIdleri]))!.var;
}
// Araçlardaki işlerin, onaydan sonra depodan çıkmış kalemi; gelen mal onayı tutmaz (alma-isi.ts işini kapatır). Bütün kalemler kilitlenir: onay
// kalkarken aynı anda depo çıkışı ya da kabul yazılamaz.
export async function onaydanSonraDepoIsiVarMi(db: Db, planId: number, aracIdleri: readonly number[]): Promise<boolean> {
  const l = await db.sorgu<{ sonra: boolean }>(
    `SELECT b.yon = 'gidis' AND b.depo_zamani IS NOT NULL AND b.depo_zamani >= (
              SELECT min(COALESCE(p.onaylandi, pa.onaylandi)) FROM sevkiyat_plan_duragi d JOIN sevkiyat_plani p ON p.id = d.plan_id JOIN sevkiyat_plan_araci pa ON ${DURAGIN_ARACI}
               WHERE d.plan_id = $1 AND d.arac_id = ANY($2::int[]) AND ${SON_SEFER('d')} AND d.is_id = b.is_id) AS sonra
       FROM sevkiyat_bekleyen b
      WHERE b.kaldirildi IS NULL AND b.is_id IN (SELECT is_id FROM sevkiyat_plan_duragi WHERE plan_id = $1 AND arac_id = ANY($2::int[]) AND ${SON_SEFER('sevkiyat_plan_duragi')} AND is_id IS NOT NULL)
      ORDER BY b.id FOR UPDATE OF b`, [planId, aracIdleri]);
  return l.some((x) => x.sonra);
}
// Kalemin işi yola çıkmış bir araçta ve sonucu daha yazılmadı; götürülemeyen yük geri alınabilir.
export async function kalemYoldaMi(db: Db, kalemId: number): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM sevkiyat_bekleyen b JOIN sevkiyat_plan_duragi d ON d.is_id = b.is_id JOIN sevkiyat_plan_araci pa ON ${DURAGIN_ARACI}
       WHERE b.id = $1 AND pa.yola_cikis IS NOT NULL AND d.sonuc IS DISTINCT FROM 'yapilamadi') AS "var"`, [kalemId]))!.var;
}
// Saatler planın günü 00:00'dan dakika (gece yarısını aşabilir); tahminiler taslakta, sonuç saati sonuç yokken null.
export interface PlanDuragiSatiri { aracId: number; seferNo: number; sonucDakika: number | null; sira: number; isId: number | null; alis: boolean | null; tahminiVaris: number | null; tahminiAyrilis: number | null }
export function planDuraklari(db: Db, planId: number): Promise<PlanDuragiSatiri[]> {
  return db.sorgu<PlanDuragiSatiri>(
    `SELECT arac_id AS "aracId", sefer_no AS "seferNo", sira, is_id AS "isId", alis,
            (extract(epoch FROM tahmini_varis - tarih::timestamptz) / 60)::float8 AS "tahminiVaris",
            (extract(epoch FROM tahmini_ayrilis - tarih::timestamptz) / 60)::float8 AS "tahminiAyrilis",
            (extract(epoch FROM sonuc_zamani - tarih::timestamptz) / 60)::float8 AS "sonucDakika"
       FROM sevkiyat_plan_duragi WHERE plan_id = $1 ORDER BY arac_id, sefer_no, sira`,
    [planId],
  );
}

// Son yedi günün onaylı seferlerinde sonucu girilmemiş son durak: ayrılışı bu günün başından dakikadır, gece yarısından önceyse eksi. Yalnız uyarı içindir.
export interface AcikSeferSatiri { aracId: number; tarih: string; noktaId: number; ayrilis: number }
export function acikSeferler(db: Db, tarih: string): Promise<AcikSeferSatiri[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (d.arac_id, d.plan_id) d.arac_id AS "aracId", d.tarih::text AS tarih, CASE WHEN d.alis THEN i.alis_noktasi_id ELSE i.birakis_noktasi_id END AS "noktaId",
            (extract(epoch FROM d.tahmini_ayrilis - $1::date::timestamptz) / 60)::float8 AS ayrilis
       FROM sevkiyat_plan_duragi d JOIN sevkiyat_plani p ON p.id = d.plan_id JOIN sevkiyat_plan_araci pa ON ${DURAGIN_ARACI} JOIN sevkiyat_isi i ON i.id = d.is_id
      WHERE ${ARAC_ONAYI} AND p.tarih BETWEEN $1::date - 7 AND $1::date - 1 AND d.sonuc IS NULL AND d.tahmini_ayrilis IS NOT NULL
      ORDER BY d.arac_id, d.plan_id, d.tahmini_ayrilis DESC`,
    [tarih],
  );
}

// Onaysız araçların rotaları baştan yazılır; onaylı aracın satırına ve duraklarına dokunulmaz, verilse de yazılmaz.
export async function planRotalariniYaz(
  db: Db, planId: number, tarih: string,
  verilen: readonly { aracId: number; kilitli: boolean; ogeler: readonly ({ isId: number; alis: boolean } | { araDonus: true })[] }[],
): Promise<void> {
  const onayli = new Set((await planAraclari(db, planId)).filter((a) => a.onaylandi !== null).map((a) => a.aracId));
  const rotalar = verilen.filter((r) => !onayli.has(r.aracId));
  // Şoför, çıkış saati ve açılmış yeni sefer aracındır: işler değişince, son işi alınınca da kalır.
  const seferler = new Map((await db.sorgu<{ aracId: number; seferNo: number; sofor: number | null; cikis: string | null }>(
    `DELETE FROM sevkiyat_plan_araci WHERE plan_id = $1 AND onaylandi IS NULL RETURNING arac_id AS "aracId", sefer_no AS "seferNo", sofor_kisi_id AS sofor, cikis_saati::text AS cikis`, [planId]))
    .filter((s) => s.sofor !== null || s.cikis !== null || s.seferNo > 1).map((s) => [s.aracId, s]));
  const araclar = [...rotalar, ...[...seferler.keys()].filter((id) => !rotalar.some((r) => r.aracId === id)).map((aracId) => ({ aracId, kilitli: false }))];
  if (!araclar.length) return;
  const seferNo = (aracId: number) => seferler.get(aracId)?.seferNo ?? 1;
  await db.sorgu(
    'INSERT INTO sevkiyat_plan_araci (plan_id, arac_id, sefer_no, kilitli, sofor_kisi_id, cikis_saati) SELECT $1, * FROM unnest($2::int[], $6::int[], $3::boolean[], $4::int[], $5::time[])',
    [planId, araclar.map((r) => r.aracId), araclar.map((r) => r.kilitli), araclar.map((r) => seferler.get(r.aracId)?.sofor ?? null), araclar.map((r) => seferler.get(r.aracId)?.cikis ?? null), araclar.map((r) => seferNo(r.aracId))],
  );
  const arac: number[] = [], sira: number[] = [], isId: (number | null)[] = [], alis: (boolean | null)[] = [];
  for (const r of rotalar) r.ogeler.forEach((o, i) => {
    arac.push(r.aracId); sira.push(i + 1);
    if ('araDonus' in o) { isId.push(null); alis.push(null); } else { isId.push(o.isId); alis.push(o.alis); }
  });
  if (!arac.length) return;
  await db.sorgu(
    `INSERT INTO sevkiyat_plan_duragi (plan_id, tarih, arac_id, sefer_no, sira, is_id, alis)
     SELECT $1, $2::date, * FROM unnest($3::int[], $7::int[], $4::int[], $5::int[], $6::boolean[])`,
    [planId, tarih, arac, sira, isId, alis, arac.map(seferNo)],
  );
}

// Dakikalar planın günü 00:00'dan sayılır; an veritabanı oturumunun saat dilimiyle kurulur.
export async function tahminiSaatleriYaz(db: Db, planId: number, saatler: readonly { aracId: number; sira: number; varis: number; ayrilis: number }[]): Promise<void> {
  if (!saatler.length) return;
  await db.sorgu(
    `UPDATE sevkiyat_plan_duragi d
        SET tahmini_varis = d.tarih::timestamptz + make_interval(secs => s.varis * 60), tahmini_ayrilis = d.tarih::timestamptz + make_interval(secs => s.ayrilis * 60)
       FROM unnest($2::int[], $3::int[], $4::float8[], $5::float8[]) AS s(arac_id, sira, varis, ayrilis)
      WHERE d.plan_id = $1 AND d.arac_id = s.arac_id AND ${SON_SEFER('d')} AND d.sira = s.sira`,
    [planId, saatler.map((s) => s.aracId), saatler.map((s) => s.sira), saatler.map((s) => s.varis), saatler.map((s) => s.ayrilis)],
  );
}
export interface IlkOnay { zaman: string; kisiId: number | null }
// ilk: yenilenen onayın ilk anı ve kişisi. Boş satıra tek yazışta verilir; dolu onay anını veritabanı değiştirtmez.
export async function onayYaz(db: Db, planId: number, aracIdleri: readonly number[], kisiId: number | null, ilk: IlkOnay | null = null): Promise<void> {
  await db.sorgu(`UPDATE sevkiyat_plan_araci SET onaylandi = COALESCE($4::timestamptz, now()), onaylayan_kisi_id = $3 WHERE plan_id = $1 AND arac_id = ANY($2::int[]) AND ${SON_SEFER('sevkiyat_plan_araci')}`,
    [planId, aracIdleri, ilk === null ? kisiId : ilk.kisiId, ilk?.zaman ?? null]);
  await db.sorgu('UPDATE sevkiyat_plani SET surum = surum + 1 WHERE id = $1', [planId]);
}
// 5416: onaylı araca iş eklenirken yalnız onay işareti açılır; işlerin durumu, tetiği ve depo çıkışı oynamaz. Aynı işlemde servis.onayla koşar.
export async function onayiYenilemeyeAc(db: Db, planId: number, aracId: number): Promise<IlkOnay> {
  return (await db.tek<IlkOnay>(
    `WITH eski AS (SELECT plan_id, arac_id, sefer_no, onaylandi, onaylayan_kisi_id FROM sevkiyat_plan_araci WHERE plan_id = $1 AND arac_id = $2 AND ${SON_SEFER('sevkiyat_plan_araci')})
     UPDATE sevkiyat_plan_araci a SET onaylandi = NULL, onaylayan_kisi_id = NULL FROM eski
      WHERE (a.plan_id, a.arac_id, a.sefer_no) = (eski.plan_id, eski.arac_id, eski.sefer_no) AND eski.onaylandi IS NOT NULL
      RETURNING eski.onaylandi::text AS zaman, eski.onaylayan_kisi_id AS "kisiId"`, [planId, aracId]))!;
}
// Önce onay kalkar (tetikleyici taslağa izin verir), sonra onay anının saatleri silinir. Eski düzende günün onayı da kalkar.
export async function onayKaldir(db: Db, planId: number, aracIdleri: readonly number[]): Promise<void> {
  await db.sorgu('UPDATE sevkiyat_plani SET onaylandi = NULL, surum = surum + 1 WHERE id = $1', [planId]);
  await db.sorgu(`UPDATE sevkiyat_plan_araci SET onaylandi = NULL, onaylayan_kisi_id = NULL WHERE plan_id = $1 AND arac_id = ANY($2::int[]) AND onaylandi IS NOT NULL AND ${SON_SEFER('sevkiyat_plan_araci')}`, [planId, aracIdleri]);
  await db.sorgu(`UPDATE sevkiyat_plan_duragi SET tahmini_varis = NULL, tahmini_ayrilis = NULL WHERE plan_id = $1 AND arac_id = ANY($2::int[]) AND ${SON_SEFER('sevkiyat_plan_duragi')}`, [planId, aracIdleri]);
}

// ---------- bekleme listesi (kart #1310) ----------

export type KalemKaynagi = 'urun' | 'fason' | 'fason-donus' | 'alim' | 'elle' | 'siparis';
export type SonYazanYeri = 'tum-isler' | 'satin-alma' | 'sevkiyat' | 'otomatik' | 'depo';
export interface BekleyenSatiri {
  id: number; kaynak: KalemKaynagi; yon: 'gidis' | 'gelis'; uretimEmriId: number | null; fasonHareketId: number | null; talepId: string | null;
  firmaId: number | null; malzemeNo: number | null; adet: string | null; istenenTarih: string | null; hazirZamani: string;
  isId: number | null; kaldirildi: string | null; ustBekleyenId: number | null;
  isEmriId: number | null; siparisSatiriId: number | null; gidisBekleyenId: number | null; elleTuru: ElleTuru | null;
  aciklama: string | null; serbestZamani: string | null; tasima: 'biz' | 'firma' | null;
  sonYazanKisiId: number | null; sonYazanYer: SonYazanYeri | null; sonYazanZamani: string | null;
  erkenZamani: string | null; erkenKisiId: number | null; erkenGerekce: string | null;
  depoZamani: string | null; depoKisiId: number | null; kabulAdet: string | null;
  // 3429-3 F4: emirsiz satış kaleminin (sipariş kaynağı) satış sipariş satırı.
  satisSiparisSatiriId: number | null;
  // 4731: emirsiz fason gönderiminin partisi ve çıkacağı stok konumu; öteki kalemde boş.
  partiId: number | null; cikisKonumId: number | null;
  // Elle yazılan adres ve haritada işaretlenen aktif noktası.
  yerMetni: string | null; noktaId: number | null;
  // 5416: depo çıkışı geri alındı, parça yine depoda; onaylı araç planı olmadan çıkanın aracı ve şoförü.
  cikisGeriAlindi: boolean; cikisAracId: number | null; cikisSoforKisiId: number | null;
}
const bekleyenAlanlari = (t: string) => `${t}.id, ${t}.kaynak, ${t}.yon, ${t}.uretim_emri_id AS "uretimEmriId", ${t}.fason_hareket_id AS "fasonHareketId",
  ${t}.talep_id AS "talepId", ${t}.firma_id AS "firmaId", ${t}.malzeme_no AS "malzemeNo", ${t}.adet::text AS adet, ${t}.istenen_tarih AS "istenenTarih",
  ${zamanMetni(`${t}.hazir_zamani`)} AS "hazirZamani", ${t}.is_id AS "isId", ${zamanMetni(`${t}.kaldirildi`)} AS kaldirildi, ${t}.ust_bekleyen_id AS "ustBekleyenId",
  ${t}.is_emri_id AS "isEmriId", ${t}.siparis_satiri_id AS "siparisSatiriId", ${t}.gidis_bekleyen_id AS "gidisBekleyenId", ${t}.elle_turu AS "elleTuru",
  ${t}.aciklama, ${zamanMetni(`${t}.serbest_zamani`)} AS "serbestZamani", ${t}.tasima, ${t}.son_yazan_kisi_id AS "sonYazanKisiId",
  ${t}.son_yazan_yer AS "sonYazanYer", ${zamanMetni(`${t}.son_yazan_zamani`)} AS "sonYazanZamani", ${zamanMetni(`${t}.erken_zamani`)} AS "erkenZamani",
  ${t}.erken_kisi_id AS "erkenKisiId", ${t}.erken_gerekce AS "erkenGerekce", ${zamanMetni(`${t}.depo_zamani`)} AS "depoZamani", ${t}.depo_kisi_id AS "depoKisiId",
  ${t}.kabul_adet::text AS "kabulAdet", ${t}.satis_siparis_satiri_id AS "satisSiparisSatiriId", ${t}.parti_id AS "partiId", ${t}.cikis_konum_id AS "cikisKonumId", ${t}.yer_metni AS "yerMetni", ${t}.cikis_geri_alindi IS NOT NULL AS "cikisGeriAlindi", ${t}.cikis_arac_id AS "cikisAracId", ${t}.cikis_sofor_kisi_id AS "cikisSoforKisiId",
  (SELECT yn.id FROM sevkiyat_noktasi yn WHERE yn.id = ${t}.nokta_id AND yn.aktif) AS "noktaId"`;
const BEKLEYEN_ALANLARI = bekleyenAlanlari('sevkiyat_bekleyen');
// Serbest bırakma (960): taşıma, yazan ve yeri; erken çıkışta kişi ve gerekçe. Boşsa kalem serbest değildir (Tüm işlerde bekler).
export interface SerbestYazisi { tasima: 'biz' | 'firma'; yer: SonYazanYeri; kisiId: number | null; erken: { kisiId: number; gerekce: string } | null }
export interface BekleyenYazisi {
  kaynak: KalemKaynagi; yon: 'gidis' | 'gelis'; uretimEmriId: number | null; fasonHareketId: number | null; talepId: string | null;
  firmaId: number | null; malzemeNo: number | null; adet: string | null; istenenTarih: string | null; isId: number | null;
  isEmriId?: number | null; siparisSatiriId?: number | null; gidisBekleyenId?: number | null; elleTuru?: BekleyenSatiri['elleTuru']; aciklama?: string | null;
  satisSiparisSatiriId?: number | null; satisTakvimId?: number | null; partiId?: number | null; cikisKonumId?: number | null;
  yerMetni?: string | null; noktaId?: number | null;
  serbest: SerbestYazisi | null;
}
// Aynı emrin ürünü ikinci kez düşmez (sevkiyat_bekleyen_urun_tek, kök kayıt). Emir bitmeden önceden bırakılmış (adedi boş) kök kayda
// biten emrin adedi ve günü yazılır; adedi dolu kök varsa null döner.
export function bekleyenEkle(db: Db, b: BekleyenYazisi): Promise<BekleyenSatiri | null> {
  const s = b.serbest;
  return db.tek<BekleyenSatiri>(
    `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, fason_hareket_id, talep_id, firma_id, malzeme_no, adet, istenen_tarih, is_id,
       is_emri_id, siparis_satiri_id, gidis_bekleyen_id, elle_turu, aciklama, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani,
       erken_zamani, erken_kisi_id, erken_gerekce, satis_siparis_satiri_id, satis_takvim_id, parti_id, cikis_konum_id, yer_metni, nokta_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, CASE WHEN $16::text IS NULL THEN NULL ELSE now() END, $16, $17, $18,
       CASE WHEN $18::text IS NULL THEN NULL ELSE now() END, CASE WHEN $19::int IS NULL THEN NULL ELSE now() END, $19, $20, $21, $22, $23, $24, $25, $26)
     ON CONFLICT (uretim_emri_id) WHERE kaynak = 'urun' AND ust_bekleyen_id IS NULL
       DO UPDATE SET adet = EXCLUDED.adet, istenen_tarih = COALESCE(sevkiyat_bekleyen.istenen_tarih, EXCLUDED.istenen_tarih), hazir_zamani = now()
       WHERE sevkiyat_bekleyen.adet IS NULL AND EXCLUDED.adet IS NOT NULL
     RETURNING ${BEKLEYEN_ALANLARI}`,
    [b.kaynak, b.yon, b.uretimEmriId, b.fasonHareketId, b.talepId, b.firmaId, b.malzemeNo, b.adet, b.istenenTarih, b.isId,
      b.isEmriId ?? null, b.siparisSatiriId ?? null, b.gidisBekleyenId ?? null, b.elleTuru ?? null, b.aciklama ?? null,
      s?.tasima ?? null, s?.kisiId ?? null, s?.yer ?? null, s?.erken?.kisiId ?? null, s?.erken?.gerekce ?? null, b.satisSiparisSatiriId ?? null, b.satisTakvimId ?? null, b.partiId ?? null, b.cikisKonumId ?? null, b.yerMetni ?? null, b.noktaId ?? null],
  );
}
// 5136: kalemi depoya düşüren: işi tetikleyen, tetik yoksa serbest bırakan (kalemi son yazan). Kendiliğinden düşen kalemde kişi yoktur.
export const kalemleriGonderenler = (db: Db, idler: readonly number[]): Promise<{ id: number; kisiId: number | null }[]> => db.sorgu(
  `SELECT b.id, CASE WHEN i.tetiklendi IS NOT NULL THEN i.tetikleyen_kisi_id ELSE b.son_yazan_kisi_id END AS "kisiId"
     FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id WHERE b.id = ANY($1::int[])`, [[...idler]]);
// 4726: emrin işi iptal edilmemiş ürün kalemleri; kaldırılmış kalem yalnız adedi yazılmışsa gelir (4695: yükü yeniden açılmaz). Kilitlenir (emir biterken yapılan depo çıkışı ya önce biter ve görülür, ya bekler).
export interface EmirKalemi { id: number; adet: string | null; cikti: boolean; acik: boolean }
export const emrinUrunKalemleri = (db: Db, uretimEmriId: number): Promise<EmirKalemi[]> => db.sorgu<EmirKalemi>(
  `SELECT b.id, b.adet::text AS adet, b.depo_zamani IS NOT NULL AS cikti, b.is_id IS NULL AND b.kaldirildi IS NULL AND b.depo_zamani IS NULL AS acik
     FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
    WHERE b.kaynak = 'urun' AND b.uretim_emri_id = $1 AND (b.kaldirildi IS NULL OR b.adet IS NOT NULL) AND i.iptal_edildi IS NULL ORDER BY b.id FOR UPDATE OF b`, [uretimEmriId]);
// 4726: depodan çıkmış, adedi yazılı ürün kalemi olan emirlerin bütün ürün kalemleri (emrinUrunKalemleri ile aynı koşul, kilitsiz). Emir verilirse yalnız onlar.
export interface EmirUrunKalemi extends EmirKalemi { uretimEmriId: number; isId: number | null; erken: boolean; zaman: string | null }
export const cikmisUrunKalemleri = (db: Db, emirIdleri: readonly number[] | null): Promise<EmirUrunKalemi[]> => db.sorgu<EmirUrunKalemi>(
  `SELECT b.id, b.adet::text AS adet, b.depo_zamani IS NOT NULL AS cikti, b.is_id IS NULL AND b.kaldirildi IS NULL AND b.depo_zamani IS NULL AS acik,
          b.uretim_emri_id AS "uretimEmriId", b.is_id AS "isId", b.erken_zamani IS NOT NULL AS erken, ${zamanMetni('b.depo_zamani')} AS zaman
     FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
    WHERE b.kaynak = 'urun' AND (b.kaldirildi IS NULL OR b.adet IS NOT NULL) AND i.iptal_edildi IS NULL
      AND b.uretim_emri_id IN (SELECT c.uretim_emri_id FROM sevkiyat_bekleyen c WHERE c.kaynak = 'urun' AND c.depo_zamani IS NOT NULL AND c.adet IS NOT NULL
        AND ($1::int[] IS NULL OR c.uretim_emri_id = ANY($1::int[])))
    ORDER BY b.uretim_emri_id, b.id`, [emirIdleri]);
export const kalemAdediYaz = (db: Db, id: number, adet: string | null): Promise<unknown> =>
  db.sorgu('UPDATE sevkiyat_bekleyen SET adet = $2::numeric WHERE id = $1', [id, adet]);
// Emir bitmeden bırakılmış kalem adedini ve gününü emir bitince alır.
export const kalemHazir = (db: Db, id: number, adet: string, istenenTarih: string | null): Promise<unknown> =>
  db.sorgu('UPDATE sevkiyat_bekleyen SET adet = $2::numeric, istenen_tarih = COALESCE(istenen_tarih, $3::date), hazir_zamani = now() WHERE id = $1', [id, adet, istenenTarih]);
// Çıkmış kalemin emrinden kalan yük kendi kaydıyla bekler; serbest bırakılışı ve erken çıkışı taşımaz, sevkiyat yeniden bırakır.
export const kalanKalemiAc = (db: Db, kaynakId: number, adet: string): Promise<unknown> => db.sorgu(
  `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, malzeme_no, adet, istenen_tarih, ust_bekleyen_id)
   SELECT kaynak, yon, uretim_emri_id, malzeme_no, $2::numeric, istenen_tarih, COALESCE(ust_bekleyen_id, id) FROM sevkiyat_bekleyen WHERE id = $1`, [kaynakId, adet]);
// Sevkiyatın bekleme listesi: araçla taşınacak, serbest, işe çevrilmemiş ve çıkabilir kalemler. Ürün emri bitince (adet dolar), dönüş
// gidişi depodan çıkınca çıkabilir; erken çıkış ikisini de geçer.
export function acikBekleyenler(db: Db): Promise<BekleyenSatiri[]> {
  return db.sorgu<BekleyenSatiri>(
    `SELECT ${bekleyenAlanlari('b')} FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_bekleyen g ON g.id = b.gidis_bekleyen_id
      WHERE b.is_id IS NULL AND b.kaldirildi IS NULL AND b.tasima = 'biz' AND b.depo_zamani IS NULL
        AND (b.erken_zamani IS NOT NULL OR ((b.kaynak <> 'urun' OR b.adet IS NOT NULL) AND (g.id IS NULL OR g.depo_zamani IS NOT NULL)))
      ORDER BY b.hazir_zamani, b.id`,
  );
}
export function bekleyenKilitle(db: Db, id: number): Promise<BekleyenSatiri | null> {
  return db.tek<BekleyenSatiri>(`SELECT ${BEKLEYEN_ALANLARI} FROM sevkiyat_bekleyen WHERE id = $1 FOR UPDATE`, [id]);
}
export function bekleyeniIseBagla(db: Db, id: number, isId: number): Promise<unknown> {
  return db.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $2 WHERE id = $1 AND is_id IS NULL AND kaldirildi IS NULL', [id, isId]);
}
// Bölünen ya da işi iptal edilip yeniden açılan kalem serbest bırakılışını ve erken çıkışını taşır.
const SERBEST_SUTUNLARI = 'serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani, erken_zamani, erken_kisi_id, erken_gerekce';
// Kısmi sevk (261 a): parça yeni kayda geçer, kalan eski kayıtta durur; parça kök kaydı ve listeye düştüğü anı taşır. 4935: sipariş
// parçası satırına, teslim satırına ve müşterisine bağlı kalır; kök kayıt yalnız ürün içindir.
export async function bekleyeniBol(db: Db, id: number, parca: string): Promise<number> {
  return (await db.tek<{ id: number }>(
    `WITH kalan AS (UPDATE sevkiyat_bekleyen SET adet = adet - $2::numeric WHERE id = $1 RETURNING *)
     INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, malzeme_no, adet, istenen_tarih, hazir_zamani, ust_bekleyen_id, firma_id,
       satis_siparis_satiri_id, satis_takvim_id, ${SERBEST_SUTUNLARI})
     SELECT kaynak, yon, uretim_emri_id, malzeme_no, $2::numeric, istenen_tarih, hazir_zamani, CASE WHEN kaynak = 'urun' THEN COALESCE(ust_bekleyen_id, id) END,
       CASE WHEN kaynak = 'siparis' THEN firma_id END, satis_siparis_satiri_id, satis_takvim_id, ${SERBEST_SUTUNLARI} FROM kalan RETURNING id`,
    [id, parca],
  ))!.id;
}
// Sevk anının müşterisi (261 a): iş yola çıkınca ya da teslim edilince bırakış noktasının firması ürün kaydına yazılır.
export async function urunFirmalariniYaz(db: Db, isIdleri: readonly number[]): Promise<void> {
  if (isIdleri.length === 0) return;
  await db.sorgu(
    `UPDATE sevkiyat_bekleyen b SET firma_id = n.firma_id
       FROM sevkiyat_isi i LEFT JOIN sevkiyat_noktasi n ON n.id = i.birakis_noktasi_id
      WHERE b.is_id = i.id AND b.kaynak = 'urun' AND i.id = ANY($1::int[])`, [[...isIdleri]],
  );
}
// İptal edilen işin yükü bekleme listesine döner (17.2). Ürün ve alım kaydı iptal edilen işte kalır (sevk geçmişi, 302 a), yükü yeni açık
// kayda geçer: ürün parçası kök kaydı gösterir, sevk anı müşterisi taşınmaz (sipariş kaleminde müşteri siparişinkidir, taşınır). Fason, dönüş
// ve elle kalem tektir (gidiş-dönüş bağı); işten çözülür.
// gecerliSatislar: yükü açık kayda dönecek satış satırları (sipariş onaylı, kalem emirsiz); ötekinin geçmişi işte kalır, kopyası açılmaz.
export async function isinBekleyenleriniCoz(db: Db, isId: number, gecerliSatislar: readonly number[] = []): Promise<void> {
  await db.sorgu(
    `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, talep_id, firma_id, malzeme_no, adet, istenen_tarih, hazir_zamani, ust_bekleyen_id,
       siparis_satiri_id, satis_siparis_satiri_id, satis_takvim_id, ${SERBEST_SUTUNLARI})
     SELECT kaynak, yon, uretim_emri_id, talep_id, CASE WHEN kaynak IN ('alim', 'siparis') THEN firma_id END, malzeme_no, adet, istenen_tarih, hazir_zamani,
       CASE WHEN kaynak = 'urun' THEN COALESCE(ust_bekleyen_id, id) END, siparis_satiri_id, satis_siparis_satiri_id, satis_takvim_id, ${SERBEST_SUTUNLARI}
       FROM sevkiyat_bekleyen WHERE is_id = $1 AND (kaynak IN ('urun', 'alim') OR (kaynak = 'siparis' AND satis_siparis_satiri_id = ANY($2::int[])))`,
    [isId, [...gecerliSatislar]],
  );
  await db.sorgu("UPDATE sevkiyat_bekleyen SET is_id = NULL WHERE is_id = $1 AND kaynak IN ('fason', 'fason-donus', 'elle')", [isId]);
}
export function bekleyeniKaldir(db: Db, id: number, kisiId: number): Promise<unknown> {
  return db.sorgu('UPDATE sevkiyat_bekleyen SET kaldirildi = now(), kaldiran_kisi_id = $2 WHERE id = $1 AND is_id IS NULL AND kaldirildi IS NULL', [id, kisiId]);
}
// 4037: firmaya ulaşmış fason gönderiminin işe çevrilmemiş gidiş kalemi kapanır. Dönüşte gönderimi yazılmış gidişler (parça firmaya
// varmıştır; Tüm işlerden bırakılıp henüz gönderilmemiş kalem kalır); adım tamamlanınca adımın işsiz bütün fason kalemleri (dönüş kalemi
// dahil). İşe çevrilmiş kalem işin kaydıdır; ona dokunulmaz, iş yola çıkarken uyarılır.
// 5421: çıkışı geri alınan kalemin parçası depodadır, dönüşte açık kalır.
export function fasonKalemleriniKapat(db: Db, isEmriId: number, kisiId: number, kapsam: 'donus' | 'hepsi'): Promise<unknown> {
  return db.sorgu(
    `UPDATE sevkiyat_bekleyen b SET kaldirildi = now(), kaldiran_kisi_id = $2
      WHERE b.is_emri_id = $1 AND b.is_id IS NULL AND b.kaldirildi IS NULL AND b.depo_zamani IS NULL
        AND (CASE WHEN $3 THEN b.kaynak IN ('fason', 'fason-donus') ELSE b.kaynak = 'fason' AND b.fason_hareket_id IS NOT NULL AND b.cikis_geri_alindi IS NULL END)`,
    [isEmriId, kisiId, kapsam === 'hepsi'],
  );
}
// 4037: işin depo çıkışı olmadan gönderilmiş fason gidişleri (hareketi Üretim akışından yazılmış kalemler) ve emirleri.
export function isinFasonGidisleri(db: Db, isId: number): Promise<{ hareketId: number; uretimEmriId: number | null }[]> {
  return db.sorgu(
    `SELECT fason_hareket_id AS "hareketId", uretim_emri_id AS "uretimEmriId" FROM sevkiyat_bekleyen
      WHERE is_id = $1 AND kaynak = 'fason' AND fason_hareket_id IS NOT NULL AND depo_zamani IS NULL ORDER BY id`, [isId],
  );
}
// Firmanın aktif noktası (sevkiyat_noktasi_firma_tek: en çok bir tane).
export async function firmaNoktalari(db: Db, firmaIdleri: readonly number[]): Promise<Map<number, number>> {
  if (firmaIdleri.length === 0) return new Map();
  const satirlar = await db.sorgu<{ firmaId: number; id: number }>(
    'SELECT firma_id AS "firmaId", id FROM sevkiyat_noktasi WHERE aktif AND firma_id = ANY($1::int[])', [[...new Set(firmaIdleri)]],
  );
  return new Map(satirlar.map((s) => [s.firmaId, s.id]));
}
// Elle yazılan adresle aynı adı taşıyan aktif nokta (büyük küçük harf ve Türkçe harf farkı sayılmaz): aynı yer ikinci kez işaretlenmez.
export async function adliNokta(db: Db, ad: string): Promise<number | null> {
  return (await db.tek<{ id: number }>("SELECT id FROM sevkiyat_noktasi WHERE aktif AND tur <> 'fabrika' AND public.arama_sade(ad) = public.arama_sade($1) ORDER BY id LIMIT 1", [ad]))?.id ?? null;
}
export const fabrikaAdiMi = async (db: Db, ad: string): Promise<boolean> =>
  (await db.tek<{ var: boolean }>("SELECT EXISTS (SELECT 1 FROM sevkiyat_noktasi WHERE tur = 'fabrika' AND public.arama_sade(ad) = public.arama_sade($1)) AS var", [ad]))!.var;
// İşaretleme aynı adresteki bütün işleri yazar. Hepsi baştan, kimlik sırasıyla kilitlenir; önce tek kalem kilitlenseydi aynı adresi aynı anda işaretleyen iki kişi birbirini beklerdi.
export const ayniYerdekileriKilitle = (db: Db, id: number): Promise<unknown> => db.sorgu(
  `SELECT b.id FROM sevkiyat_bekleyen b WHERE b.yer_metni IS NOT NULL
      AND public.arama_sade(b.yer_metni) = (SELECT public.arama_sade(x.yer_metni) FROM sevkiyat_bekleyen x WHERE x.id = $1) ORDER BY b.id FOR UPDATE OF b`, [id]);
// Aynı adrese yazılmış, yeri bekleyen bütün açık işler.
export const yerinNoktasiniYaz = (db: Db, yerMetni: string, noktaId: number): Promise<unknown> => db.sorgu(
  `WITH acik AS (SELECT b.id FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_noktasi n ON n.id = b.nokta_id
      WHERE b.yer_metni IS NOT NULL AND n.aktif IS NOT TRUE AND b.is_id IS NULL AND b.kaldirildi IS NULL AND b.depo_zamani IS NULL
        AND public.arama_sade(b.yer_metni) = public.arama_sade($1) ORDER BY b.id FOR UPDATE OF b)
   UPDATE sevkiyat_bekleyen b SET nokta_id = $2 FROM acik WHERE b.id = acik.id`, [yerMetni, noktaId]);
export async function bugun(db: Db): Promise<string> {
  return (await db.tek<{ gun: string }>(`SELECT to_char(current_date, 'YYYY-MM-DD') AS gun`))!.gun;
}

// 4720: firma taşımasında (Firma alır) sevkiyat işi açılmaz; kalemi depo çıkışı kapatır ve o an teslim edilmiş sevktir. 5416: araç planı olmadan
// bizim araçla giden kalem de böyledir; onu taşıması ayırır (BIZIM_ARAC).
export const FIRMA_ALDI = "(b.is_id IS NULL AND b.depo_zamani IS NOT NULL AND b.kaldirildi IS NULL AND b.yon = 'gidis')";
export const BIZIM_ARAC = `(b.is_id IS NULL AND b.tasima IS NOT DISTINCT FROM 'biz') AS "bizimArac"`;
const SEVK_TARIHI = "COALESCE(i.tarih, (b.depo_zamani AT TIME ZONE 'Europe/Istanbul')::date)::text";
// 4934: siparişin gördüğü sevk ürünün hareketidir, işin planı değil. Depodan çıkan kalem, planı onaylanmasa da yoldadır; çıkmayan kalem işi yola
// çıkmış görünse de planlıdır. Tek istisna otomatik düşmüş tetiksiz ürün kalemi: stoğunu plan onayı oynatır (islerinUrunSatirlari), durumu işinkidir.
const ONAYLA_CIKAN = "(b.kaynak = 'urun' AND b.son_yazan_yer = 'otomatik' AND i.tetiklendi IS NULL AND b.depo_zamani IS NULL)";
const CIKISLA_YOLDA = `(i.durum <> 'tamamlandi' AND ${ONAYLA_CIKAN} IS NOT TRUE)`;
const SEVK_DURUMU = `CASE WHEN ${FIRMA_ALDI} THEN 'tamamlandi' WHEN ${CIKISLA_YOLDA} AND b.depo_zamani IS NOT NULL THEN 'yolda'
  WHEN ${CIKISLA_YOLDA} AND i.durum = 'yolda' THEN 'planlandi' ELSE i.durum END`;
const SEVK_ZAMANI = `CASE WHEN ${FIRMA_ALDI} THEN b.depo_zamani WHEN ${CIKISLA_YOLDA} THEN COALESCE(b.depo_zamani, i.durum_zamani) ELSE i.durum_zamani END`;

// isDurumu: kalemin sevk durumu (SEVK_DURUMU); firmanın aldığı (işsiz, depodan çıkmış) kalemde 'tamamlandi', zamanı depo çıkışıdır.
export interface SevkDurumuSatiri {
  uretimEmriId: number; hazirZamani: string; kaldirildi: string | null; isId: number | null;
  isDurumu: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi' | null; isDurumZamani: string | null; isIptalEdildi: boolean;
}
// 4655: ürün kalemi sevkiyatta henüz tamamlanmamış emirler (Üretim emri işleri biten emri bu listeyle tutar): kaldırılmamış kalem,
// işsiz, işi iptal ya da işi tamamlanmamış. Depodan çıkmış ama yolda olan kalem de sayılır (emir satırı "Yolda" der); firmanın aldığı sayılmaz.
export const sevkiTamamlanmamisUrunEmirleri = async (db: Db): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT b.uretim_emri_id AS id FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
      WHERE b.kaynak = 'urun' AND b.kaldirildi IS NULL AND (i.id IS NULL OR i.iptal_edildi IS NOT NULL OR i.durum <> 'tamamlandi') AND NOT ${FIRMA_ALDI}
      ORDER BY 1`)).map((r) => r.id);
// Ürünü hâlâ sevk bekleyen emirler: kaldırılmamış, depodan çıkmamış ürün kalemi, işsiz ya da işi iptal edilmemiş ve tamamlanmamış.
export const acikUrunSevkliEmirler = async (db: Db, emirIdleri: readonly number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT b.uretim_emri_id AS id FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
      WHERE b.kaynak = 'urun' AND b.uretim_emri_id = ANY($1::int[]) AND b.kaldirildi IS NULL AND b.depo_zamani IS NULL
        AND (i.id IS NULL OR (i.iptal_edildi IS NULL AND i.durum <> 'tamamlandi'))`, [[...new Set(emirIdleri)]])).map((r) => r.id);
// Emirlerin kaldırılmamış ürün kalemleri; iptal edilen işinki gelmez. cikti: depo çıkışı yazılmış.
export interface EmrinSevkKalemi { kalemId: number; isId: number | null; uretimEmriId: number; adet: string | null; cikti: boolean }
export const emirlerinSevkKalemleri = (db: Db, emirIdleri: readonly number[]): Promise<EmrinSevkKalemi[]> => db.sorgu<EmrinSevkKalemi>(
  `SELECT b.id AS "kalemId", b.is_id AS "isId", b.uretim_emri_id AS "uretimEmriId", b.adet::text AS adet, b.depo_zamani IS NOT NULL AS cikti
     FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
    WHERE b.kaynak = 'urun' AND b.uretim_emri_id = ANY($1::int[]) AND b.kaldirildi IS NULL AND i.iptal_edildi IS NULL`, [[...new Set(emirIdleri)]]);
// 4673: emrin depodan çıkmamış, kaldırılmamış fason gidiş kalemi (işe çevrilmiş olsa da).
export const acikFasonGidisiVarMi = async (db: Db, emirId: number): Promise<boolean> =>
  (await db.tek<{ v: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM sevkiyat_bekleyen
       WHERE kaynak = 'fason' AND uretim_emri_id = $1 AND kaldirildi IS NULL AND depo_zamani IS NULL) AS v`, [emirId]))!.v;
export function emirlerinSevkDurumu(db: Db, emirIdleri: readonly number[]): Promise<SevkDurumuSatiri[]> {
  return db.sorgu<SevkDurumuSatiri>(
    `SELECT DISTINCT ON (b.uretim_emri_id)
       b.uretim_emri_id AS "uretimEmriId", ${zamanMetni('b.hazir_zamani')} AS "hazirZamani", ${zamanMetni('b.kaldirildi')} AS kaldirildi,
       b.is_id AS "isId", ${SEVK_DURUMU} AS "isDurumu", ${zamanMetni(`(${SEVK_ZAMANI})`)} AS "isDurumZamani", COALESCE(i.iptal_edildi IS NOT NULL, false) AS "isIptalEdildi"
     FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
     WHERE b.kaynak = 'urun' AND b.uretim_emri_id = ANY($1::int[])
     -- Kısmi sevkte emrin yeri en geride kalan parçasıdır; kaldırılan parça ancak başka parça yoksa görünür.
     ORDER BY b.uretim_emri_id, b.kaldirildi IS NOT NULL,
       CASE WHEN i.iptal_edildi IS NOT NULL THEN 0 ELSE COALESCE(array_position(ARRAY['havuzda', 'planlandi', 'yolda', 'tamamlandi'], ${SEVK_DURUMU}), 0) END,
       ${SEVK_ZAMANI} DESC NULLS FIRST, b.id`,
    [[...new Set(emirIdleri)]],
  );
}
// İleri izlenebilirlik (E-12): emrin ürününü taşıyan iptal edilmemiş işler, bırakış noktası ve firması; firmanın aldığı kalem işsizdir.
export interface EmirSevkiSatiri {
  uretimEmriId: number; isId: number | null; kalemId: number; tarih: string; durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi'; durumZamani: string;
  adet: string | null; noktaId: number | null; noktaAdi: string | null; firmaId: number | null; bizimArac: boolean;
}
export function emirlerinSevkleri(db: Db, emirIdleri: readonly number[]): Promise<EmirSevkiSatiri[]> {
  return db.sorgu<EmirSevkiSatiri>(
    `SELECT b.uretim_emri_id AS "uretimEmriId", i.id AS "isId", b.id AS "kalemId", ${SEVK_TARIHI} AS tarih, ${SEVK_DURUMU} AS durum,
       ${zamanMetni(`(${SEVK_ZAMANI})`)} AS "durumZamani", b.adet::text AS adet, n.id AS "noktaId", n.ad AS "noktaAdi", COALESCE(b.firma_id, n.firma_id) AS "firmaId", ${BIZIM_ARAC}
     FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id LEFT JOIN sevkiyat_noktasi n ON n.id = i.birakis_noktasi_id
     WHERE b.kaynak = 'urun' AND b.uretim_emri_id = ANY($1::int[]) AND ((i.id IS NOT NULL AND i.iptal_edildi IS NULL) OR ${FIRMA_ALDI})
     ORDER BY b.uretim_emri_id, i.id, b.id`,
    [[...new Set(emirIdleri)]],
  );
}
export async function isinFasonHareketleri(db: Db, isId: number): Promise<number[]> {
  const satirlar = await db.sorgu<{ id: number }>(
    // Tetiklenen işte parçayı depo çıkışı taşır (962 a); durum olayı yalnız tetiksiz eski yoldadır.
    `SELECT b.fason_hareket_id AS id FROM sevkiyat_bekleyen b JOIN sevkiyat_isi i ON i.id = b.is_id
      WHERE b.is_id = $1 AND b.kaynak = 'fason' AND b.fason_hareket_id IS NOT NULL AND i.tetiklendi IS NULL AND b.depo_zamani IS NULL`, [isId],
  );
  return satirlar.map((s) => s.id);
}

// İşlerin taşıdığı biten emir ürünleri (E-12): bekleme listesinden işe çevrilen ürün kaydı ve işin bırakış noktasının firması.
// Yalnız göçten önce düşmüş (otomatik) ve tetiklenmemiş kayıt: Tüm işlerden bırakılan ürünü plan onayı değil depo çıkışı oynatır (962 a).
export function islerinUrunSatirlari(db: Db, isIdleri: readonly number[]): Promise<{ isId: number; uretimEmriId: number; adet: string | null; firmaId: number | null }[]> {
  if (isIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT b.is_id AS "isId", b.uretim_emri_id AS "uretimEmriId", b.adet::text AS adet, COALESCE(b.firma_id, n.firma_id) AS "firmaId"
       FROM sevkiyat_bekleyen b JOIN sevkiyat_isi i ON i.id = b.is_id LEFT JOIN sevkiyat_noktasi n ON n.id = i.birakis_noktasi_id
      WHERE b.is_id = ANY($1::int[]) AND b.kaynak = 'urun' AND b.son_yazan_yer = 'otomatik' AND i.tetiklendi IS NULL AND b.depo_zamani IS NULL
      ORDER BY b.is_id`, [[...isIdleri]],
  );
}

// Faturanın bağlanacağı iş (260 a): türü, iptali, taşıdığı ürünün emri ve firması (alımda alış, ötekinde bırakış noktasının firması).
export function isOzeti(db: Db, id: number): Promise<{
  tur: 'teslimat' | 'alim' | 'aktarma'; iptal: boolean; uretimEmriId: number | null; satisSiparisSatiriId: number | null; firmaId: number | null;
} | null> {
  return db.tek(
    `SELECT i.tur, i.iptal_edildi IS NOT NULL AS iptal, b.uretim_emri_id AS "uretimEmriId", b.satis_siparis_satiri_id AS "satisSiparisSatiriId",
       COALESCE(b.firma_id, n.firma_id) AS "firmaId"
       FROM sevkiyat_isi i
       LEFT JOIN sevkiyat_bekleyen b ON b.is_id = i.id
       LEFT JOIN sevkiyat_noktasi n ON n.id = CASE WHEN i.tur = 'alim' THEN i.alis_noktasi_id ELSE i.birakis_noktasi_id END
      WHERE i.id = $1`, [id],
  );
}

// 4720: faturanın bağlanacağı, firmanın depodan aldığı kalem. Kilit çıkışın geri alınmasıyla sıralar: geri alınan çıkış faturalanmaz,
// faturalanan çıkış geri alınmaz. İşi olan, çıkmamış ya da kaldırılmış kalemde null.
export function firmaAldiKilitle(db: Db, id: number): Promise<{ uretimEmriId: number | null; satisSiparisSatiriId: number | null; firmaId: number | null } | null> {
  return db.tek(
    `SELECT b.uretim_emri_id AS "uretimEmriId", b.satis_siparis_satiri_id AS "satisSiparisSatiriId", b.firma_id AS "firmaId"
       FROM sevkiyat_bekleyen b WHERE b.id = $1 AND b.kaynak IN ('urun', 'siparis') AND ${FIRMA_ALDI} FOR UPDATE`, [id]);
}
export const isIptalMi = async (db: Db, isId: number): Promise<boolean> =>
  (await db.tek<{ v: boolean }>('SELECT iptal_edildi IS NOT NULL AS v FROM sevkiyat_isi WHERE id = $1', [isId]))?.v ?? false;

// Siparişin sevkleri (302 a): emirlerin ürününü taşıyan teslimat işleri (fatura yalnız teslimata bağlanır), iptal edilenler dahil; müşteri sevk
// anında yazılan firma, yoksa bırakış noktasınınki. Firmanın aldığı kalem işsiz satırdır; adedi bilinmiyorsa (emir bitmeden erken çıkış) gelmez.
export interface EmirIsiSatiri {
  isId: number | null; kalemId: number; uretimEmriId: number; tarih: string; durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi'; durumZamani: string;
  adet: string | null; firmaId: number | null; belgeNo: string | null; malzemeNo: number | null; iptal: boolean; bizimArac: boolean;
}
const SIPARIS_SEVKI = `i.id AS "isId", b.id AS "kalemId", ${SEVK_TARIHI} AS tarih, ${SEVK_DURUMU} AS durum, ${zamanMetni(`(${SEVK_ZAMANI})`)} AS "durumZamani",
       b.adet::text AS adet, COALESCE(b.firma_id, n.firma_id) AS "firmaId", i.belge_no AS "belgeNo", b.malzeme_no AS "malzemeNo", i.iptal_edildi IS NOT NULL AS iptal, ${BIZIM_ARAC}
     FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id LEFT JOIN sevkiyat_noktasi n ON n.id = i.birakis_noktasi_id`;
const SIPARIS_SEVKI_KOSULU = `(i.tur = 'teslimat' OR (${FIRMA_ALDI} AND b.adet IS NOT NULL))`;
export function emirlerinIsleri(db: Db, emirIdleri: readonly number[]): Promise<EmirIsiSatiri[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<EmirIsiSatiri>(
    `SELECT b.uretim_emri_id AS "uretimEmriId", ${SIPARIS_SEVKI}
     WHERE b.kaynak = 'urun' AND b.uretim_emri_id = ANY($1::int[]) AND ${SIPARIS_SEVKI_KOSULU}
     ORDER BY 4, i.id, b.id`,
    [[...new Set(emirIdleri)]],
  );
}
// 3429-3 F4: emirsiz satış kalemlerinin (sipariş kaynağı) teslimat işleri, iptal edilenler dahil, ve firmanın aldıkları; aynı satır alanlarıyla.
export interface SiparisKalemiIsiSatiri extends Omit<EmirIsiSatiri, 'uretimEmriId'> { satisSiparisSatiriId: number }
export function siparisKalemlerininIsleri(db: Db, satirIdleri: readonly number[]): Promise<SiparisKalemiIsiSatiri[]> {
  if (satirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<SiparisKalemiIsiSatiri>(
    `SELECT b.satis_siparis_satiri_id AS "satisSiparisSatiriId", ${SIPARIS_SEVKI}
     WHERE b.kaynak = 'siparis' AND b.satis_siparis_satiri_id = ANY($1::int[]) AND ${SIPARIS_SEVKI_KOSULU}
     ORDER BY 4, i.id, b.id`,
    [[...new Set(satirIdleri)]],
  );
}
// Satış satırı başına açık (kaldırılmamış, işi iptal edilmemiş) kalemlerin adedi: aday kalanı bundan bulunur.
export async function siparisKalemiAdetleri(db: Db, satirIdleri: readonly number[]): Promise<Map<number, number>> {
  if (satirIdleri.length === 0) return new Map();
  const satirlar = await db.sorgu<{ id: number; adet: string }>(
    `SELECT b.satis_siparis_satiri_id AS id, sum(b.adet)::text AS adet FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
      WHERE b.kaynak = 'siparis' AND b.satis_siparis_satiri_id = ANY($1::int[]) AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)
      GROUP BY b.satis_siparis_satiri_id`,
    [[...new Set(satirIdleri)]],
  );
  return new Map(satirlar.map((x) => [x.id, Number(x.adet)]));
}
// 4323 D4a: aynı açık sipariş kalemleri takvim satırına göre (satırsız eski kalem null).
export function siparisTakvimAdetleri(db: Db, satirIdleri: readonly number[]): Promise<{ satirId: number; takvimId: number | null; adet: string }[]> {
  if (satirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT b.satis_siparis_satiri_id AS "satirId", b.satis_takvim_id AS "takvimId", sum(b.adet)::text AS adet
       FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
      WHERE b.kaynak = 'siparis' AND b.satis_siparis_satiri_id = ANY($1::int[]) AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)
      GROUP BY b.satis_siparis_satiri_id, b.satis_takvim_id`,
    [[...new Set(satirIdleri)]],
  );
}
// 4324 D1: müşteriye giden ürün ve sipariş kalemlerinin depo çıkışları (teslim performansında fiili sevk). Geri alınan çıkış (depo_zamani
// boşalır) ve kaldırılan kalem sayılmaz; iptal edilen işte kalan kayıt geçmiştir, yükü yeni kayda geçmiştir (isinBekleyenleriniCoz), sayılmaz.
export interface DepoCikisiSatiri { kalemId: number; satisSiparisSatiriId: number | null; satisTakvimId: number | null; uretimEmriId: number | null; adet: string; depoZamani: string }
export function depoCikislari(db: Db, satisSatirIdleri: readonly number[], emirIdleri: readonly number[]): Promise<DepoCikisiSatiri[]> {
  if (satisSatirIdleri.length === 0 && emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<DepoCikisiSatiri>(
    `SELECT b.id AS "kalemId", b.satis_siparis_satiri_id AS "satisSiparisSatiriId", b.satis_takvim_id AS "satisTakvimId", b.uretim_emri_id AS "uretimEmriId",
            b.adet::text AS adet, ${zamanMetni('b.depo_zamani')} AS "depoZamani"
       FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
      WHERE b.yon = 'gidis' AND b.depo_zamani IS NOT NULL AND b.kaldirildi IS NULL AND b.adet IS NOT NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)
        AND ((b.kaynak = 'siparis' AND b.satis_siparis_satiri_id = ANY($1::int[])) OR (b.kaynak = 'urun' AND b.uretim_emri_id = ANY($2::int[])))
      ORDER BY b.depo_zamani, b.id`,
    [[...new Set(satisSatirIdleri)], [...new Set(emirIdleri)]],
  );
}
// 4819: sevk kalemlerinin satış satırı bağları (sipariş kalemi satırla, ürün kalemi emirle). sayilan: satırlara ya da emirlere bağlı,
// kaldırılmamış gidiş kalemlerinden iptal edilmemiş işte olan (depodan çıkmış dahil), firmanın aldığı ve firmaya bırakılmış, çıkmamış olan.
export interface SevkBagiSatiri { id: number; kaynak: string; satisSiparisSatiriId: number | null; satisTakvimId: number | null; uretimEmriId: number | null; adet: string | null }
const SEVK_BAGI = `b.id, b.kaynak, b.satis_siparis_satiri_id AS "satisSiparisSatiriId", b.satis_takvim_id AS "satisTakvimId", b.uretim_emri_id AS "uretimEmriId",
  b.adet::text AS adet`;
const SAYILAN_SEVK = `b.yon = 'gidis' AND b.kaldirildi IS NULL AND b.adet IS NOT NULL
        AND ((i.id IS NOT NULL AND i.iptal_edildi IS NULL) OR (b.is_id IS NULL AND (b.depo_zamani IS NOT NULL OR (b.tasima = 'firma' AND b.serbest_zamani IS NOT NULL))))`;
export function sevkBaglari(db: Db, idler: readonly number[]): Promise<SevkBagiSatiri[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu<SevkBagiSatiri>(`SELECT ${SEVK_BAGI} FROM sevkiyat_bekleyen b WHERE b.id = ANY($1::int[]) ORDER BY b.id`, [[...new Set(idler)]]);
}
export function sayilanSevkBaglari(db: Db, satisSatirIdleri: readonly number[], emirIdleri: readonly number[]): Promise<SevkBagiSatiri[]> {
  if (satisSatirIdleri.length === 0 && emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<SevkBagiSatiri>(
    `SELECT ${SEVK_BAGI} FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
      WHERE ${SAYILAN_SEVK}
        AND ((b.kaynak = 'siparis' AND b.satis_siparis_satiri_id = ANY($1::int[])) OR (b.kaynak = 'urun' AND b.uretim_emri_id = ANY($2::int[])))
      ORDER BY b.id`,
    [[...new Set(satisSatirIdleri)], [...new Set(emirIdleri)]],
  );
}
// 4827: sevke alınmış kalemlerin bağlandığı satış satırları ve emirler; "Fazla olanlar" süzgecinin adayları.
export async function sayilanSevkKaynaklari(db: Db): Promise<{ satirIdleri: number[]; emirIdleri: number[] }> {
  const l = await db.sorgu<{ satirId: number | null; emirId: number | null }>(
    `SELECT DISTINCT CASE WHEN b.kaynak = 'siparis' THEN b.satis_siparis_satiri_id END AS "satirId", CASE WHEN b.kaynak = 'urun' THEN b.uretim_emri_id END AS "emirId"
       FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id WHERE ${SAYILAN_SEVK} AND b.kaynak IN ('siparis', 'urun')`, [],
  );
  return { satirIdleri: l.flatMap((x) => (x.satirId === null ? [] : [x.satirId])), emirIdleri: l.flatMap((x) => (x.emirId === null ? [] : [x.emirId])) };
}
// 4819: satış satırlarının fazla sevk onayları; yalnız eklenir.
export interface FazlaOnayiSatiri {
  satirId: number; takvimId: number | null; siparisAdedi: string; fazla: string; kapsanan: number[]; kisiId: number; zaman: string; aciklama: string | null;
}
export function fazlaOnaylari(db: Db, satirIdleri: readonly number[]): Promise<FazlaOnayiSatiri[]> {
  return db.sorgu<FazlaOnayiSatiri>(
    `SELECT satis_siparis_satiri_id AS "satirId", satis_takvim_id AS "takvimId", siparis_adedi::text AS "siparisAdedi", fazla_adet::text AS fazla, kapsanan_kalemler AS kapsanan,
            kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman, aciklama
       FROM sevkiyat_fazla_onayi WHERE satis_siparis_satiri_id = ANY($1::int[]) ORDER BY id`, [[...new Set(satirIdleri)]],
  );
}
export function fazlaOnayiEkle(db: Db, o: {
  bekleyenId: number; satirId: number; takvimId: number | null; siparis: number; onceki: number; simdiki: number; fazla: number; kapsanan: readonly number[]; kisiId: number;
  aciklama?: string | null;
}): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO sevkiyat_fazla_onayi (bekleyen_id, satis_siparis_satiri_id, satis_takvim_id, siparis_adedi, onceki_adet, simdiki_adet, fazla_adet, kapsanan_kalemler, kisi_id, aciklama)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::int[], $9, $10)`,
    [o.bekleyenId, o.satirId, o.takvimId, o.siparis, o.onceki, o.simdiki, o.fazla, [...o.kapsanan], o.kisiId, o.aciklama ?? null],
  );
}
export function kalemlerinFazlaOnaylari(db: Db, idler: readonly number[]): Promise<{ bekleyenId: number; fazla: string; siparisAdedi: string; kisiId: number; zaman: string; aciklama: string | null }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT bekleyen_id AS "bekleyenId", fazla_adet::text AS fazla, siparis_adedi::text AS "siparisAdedi", kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman, aciklama
       FROM sevkiyat_fazla_onayi WHERE bekleyen_id = ANY($1::int[]) ORDER BY id`, [[...new Set(idler)]],
  );
}
// Sipariş artık onaylı değilse ya da kalem emirsiz değilse işe girmemiş sipariş kalemleri kaldırılır; işteki kaleme ve depodan
// çıkmış kaleme dokunulmaz (kaldırılsa satır yeniden aday olur, ürün ikinci kez sevk edilirdi).
export function siparisKalemleriniKaldir(db: Db, satirIdleri: readonly number[], kisiId: number): Promise<{ id: number }[]> {
  if (satirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<{ id: number }>(
    `UPDATE sevkiyat_bekleyen SET kaldirildi = now(), kaldiran_kisi_id = $2
      WHERE kaynak = 'siparis' AND satis_siparis_satiri_id = ANY($1::int[]) AND is_id IS NULL AND kaldirildi IS NULL AND depo_zamani IS NULL RETURNING id`,
    [[...new Set(satirIdleri)], kisiId],
  );
}
// İşe girmiş (iptal edilmemiş işte) ya da firmanın aldığı sipariş kalemi olan satış satırları: sipariş düzenlemesinde kilitlidir (SIP-19).
export async function iseGirmisSiparisSatirlari(db: Db, satirIdleri: readonly number[]): Promise<Set<number>> {
  if (satirIdleri.length === 0) return new Set();
  const satirlar = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT b.satis_siparis_satiri_id AS id FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
      WHERE b.kaynak = 'siparis' AND b.satis_siparis_satiri_id = ANY($1::int[]) AND b.kaldirildi IS NULL
        AND ((i.id IS NOT NULL AND i.iptal_edildi IS NULL) OR ${FIRMA_ALDI})`,
    [[...new Set(satirIdleri)]],
  );
  return new Set(satirlar.map((x) => x.id));
}
// Satış satırı başına kalem kilidi: iki serbest bırakma aynı kalanı iki kez açmaz.
export const siparisKalemiKilidi = (db: Db, satirId: number): Promise<void> => islemKilidiAl(db, 'sevkiyat-siparis-kalemi', satirId);

// Okutulan ürünün sevkleri (kart #96): emrin ya da kartın kaldırılmamış ürün kayıtları; işe çevrilmişse yalnız kapanmamış
// (tamamlanmamış, iptal edilmemiş) teslimat işi.
export interface OkutulanSevkSatiri {
  bekleyenId: number; uretimEmriId: number | null; malzemeNo: number | null; adet: string | null; firmaId: number | null;
  isId: number | null; tarih: string | null; durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi' | null; belgeNo: string | null;
}
export function okutulanSevkler(db: Db, s: { uretimEmriId: number | null; malzemeNo: number | null }): Promise<OkutulanSevkSatiri[]> {
  return db.sorgu<OkutulanSevkSatiri>(
    `SELECT b.id AS "bekleyenId", b.uretim_emri_id AS "uretimEmriId", b.malzeme_no AS "malzemeNo", b.adet::text AS adet,
       COALESCE(b.firma_id, n.firma_id) AS "firmaId", i.id AS "isId", i.tarih::text AS tarih, i.durum, i.belge_no AS "belgeNo"
     FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id LEFT JOIN sevkiyat_noktasi n ON n.id = i.birakis_noktasi_id
     WHERE b.kaynak = 'urun' AND b.kaldirildi IS NULL
       AND ($1::int IS NULL OR b.uretim_emri_id = $1) AND ($2::int IS NULL OR b.malzeme_no = $2)
       AND (b.is_id IS NULL OR (i.iptal_edildi IS NULL AND i.durum <> 'tamamlandi' AND i.tur = 'teslimat'))
     ORDER BY b.hazir_zamani, b.id LIMIT 50`,
    [s.uretimEmriId, s.malzemeNo],
  );
}

// Talebin bekleme listesindeki alım satırları (kart #1310); listeden kaldırılanlar yok sayılır, işe çevrilenler de döner. 4068: fason
// sipariş satırının alımı satırla eşleşir; diğerleri firmayla.
export interface TalepAlimSatiri {
  id: number; firmaId: number | null; istenenTarih: string | null; isId: number | null; tasima: 'biz' | 'firma' | null;
  siparisSatiriId: number | null; uretimEmriId: number | null; isEmriId: number | null; malzemeNo: number | null; adet: string | null;
  gidisBekleyenId: number | null;
}
export function talebinAlimlari(db: Db, talepId: string): Promise<TalepAlimSatiri[]> {
  return db.sorgu(
    `SELECT id, firma_id AS "firmaId", istenen_tarih::text AS "istenenTarih", is_id AS "isId", tasima, siparis_satiri_id AS "siparisSatiriId",
            uretim_emri_id AS "uretimEmriId", is_emri_id AS "isEmriId", malzeme_no AS "malzemeNo", adet::text AS adet,
            gidis_bekleyen_id AS "gidisBekleyenId" FROM sevkiyat_bekleyen
      WHERE kaynak = 'alim' AND talep_id = $1 AND kaldirildi IS NULL ORDER BY id FOR UPDATE`, [talepId]);
}
// 4315: fason adımının açık gidiş kalemi (depodan çıkmamış, hareketi yazılmamış); dönüşü (fason dönüşü ya da fason alımı) varsa donusVar.
export function acikFasonGidisi(db: Db, isEmriId: number): Promise<{ id: number; donusVar: boolean } | null> {
  return db.tek(
    `SELECT b.id, EXISTS (SELECT 1 FROM sevkiyat_bekleyen d WHERE d.gidis_bekleyen_id = b.id) AS "donusVar" FROM sevkiyat_bekleyen b
      WHERE b.kaynak = 'fason' AND b.is_emri_id = $1 AND b.fason_hareket_id IS NULL AND b.depo_zamani IS NULL AND b.kaldirildi IS NULL
      ORDER BY b.id LIMIT 1 FOR UPDATE`, [isEmriId]);
}
// 4315: fason alımının gidişe bağı kalkar ve alımın açtığı gidiş (yalnız alıma bağlı, işe çevrilmemiş, hareketsiz, depodan çıkmamış)
// kaldırılır. idler boşsa adımın bütün böyle gidişleri (gidiş Üretim akışından yazıldı); doluysa yalnız o gidişler (alım kalktı).
export async function alimGidisleriniKaldir(db: Db, kisiId: number, k: { isEmriId: number } | { gidisIdleri: readonly number[] }): Promise<void> {
  const gidisler = await db.sorgu<{ id: number }>(
    `SELECT b.id FROM sevkiyat_bekleyen b
      WHERE b.kaynak = 'fason' AND b.fason_hareket_id IS NULL AND b.is_id IS NULL AND b.depo_zamani IS NULL AND b.kaldirildi IS NULL
        AND (CASE WHEN $1::int IS NULL THEN b.id = ANY($2::int[]) ELSE b.is_emri_id = $1 END)
        AND EXISTS (SELECT 1 FROM sevkiyat_bekleyen d WHERE d.gidis_bekleyen_id = b.id AND d.kaynak = 'alim')
      FOR UPDATE`,
    ['isEmriId' in k ? k.isEmriId : null, 'gidisIdleri' in k ? [...k.gidisIdleri] : []],
  );
  const idler = gidisler.map((g) => g.id);
  if ('isEmriId' in k) {
    await db.sorgu("UPDATE sevkiyat_bekleyen SET gidis_bekleyen_id = NULL WHERE kaynak = 'alim' AND gidis_bekleyen_id = ANY($1::int[])", [idler]);
  } else {
    await db.sorgu("UPDATE sevkiyat_bekleyen SET gidis_bekleyen_id = NULL WHERE kaynak = 'alim' AND kaldirildi IS NOT NULL AND gidis_bekleyen_id = ANY($1::int[])", [[...k.gidisIdleri]]);
  }
  const kalan = new Set((await db.sorgu<{ gidisId: number }>('SELECT gidis_bekleyen_id AS "gidisId" FROM sevkiyat_bekleyen WHERE gidis_bekleyen_id = ANY($1::int[])', [idler])).map((x) => x.gidisId));
  await db.sorgu('UPDATE sevkiyat_bekleyen SET kaldirildi = now(), kaldiran_kisi_id = $2 WHERE id = ANY($1::int[])', [idler.filter((id) => !kalan.has(id)), kisiId]);
}
// 4068: fason alımının emri, kartı ve adedi satın almadaki satırı izler; işe çevrilmiş kayda dokunulmaz.
export function bekleyenAlimiYaz(db: Db, id: number, a: { uretimEmriId: number | null; isEmriId: number | null; malzemeNo: number | null; adet: string | null }): Promise<unknown> {
  return db.sorgu('UPDATE sevkiyat_bekleyen SET uretim_emri_id = $2, is_emri_id = $3, malzeme_no = $4, adet = $5 WHERE id = $1 AND is_id IS NULL',
    [id, a.uretimEmriId, a.isEmriId, a.malzemeNo, a.adet]);
}
export function bekleyenTarihiYaz(db: Db, id: number, istenenTarih: string | null): Promise<unknown> {
  return db.sorgu('UPDATE sevkiyat_bekleyen SET istenen_tarih = $2 WHERE id = $1 AND is_id IS NULL', [id, istenenTarih]);
}

// ---------- tüm işler (960) ----------

// Kalemin işi (iptal edilen işteki kalem yeni açık kayda geçmiştir, listeye girmez).
export interface KalemSatiri extends BekleyenSatiri {
  isTarih: string | null; isDurumu: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi' | null; isTetiklendi: string | null; isNoktaFirmaId: number | null;
}
const KALEM_ALANLARI = `${bekleyenAlanlari('b')}, i.tarih::text AS "isTarih", i.durum AS "isDurumu", ${zamanMetni('i.tetiklendi')} AS "isTetiklendi",
  n.firma_id AS "isNoktaFirmaId"`;
const KALEM_KAYNAKLARI = `sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
  LEFT JOIN sevkiyat_noktasi n ON n.id = CASE WHEN i.tur = 'alim' THEN i.alis_noktasi_id ELSE i.birakis_noktasi_id END`;
// 4731: emirsiz fason dönüşünü yalnız depo kapatır; tetiksiz tamamlanan iş parçayı stoğa almaz, satır beklemeye devam eder.
const EMIRSIZ_DONUS = "(b.elle_turu IS NOT DISTINCT FROM 'fason' AND b.yon = 'gelis')";
const IS_BITISI = `CASE WHEN i.durum = 'tamamlandi' AND NOT ${EMIRSIZ_DONUS} THEN i.durum_zamani END`;
// Açık kalemler ve aralıkta biten kalemler (depo yaptı ya da eski akışta iş tamamlandı); gün tesis gününe göre.
// teslimsiz: depodan çıkmış ama teslimi yazılmamış (yolda, havuza dönmüş ya da yeniden araca verilmiş) kalem, çıkış günü aralık dışında kalsa da gelir.
export function tumIsKalemleri(db: Db, aralik: { baslangic: string; bitis: string }, teslimsiz = false): Promise<KalemSatiri[]> {
  return db.sorgu<KalemSatiri>(
    `SELECT ${KALEM_ALANLARI} FROM ${KALEM_KAYNAKLARI}
      WHERE b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)
        AND (COALESCE(b.depo_zamani, ${IS_BITISI}) IS NULL
          OR (COALESCE(b.depo_zamani, i.durum_zamani) AT TIME ZONE 'Europe/Istanbul')::date BETWEEN $1::date AND $2::date
          OR ($3::boolean AND b.yon = 'gidis' AND i.durum <> 'tamamlandi'))
      ORDER BY b.id`,
    [aralik.baslangic, aralik.bitis, teslimsiz],
  );
}
// 5104: işlerin tablodaki ayrıntısı. Araç, işin son planındaki duraktır; yapılamadı yazılmış durak geçmiştir, iş o araçta değildir.
// Durak numarası ardışık aynı nokta ve yönü tek durak sayar (alış ile bırakış ayrıdır), fabrikaya ara dönüşü saymaz (gün planındaki sayım).
export interface IsAyrintisiSatiri {
  id: number; belgeNo: string | null; kilogram: string | null; palet: number | null; paletOrtak: boolean; enErken: string | null; enGec: string | null;
  noktaId: number | null; yapilamadiSayisi: number; sonNot: string | null; sonAracAd: string | null;
  aracId: number | null; aracAd: string | null; plaka: string | null; sira: number | null; onayli: boolean | null; seferNo: number | null;
  soforKisiId: number | null; yolaCikis: string | null;
}
export function islerinAyrintilari(db: Db, isIdleri: readonly number[]): Promise<IsAyrintisiSatiri[]> {
  if (isIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<IsAyrintisiSatiri>(
    `WITH isler AS (SELECT * FROM sevkiyat_isi WHERE id = ANY($1::int[])),
     son AS (
       SELECT DISTINCT ON (d.is_id) d.is_id, d.plan_id, d.arac_id, d.sefer_no, d.sira, ${ARAC_ONAYI} AS onayli, pa.sofor_kisi_id, pa.yola_cikis
         FROM sevkiyat_plan_duragi d JOIN sevkiyat_plani p ON p.id = d.plan_id JOIN sevkiyat_plan_araci pa ON ${DURAGIN_ARACI}
        WHERE d.is_id = ANY($1::int[]) AND d.sonuc IS DISTINCT FROM 'yapilamadi'
        ORDER BY d.is_id, p.tarih DESC, d.sira),
     durak AS (
       SELECT d.plan_id, d.arac_id, d.sefer_no, d.sira, d.is_id, d.alis, CASE WHEN d.alis THEN x.alis_noktasi_id ELSE x.birakis_noktasi_id END AS nokta_id
         FROM sevkiyat_plan_duragi d LEFT JOIN sevkiyat_isi x ON x.id = d.is_id
        WHERE (d.plan_id, d.arac_id, d.sefer_no) IN (SELECT plan_id, arac_id, sefer_no FROM son)),
     isaretli AS (
       SELECT *, (is_id IS NOT NULL AND (nokta_id IS DISTINCT FROM lag(nokta_id) OVER w OR alis IS DISTINCT FROM lag(alis) OVER w))::int AS yeni
         FROM durak WINDOW w AS (PARTITION BY plan_id, arac_id, sefer_no ORDER BY sira)),
     sirali AS (SELECT plan_id, arac_id, sefer_no, sira, sum(yeni) OVER (PARTITION BY plan_id, arac_id, sefer_no ORDER BY sira)::int AS no FROM isaretli)
     SELECT i.id, i.belge_no AS "belgeNo", NULLIF(i.agirlik_kilogram, 0)::text AS kilogram, i.palet_sayisi AS palet, i.palet_grubu IS NOT NULL AS "paletOrtak",
            to_char(CASE WHEN i.tur = 'alim' THEN i.alis_en_erken ELSE i.birakis_en_erken END, 'HH24:MI') AS "enErken",
            to_char(CASE WHEN i.tur = 'alim' THEN i.alis_en_gec ELSE i.birakis_en_gec END, 'HH24:MI') AS "enGec",
            CASE WHEN i.tur = 'alim' THEN i.alis_noktasi_id ELSE i.birakis_noktasi_id END AS "noktaId",
            (SELECT count(*)::int FROM sevkiyat_plan_duragi y WHERE y.is_id = i.id AND y.sonuc = 'yapilamadi' AND y.alis = (i.tur = 'alim')) AS "yapilamadiSayisi",
            (SELECT y.sonuc_notu FROM sevkiyat_plan_duragi y WHERE y.is_id = i.id AND y.sonuc = 'yapilamadi' ORDER BY y.sonuc_zamani DESC LIMIT 1) AS "sonNot",
            (SELECT o.ad FROM sevkiyat_plan_duragi y JOIN sevkiyat_araci o ON o.id = y.arac_id WHERE y.is_id = i.id AND y.sonuc = 'yapilamadi' ORDER BY y.sonuc_zamani DESC LIMIT 1) AS "sonAracAd",
            a.id AS "aracId", a.ad AS "aracAd", a.plaka, s.no AS sira, son.onayli, son.sefer_no AS "seferNo",
            son.sofor_kisi_id AS "soforKisiId", to_json(son.yola_cikis) #>> '{}' AS "yolaCikis"
       FROM isler i
       LEFT JOIN son ON son.is_id = i.id
       LEFT JOIN sirali s ON s.plan_id = son.plan_id AND s.arac_id = son.arac_id AND s.sefer_no = son.sefer_no AND s.sira = son.sira
       LEFT JOIN sevkiyat_araci a ON a.id = son.arac_id
      ORDER BY i.id`,
    [[...new Set(isIdleri)]],
  );
}
// 4767: fason adımlarının dönüş kalemleri (fason dönüşü ve siparişin alımı), kapananlar dahil; iptal edilen işteki kalemin yükü yeni kayıttadır.
export function fasonDonusKalemleri(db: Db, isEmriIdleri: readonly number[]): Promise<DonusKalemi[]> {
  return db.sorgu<DonusKalemi>(
    `SELECT b.id, b.is_emri_id AS "isEmriId", b.adet::text AS adet, b.kabul_adet::text AS "kabulAdet",
            (b.depo_zamani IS NOT NULL OR (i.durum = 'tamamlandi' AND i.tetiklendi IS NULL)) IS TRUE AS kapali,
            (g.id IS NOT NULL AND g.depo_zamani IS NULL) AS "gidisBekliyor"
       FROM ${KALEM_KAYNAKLARI} LEFT JOIN sevkiyat_bekleyen g ON g.id = b.gidis_bekleyen_id
      WHERE b.is_emri_id = ANY($1::int[]) AND b.kaynak IN ('alim', 'fason-donus') AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)`,
    [[...new Set(isEmriIdleri)]],
  );
}
// Genel arama (932 a): sevk kalemi olan emirler ve o emirlerin kalemleri (iptal edilen işteki kalem yeni açık kayda geçmiştir).
export async function kalemliEmirler(db: Db): Promise<number[]> {
  const satirlar = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT b.uretim_emri_id AS id FROM ${KALEM_KAYNAKLARI}
      WHERE b.uretim_emri_id IS NOT NULL AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)`,
  );
  return satirlar.map((x) => x.id);
}
export function emirlerinKalemleri(db: Db, emirIdleri: readonly number[], sinir: number): Promise<KalemSatiri[]> {
  return db.sorgu<KalemSatiri>(
    `SELECT ${KALEM_ALANLARI} FROM ${KALEM_KAYNAKLARI}
      WHERE b.uretim_emri_id = ANY($1::int[]) AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)
      ORDER BY b.id DESC LIMIT $2`,
    [[...new Set(emirIdleri)], sinir],
  );
}
// Adres araması (2106 a): emirlerin kalemlerini taşıyan işler ve işin noktası; iptal edilen iş, kaldırılan kalem ve işe girmemiş kalem çıkmaz.
export interface EmirIsNoktasi {
  uretimEmriId: number; isId: number; tarih: string; durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi'; tur: 'teslimat' | 'alim' | 'aktarma';
  noktaId: number; noktaAd: string; adres: string | null; enlem: string; boylam: string;
}
export function emirlerinIsNoktalari(db: Db, emirIdleri: readonly number[], sinir: number): Promise<EmirIsNoktasi[]> {
  return db.sorgu<EmirIsNoktasi>(
    `SELECT DISTINCT ON (i.tarih, i.id, b.uretim_emri_id) b.uretim_emri_id AS "uretimEmriId", i.id AS "isId", i.tarih::text AS tarih, i.durum, i.tur,
            n.id AS "noktaId", n.ad AS "noktaAd", n.adres, n.enlem::text AS enlem, n.boylam::text AS boylam
       FROM ${KALEM_KAYNAKLARI}
      WHERE b.uretim_emri_id = ANY($1::int[]) AND b.kaldirildi IS NULL AND i.id IS NOT NULL AND i.iptal_edildi IS NULL AND n.id IS NOT NULL
      ORDER BY i.tarih DESC, i.id DESC, b.uretim_emri_id LIMIT $2`,
    [[...new Set(emirIdleri)], sinir],
  );
}
// Onaylı kapanış (1075 a): emrin depodan çıkan ürün adedi. Kalem depo çıkışıyla, eski akışta işi tamamlanınca çıkmış sayılır (Tüm işler
// kalıbı); kaldırılan ve iptal edilen işte kalan kayıt sayılmaz (yükü yeni açık kayda geçmiştir).
export function emirlerinCikanUrunu(db: Db, emirIdleri: readonly number[]): Promise<{ uretimEmriId: number; adet: string }[]> {
  return db.sorgu(
    `SELECT b.uretim_emri_id AS "uretimEmriId", sum(b.adet)::text AS adet FROM ${KALEM_KAYNAKLARI}
      WHERE b.kaynak = 'urun' AND b.uretim_emri_id = ANY($1::int[]) AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)
        AND COALESCE(b.depo_zamani, CASE WHEN i.durum = 'tamamlandi' THEN i.durum_zamani END) IS NOT NULL
      GROUP BY b.uretim_emri_id`, [emirIdleri],
  );
}
export function kalemleriKilitle(db: Db, idler: readonly number[]): Promise<KalemSatiri[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu<KalemSatiri>(`SELECT ${KALEM_ALANLARI} FROM ${KALEM_KAYNAKLARI} WHERE b.id = ANY($1::int[]) ORDER BY b.id FOR UPDATE OF b`, [[...new Set(idler)]]);
}
export function isinKalemleri(db: Db, isId: number): Promise<KalemSatiri[]> {
  return db.sorgu<KalemSatiri>(`SELECT ${KALEM_ALANLARI} FROM ${KALEM_KAYNAKLARI} WHERE b.is_id = $1 ORDER BY b.id FOR UPDATE OF b`, [isId]);
}
export function islerinKalemleri(db: Db, isIdleri: readonly number[]): Promise<KalemSatiri[]> {
  return db.sorgu<KalemSatiri>(`SELECT ${KALEM_ALANLARI} FROM ${KALEM_KAYNAKLARI} WHERE b.is_id = ANY($1::int[]) AND b.kaldirildi IS NULL ORDER BY b.id`, [isIdleri]);
}
// Kalemi olan aday kaynakları: ürünün emri, açık fason gidişinin adımı, açık alımın sipariş satırı.
export async function kalemliKaynaklar(db: Db): Promise<{ urun: Set<number>; fason: Set<number>; alim: Set<number> }> {
  const satirlar = await db.sorgu<{ kaynak: string; id: number }>(
    `SELECT DISTINCT 'urun' AS kaynak, uretim_emri_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'urun'
     UNION SELECT DISTINCT 'fason', is_emri_id FROM sevkiyat_bekleyen
       WHERE kaynak = 'fason' AND is_emri_id IS NOT NULL AND depo_zamani IS NULL AND kaldirildi IS NULL AND fason_hareket_id IS NULL
     UNION SELECT DISTINCT 'alim', siparis_satiri_id FROM sevkiyat_bekleyen WHERE kaynak = 'alim' AND siparis_satiri_id IS NOT NULL AND kaldirildi IS NULL`,
  );
  const sonuc = { urun: new Set<number>(), fason: new Set<number>(), alim: new Set<number>() };
  for (const s of satirlar) sonuc[s.kaynak as keyof typeof sonuc].add(s.id);
  return sonuc;
}
export function urunKokKalemi(db: Db, uretimEmriId: number): Promise<BekleyenSatiri | null> {
  return db.tek<BekleyenSatiri>(
    `SELECT ${BEKLEYEN_ALANLARI} FROM sevkiyat_bekleyen WHERE kaynak = 'urun' AND uretim_emri_id = $1 AND ust_bekleyen_id IS NULL FOR UPDATE`, [uretimEmriId],
  );
}
// 4389: dağıtılan emrin açık ürün kalemleri, taşıma için kilitli (iptal edilen işte kalan geçmiş kayıt sayılmaz, yükü açık kopyadadır).
export function emrinAcikUrunKalemleri(db: Db, uretimEmriId: number): Promise<KalemSatiri[]> {
  return db.sorgu<KalemSatiri>(
    `SELECT ${KALEM_ALANLARI} FROM ${KALEM_KAYNAKLARI}
      WHERE b.kaynak = 'urun' AND b.uretim_emri_id = $1 AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)
      ORDER BY b.id FOR UPDATE OF b`, [uretimEmriId],
  );
}
// 4389: verilenlerden kaldırılmamış ürün kalemi olan emirler (iptal edilen işte kalan geçmiş kayıt sayılmaz; çıkmış kalem sayılır).
export async function urunKalemliEmirler(db: Db, emirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  if (emirIdleri.length === 0) return new Set();
  const satirlar = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT b.uretim_emri_id AS id FROM ${KALEM_KAYNAKLARI}
      WHERE b.kaynak = 'urun' AND b.uretim_emri_id = ANY($1::int[]) AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)`,
    [[...new Set(emirIdleri)]],
  );
  return new Set(satirlar.map((x) => x.id));
}
// 4389: kalemin serbest bırakılışı (anı, taşıma, erken çıkış) partinin kök kalemine geçer; yazan "otomatik" ve dağıtan kişidir. İstenen gün
// boş kalır: parti bitince partinin teslimi yazılır (dağıtımda partinin teslimi henüz yazılmamış olabilir). Partinin kök kalemi varsa
// dokunulmaz (null döner).
export async function urunKaleminiPartiyeKopyala(db: Db, kaynakId: number, partiEmirId: number, kisiId: number): Promise<number | null> {
  return (await db.tek<{ id: number }>(
    `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, malzeme_no, adet, istenen_tarih, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer,
       son_yazan_zamani, erken_zamani, erken_kisi_id, erken_gerekce)
     SELECT kaynak, yon, $2, malzeme_no, NULL, NULL, serbest_zamani, tasima, $3, 'otomatik', now(), erken_zamani, erken_kisi_id, erken_gerekce
       FROM sevkiyat_bekleyen WHERE id = $1 AND kaynak = 'urun'
     ON CONFLICT (uretim_emri_id) WHERE kaynak = 'urun' AND ust_bekleyen_id IS NULL DO NOTHING
     RETURNING id`, [kaynakId, partiEmirId, kisiId],
  ))?.id ?? null;
}
// Serbest bırakma ya da erkene çevirme: serbest anı ilk bırakıştır; taşıma ve son yazan her yazımda yenilenir.
export function serbestYaz(db: Db, id: number, s: SerbestYazisi): Promise<unknown> {
  return db.sorgu(
    `UPDATE sevkiyat_bekleyen SET serbest_zamani = COALESCE(serbest_zamani, now()), tasima = $2, son_yazan_kisi_id = $3, son_yazan_yer = $4, son_yazan_zamani = now(),
       erken_zamani = CASE WHEN $5::int IS NULL THEN erken_zamani ELSE now() END, erken_kisi_id = COALESCE($5, erken_kisi_id), erken_gerekce = COALESCE($6, erken_gerekce)
      WHERE id = $1 AND kaldirildi IS NULL AND depo_zamani IS NULL`,
    [id, s.tasima, s.kisiId, s.yer, s.erken?.kisiId ?? null, s.erken?.gerekce ?? null],
  );
}
// 5416: bir kabulün malını almaya gidecek, bitmemiş işler. Alım kalemi sipariş satırına ya da talebe, fason dönüşü işine, emirsiz dönüş giden karta bağlıdır.
export interface AlmaSuzgeci { siparisSatirIdleri: readonly number[]; talepIdleri: readonly string[]; isEmriIdleri: readonly number[]; gidenMalzemeler: readonly number[] }
export const acikAlmaKalemleri = (db: Db, s: AlmaSuzgeci): Promise<{ kalemId: number; isId: number }[]> => db.sorgu(
  `SELECT b.id AS "kalemId", b.is_id AS "isId" FROM sevkiyat_bekleyen b JOIN sevkiyat_isi i ON i.id = b.is_id
    WHERE b.yon = 'gelis' AND b.kaldirildi IS NULL AND i.iptal_edildi IS NULL AND i.durum <> 'tamamlandi'
      AND (b.siparis_satiri_id = ANY($1::int[]) OR (b.siparis_satiri_id IS NULL AND b.talep_id = ANY($2::uuid[])) OR b.is_emri_id = ANY($3::int[]) OR (${EMIRSIZ_DONUS} AND b.malzeme_no = ANY($4::int[])))
    ORDER BY b.id`, [s.siparisSatirIdleri, s.talepIdleri, s.isEmriIdleri, s.gidenMalzemeler]);
export const kalemiIstenAyir = (db: Db, id: number): Promise<unknown> => db.sorgu('UPDATE sevkiyat_bekleyen SET is_id = NULL WHERE id = $1', [id]);
// Firma taşımasının işi yoktur; işteki kalem önce işinden ayrılır (is-ayirma.ts).
export function tasimaYaz(db: Db, id: number, tasima: 'biz' | 'firma', yer: SonYazanYeri, kisiId: number | null): Promise<unknown> {
  return db.sorgu(
    `UPDATE sevkiyat_bekleyen SET tasima = $2, son_yazan_kisi_id = $3, son_yazan_yer = $4, son_yazan_zamani = now() WHERE id = $1`, [id, tasima, kisiId, yer],
  );
}
export function tetikYaz(db: Db, isId: number, kisiId: number | null): Promise<unknown> {
  return db.sorgu(
    'UPDATE sevkiyat_isi SET tetiklendi = CASE WHEN $2::int IS NULL THEN NULL ELSE now() END, tetikleyen_kisi_id = $2 WHERE id = $1', [isId, kisiId],
  );
}
export function isTetigi(db: Db, isId: number): Promise<{ durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi'; tetiklendi: string | null; iptal: boolean } | null> {
  return db.tek(`SELECT durum, ${zamanMetni('tetiklendi')} AS tetiklendi, iptal_edildi IS NOT NULL AS iptal FROM sevkiyat_isi WHERE id = $1 FOR UPDATE`, [isId]);
}
// Depo: kabul bekleyen kalemler ve bırakılmış, çıkmamış gidişler. Gelişte firma taşımasında serbest bırakma, araçla taşımada işin tetiği depoya
// düşürür (966 b); gidiş araç planını beklemeden de çıkabilir (5416), hangisinin çıkacağını depodanGonderilebilir söyler.
export function depodakiKalemler(db: Db): Promise<KalemSatiri[]> {
  return db.sorgu<KalemSatiri>(
    `SELECT ${KALEM_ALANLARI} FROM ${KALEM_KAYNAKLARI}
      WHERE b.serbest_zamani IS NOT NULL AND b.depo_zamani IS NULL AND b.kaldirildi IS NULL
        AND ((b.yon = 'gidis' AND i.iptal_edildi IS NULL) OR (b.tasima = 'firma') OR (i.tetiklendi IS NOT NULL AND i.iptal_edildi IS NULL) OR (${EMIRSIZ_DONUS} AND i.durum = 'tamamlandi' AND i.iptal_edildi IS NULL))
      ORDER BY COALESCE(i.tetiklendi, b.serbest_zamani), b.id`,
  );
}
// 4746: depodan çıkmamış ürün kalemleri; iptal edilen ya da tamamlanan işteki kalem (yükü yeni kayıttadır ya da teslim edilmiştir) gelmez.
export function acikUrunKalemleri(db: Db): Promise<KalemSatiri[]> {
  return db.sorgu<KalemSatiri>(
    `SELECT ${KALEM_ALANLARI} FROM ${KALEM_KAYNAKLARI}
      WHERE b.kaynak = 'urun' AND b.depo_zamani IS NULL AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR (i.iptal_edildi IS NULL AND i.durum <> 'tamamlandi'))
      ORDER BY b.id`,
  );
}
// Depo yaptı: gidişte son çıkış, gelişte kabulün tamamı. Kısmi kabulde yalnız kabul adedi artar.
export function depoYaz(db: Db, id: number, kisiId: number, kabulAdet: string | null, tamam: boolean): Promise<unknown> {
  return db.sorgu(
    `UPDATE sevkiyat_bekleyen SET kabul_adet = CASE WHEN $3::numeric IS NULL THEN kabul_adet ELSE COALESCE(kabul_adet, 0) + $3::numeric END,
       depo_zamani = CASE WHEN $4 THEN now() ELSE depo_zamani END, depo_kisi_id = CASE WHEN $4 THEN $2 ELSE depo_kisi_id END
      WHERE id = $1 AND depo_zamani IS NULL`, [id, kisiId, kabulAdet, tamam],
  );
}
// Kabul kaydı (1405 a): mal kabul satırının kabul ettiği adet; düzeltme geri alır.
export function kabulKaydiYaz(db: Db, bekleyenId: number, malKabulSatiriId: number, adet: string, kisiId: number): Promise<unknown> {
  return db.sorgu('INSERT INTO sevkiyat_kabul (bekleyen_id, mal_kabul_satiri_id, adet, kisi_id) VALUES ($1, $2, $3, $4)', [bekleyenId, malKabulSatiriId, adet, kisiId]);
}
export function acikKabulKayitlari(db: Db, malKabulSatiriIdler: readonly number[]): Promise<{ id: number; bekleyenId: number; adet: string }[]> {
  return db.sorgu(
    `SELECT id, bekleyen_id AS "bekleyenId", adet::text AS adet FROM sevkiyat_kabul
      WHERE mal_kabul_satiri_id = ANY($1::bigint[]) AND geri_alindi IS NULL ORDER BY bekleyen_id, id FOR UPDATE`, [[...malKabulSatiriIdler]],
  );
}
// 5588 D2: malzeme alımı kalemlerinin duran mal kabulleri; hangisinin siparişsiz olduğunu stok bilir.
export const alimKabulKayitlari = (db: Db): Promise<{ satirId: number; talepId: string; firmaId: number | null; siparisSatiriId: number | null }[]> => db.sorgu(
  `SELECT x.mal_kabul_satiri_id::int AS "satirId", b.talep_id AS "talepId", b.firma_id AS "firmaId", b.siparis_satiri_id AS "siparisSatiriId"
     FROM sevkiyat_kabul x JOIN sevkiyat_bekleyen b ON b.id = x.bekleyen_id
    WHERE x.geri_alindi IS NULL AND x.mal_kabul_satiri_id IS NOT NULL AND b.kaynak = 'alim' AND b.is_emri_id IS NULL AND b.talep_id IS NOT NULL ORDER BY x.id`);
export function kabulKaydiGeriAl(db: Db, id: number, kisiId: number): Promise<unknown> {
  return db.sorgu('UPDATE sevkiyat_kabul SET geri_alindi = now(), geri_alan_kisi_id = $2 WHERE id = $1 AND geri_alindi IS NULL', [id, kisiId]);
}
// Kabulün geri alınması: adet düşer (sıfırsa boş), kalem kapanmıyorsa depoda yeniden bekler.
export function depoKabulunuDus(db: Db, id: number, kabulAdet: string | null, acik: boolean): Promise<unknown> {
  return db.sorgu(
    `UPDATE sevkiyat_bekleyen SET kabul_adet = $2::numeric,
       depo_zamani = CASE WHEN $3 THEN NULL ELSE depo_zamani END, depo_kisi_id = CASE WHEN $3 THEN NULL ELSE depo_kisi_id END
      WHERE id = $1`, [id, kabulAdet, acik],
  );
}
// 4699: çıkışta kalemin adedi giden adet olur (kalem açılırken üretilen adet farklı olabilir), bağlı fason dönüşü uyar.
export async function fasonHareketiBagla(db: Db, id: number, hareketId: number, adet: number, kisiId: number): Promise<void> {
  const k = await db.tek<{ id: number }>("SELECT id FROM sevkiyat_bekleyen WHERE id = $1 AND kaynak = 'fason' AND fason_hareket_id IS NULL FOR UPDATE", [id]);
  if (k === null) return;
  await fasonDonusuUydur(db, id, adet, kisiId);
  await db.sorgu('UPDATE sevkiyat_bekleyen SET fason_hareket_id = $2, adet = $3::numeric WHERE id = $1', [id, hareketId, String(adet)]);
}
// 4699: adımın gidiş kalemi tek tek açılır; açık kalem denetimi bu kilidin altında yapılır.
export const fasonAdimiKilidi = (db: Db, isEmriId: number): Promise<void> => islemKilidiAl(db, 'sevkiyat-fason-adimi', isEmriId);
// 4699: adımın dönüşü beklenen toplamı (siparişin alımı ve fason dönüşü kalemleri, kapananlar dahil).
export async function fasonDonusBeklenen(db: Db, isEmriId: number): Promise<number> {
  return Number((await db.tek<{ n: string }>(
    "SELECT COALESCE(sum(adet), 0)::text AS n FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak IN ('alim', 'fason-donus') AND kaldirildi IS NULL", [isEmriId]))!.n);
}
// 4699: çıkış yazılmamış fason gidiş kaleminin adımı (kilitsiz okuma; depo çıkışı önce emri kilitler). Başka kalemde null.
export async function hareketsizFasonAdimi(db: Db, id: number): Promise<number | null> {
  return (await db.tek<{ isEmriId: number | null }>(
    `SELECT is_emri_id AS "isEmriId" FROM sevkiyat_bekleyen WHERE id = $1 AND kaynak = 'fason' AND fason_hareket_id IS NULL`, [id]))?.isEmriId ?? null;
}
// 4726: ürün kaleminin emri (kilitsiz okuma; depo çıkışı ve geri alma, emrin bitişiyle aynı sırada önce emri kilitler). Başka kalemde null.
export async function urunKalemininEmri(db: Db, id: number): Promise<number | null> {
  return (await db.tek<{ emirId: number | null }>(`SELECT uretim_emri_id AS "emirId" FROM sevkiyat_bekleyen WHERE id = $1 AND kaynak = 'urun'`, [id]))?.emirId ?? null;
}
// Satış siparişi kaleminin malzemesi ve satırı; başka kalemde null.
export const siparisKalemininMalzemesi = (db: Db, id: number): Promise<{ malzemeNo: number; satirId: number } | null> =>
  db.tek(`SELECT malzeme_no AS "malzemeNo", satis_siparis_satiri_id AS "satirId" FROM sevkiyat_bekleyen
           WHERE id = $1 AND kaynak = 'siparis' AND malzeme_no IS NOT NULL AND satis_siparis_satiri_id IS NOT NULL`, [id]);
// 4410 (Risk k2): gidişin fason kalemleri, satır kilitli; çıkmış (depodan çıkmış ya da işi yola çıkmış) kalem işaretli döner.
export function gidisKalemleriKilitle(db: Db, hareketId: number): Promise<{ id: number; cikmis: boolean }[]> {
  return db.sorgu(
    `SELECT b.id, (b.depo_zamani IS NOT NULL OR (b.is_id IS NOT NULL AND i.durum NOT IN ('havuzda', 'planlandi'))) AS cikmis
       FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
      WHERE b.fason_hareket_id = $1 AND b.kaynak = 'fason' AND b.kaldirildi IS NULL ORDER BY b.id FOR UPDATE OF b`, [hareketId]);
}
// 4699: gidişin adedi değişince ona bağlı fason dönüşü aynı fark kadar değişir, sıfıra inerse kalkar: beklenen dönüş giden toplamıyla eşit
// kalır. Kabulü başlamış ya da işe alınmış dönüşe ve siparişin alımına dokunulmaz.
function fasonDonusuUydur(db: Db, gidisId: number, adet: number, kisiId: number): Promise<unknown> {
  return db.sorgu(
    `UPDATE sevkiyat_bekleyen d SET adet = CASE WHEN d.adet + $2::numeric - g.adet > 0 THEN d.adet + $2::numeric - g.adet ELSE d.adet END,
       kaldirildi = CASE WHEN d.adet + $2::numeric - g.adet > 0 THEN NULL ELSE now() END, kaldiran_kisi_id = CASE WHEN d.adet + $2::numeric - g.adet > 0 THEN NULL ELSE $3::int END
      FROM sevkiyat_bekleyen g
      WHERE g.id = $1 AND d.gidis_bekleyen_id = g.id AND d.kaynak = 'fason-donus' AND d.kaldirildi IS NULL AND d.is_id IS NULL AND d.depo_zamani IS NULL AND d.kabul_adet IS NULL`,
    [gidisId, String(adet), kisiId]);
}
// Çıkmamış gidiş kaleminin adedi net adede iner; net sıfırsa kalem kalkar (işe alınmışsa işten de çıkar).
export async function gidisKalemiDuzelt(db: Db, id: number, net: number, kisiId: number): Promise<unknown> {
  await fasonDonusuUydur(db, id, net, kisiId);
  return net > 0
    ? db.sorgu('UPDATE sevkiyat_bekleyen SET adet = $2::numeric WHERE id = $1', [id, String(net)])
    : db.sorgu('UPDATE sevkiyat_bekleyen SET kaldirildi = now(), kaldiran_kisi_id = $2, is_id = NULL WHERE id = $1', [id, kisiId]);
}
export function depoGeriAl(db: Db, id: number): Promise<unknown> {
  return db.sorgu('UPDATE sevkiyat_bekleyen SET depo_zamani = NULL, depo_kisi_id = NULL, cikis_arac_id = NULL, cikis_sofor_kisi_id = NULL, cikis_geri_alindi = now() WHERE id = $1', [id]);
}
export const cikisAraciYaz = (db: Db, id: number, aracId: number | null, soforKisiId: number | null): Promise<unknown> =>
  db.sorgu('UPDATE sevkiyat_bekleyen SET cikis_arac_id = $2, cikis_sofor_kisi_id = $3 WHERE id = $1', [id, aracId, soforKisiId]);
// Plansız çıkışın şoförü o gün başka aracın planında da var mı; plan düzelince kendiliğinden kalkar.
export async function cikisSoforuCakismalari(db: Db, idler: readonly number[]): Promise<Map<number, string>> {
  if (idler.length === 0) return new Map();
  const l = await db.sorgu<{ id: number; araclar: string }>(
    `SELECT b.id, string_agg(DISTINCT a.ad, ', ' ORDER BY a.ad) AS araclar
       FROM sevkiyat_bekleyen b JOIN sevkiyat_plani p ON p.tarih = (b.depo_zamani AT TIME ZONE 'Europe/Istanbul')::date
       JOIN sevkiyat_plan_araci pa ON pa.plan_id = p.id AND pa.sofor_kisi_id = b.cikis_sofor_kisi_id AND pa.arac_id IS DISTINCT FROM b.cikis_arac_id
       JOIN sevkiyat_araci a ON a.id = pa.arac_id
      WHERE b.id = ANY($1::int[]) AND EXISTS (SELECT 1 FROM sevkiyat_plan_duragi d WHERE d.plan_id = pa.plan_id AND d.arac_id = pa.arac_id AND d.sefer_no = pa.sefer_no AND d.is_id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM sevkiyat_plan_duragi d WHERE d.plan_id = pa.plan_id AND d.arac_id = pa.arac_id AND d.is_id = b.is_id)
      GROUP BY b.id`, [idler]);
  return new Map(l.map((x) => [x.id, x.araclar]));
}
export function kalemlerGetir(db: Db, idler: readonly number[]): Promise<KalemSatiri[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu<KalemSatiri>(`SELECT ${KALEM_ALANLARI} FROM ${KALEM_KAYNAKLARI} WHERE b.id = ANY($1::int[]) ORDER BY b.id`, [[...new Set(idler)]]);
}
// 5681: sevk formu basılabilecek kalemler; listeden kaldırılan ve işi iptal edilen kalem dönmez.
export function gecerliKalemler(db: Db, idler: readonly number[]): Promise<KalemSatiri[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu<KalemSatiri>(
    `SELECT ${KALEM_ALANLARI} FROM ${KALEM_KAYNAKLARI} WHERE b.id = ANY($1::int[]) AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL) ORDER BY b.id`, [[...new Set(idler)]]);
}
// Gidişlerin dönüşleri (bağlı anahtar için).
export function donusleri(db: Db, gidisIdleri: readonly number[]): Promise<{ id: number; gidisId: number }[]> {
  if (gidisIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu('SELECT id, gidis_bekleyen_id AS "gidisId" FROM sevkiyat_bekleyen WHERE gidis_bekleyen_id = ANY($1::int[])', [[...new Set(gidisIdleri)]]);
}
// ---------- emirsiz fason (4731) ----------
// Firmada bekleyen dönüş: gidişi depodan çıkmış, kapanmamış dönüş kalemi. partiId verilmezse partiye bakılmaz.
export interface EmirsizDonusSuzgeci { firmaId: number; malzemeNo: number; partiId?: number | null }
const BEKLEYEN_EMIRSIZ_DONUS = `FROM sevkiyat_bekleyen b JOIN sevkiyat_bekleyen g ON g.id = b.gidis_bekleyen_id
  WHERE ${EMIRSIZ_DONUS} AND b.kaldirildi IS NULL AND b.depo_zamani IS NULL AND g.depo_zamani IS NOT NULL AND b.firma_id = $1 AND b.malzeme_no = $2
    AND ($4::boolean OR b.parti_id IS NOT DISTINCT FROM $3::bigint)`;
const emirsizDonusDegerleri = (s: EmirsizDonusSuzgeci) => [s.firmaId, s.malzemeNo, s.partiId ?? null, s.partiId === undefined];
export const bekleyenEmirsizDonusler = (db: Db, s: EmirsizDonusSuzgeci): Promise<{ id: number; gidisId: number }[]> =>
  db.sorgu(`SELECT b.id, g.id AS "gidisId" ${BEKLEYEN_EMIRSIZ_DONUS} ORDER BY b.id`, emirsizDonusDegerleri(s));
export const emirsizFasonKalani = async (db: Db, s: EmirsizDonusSuzgeci): Promise<string> =>
  (await db.tek<{ kalan: string }>(`SELECT COALESCE(sum(b.adet - COALESCE(b.kabul_adet, 0)), 0)::text AS kalan ${BEKLEYEN_EMIRSIZ_DONUS}`, emirsizDonusDegerleri(s)))!.kalan;
// Kapanmamış bütün dönüşler (gidişi depoda bekleyen dahil); depo listesi gösterir.
export interface AcikEmirsizDonus {
  kalemId: number; firmaId: number; malzemeNo: number; partiId: number | null; siparisSatiriId: number | null; adet: string; kabulAdet: string | null; islem: string;
  donusTarihi: string | null; tasima: Tasima; acildi: string; gonderildi: string | null;
}
export const acikEmirsizDonusler = (db: Db): Promise<AcikEmirsizDonus[]> => db.sorgu(
  `SELECT b.id AS "kalemId", b.firma_id AS "firmaId", b.malzeme_no AS "malzemeNo", b.parti_id::int AS "partiId", b.siparis_satiri_id AS "siparisSatiriId", b.adet::text AS adet,
          b.kabul_adet::text AS "kabulAdet", b.aciklama AS islem, b.istenen_tarih::text AS "donusTarihi", COALESCE(b.tasima, 'biz') AS tasima,
          ${zamanMetni('b.serbest_zamani')} AS acildi, ${zamanMetni('g.depo_zamani')} AS gonderildi
     FROM sevkiyat_bekleyen b JOIN sevkiyat_bekleyen g ON g.id = b.gidis_bekleyen_id
    WHERE ${EMIRSIZ_DONUS} AND b.kaldirildi IS NULL AND b.depo_zamani IS NULL ORDER BY b.id`);
export const emirsizDonusunGidisi = async (db: Db, id: number): Promise<number | null> =>
  (await db.tek<{ gidisId: number }>(`SELECT b.gidis_bekleyen_id AS "gidisId" FROM sevkiyat_bekleyen b WHERE b.id = $1 AND ${EMIRSIZ_DONUS}`, [id]))?.gidisId ?? null;
// Mal kabul satırlarının kapattığı emirsiz dönüşler, belge sırasıyla.
export interface EmirsizKabulKalemi { kalemId: number; satirId: number }
export const emirsizKabulKalemleri = (db: Db, malKabulSatiriIdler: readonly number[]): Promise<EmirsizKabulKalemi[]> =>
  db.sorgu(
    `SELECT b.id AS "kalemId", x.mal_kabul_satiri_id AS "satirId" FROM sevkiyat_kabul x JOIN sevkiyat_bekleyen b ON b.id = x.bekleyen_id
      WHERE x.mal_kabul_satiri_id = ANY($1::bigint[]) AND x.geri_alindi IS NULL AND ${EMIRSIZ_DONUS} ORDER BY x.mal_kabul_satiri_id`, [[...malKabulSatiriIdler]]);
export const hurdaKaydiYaz = (db: Db, h: { bekleyenId: number; hareketId: number; adet: string; neden: string; kisiId: number }): Promise<unknown> =>
  db.sorgu('INSERT INTO sevkiyat_kabul (bekleyen_id, stok_hareket_id, hurda_nedeni, adet, kisi_id) VALUES ($1, $2, $3, $4, $5)', [h.bekleyenId, h.hareketId, h.neden, h.adet, h.kisiId]);
export const hurdaKaydi = (db: Db, hareketId: number, kilit = false): Promise<{ id: number; bekleyenId: number; adet: string; geriAlindi: boolean } | null> =>
  db.tek(`SELECT id, bekleyen_id AS "bekleyenId", adet::text AS adet, geri_alindi IS NOT NULL AS "geriAlindi" FROM sevkiyat_kabul WHERE stok_hareket_id = $1${kilit ? ' FOR UPDATE' : ''}`, [hareketId]);
// Sipariş satırına bağlı gönderimlerin firmada (ya da çıkmayı) bekleyen ve hurda yazılan miktarı, giden kartın stok biriminde.
export const siparisliGonderimler = (db: Db, siparisSatiriIdler: readonly number[] | null): Promise<{ satirId: number; malzemeNo: number; miktar: string }[]> => db.sorgu(
  `SELECT x."satirId", x."malzemeNo", x.miktar::text AS miktar FROM (
     SELECT b.siparis_satiri_id AS "satirId", b.malzeme_no AS "malzemeNo",
            sum(CASE WHEN b.depo_zamani IS NULL THEN b.adet - COALESCE(b.kabul_adet, 0) ELSE 0 END
              + COALESCE((SELECT sum(h.adet) FROM sevkiyat_kabul h WHERE h.bekleyen_id = b.id AND h.stok_hareket_id IS NOT NULL AND h.geri_alindi IS NULL), 0)) AS miktar
       FROM sevkiyat_bekleyen b
      WHERE ${EMIRSIZ_DONUS} AND b.kaldirildi IS NULL AND b.siparis_satiri_id IS NOT NULL AND ($1::int[] IS NULL OR b.siparis_satiri_id = ANY($1::int[]))
      GROUP BY 1, 2) x WHERE x.miktar > 0 ORDER BY 1, 2`, [siparisSatiriIdler === null ? null : [...new Set(siparisSatiriIdler)]]);
// Satın almanın teslim yöntemiyle açılan eski alım kalemleri (talep ve firma); aynı siparişin satırları ayrıca aday olmaz.
export async function talepAlimlari(db: Db): Promise<Set<string>> {
  const satirlar = await db.sorgu<{ talepId: string; firmaId: number }>(
    `SELECT DISTINCT talep_id AS "talepId", firma_id AS "firmaId" FROM sevkiyat_bekleyen
      WHERE kaynak = 'alim' AND siparis_satiri_id IS NULL AND is_emri_id IS NULL AND kaldirildi IS NULL AND firma_id IS NOT NULL`,
  );
  return new Set(satirlar.map((s) => `${s.talepId}:${String(s.firmaId)}`));
}

// Takvim (891): günü aralıkta olan, iptal edilmemiş işler. Nokta, teslimat ve aktarmada bırakış, alımda alış noktasıdır.
export interface TarihliIsSatiri {
  id: number; tarih: string; tur: 'teslimat' | 'alim' | 'aktarma'; durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi';
  belgeNo: string | null; noktaAdi: string | null; firmaId: number | null;
}
export function tarihliIsler(db: Db, baslangic: string, bitis: string): Promise<TarihliIsSatiri[]> {
  return db.sorgu<TarihliIsSatiri>(
    `SELECT i.id, i.tarih::text AS tarih, i.tur, i.durum, i.belge_no AS "belgeNo", n.ad AS "noktaAdi", n.firma_id AS "firmaId"
       FROM sevkiyat_isi i LEFT JOIN sevkiyat_noktasi n ON n.id = CASE WHEN i.tur = 'alim' THEN i.alis_noktasi_id ELSE i.birakis_noktasi_id END
      WHERE i.iptal_edildi IS NULL AND i.tarih BETWEEN $1::date AND $2::date
      ORDER BY i.tarih, i.id`,
    [baslangic, bitis],
  );
}

// Ctrl K irsaliye araması (1239): sevk işinin belge numarası irsaliye numarasıdır. Desenler çekirdekten sadeleşmiş ve kaçırılmış gelir;
// sütun aynı işlevden geçer ki Türkçe harf veritabanının dil ayarına kalmasın, ifade indeksi `%x%` aramasını taramasız karşılar.
// Tam tutan, sonra baştan tutan önce, sonra yeni tarihli; iptal edilen iş planda olmadığı için aranmaz. Nokta, takvimdeki gibi teslimat
// ve aktarmada bırakış, alımda alış noktasıdır.
export interface IrsaliyeSatiri { id: number; belgeNo: string; tarih: string; tur: 'teslimat' | 'alim' | 'aktarma'; durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi'; noktaAdi: string | null }
export function irsaliyeAra(db: Db, a: { sade: string; icindeDeseni: string; basDeseni: string; sinir: number }): Promise<IrsaliyeSatiri[]> {
  return db.sorgu<IrsaliyeSatiri>(
    `SELECT i.id, i.belge_no AS "belgeNo", i.tarih::text AS tarih, i.tur, i.durum, n.ad AS "noktaAdi"
      FROM sevkiyat_isi i LEFT JOIN sevkiyat_noktasi n ON n.id = CASE WHEN i.tur = 'alim' THEN i.alis_noktasi_id ELSE i.birakis_noktasi_id END
      WHERE i.iptal_edildi IS NULL AND public.arama_sade(i.belge_no) LIKE $1
      ORDER BY (public.arama_sade(i.belge_no) = $3) DESC, (public.arama_sade(i.belge_no) LIKE $2) DESC, i.tarih DESC, i.id DESC LIMIT $4`,
    [a.icindeDeseni, a.basDeseni, a.sade, a.sinir],
  );
}

// Koli etiketi (kart 1525, 1287 a): müşteriye giden ürün ve elle gidiş kalemleri; kaldırılmış kalem ve iptal edilmiş işin kalemi basılmaz.
// Firma üründe işin bırakış noktasından gelir. Belge no işin belge numarasıdır; irsaliye Logo'dadır, yoksa boş kalır.
export interface KoliKalemiSatiri {
  kalemId: number; isId: number | null; belgeNo: string | null; tarih: string | null; firmaId: number | null; uretimEmriId: number | null;
  malzemeNo: number | null; adet: string | null; aciklama: string | null; kaynak: 'urun' | 'elle';
}
const KOLI_KOSULU = `b.yon = 'gidis' AND b.kaynak IN ('urun', 'elle') AND b.kaldirildi IS NULL AND (b.is_id IS NULL OR i.iptal_edildi IS NULL)`;
// 5353: koli etiketi basılabilen bütün kalemler; teslimi süren önce, sonra yeni tarihli.
export function etiketKolileri(db: Db): Promise<Pick<KoliKalemiSatiri, 'kalemId' | 'belgeNo' | 'tarih' | 'firmaId' | 'uretimEmriId' | 'malzemeNo' | 'aciklama'>[]> {
  return db.sorgu(
    `SELECT b.id AS "kalemId", i.belge_no AS "belgeNo", COALESCE(i.tarih, b.istenen_tarih)::text AS tarih, COALESCE(b.firma_id, n.firma_id) AS "firmaId",
            b.uretim_emri_id AS "uretimEmriId", b.malzeme_no AS "malzemeNo", b.aciklama
       FROM ${KALEM_KAYNAKLARI} WHERE ${KOLI_KOSULU}
      ORDER BY COALESCE(i.durum = 'tamamlandi', false), COALESCE(i.tarih, b.istenen_tarih) DESC NULLS LAST, b.id DESC`);
}
export function koliKalemleri(db: Db, kalemIdler: readonly number[]): Promise<KoliKalemiSatiri[]> {
  return db.sorgu<KoliKalemiSatiri>(
    `SELECT b.id AS "kalemId", b.is_id AS "isId", i.belge_no AS "belgeNo", COALESCE(i.tarih, b.istenen_tarih)::text AS tarih,
            COALESCE(b.firma_id, n.firma_id) AS "firmaId", b.uretim_emri_id AS "uretimEmriId", b.malzeme_no AS "malzemeNo", b.adet::text AS adet,
            b.aciklama, b.kaynak
       FROM ${KALEM_KAYNAKLARI}
      WHERE b.id = ANY($1::int[]) AND ${KOLI_KOSULU}`,
    [kalemIdler],
  );
}

// 4892: müşteri iadesi sevkin izini sorar; yapılmış sevk sorulduğundan kaldırılmış ve iptal edilmiş kayıt da okunur.
export interface SevkIziSatiri { kalemId: number | null; isId: number | null; belgeNo: string | null; kalemFirmaId: number | null; noktaFirmaId: number | null; uretimEmriId: number | null; satisSatirId: number | null; satisTakvimId: number | null }
export function sevkKalemiIzleri(db: Db, kalemIdler: readonly number[]): Promise<SevkIziSatiri[]> {
  return db.sorgu<SevkIziSatiri>(
    `SELECT b.id AS "kalemId", b.is_id AS "isId", i.belge_no AS "belgeNo", b.firma_id AS "kalemFirmaId", n.firma_id AS "noktaFirmaId", b.uretim_emri_id AS "uretimEmriId",
            b.satis_siparis_satiri_id AS "satisSatirId", b.satis_takvim_id AS "satisTakvimId"
       FROM ${KALEM_KAYNAKLARI} WHERE b.id = ANY($1::int[])`, [kalemIdler]);
}
export function sevkIsiIzleri(db: Db, isIdler: readonly number[]): Promise<SevkIziSatiri[]> {
  return db.sorgu<SevkIziSatiri>(
    `SELECT NULL::int AS "kalemId", i.id AS "isId", i.belge_no AS "belgeNo", NULL::int AS "kalemFirmaId", n.firma_id AS "noktaFirmaId", NULL::int AS "uretimEmriId", NULL::int AS "satisSatirId",
            NULL::int AS "satisTakvimId"
       FROM sevkiyat_isi i LEFT JOIN sevkiyat_noktasi n ON n.id = i.birakis_noktasi_id WHERE i.id = ANY($1::int[])`, [isIdler]);
}

// Arşivdeki silinmiş malzeme kartlarının bu modüldeki izi (2114c); malzemeler kablolamadan okur.
export async function malzemeKartiIzleri(db: Db, kartlar: readonly MalzemeKartiAnahtari[]): Promise<MalzemeKartiIzi[]> {
  if (kartlar.length === 0) return [];
  return db.sorgu<MalzemeKartiIzi>(
    `WITH k AS (SELECT * FROM unnest($1::int[], $2::text[], $3::text[]) AS k(no, kod, kimlik))
     SELECT k.no, 'Sevk bekleyen' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN sevkiyat_bekleyen t ON t.malzeme_no = k.no GROUP BY k.no`,
    [...malzemeKartiIzParametreleri(kartlar)],
  );
}

// 3345 a: belge numarasıyla iptal edilmemiş sevk işleri (Logo satış irsaliyesinin karşılığı). Aynı numaralı birden çok iş varsa en yenisi.
export function belgeNoluIsler(db: Db, belgeNolar: readonly string[]): Promise<{ belgeNo: string; id: number; tarih: string }[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (belge_no) belge_no AS "belgeNo", id, tarih::text AS tarih FROM sevkiyat_isi
      WHERE iptal_edildi IS NULL AND belge_no = ANY($1::text[]) ORDER BY belge_no, tarih DESC, id DESC`,
    [[...new Set(belgeNolar)]],
  );
}

/* ---------------- Şoför kimlik no'su (3694-4): şifreli değer, maske ve süre ---------------- */

export interface SoforKimligiSatiri { sifreli: string; sonUc: string; yazilma: string }
export function soforKimligiGetir(db: Db, isId: number): Promise<SoforKimligiSatiri | null> {
  return db.tek<SoforKimligiSatiri>(
    `SELECT sifreli, son_uc AS "sonUc", ${zamanMetni('yazilma')} AS yazilma FROM sevkiyat_sofor_kimligi WHERE sevkiyat_isi_id = $1`, [isId]);
}
export async function soforKimligiYaz(db: Db, isId: number, sifreli: string, sonUc: string, kisiId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO sevkiyat_sofor_kimligi (sevkiyat_isi_id, sifreli, son_uc, yazan_kisi_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (sevkiyat_isi_id) DO UPDATE SET sifreli = EXCLUDED.sifreli, son_uc = EXCLUDED.son_uc, yazan_kisi_id = EXCLUDED.yazan_kisi_id, yazilma = now()`,
    [isId, sifreli, sonUc, kisiId]);
}
export async function soforKimligiSil(db: Db, isId: number): Promise<boolean> {
  return (await db.sorgu('DELETE FROM sevkiyat_sofor_kimligi WHERE sevkiyat_isi_id = $1 RETURNING 1', [isId])).length > 0;
}
// Sevk tarihi sınırdan eski olanlar silinir (tarih sınırın kendisi dahil değil).
export async function soforKimlikleriniTemizle(db: Db, sinirTarih: string): Promise<number> {
  return (await db.sorgu(
    `DELETE FROM sevkiyat_sofor_kimligi k USING sevkiyat_isi i WHERE i.id = k.sevkiyat_isi_id AND i.tarih < $1::date RETURNING 1`, [sinirTarih])).length;
}

// ---------- hafta (4316) ----------
export interface KalemsizIsSatiri {
  id: number; tarih: string; istenenTarih: string; tur: 'teslimat' | 'alim' | 'aktarma'; durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi';
  belgeNo: string | null; aciklama: string | null; firmaId: number | null; noktaAd: string | null;
}
// Kalemi olmayan (Sevk planında elle açılan) iptal edilmemiş işler: aralıktakiler ve aralıktan önce kalmış açık olanlar (gecikmiş).
// teslimsiz: aralıktan önceki onaylı (yolda) iş ve istenen günü geçtiği hâlde aralıktan sonraya planlanmış iş de gelir. Firma, işin fabrika dışındaki ucunun noktasından: alımda alış, ötekilerde bırakış.
export function kalemsizIsler(db: Db, aralik: { baslangic: string; bitis: string }, teslimsiz = false): Promise<KalemsizIsSatiri[]> {
  return db.sorgu<KalemsizIsSatiri>(
    `SELECT i.id, to_char(i.tarih, 'YYYY-MM-DD') AS tarih, to_char(i.istenen_tarih, 'YYYY-MM-DD') AS "istenenTarih", i.tur, i.durum,
            i.belge_no AS "belgeNo", i.aciklama, n.firma_id AS "firmaId", n.ad AS "noktaAd"
       FROM sevkiyat_isi i
       LEFT JOIN sevkiyat_noktasi n ON n.id = CASE WHEN i.tur = 'alim' THEN i.alis_noktasi_id ELSE i.birakis_noktasi_id END
      WHERE i.iptal_edildi IS NULL
        AND NOT EXISTS (SELECT 1 FROM sevkiyat_bekleyen b WHERE b.is_id = i.id)
        AND (i.tarih BETWEEN $1::date AND $2::date OR ((i.durum IN ('havuzda', 'planlandi') OR ($3::boolean AND i.durum = 'yolda')) AND i.tarih < $1::date)
          OR ($3::boolean AND ${GECIKEN_IS}))
      ORDER BY i.tarih, i.id`,
    [aralik.baslangic, aralik.bitis, teslimsiz],
  );
}
export interface HaftaPlanSatiri { tarih: string; eskiOnayli: boolean; aracSayisi: number; seferSayisi: number; onayliSefer: number }
// Aralıktaki günlerin planı: işi olan araç, sefer ve onaylı sefer sayısı.
export function haftaPlanlari(db: Db, aralik: { baslangic: string; bitis: string }): Promise<HaftaPlanSatiri[]> {
  return db.sorgu<HaftaPlanSatiri>(
    `SELECT to_char(p.tarih, 'YYYY-MM-DD') AS tarih, p.onaylandi IS NOT NULL AS "eskiOnayli", a.*
       FROM sevkiyat_plani p CROSS JOIN LATERAL (
         SELECT count(DISTINCT d.arac_id)::int AS "aracSayisi", count(DISTINCT (d.arac_id, d.sefer_no))::int AS "seferSayisi",
                (count(DISTINCT (d.arac_id, d.sefer_no)) FILTER (WHERE ${ARAC_ONAYI}))::int AS "onayliSefer"
           FROM sevkiyat_plan_duragi d JOIN sevkiyat_plan_araci pa ON ${DURAGIN_ARACI} WHERE d.plan_id = p.id AND d.is_id IS NOT NULL) a
      WHERE p.tarih BETWEEN $1::date AND $2::date`,
    [aralik.baslangic, aralik.bitis],
  );
}
