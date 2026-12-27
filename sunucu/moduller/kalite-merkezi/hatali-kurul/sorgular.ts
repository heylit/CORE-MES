import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { HataliKokNedeni } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { HataliKurulBirimi, KurulHali, KurulKipi } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { IncelemeKaynagi } from '../sorgular.ts';
import type { HataliKurulImzasi, KurulCiddiyeti } from './kurallar.ts';

export interface KurulKaydi {
  id: number; hataliId: number; ciddiyet: KurulCiddiyeti; karar: HataliKarari; not: string | null; ncrKimlik: string; ncrNo: string | null; kip: KurulKipi;
  yazanKisiId: number; yazildi: string; hal: KurulHali; kapandi: string | null; kapatanKisiId: number | null; kapanisGerekcesi: string | null;
  kabulZamani: string | null; kabulKisiId: number | null; kabulGerekcesi: string | null;
  // İmza bekliyor ya da Geç'te reddedilmiş, ne kabul edilmiş ne de retten sonra bağlı DÖF'ü kapanmış.
  cozulmemis: boolean;
}

// DÖF kapandıktan sonra kilitlidir; satırın son yazılışı kapanışıdır. Retten önce kapanmış DÖF reddi çözmez.
const COZULMEMIS = `(k.hal = 'bekliyor' OR (k.kip = 'gec' AND k.hal = 'reddedildi' AND k.kabul_zamani IS NULL AND NOT EXISTS (
  SELECT 1 FROM kalite_merkezi_belge d WHERE d.koleksiyon = 'capa' AND d.govde->>'ncrRef' = k.ncr_kimlik AND btrim(d.govde->>'durum') = 'Kapalı' AND d.degisti >= k.kapandi)))`;
const SECIM = `SELECT k.id, k.hatali_kaydi_id AS "hataliId", k.ciddiyet, k.karar, k.karar_notu AS "not", k.ncr_kimlik AS "ncrKimlik", k.ncr_no AS "ncrNo", k.kip,
    k.yazan_kisi_id AS "yazanKisiId", ${zamanMetni('k.yazildi')} AS yazildi, k.hal, ${zamanMetni('k.kapandi')} AS kapandi, k.kapatan_kisi_id AS "kapatanKisiId",
    k.kapanis_gerekcesi AS "kapanisGerekcesi", ${zamanMetni('k.kabul_zamani')} AS "kabulZamani", k.kabul_kisi_id AS "kabulKisiId", k.kabul_gerekcesi AS "kabulGerekcesi",
    ${COZULMEMIS} AS cozulmemis
  FROM kalite_merkezi_kurul k`;

export const kurulBul = (db: Db, id: number): Promise<KurulKaydi | null> => db.tek<KurulKaydi>(`${SECIM} WHERE k.id = $1`, [id]);

// Emir ve hatalı kayıt kilitlendikten sonra çağrılır; satır kilitlenir, sonra güncel hâli okunur.
export async function kurulKilitle(db: Db, id: number): Promise<KurulKaydi | null> {
  await db.sorgu('SELECT id FROM kalite_merkezi_kurul WHERE id = $1 FOR UPDATE', [id]);
  return kurulBul(db, id);
}

// İmza bekleyenler ile Geç'te reddedilip çözülmemişler; eskiden yeniye.
export const acikKurullar = (db: Db): Promise<KurulKaydi[]> => db.sorgu<KurulKaydi>(`${SECIM} WHERE ${COZULMEMIS} ORDER BY k.yazildi, k.id`);
export const hatalininKurullari = (db: Db, hataliId: number): Promise<KurulKaydi[]> =>
  db.sorgu<KurulKaydi>(`${SECIM} WHERE k.hatali_kaydi_id = $1 ORDER BY k.id`, [hataliId]);
export const ncrKurullari = (db: Db, ncrKimlik: string): Promise<KurulKaydi[]> =>
  db.sorgu<KurulKaydi>(`${SECIM} WHERE k.ncr_kimlik = $1 ORDER BY k.id`, [ncrKimlik]);

// Kararı henüz uygulanmamış kurullar (Durdur ve Uyar); Geç'te karar kayıttadır, kayıt imza beklemez.
export function karariBekleyenler(db: Db, hataliIdler: readonly number[]): Promise<{ hataliId: number; karar: HataliKarari; ciddiyet: KurulCiddiyeti; kip: KurulKipi }[]> {
  return db.sorgu(
    `SELECT hatali_kaydi_id AS "hataliId", karar, ciddiyet, kip FROM kalite_merkezi_kurul
      WHERE hatali_kaydi_id = ANY($1::int[]) AND hal = 'bekliyor' AND kip <> 'gec'`, [[...hataliIdler]]);
}

export async function kurulEkle(
  db: Db, k: Pick<KurulKaydi, 'hataliId' | 'ciddiyet' | 'karar' | 'not' | 'ncrKimlik' | 'ncrNo' | 'kip' | 'yazanKisiId'>,
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO kalite_merkezi_kurul (hatali_kaydi_id, ciddiyet, karar, karar_notu, ncr_kimlik, ncr_no, kip, yazan_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [k.hataliId, k.ciddiyet, k.karar, k.not, k.ncrKimlik, k.ncrNo, k.kip, k.yazanKisiId]);
  return satir!.id;
}

export async function kurulKapat(db: Db, id: number, k: { hal: Exclude<KurulHali, 'bekliyor'>; kisiId: number; gerekce: string | null }): Promise<void> {
  await db.sorgu(
    `UPDATE kalite_merkezi_kurul SET hal = $2, kapandi = now(), kapatan_kisi_id = $3, kapanis_gerekcesi = $4 WHERE id = $1`, [id, k.hal, k.kisiId, k.gerekce]);
}
export async function redKabulYaz(db: Db, id: number, k: { kisiId: number; gerekce: string }): Promise<void> {
  await db.sorgu('UPDATE kalite_merkezi_kurul SET kabul_zamani = now(), kabul_kisi_id = $2, kabul_gerekcesi = $3 WHERE id = $1', [id, k.kisiId, k.gerekce]);
}

export interface KurulImzasi extends HataliKurulImzasi { kurulId: number; zaman: string; aciklama: string | null }
export function kurulImzalari(db: Db, kurulIdleri: readonly number[]): Promise<KurulImzasi[]> {
  if (kurulIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT kurul_id AS "kurulId", birim, karar, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman, aciklama, yerine
       FROM kalite_merkezi_kurul_imzasi WHERE kurul_id = ANY($1::int[]) ORDER BY id`, [[...kurulIdleri]]);
}
export async function kurulImzasiEkle(
  db: Db, kurulId: number, i: { birim: HataliKurulBirimi; karar: 'onay' | 'ret'; kisiId: number; aciklama: string | null; yerine: boolean },
): Promise<void> {
  await db.sorgu('INSERT INTO kalite_merkezi_kurul_imzasi (kurul_id, birim, karar, kisi_id, aciklama, yerine) VALUES ($1, $2, $3, $4, $5, $6)',
    [kurulId, i.birim, i.karar, i.kisiId, i.aciklama, i.yerine]);
}

// Kaydın karara giden son incelemesi ve bağlı dosyaları; kısmi kararla ayrılan kayıtta geldiği kaydınkiler. İmzaya giden andan sonra yazılan
// inceleme girmez, sonra eklenen dosya işaretlidir: imzalanan şey sessizce değişmez.
export interface KurulKaniti { kokNeden: HataliKokNedeni | null; bulgu: string | null }
export const kurulIncelemesi = (db: Db, k: IncelemeKaynagi, kadar: string): Promise<KurulKaniti | null> => db.tek(
  `SELECT kok_neden AS "kokNeden", bulgu FROM kalite_merkezi_hatali_inceleme
    WHERE zaman <= $4::timestamptz AND (hatali_kaydi_id = $1::int OR (hatali_kaydi_id = $2::int AND ($3::timestamptz IS NULL OR zaman <= $3::timestamptz)))
    ORDER BY sira DESC LIMIT 1`, [k.kayitId, k.ust?.kayitId ?? null, k.ust?.kadar ?? null, kadar]);
// Kaydın kurula ilk gittiği an; kısmi kararla ayrılan kayıt o anda ayrılmıştır.
export async function ilkKurulZamanlari(db: Db, hataliIdler: readonly number[]): Promise<Map<number, string>> {
  if (hataliIdler.length === 0) return new Map();
  const l = await db.sorgu<{ id: number; zaman: string }>(
    `SELECT hatali_kaydi_id AS id, ${zamanMetni('min(yazildi)')} AS zaman FROM kalite_merkezi_kurul WHERE hatali_kaydi_id = ANY($1::int[]) GROUP BY 1`, [[...hataliIdler]]);
  return new Map(l.map((r) => [r.id, r.zaman]));
}
export const kurulDosyalari = (db: Db, hataliIdler: readonly number[], kadar: string): Promise<{ kimlik: string; ad: string; resim: boolean; sonradan: boolean }[]> => db.sorgu(
  `SELECT govde->>'assetId' AS kimlik, COALESCE(NULLIF(btrim(govde->>'ad'), ''), 'Dosya') AS ad, COALESCE(govde->>'mime', '') LIKE 'image/%' AS resim, degisti > $2::timestamptz AS sonradan
     FROM kalite_merkezi_belge
    WHERE koleksiyon = 'belge' AND govde->'bagli'->>'col' = 'hatali' AND govde->'bagli'->>'id' = ANY($1::text[]) AND btrim(govde->>'assetId') <> ''
    ORDER BY govde->>'tarih', kimlik`, [hataliIdler.map(String), kadar]);
