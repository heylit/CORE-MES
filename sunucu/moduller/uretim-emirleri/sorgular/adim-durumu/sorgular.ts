import type { Db } from '#cekirdek/db.ts';
import { ISO, KALDIRILMAMIS } from '../ortak/sorgular.ts';
import { adimBirKez } from '../ortak/denetim-bellegi.ts';

// Adım Durumu (2893): elle statü ve elle hazırlık onayı defterleri. Satır silinmez; açık kayıt iş emri (ve madde) başına son satırdır.
export interface ElleStatuSatiri {
  id: number; isEmriId: number; olay: 'yaz' | 'kaldir'; statu: string | null; sistemStatusu: string | null; aciklama: string | null;
  kisiId: number; zaman: string;
}
// 3322: olay 'onay' elle hazır, 'eksik' elle hazır değil, 'kaldir' elle değeri kaldırır (otomatiğe döner).
export type HazirlikOnayOlayi = 'onay' | 'eksik' | 'kaldir';
export interface HazirlikOnaySatiri {
  id: number; isEmriId: number; madde: string; olay: HazirlikOnayOlayi; sistemHali: string | null; gerekce: string | null;
  onaylananSurum: string | null; kisiId: number; zaman: string;
}

export function elleStatuDefteri(db: Db, isEmriIdleri: readonly number[]): Promise<ElleStatuSatiri[]> {
  return db.sorgu<ElleStatuSatiri>(
    `SELECT id, is_emri_id AS "isEmriId", olay, statu, sistem_statusu AS "sistemStatusu", aciklama, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman
       FROM uretim_emirleri_adim_statusu WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, id`,
    [[...isEmriIdleri]],
  );
}

export function elleStatuEkle(
  db: Db, s: { isEmriId: number; olay: 'yaz' | 'kaldir'; statu: string | null; sistemStatusu: string | null; aciklama: string | null; kisiId: number },
): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_emirleri_adim_statusu (is_emri_id, olay, statu, sistem_statusu, aciklama, kisi_id) VALUES ($1, $2, $3, $4, $5, $6)`,
    [s.isEmriId, s.olay, s.statu, s.sistemStatusu, s.aciklama, s.kisiId],
  );
}

export function hazirlikOnayDefteri(db: Db, isEmriIdleri: readonly number[]): Promise<HazirlikOnaySatiri[]> {
  return adimBirKez(db, 'hazirlikOnayDefteri', isEmriIdleri, () => db.sorgu<HazirlikOnaySatiri>(
    `SELECT id, is_emri_id AS "isEmriId", madde, olay, sistem_hali AS "sistemHali", gerekce, onaylanan_surum AS "onaylananSurum",
            kisi_id AS "kisiId", ${ISO('zaman')} AS zaman
       FROM uretim_emirleri_hazirlik_onayi WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, id`,
    [[...isEmriIdleri]],
  ));
}

export function hazirlikOnayiEkle(
  db: Db, o: { isEmriId: number; madde: string; olay: HazirlikOnayOlayi; sistemHali: string | null; gerekce: string | null; onaylananSurum: string | null; kisiId: number },
): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, gerekce, onaylanan_surum, kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [o.isEmriId, o.madde, o.olay, o.sistemHali, o.gerekce, o.onaylananSurum, o.kisiId],
  );
}

// Aynı iş emrine eşzamanlı iki yazma sırayla girer: iş emri satırı kilitlenir (okunan son kayda göre karar verilir).
export async function isEmriKilitle(db: Db, isEmriId: number, uretimEmriId: number): Promise<boolean> {
  return (await db.tek(`SELECT 1 AS var FROM uretim_emirleri_is_emri WHERE id = $1 AND uretim_emri_id = $2 FOR UPDATE`, [isEmriId, uretimEmriId])) !== null;
}

// 3249 b: iş emrinin ön hazırlık ve hazırlık listesi (emir_adimi), son olayı, kanıtı ve ofisten eklenmişse ekleyeniyle.
export interface ListeSatiri {
  id: number; isEmriId: number; sira: number; ad: string; aciklama: string | null; asama: 'on_hazirlik' | 'hazirlik';
  sonOlay: 'tamamla' | 'geri-al' | null; olayKisiId: number | null; olayZamani: string | null; olayKaynagi: string | null;
  kanitOlcum: number | null; kanitSecim: string | null; kanitFoto: string | null; ekleyenId: number | null; eklenme: string | null;
  kontrol: unknown;
}
export function listeSatirlari(db: Db, isEmriIdleri: readonly number[]): Promise<ListeSatiri[]> {
  return db.sorgu<ListeSatiri>(
    `SELECT a.id, a.is_emri_id AS "isEmriId", a.sira, a.ad, a.aciklama, a.asama, o.olay AS "sonOlay", o.kisi_id AS "olayKisiId",
            CASE WHEN o.id IS NULL THEN NULL ELSE ${ISO('o.zaman')} END AS "olayZamani", o.kaynak AS "olayKaynagi",
            k.olcum::float8 AS "kanitOlcum", k.secim AS "kanitSecim", k.foto_ozet AS "kanitFoto",
            a.ekleyen_id AS "ekleyenId", CASE WHEN a.eklenme IS NULL THEN NULL ELSE ${ISO('a.eklenme')} END AS eklenme, a.kontrol
       FROM emir_adimi a
       LEFT JOIN LATERAL (SELECT id, olay, kisi_id, zaman, kaynak FROM emir_adimi_olayi WHERE adim_id = a.id ORDER BY id DESC LIMIT 1) o ON true
       LEFT JOIN emir_adimi_kaniti k ON k.olay_id = o.id AND o.olay = 'tamamla'
      WHERE a.is_emri_id = ANY($1::int[]) AND a.asama IN ('on_hazirlik', 'hazirlik') AND ${KALDIRILMAMIS('a')}
      ORDER BY a.is_emri_id, a.sira`,
    [[...isEmriIdleri]],
  );
}

// 3741: şablon dışı (elle eklenmiş) ve kaldırılmamış hazırlık maddeleri; matriste "şablondan N fark" sayısına girer.
export async function elleMaddeSayilari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> {
  if (isEmriIdleri.length === 0) return new Map();
  const satirlar = await db.sorgu<{ isEmriId: number; say: number }>(
    `SELECT a.is_emri_id AS "isEmriId", count(*)::int AS say FROM emir_adimi a
      WHERE a.is_emri_id = ANY($1::int[]) AND a.asama IN ('on_hazirlik', 'hazirlik') AND a.eklenme IS NOT NULL AND ${KALDIRILMAMIS('a')} GROUP BY a.is_emri_id`,
    [[...isEmriIdleri]],
  );
  return new Map(satirlar.map((x) => [x.isEmriId, x.say]));
}

// 4472: iş emrinin operatöre giden talimat maddeleri (kaldırılmamış emir adımı); gönderme denetiminde "Operasyon adımı" maddesini karşılar.
export async function isEmriTalimatSayilari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> {
  if (isEmriIdleri.length === 0) return new Map();
  const satirlar = await db.sorgu<{ isEmriId: number; say: number }>(
    `SELECT a.is_emri_id AS "isEmriId", count(*)::int AS say FROM emir_adimi a
      WHERE a.is_emri_id = ANY($1::int[]) AND ${KALDIRILMAMIS('a')} GROUP BY a.is_emri_id`,
    [[...isEmriIdleri]],
  );
  return new Map(satirlar.map((x) => [x.isEmriId, x.say]));
}

export async function listeOlayiEkle(db: Db, adimId: number, kisiId: number, olay: 'tamamla' | 'geri-al' | 'kaldir'): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO emir_adimi_olayi (adim_id, kisi_id, olay, kaynak) VALUES ($1, $2, $3, 'adim-durumu') RETURNING id`, [adimId, kisiId, olay],
  );
  if (satir === null) throw new Error('Liste olayı yazılamadı.');
  return satir.id;
}

// Sıra iş emrinin listesinin sonudur; iş emri satırı çağıranca kilitlidir (isEmriKilitle), iki ekleme aynı sırayı almaz.
export async function listeMaddesiEkle(
  db: Db, m: { emirId: number; isEmriId: number; ad: string; asama: 'on_hazirlik' | 'hazirlik'; kisiId: number; kontrol: object | null },
): Promise<void> {
  await db.sorgu(
    `INSERT INTO emir_adimi (emir_id, is_emri_id, sira, ad, asama, ekleyen_id, eklenme, kontrol)
     SELECT $1, $2, COALESCE(max(sira), 0) + 1, $3, $4, $5, now(), $6::jsonb FROM emir_adimi WHERE emir_id = $1 AND is_emri_id = $2`,
    [m.emirId, m.isEmriId, m.ad, m.asama, m.kisiId, m.kontrol === null ? null : JSON.stringify(m.kontrol)],
  );
}

// Liste fotoğrafının bağı maddeye aittir: fotoğraf yalnız kendi maddesinin kaydından okunur (dosya tutamağı kayıt anahtarı).
export const listeFotoKaydi = (adimId: number): string => `liste-kaniti:${String(adimId)}`;

// 3494-3 a: Üretim Hazırlık'ın eklediği madde emrin listesindedir. Arkon elle eklenmiş, kontrolsüz (onay) maddeleri görür ve işaretler;
// ölçüm, seçim ve fotoğraf isteyen madde kanıtla Adım Durumu'nda ya da terminalde işaretlenir.
export interface ElleMaddeSatiri {
  id: number; isEmriId: number; ad: string; kisiId: number; zaman: string; tamam: boolean; tamamlayanId: number | null; tamamlanma: string | null;
}
export function elleMaddeler(db: Db, isEmriIdleri: readonly number[]): Promise<ElleMaddeSatiri[]> {
  return db.sorgu<ElleMaddeSatiri>(
    `SELECT a.id, a.is_emri_id AS "isEmriId", a.ad, a.ekleyen_id AS "kisiId", ${ISO('a.eklenme')} AS zaman, COALESCE(o.olay = 'tamamla', false) AS tamam,
            CASE WHEN o.olay = 'tamamla' THEN o.kisi_id END AS "tamamlayanId",
            CASE WHEN o.olay = 'tamamla' THEN ${ISO('o.zaman')} END AS tamamlanma
       FROM emir_adimi a
       LEFT JOIN LATERAL (SELECT olay, kisi_id, zaman FROM emir_adimi_olayi WHERE adim_id = a.id ORDER BY id DESC LIMIT 1) o ON true
      WHERE a.is_emri_id = ANY($1::int[]) AND a.ekleyen_id IS NOT NULL AND a.kontrol IS NULL AND a.asama IN ('on_hazirlik', 'hazirlik')
        AND ${KALDIRILMAMIS('a')}
      ORDER BY a.is_emri_id, a.sira`,
    [[...isEmriIdleri]],
  );
}
export function elleMaddeBul(db: Db, id: number): Promise<{ isEmriId: number; sonOlay: string | null } | null> {
  return db.tek(
    `SELECT a.is_emri_id AS "isEmriId", (SELECT olay FROM emir_adimi_olayi WHERE adim_id = a.id ORDER BY id DESC LIMIT 1) AS "sonOlay"
       FROM emir_adimi a WHERE a.id = $1 AND a.ekleyen_id IS NOT NULL AND a.kontrol IS NULL AND a.asama IN ('on_hazirlik', 'hazirlik')
        AND ${KALDIRILMAMIS('a')}`,
    [id],
  );
}
// İş emri satırı kilitlenir (Adım Durumu'nun eklemesiyle aynı sıra): iki ekleme aynı sırayı almaz. İş emri yoksa null.
export function isEmrininEmriKilitle(db: Db, isEmriId: number): Promise<{ emirId: number } | null> {
  return db.tek('SELECT uretim_emri_id AS "emirId" FROM uretim_emirleri_is_emri WHERE id = $1 FOR UPDATE', [isEmriId]);
}
export async function listeMaddeSayisi(db: Db, isEmriId: number): Promise<number> {
  return (await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM emir_adimi a WHERE a.is_emri_id = $1 AND a.asama IN ('on_hazirlik', 'hazirlik') AND ${KALDIRILMAMIS('a')}`, [isEmriId],
  ))?.n ?? 0;
}

// 4293: emir başına son durum notu (yalnız ekleme). Güncel not emrin son satırıdır; metni null olan satır temizlemedir.
export interface SonDurumSatiri { id: number; emirId: number; metin: string | null; etiket: string | null; kisiId: number; zaman: string }
const SON_DURUM = `id, emir_id AS "emirId", metin, etiket, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman`;
export function sonDurumlar(db: Db, emirIdler: readonly number[]): Promise<SonDurumSatiri[]> {
  return db.sorgu<SonDurumSatiri>(
    `SELECT DISTINCT ON (emir_id) ${SON_DURUM} FROM uretim_emri_son_durum WHERE emir_id = ANY($1::int[]) ORDER BY emir_id, id DESC`,
    [[...emirIdler]],
  );
}
export function sonDurumGecmisi(db: Db, emirId: number, sinir: number): Promise<SonDurumSatiri[]> {
  return db.sorgu<SonDurumSatiri>(`SELECT ${SON_DURUM} FROM uretim_emri_son_durum WHERE emir_id = $1 ORDER BY id DESC LIMIT $2`, [emirId, sinir]);
}
// Aynı önceki satırın üstüne ikinci yazım tekillikten döner (null): araya başka yazım girmiştir.
export async function sonDurumEkle(
  db: Db, s: { emirId: number; oncekiId: number | null; metin: string | null; etiket: string | null; kisiId: number },
): Promise<number | null> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emri_son_durum (emir_id, onceki_id, metin, etiket, kisi_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT ON CONSTRAINT uretim_emri_son_durum_sira DO NOTHING RETURNING id`,
    [s.emirId, s.oncekiId, s.metin, s.etiket, s.kisiId],
  );
  return r?.id ?? null;
}
// 5656: adım başına son durum notu; emirdekiyle aynı zincir.
export interface AdimSonDurumSatiri { id: number; isEmriId: number; metin: string | null; kisiId: number; zaman: string }
const ADIM_SON_DURUM = `id, is_emri_id AS "isEmriId", metin, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman`;
export function adimSonDurumlari(db: Db, isEmriIdler: readonly number[]): Promise<AdimSonDurumSatiri[]> {
  return db.sorgu<AdimSonDurumSatiri>(
    `SELECT DISTINCT ON (is_emri_id) ${ADIM_SON_DURUM} FROM uretim_emirleri_adim_son_durum WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, id DESC`,
    [[...isEmriIdler]],
  );
}
export function adimSonDurumGecmisi(db: Db, isEmriId: number, sinir: number): Promise<AdimSonDurumSatiri[]> {
  return db.sorgu<AdimSonDurumSatiri>(`SELECT ${ADIM_SON_DURUM} FROM uretim_emirleri_adim_son_durum WHERE is_emri_id = $1 ORDER BY id DESC LIMIT $2`, [isEmriId, sinir]);
}
export async function adimSonDurumEkle(db: Db, s: { isEmriId: number; oncekiId: number | null; metin: string | null; kisiId: number }): Promise<number | null> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_adim_son_durum (is_emri_id, onceki_id, metin, kisi_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT ON CONSTRAINT uretim_emirleri_adim_son_durum_sira DO NOTHING RETURNING id`,
    [s.isEmriId, s.oncekiId, s.metin, s.kisiId],
  );
  return r?.id ?? null;
}
// 5656: emre elle yazılan durumun defteri. 'dustu' satırını veritabanı yazar (emrin durumu değişince), kişisi yoktur.
export interface EmirStatuSatiri { id: number; emirId: number; olay: 'yaz' | 'kaldir' | 'dustu'; statu: string | null; aciklama: string | null; kisiId: number | null; zaman: string }
const EMIR_STATU = `id, emir_id AS "emirId", olay, statu, aciklama, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman`;
export function emirStatuleri(db: Db, emirIdler: readonly number[]): Promise<EmirStatuSatiri[]> {
  return db.sorgu<EmirStatuSatiri>(
    `SELECT DISTINCT ON (emir_id) ${EMIR_STATU} FROM uretim_emirleri_emir_statusu WHERE emir_id = ANY($1::int[]) ORDER BY emir_id, id DESC`,
    [[...emirIdler]],
  );
}
export function emirStatuGecmisi(db: Db, emirId: number, sinir: number): Promise<EmirStatuSatiri[]> {
  return db.sorgu<EmirStatuSatiri>(`SELECT ${EMIR_STATU} FROM uretim_emirleri_emir_statusu WHERE emir_id = $1 ORDER BY id DESC LIMIT $2`, [emirId, sinir]);
}
export async function emirStatuEkle(
  db: Db, s: { emirId: number; oncekiId: number | null; olay: 'yaz' | 'kaldir'; statu: string | null; aciklama: string | null; kisiId: number },
): Promise<number | null> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_emir_statusu (emir_id, onceki_id, olay, statu, aciklama, kisi_id) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT ON CONSTRAINT uretim_emirleri_emir_statusu_sira DO NOTHING RETURNING id`,
    [s.emirId, s.oncekiId, s.olay, s.statu, s.aciklama, s.kisiId],
  );
  return r?.id ?? null;
}
// 4293: emrin son hareketi: sayım, adımın elle statüsü, hazırlık onayı, emre elle yazılan durum ve son durum notlarının en yenisi; hiçbiri yoksa satır yok.
export function emirlerinSonHareketi(db: Db, emirIdler: readonly number[]): Promise<{ emirId: number; zaman: string }[]> {
  return db.sorgu<{ emirId: number; zaman: string }>(
    `SELECT emir_id AS "emirId", ${ISO('max(zaman)')} AS zaman FROM (
       SELECT emir_id, zaman FROM uretim_sayimi WHERE emir_id = ANY($1::int[])
       UNION ALL SELECT i.uretim_emri_id, a.zaman FROM uretim_emirleri_adim_statusu a JOIN uretim_emirleri_is_emri i ON i.id = a.is_emri_id
         WHERE i.uretim_emri_id = ANY($1::int[])
       UNION ALL SELECT i.uretim_emri_id, h.zaman FROM uretim_emirleri_hazirlik_onayi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
         WHERE i.uretim_emri_id = ANY($1::int[])
       UNION ALL SELECT emir_id, zaman FROM uretim_emri_son_durum WHERE emir_id = ANY($1::int[])
       UNION ALL SELECT i.uretim_emri_id, n.zaman FROM uretim_emirleri_adim_son_durum n JOIN uretim_emirleri_is_emri i ON i.id = n.is_emri_id
         WHERE i.uretim_emri_id = ANY($1::int[])
       UNION ALL SELECT emir_id, zaman FROM uretim_emirleri_emir_statusu WHERE emir_id = ANY($1::int[]) AND olay <> 'dustu'
     ) x GROUP BY emir_id`,
    [[...emirIdler]],
  );
}
