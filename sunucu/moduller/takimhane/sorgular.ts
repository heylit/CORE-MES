import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// Takımhane'nin kendi tabloları (3613). Bakiye ve konum Stok'tadır; burada yalnız takıma özgü özellik ve emir takım listesi yazılır.
export interface OzellikSatiri {
  kartNo: number; sinif: string; capMm: string | null; kesiciSayisi: number | null; isoKodu: string | null;
  malzemeGruplari: string[]; yenidenBilenir: boolean; izleme: string; surum: number;
}
export const ozellikler = (db: Db, kartNolari: readonly number[]): Promise<OzellikSatiri[]> =>
  kartNolari.length === 0 ? Promise.resolve([]) : db.sorgu<OzellikSatiri>(
    `SELECT kart_no AS "kartNo", sinif, cap_mm::text AS "capMm", kesici_sayisi AS "kesiciSayisi", iso_kodu AS "isoKodu",
            malzeme_gruplari AS "malzemeGruplari", yeniden_bilenir AS "yenidenBilenir", izleme, surum
       FROM takimhane_ozellik WHERE kart_no = ANY($1::int[])`, [[...kartNolari]]);

export interface OzellikYaz {
  kartNo: number; sinif: string; capMm: number | null; kesiciSayisi: number | null; isoKodu: string | null;
  malzemeGruplari: readonly string[]; yenidenBilenir: boolean; izleme: string;
}
export const ozellikYaz = (db: Db, o: OzellikYaz): Promise<unknown[]> =>
  db.sorgu(
    `INSERT INTO takimhane_ozellik (kart_no, sinif, cap_mm, kesici_sayisi, iso_kodu, malzeme_gruplari, yeniden_bilenir, izleme)
     VALUES ($1, $2, $3, $4, $5, $6::text[], $7, $8)
     ON CONFLICT (kart_no) DO UPDATE SET sinif = EXCLUDED.sinif, cap_mm = EXCLUDED.cap_mm, kesici_sayisi = EXCLUDED.kesici_sayisi,
       iso_kodu = EXCLUDED.iso_kodu, malzeme_gruplari = EXCLUDED.malzeme_gruplari, yeniden_bilenir = EXCLUDED.yeniden_bilenir,
       izleme = EXCLUDED.izleme, surum = takimhane_ozellik.surum + 1
     RETURNING kart_no`, [o.kartNo, o.sinif, o.capMm, o.kesiciSayisi, o.isoKodu, [...o.malzemeGruplari], o.yenidenBilenir, o.izleme]);

export interface EmirTakimSatiri { cep: string; kartNo: number; adet: number }
export const emirTakimlari = (db: Db, emirIdler: readonly number[]): Promise<(EmirTakimSatiri & { emirId: number })[]> =>
  emirIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    'SELECT uretim_emri_id AS "emirId", cep, kart_no AS "kartNo", adet FROM takimhane_emir_takimi WHERE uretim_emri_id = ANY($1::int[]) ORDER BY uretim_emri_id, cep, kart_no', [[...emirIdler]]);
export const emirTakimlariniSil = (db: Db, emirId: number): Promise<unknown[]> =>
  db.sorgu('DELETE FROM takimhane_emir_takimi WHERE uretim_emri_id = $1 RETURNING id', [emirId]);
export const emirTakimiEkle = (db: Db, emirId: number, s: EmirTakimSatiri): Promise<unknown[]> =>
  db.sorgu('INSERT INTO takimhane_emir_takimi (uretim_emri_id, cep, kart_no, adet) VALUES ($1, $2, $3, $4) RETURNING id', [emirId, s.cep, s.kartNo, s.adet]);

// Bekleyen iade: yolda olan (kabul edilmemiş) teslimler değil, depoya dönmek üzere kişide/istasyonda duran takım sayısı bakiyeden gelir.
// Burada yalnız kartın mevcut olduğunu denetlemek için.
export const kartVarMi = async (db: Db, kartNo: number): Promise<boolean> =>
  (await db.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE no = $1', [kartNo])) !== null;

// 4090-5 Hazırla: emir başına tek satır; gönderim stokta Takımhane çıkışıdır, burada yalnız kim ve ne zaman.
export interface HazirlikSatiri { emirId: number; hazirlayanKisiId: number; hazirlandi: string; teslimEdenKisiId: number | null; teslimEdildi: string | null; surum: number }
export const hazirliklar = (db: Db, emirIdler: readonly number[]): Promise<HazirlikSatiri[]> =>
  emirIdler.length === 0 ? Promise.resolve([]) : db.sorgu<HazirlikSatiri>(
    `SELECT uretim_emri_id AS "emirId", hazirlayan_kisi_id AS "hazirlayanKisiId", ${zamanMetni('hazirlandi')} AS hazirlandi, teslim_eden_kisi_id AS "teslimEdenKisiId",
            ${zamanMetni('teslim_edildi')} AS "teslimEdildi", surum
       FROM takimhane_emir_hazirligi WHERE uretim_emri_id = ANY($1::int[])`, [[...emirIdler]]);
// Aynı anda süren gönderim bitmeden plan okunmaz: yoksa gönderilen set yeniden "hazırlandı" olurdu.
export const hazirligiKilitle = (db: Db, emirId: number): Promise<unknown[]> =>
  db.sorgu('SELECT uretim_emri_id FROM takimhane_emir_hazirligi WHERE uretim_emri_id = $1 FOR UPDATE', [emirId]);
// Çift basış ya da iki kişi: ikinci işaret satır açmaz (boş döner). Gönderilmiş hazırlık yeni tur için yeniden açılır.
export const hazirlikAc = (db: Db, emirId: number, kisiId: number): Promise<unknown[]> =>
  db.sorgu(
    `INSERT INTO takimhane_emir_hazirligi AS h (uretim_emri_id, hazirlayan_kisi_id) VALUES ($1, $2)
     ON CONFLICT (uretim_emri_id) DO UPDATE SET hazirlayan_kisi_id = $2, hazirlandi = now(), teslim_eden_kisi_id = NULL, teslim_edildi = NULL, surum = h.surum + 1
      WHERE h.teslim_edildi IS NOT NULL RETURNING uretim_emri_id`, [emirId, kisiId]);
export const hazirlikGonderildi = (db: Db, emirId: number, kisiId: number, surum: number): Promise<unknown[]> =>
  db.sorgu(
    `UPDATE takimhane_emir_hazirligi SET teslim_eden_kisi_id = $2, teslim_edildi = now(), surum = surum + 1
      WHERE uretim_emri_id = $1 AND surum = $3 AND teslim_edildi IS NULL RETURNING uretim_emri_id`, [emirId, kisiId, surum]);
// Liste değişince gönderilmemiş hazırlık düşer: işaret eski listeye aitti.
export const gonderilmemisHazirligiSil = (db: Db, emirId: number): Promise<unknown[]> =>
  db.sorgu('DELETE FROM takimhane_emir_hazirligi WHERE uretim_emri_id = $1 AND teslim_edildi IS NULL RETURNING uretim_emri_id', [emirId]);
// Takım listesi yazılmış emirler (açık olup olmadığını çağıran süzer).
export const listeliEmirler = async (db: Db): Promise<number[]> =>
  (await db.sorgu<{ id: number }>('SELECT DISTINCT uretim_emri_id AS id FROM takimhane_emir_takimi ORDER BY uretim_emri_id')).map((r) => r.id);
