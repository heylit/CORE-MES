import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KayitIziHam } from '../kisiler/disari.ts';
import type {
  AksiyonDurumu, GirdiBloguVerisi, IlgiliKayitTuru, KatilimDurumu, ToplantiDurumu, ToplantiSablonu, ToplantiTuru,
} from '#paylasilan/sozlesme/toplantilar.ts';

// Ad alanları kişiler, projeler, üretim emirleri ve firmalar modülünden servis doldurur; burada yalnız kimlikler okunur.
export interface ToplantiSatiri {
  id: number;
  baslik: string;
  tur: ToplantiTuru;
  sablon: ToplantiSablonu | null;
  baslangic: string;
  bitis: string;
  yer: string | null;
  projeId: number | null;
  uretimEmriId: number | null;
  firmaId: number | null;
  rfqId: number | null;
  duzenleyenKisiId: number;
  durum: ToplantiDurumu;
  iptalNedeni: string | null;
  surum: number;
  // TOP-34: işaretli kopyaları kendiliğinden yazılır (kopya özelliği varken kapandı).
  kopyaKendiliginden: boolean;
  // 4142: ana ilgili kaydın türü; ana kayıt yoksa (serbest konu) null.
  anaTur: IlgiliKayitTuru | null;
}
// 4142: ilgili kaydın türü dolu sütunundan okunur (tablo kısıtı tam birini ister).
const ILGILI_TURU = `CASE WHEN i.rfq_id IS NOT NULL THEN 'rfq' WHEN i.siparis_id IS NOT NULL THEN 'siparis' WHEN i.uretim_emri_id IS NOT NULL THEN 'uretim-emri'
  WHEN i.proje_id IS NOT NULL THEN 'proje' WHEN i.malzeme_no IS NOT NULL THEN 'malzeme' ELSE 'firma' END`;
const TOPLANTI_SUTUNLARI = `t.id, t.baslik, t.tur, t.sablon, ${zamanMetni('t.baslangic')} AS baslangic, ${zamanMetni('t.bitis')} AS bitis, t.yer,
  t.proje_id AS "projeId", t.uretim_emri_id AS "uretimEmriId", t.firma_id AS "firmaId", t.rfq_id AS "rfqId", t.duzenleyen_kisi_id AS "duzenleyenKisiId",
  t.durum, t.iptal_nedeni AS "iptalNedeni", t.surum, t.kopya_kendiliginden AS "kopyaKendiliginden",
  (SELECT ${ILGILI_TURU} FROM toplantilar_ilgili i WHERE i.toplanti_id = t.id AND i.ana) AS "anaTur"`;

export interface ToplantiYazisi {
  baslik: string; tur: ToplantiTuru; sablon: ToplantiSablonu | null; baslangic: string; bitis: string; yer: string | null;
  projeId: number | null; uretimEmriId: number | null; firmaId: number | null; rfqId: number | null;
}

export async function simdi(db: Db): Promise<string> {
  return (await db.tek<{ simdi: string }>(`SELECT ${zamanMetni('now()')} AS simdi`))!.simdi;
}

export function toplantiGetir(db: Db, id: number): Promise<ToplantiSatiri | null> {
  return db.tek<ToplantiSatiri>(`SELECT ${TOPLANTI_SUTUNLARI} FROM toplantilar_toplanti t WHERE t.id = $1`, [id]);
}
export function toplantiKilitle(db: Db, id: number): Promise<ToplantiSatiri | null> {
  return db.tek<ToplantiSatiri>(`SELECT ${TOPLANTI_SUTUNLARI} FROM toplantilar_toplanti t WHERE t.id = $1 FOR UPDATE`, [id]);
}

// Liste: kişi verilirse yalnız düzenlediği ya da katıldığı toplantılar. Yaklaşan: bitişi şimdiden sonra; geçmiş: en yeni önce, son 200.
export interface ToplantiListeSatiri extends ToplantiSatiri { katilimciSayisi: number; acikAksiyon: number }
export function toplantiListesi(db: Db, s: { kisiId: number | null; gecmis: boolean }): Promise<ToplantiListeSatiri[]> {
  return db.sorgu<ToplantiListeSatiri>(
    `SELECT ${TOPLANTI_SUTUNLARI},
            (SELECT 1 + count(*)::int FROM toplantilar_katilimci k WHERE k.toplanti_id = t.id AND k.kisi_id <> t.duzenleyen_kisi_id) AS "katilimciSayisi",
            (SELECT count(*)::int FROM toplantilar_aksiyon a WHERE a.toplanti_id = t.id AND a.durum = 'acik') AS "acikAksiyon"
       FROM toplantilar_toplanti t
      WHERE ($1::int IS NULL OR t.duzenleyen_kisi_id = $1
             OR EXISTS (SELECT 1 FROM toplantilar_katilimci k WHERE k.toplanti_id = t.id AND k.kisi_id = $1))
        AND (CASE WHEN $2 THEN t.bitis <= now() ELSE t.bitis > now() END)
      ORDER BY CASE WHEN $2 THEN t.baslangic END DESC, CASE WHEN NOT $2 THEN t.baslangic END, t.id
      LIMIT 200`,
    [s.kisiId, s.gecmis],
  );
}

// TOP-30: verilen saatle kesişen planlı toplantılar; kişi düzenleyen ya da katılımcı olarak, yer yazımı harf farkına bakılmadan eşlenir.
export interface CakismaSatiri { kisiId: number | null; yer: string | null; baslangic: string; bitis: string }
export function cakismalar(db: Db, s: { baslangic: string; bitis: string; yer: string; kisiler: readonly number[]; haric: number | null }): Promise<CakismaSatiri[]> {
  return db.sorgu<CakismaSatiri>(
    `WITH kesisen AS (
       SELECT t.id, t.duzenleyen_kisi_id, t.yer, t.baslangic, t.bitis FROM toplantilar_toplanti t
        WHERE t.durum = 'planlandi' AND t.baslangic < $2::timestamptz AND t.bitis > $1::timestamptz AND t.id IS DISTINCT FROM $5::int)
     SELECT o.kisi_id AS "kisiId", NULL AS yer, ${zamanMetni('k.baslangic')} AS baslangic, ${zamanMetni('k.bitis')} AS bitis
       FROM kesisen k CROSS JOIN LATERAL (
         SELECT k.duzenleyen_kisi_id AS kisi_id UNION SELECT m.kisi_id FROM toplantilar_katilimci m WHERE m.toplanti_id = k.id) o
      WHERE o.kisi_id = ANY($4::int[])
     UNION ALL
     SELECT NULL, k.yer, ${zamanMetni('k.baslangic')}, ${zamanMetni('k.bitis')} FROM kesisen k WHERE $3 <> '' AND lower(k.yer) = lower($3)
      ORDER BY 3, 1 NULLS FIRST LIMIT 50`,
    [s.baslangic, s.bitis, s.yer, s.kisiler, s.haric],
  );
}

// Listenin "Açan / düzenleyen" sütunu (5047). Toplantıyı açan, onun düzenleyenidir; sonradan değişmez.
export function toplantiIzleri(db: Db, idler: readonly number[]): Promise<(KayitIziHam & { id: number })[]> {
  return db.sorgu(
    `SELECT id, duzenleyen_kisi_id AS "acanId", ${zamanMetni('olusturma')} AS acilis, guncelleyen_kisi_id AS "duzenleyenId", ${zamanMetni('guncelleme')} AS duzenleme
       FROM toplantilar_toplanti WHERE id = ANY($1::int[])`, [idler]);
}

// Takvim kaynağı: aralıkla kesişen toplantılar (iptal edilen dahil, takvimde iptal diye görünür); kişi verilirse yalnız onunkiler.
export function aralikToplantilari(db: Db, baslangic: string, bitis: string, kisiId: number | null): Promise<ToplantiSatiri[]> {
  return db.sorgu<ToplantiSatiri>(
    `SELECT ${TOPLANTI_SUTUNLARI}
       FROM toplantilar_toplanti t
      WHERE t.baslangic < ($2::date + 1)::timestamptz AND t.bitis >= $1::date::timestamptz
        AND ($3::int IS NULL OR t.duzenleyen_kisi_id = $3
             OR EXISTS (SELECT 1 FROM toplantilar_katilimci k WHERE k.toplanti_id = t.id AND k.kisi_id = $3))
      ORDER BY t.baslangic, t.id`,
    [baslangic, bitis, kisiId],
  );
}

// 3904-3: RFQ'ya bağlı toplantılar (4142: RFQ ana ya da öteki ilgili kayıt), okuyanın görebildikleri (kişi null: hepsi); en yenisi önce.
export function rfqToplantiSatirlari(db: Db, rfqId: number, kisiId: number | null): Promise<{ id: number; baslik: string; baslangic: string; durum: ToplantiDurumu }[]> {
  return db.sorgu(
    `SELECT t.id, t.baslik, ${zamanMetni('t.baslangic')} AS baslangic, t.durum
       FROM toplantilar_toplanti t
      WHERE EXISTS (SELECT 1 FROM toplantilar_ilgili i WHERE i.toplanti_id = t.id AND i.rfq_id = $1)
        AND ($2::int IS NULL OR t.duzenleyen_kisi_id = $2
             OR EXISTS (SELECT 1 FROM toplantilar_katilimci k WHERE k.toplanti_id = t.id AND k.kisi_id = $2))
      ORDER BY t.baslangic DESC, t.id DESC`,
    [rfqId, kisiId],
  );
}

export async function katiliyorMu(db: Db, toplantiId: number, kisiId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM toplantilar_katilimci WHERE toplanti_id = $1 AND kisi_id = $2', [toplantiId, kisiId])) !== null;
}

export async function toplantiEkle(db: Db, t: ToplantiYazisi, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO toplantilar_toplanti (baslik, tur, baslangic, bitis, yer, proje_id, uretim_emri_id, firma_id, duzenleyen_kisi_id, sablon, rfq_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [t.baslik, t.tur, t.baslangic, t.bitis, t.yer, t.projeId, t.uretimEmriId, t.firmaId, kisiId, t.sablon, t.rfqId],
  );
  if (satir === null) throw new Error('Toplantı eklenemedi');
  return satir.id;
}

export function toplantiGuncelle(db: Db, id: number, t: ToplantiYazisi, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE toplantilar_toplanti
        SET baslik = $2, tur = $3, baslangic = $4, bitis = $5, yer = $6, proje_id = $7, uretim_emri_id = $8, firma_id = $9,
            guncelleyen_kisi_id = $10, guncelleme = now(), surum = surum + 1, sablon = $12, rfq_id = $13
      WHERE id = $1 AND surum = $11 AND durum = 'planlandi' RETURNING id`,
    [id, t.baslik, t.tur, t.baslangic, t.bitis, t.yer, t.projeId, t.uretimEmriId, t.firmaId, kisiId, surum, t.sablon, t.rfqId],
  );
}

export function toplantiIptal(db: Db, id: number, neden: string, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE toplantilar_toplanti
        SET durum = 'iptal', iptal_nedeni = $2, iptal_eden_kisi_id = $3, durum_zamani = now(), guncelleyen_kisi_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $4 AND durum = 'planlandi' RETURNING id`,
    [id, neden, kisiId, surum],
  );
}

export function toplantiYapildi(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE toplantilar_toplanti
        SET durum = 'yapildi', kopya_kendiliginden = true, durum_zamani = now(), guncelleyen_kisi_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 AND durum = 'planlandi' RETURNING id`,
    [id, kisiId, surum],
  );
}

export async function toplantiVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM toplantilar_toplanti WHERE id = $1', [id])) !== null;
}

export interface KatilimciSatiri { kisiId: number; zorunlu: boolean }
export function katilimcilar(db: Db, toplantiId: number): Promise<(KatilimciSatiri & { katilim: KatilimDurumu | null })[]> {
  return db.sorgu<KatilimciSatiri & { katilim: KatilimDurumu | null }>(
    'SELECT kisi_id AS "kisiId", zorunlu, katilim FROM toplantilar_katilimci WHERE toplanti_id = $1 ORDER BY zorunlu DESC, kisi_id',
    [toplantiId],
  );
}
// Katılımcılar bütünüyle yeniden yazılır (toplantının sürümünü çağıran yazma artırır).
// Kalan kişinin katılım işareti korunur (3842 a).
export async function katilimcilariYaz(db: Db, toplantiId: number, liste: readonly KatilimciSatiri[]): Promise<void> {
  await db.sorgu(
    'DELETE FROM toplantilar_katilimci WHERE toplanti_id = $1 AND NOT (kisi_id = ANY($2::int[]))',
    [toplantiId, liste.map((k) => k.kisiId)],
  );
  if (liste.length === 0) return;
  await db.sorgu(
    `INSERT INTO toplantilar_katilimci (toplanti_id, kisi_id, zorunlu)
     SELECT $1, k.kisi_id, k.zorunlu FROM jsonb_to_recordset($2::jsonb) AS k(kisi_id int, zorunlu boolean)
     ON CONFLICT (toplanti_id, kisi_id) DO UPDATE SET zorunlu = EXCLUDED.zorunlu`,
    [toplantiId, JSON.stringify(liste.map((k) => ({ kisi_id: k.kisiId, zorunlu: k.zorunlu })))],
  );
}
export function katilimYaz(db: Db, toplantiId: number, kisiId: number, katilim: KatilimDurumu | null): Promise<{ kisiId: number } | null> {
  return db.tek<{ kisiId: number }>(
    'UPDATE toplantilar_katilimci SET katilim = $3 WHERE toplanti_id = $1 AND kisi_id = $2 RETURNING kisi_id AS "kisiId"',
    [toplantiId, kisiId, katilim],
  );
}

export async function gundem(db: Db, toplantiId: number): Promise<string[]> {
  return (await gundemSatirlari(db, toplantiId)).map((r) => r.metin);
}
export interface GundemSatiri { sira: number; metin: string; rfqMadde: string | null }
export function gundemSatirlari(db: Db, toplantiId: number): Promise<GundemSatiri[]> {
  return db.sorgu<GundemSatiri>('SELECT sira, metin, rfq_madde AS "rfqMadde" FROM toplantilar_gundem WHERE toplanti_id = $1 ORDER BY sira', [toplantiId]);
}
export async function gundemiYaz(db: Db, toplantiId: number, maddeler: readonly { metin: string; rfqMadde: string | null }[]): Promise<void> {
  await db.sorgu('DELETE FROM toplantilar_gundem WHERE toplanti_id = $1', [toplantiId]);
  if (maddeler.length === 0) return;
  await db.sorgu(
    `INSERT INTO toplantilar_gundem (toplanti_id, sira, metin, rfq_madde)
     SELECT $1, m.sira::int, m.metin, m.rfq_madde FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS m(metin, rfq_madde, sira)`,
    [toplantiId, maddeler.map((m) => m.metin), maddeler.map((m) => m.rfqMadde)],
  );
}

export interface KararSatiri { id: number; metin: string; gundemSira: number | null; yazanKisiId: number; yazildi: string }
export function kararlar(db: Db, toplantiId: number): Promise<KararSatiri[]> {
  return db.sorgu<KararSatiri>(
    `SELECT id, metin, gundem_sira AS "gundemSira", yazan_kisi_id AS "yazanKisiId", ${zamanMetni('yazildi')} AS yazildi
       FROM toplantilar_karar WHERE toplanti_id = $1 ORDER BY id`,
    [toplantiId],
  );
}
export async function kararEkle(db: Db, toplantiId: number, metin: string, gundemSira: number | null, kisiId: number): Promise<void> {
  await db.sorgu('INSERT INTO toplantilar_karar (toplanti_id, metin, yazan_kisi_id, gundem_sira) VALUES ($1, $2, $3, $4)', [toplantiId, metin, kisiId, gundemSira]);
}

export interface NotSatiri { id: number; metin: string; gundemSira: number | null; yazanKisiId: number; yazildi: string; surum: number }
const NOT_SUTUNLARI = `id, metin, gundem_sira AS "gundemSira", yazan_kisi_id AS "yazanKisiId", ${zamanMetni('yazildi')} AS yazildi, surum`;
export function notlar(db: Db, toplantiId: number): Promise<NotSatiri[]> {
  return db.sorgu<NotSatiri>(`SELECT ${NOT_SUTUNLARI} FROM toplantilar_not WHERE toplanti_id = $1 ORDER BY id`, [toplantiId]);
}
export function notKilitle(db: Db, toplantiId: number, notId: number): Promise<NotSatiri | null> {
  return db.tek<NotSatiri>(`SELECT ${NOT_SUTUNLARI} FROM toplantilar_not WHERE id = $1 AND toplanti_id = $2 FOR UPDATE`, [notId, toplantiId]);
}
export async function notEkle(db: Db, toplantiId: number, metin: string, gundemSira: number | null, kisiId: number): Promise<void> {
  await db.sorgu('INSERT INTO toplantilar_not (toplanti_id, metin, gundem_sira, yazan_kisi_id) VALUES ($1, $2, $3, $4)', [toplantiId, metin, gundemSira, kisiId]);
}
export function notGuncelle(db: Db, notId: number, metin: string, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    'UPDATE toplantilar_not SET metin = $2, guncelleme = now(), surum = surum + 1 WHERE id = $1 AND surum = $3 RETURNING id',
    [notId, metin, surum],
  );
}
export function notSil(db: Db, notId: number, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>('DELETE FROM toplantilar_not WHERE id = $1 AND surum = $2 RETURNING id', [notId, surum]);
}

// Görüntüdeki önceki aksiyon satırlarının kaynak toplantılarından okuyanın gördükleri (TOP-6).
export async function gorunurToplantilar(db: Db, idler: readonly number[], gorenKisi: number | null): Promise<Set<number>> {
  if (idler.length === 0) return new Set();
  const r = await db.sorgu<{ id: number }>(
    `SELECT t.id FROM toplantilar_toplanti t
      WHERE t.id = ANY($1::int[])
        AND ($2::int IS NULL OR t.duzenleyen_kisi_id = $2
             OR EXISTS (SELECT 1 FROM toplantilar_katilimci k WHERE k.toplanti_id = t.id AND k.kisi_id = $2))`,
    [idler, gorenKisi],
  );
  return new Set(r.map((x) => x.id));
}

export async function girdiGoruntusu(db: Db, toplantiId: number): Promise<{ alindi: string; veri: GirdiBloguVerisi[] } | null> {
  return db.tek<{ alindi: string; veri: GirdiBloguVerisi[] }>(
    `SELECT ${zamanMetni('alindi')} AS alindi, veri FROM toplantilar_girdi_goruntusu WHERE toplanti_id = $1`,
    [toplantiId],
  );
}
export async function girdiGoruntusuYaz(db: Db, toplantiId: number, veri: readonly GirdiBloguVerisi[]): Promise<void> {
  await db.sorgu(
    'INSERT INTO toplantilar_girdi_goruntusu (toplanti_id, veri) VALUES ($1, $2::jsonb) ON CONFLICT (toplanti_id) DO NOTHING',
    [toplantiId, JSON.stringify(veri)],
  );
}

// Aynı şablonun bu toplantıdan önce başlamış öteki toplantılarının açık aksiyonları (iptal edilen toplantılar dahil değil).
export interface OncekiAksiyonSatiri { id: number; toplantiId: number; metin: string; sorumluKisiId: number; sonTarih: string }
// Okuyanın göremediği toplantının aksiyonu gelmez (TOP-6): gorenKisi null ise toplantilar.oku (hepsi).
export function oncekiAcikAksiyonlar(
  db: Db, toplantiId: number, sablon: ToplantiSablonu, baslangic: string, gorenKisi: number | null,
): Promise<OncekiAksiyonSatiri[]> {
  return db.sorgu<OncekiAksiyonSatiri>(
    `SELECT a.id, a.toplanti_id AS "toplantiId", a.metin, a.sorumlu_kisi_id AS "sorumluKisiId", a.son_tarih AS "sonTarih"
       FROM toplantilar_aksiyon a JOIN toplantilar_toplanti t ON t.id = a.toplanti_id
      WHERE a.durum = 'acik' AND t.sablon = $2 AND t.id <> $1 AND t.durum <> 'iptal' AND t.baslangic < $3::timestamptz
        AND ($4::int IS NULL OR t.duzenleyen_kisi_id = $4
             OR EXISTS (SELECT 1 FROM toplantilar_katilimci k WHERE k.toplanti_id = t.id AND k.kisi_id = $4))
      ORDER BY a.son_tarih, a.id
      LIMIT 50`,
    [toplantiId, sablon, baslangic, gorenKisi],
  );
}

export interface AksiyonSatiri {
  id: number; toplantiId: number; metin: string; sorumluKisiId: number; sonTarih: string; gundemSira: number | null; durum: AksiyonDurumu; surum: number;
}
const AKSIYON_SUTUNLARI = `id, toplanti_id AS "toplantiId", metin, sorumlu_kisi_id AS "sorumluKisiId", son_tarih AS "sonTarih",
  gundem_sira AS "gundemSira", durum, surum`;
export function aksiyonlar(db: Db, toplantiId: number): Promise<AksiyonSatiri[]> {
  return db.sorgu<AksiyonSatiri>(`SELECT ${AKSIYON_SUTUNLARI} FROM toplantilar_aksiyon WHERE toplanti_id = $1 ORDER BY id`, [toplantiId]);
}
export function aksiyonKilitle(db: Db, toplantiId: number, aksiyonId: number): Promise<AksiyonSatiri | null> {
  return db.tek<AksiyonSatiri>(`SELECT ${AKSIYON_SUTUNLARI} FROM toplantilar_aksiyon WHERE id = $1 AND toplanti_id = $2 FOR UPDATE`, [aksiyonId, toplantiId]);
}
export async function aksiyonEkle(
  db: Db, toplantiId: number, a: { metin: string; sorumluKisiId: number; sonTarih: string; gundemSira: number | null }, kisiId: number,
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO toplantilar_aksiyon (toplanti_id, metin, sorumlu_kisi_id, son_tarih, yazan_kisi_id, gundem_sira)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [toplantiId, a.metin, a.sorumluKisiId, a.sonTarih, kisiId, a.gundemSira],
  );
  if (satir === null) throw new Error('Aksiyon eklenemedi');
  return satir.id;
}

// Hatırlatma işi (3842 a): açık aksiyonlardan son tarihi yarın olup öncesi gitmemiş ya da son tarihi geçmiş olup gecikmesi
// gitmemiş olanlar; iptal edilen toplantının aksiyonu hatırlatılmaz. Satır kilitlenir: iki tur aynı bildirimi iki kez yazmaz.
export interface HatirlatmaSatiri { id: number; toplantiId: number; metin: string; sorumluKisiId: number; sonTarih: string; tur: 'yaklasti' | 'gecikti' }
export function hatirlatilacakAksiyonlar(db: Db, bugun: string): Promise<HatirlatmaSatiri[]> {
  return db.sorgu<HatirlatmaSatiri>(
    `SELECT a.id, a.toplanti_id AS "toplantiId", a.metin, a.sorumlu_kisi_id AS "sorumluKisiId", a.son_tarih AS "sonTarih",
            CASE WHEN a.son_tarih < $1::date THEN 'gecikti' ELSE 'yaklasti' END AS tur
       FROM toplantilar_aksiyon a JOIN toplantilar_toplanti t ON t.id = a.toplanti_id
      WHERE a.durum = 'acik' AND t.durum <> 'iptal'
        AND ((a.son_tarih = $1::date + 1 AND a.hatirlatma_oncesi IS NULL) OR (a.son_tarih < $1::date AND a.hatirlatma_gecikti IS NULL))
      ORDER BY a.id
      LIMIT 500
      FOR UPDATE OF a SKIP LOCKED`,
    [bugun],
  );
}
export async function hatirlatmaIsaretle(db: Db, aksiyonId: number, tur: 'yaklasti' | 'gecikti'): Promise<void> {
  await db.sorgu(
    tur === 'gecikti'
      ? 'UPDATE toplantilar_aksiyon SET hatirlatma_gecikti = now() WHERE id = $1'
      : 'UPDATE toplantilar_aksiyon SET hatirlatma_oncesi = now() WHERE id = $1',
    [aksiyonId],
  );
}
export function aksiyonDurumYaz(db: Db, aksiyonId: number, durum: AksiyonDurumu, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    'UPDATE toplantilar_aksiyon SET durum = $2, guncelleme = now(), surum = surum + 1 WHERE id = $1 AND surum = $3 RETURNING id',
    [aksiyonId, durum, surum],
  );
}
// Görevi izleyen aksiyon: yalnız açık ile bitti arasında geçer, iptal edilen aksiyon olduğu gibi kalır.
export function aksiyonuGoreveEsitle(db: Db, aksiyonId: number, bitti: boolean): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    'UPDATE toplantilar_aksiyon SET durum = $2, guncelleme = now(), surum = surum + 1 WHERE id = $1 AND durum = $3 RETURNING id',
    [aksiyonId, bitti ? 'bitti' : 'acik', bitti ? 'acik' : 'bitti'],
  );
}
export async function acikAksiyonIdleri(db: Db): Promise<number[]> {
  return (await db.sorgu<{ id: number }>("SELECT id FROM toplantilar_aksiyon WHERE durum = 'acik' ORDER BY id")).map((r) => r.id);
}
// Göreve çevirme aksiyonun sürümünü artırır: aynı anda iki çevirme ikinci görevi açmaz (projelerdeki tekil dizin de tutar).
export function aksiyonSurumArtir(db: Db, aksiyonId: number, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    'UPDATE toplantilar_aksiyon SET guncelleme = now(), surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id',
    [aksiyonId, surum],
  );
}

// 4129-2: toplantıya bağlı çizimler (bağlandığı andaki revizyon; ad ve tür o anki hal).
export interface CizimSatiri {
  id: number; gundemSira: number | null; belgeId: number; revizyonId: number; ad: string; revKodu: string | null; dosyaTuru: string;
  ekleyenKisiId: number; eklendi: string;
}
export function cizimler(db: Db, toplantiId: number): Promise<CizimSatiri[]> {
  return db.sorgu<CizimSatiri>(
    `SELECT id, gundem_sira AS "gundemSira", belge_id AS "belgeId", revizyon_id AS "revizyonId", ad, rev_kodu AS "revKodu", dosya_turu AS "dosyaTuru",
            ekleyen_kisi_id AS "ekleyenKisiId", ${zamanMetni('eklendi')} AS eklendi
       FROM toplantilar_cizim WHERE toplanti_id = $1 ORDER BY gundem_sira NULLS FIRST, id`,
    [toplantiId],
  );
}
// Aynı madde ve revizyon ikinci kez bağlanmaz (tekil kısıt); eklenmezse null döner.
export async function cizimEkle(
  db: Db, toplantiId: number, c: { gundemSira: number | null; belgeId: number; revizyonId: number; ad: string; revKodu: string | null; dosyaTuru: string }, kisiId: number,
): Promise<number | null> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO toplantilar_cizim (toplanti_id, gundem_sira, belge_id, revizyon_id, ad, rev_kodu, dosya_turu, ekleyen_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT ON CONSTRAINT toplantilar_cizim_tekil DO NOTHING RETURNING id`,
    [toplantiId, c.gundemSira, c.belgeId, c.revizyonId, c.ad.slice(0, 300), c.revKodu === null ? null : c.revKodu.slice(0, 40), c.dosyaTuru, kisiId],
  );
  return r?.id ?? null;
}
export async function cizimSil(db: Db, toplantiId: number, cizimId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>('DELETE FROM toplantilar_cizim WHERE toplanti_id = $1 AND id = $2 RETURNING id', [toplantiId, cizimId]);
  return r !== null;
}

// 4129-5: çizimin Ortak Dosyalar'a yazılan işaretli kopyası; her çizimin yalnız son yazımı okunur.
export interface KopyaSatiri { cizimId: number; klasorId: number; dosyaId: number; surumSirasi: number; dosyaAdi: string; yazildi: string }
export function cizimKopyalari(db: Db, toplantiId: number): Promise<KopyaSatiri[]> {
  return db.sorgu<KopyaSatiri>(
    `SELECT DISTINCT ON (cizim_id) cizim_id AS "cizimId", klasor_id AS "klasorId", dosya_id AS "dosyaId", surum_sirasi AS "surumSirasi",
            dosya_adi AS "dosyaAdi", ${zamanMetni('yazildi')} AS yazildi
       FROM toplantilar_cizim_kopya WHERE toplanti_id = $1 ORDER BY cizim_id, id DESC`,
    [toplantiId],
  );
}
export async function cizimKopyasiEkle(
  db: Db, toplantiId: number, cizimId: number, k: { klasorId: number; dosyaId: number; surumSirasi: number; dosyaAdi: string }, kisiId: number,
): Promise<void> {
  await db.sorgu(
    `INSERT INTO toplantilar_cizim_kopya (toplanti_id, cizim_id, klasor_id, dosya_id, surum_sirasi, dosya_adi, yazan_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [toplantiId, cizimId, k.klasorId, k.dosyaId, k.surumSirasi, k.dosyaAdi, kisiId],
  );
}

// 4129-3: çizim üzerindeki işaretler. PDF işaretinde sayfa ve isaret, 3B raptiyede (4129-4) uc_boyut doludur.
export interface IsaretSatiri {
  id: number; cizimId: number; sayfa: number | null; isaret: unknown; ucBoyut: unknown; notMetni: string | null; yazanKisiId: number; yazildi: string; surum: number;
}
const ISARET_SUTUNLARI = `id, cizim_id AS "cizimId", sayfa, isaret, uc_boyut AS "ucBoyut", not_metni AS "notMetni", yazan_kisi_id AS "yazanKisiId",
  ${zamanMetni('yazildi')} AS yazildi, surum`;
export function isaretler(db: Db, toplantiId: number, cizimId: number): Promise<IsaretSatiri[]> {
  return db.sorgu<IsaretSatiri>(
    `SELECT ${ISARET_SUTUNLARI} FROM toplantilar_isaret WHERE toplanti_id = $1 AND cizim_id = $2 AND sayfa IS NOT NULL ORDER BY id`,
    [toplantiId, cizimId],
  );
}
export function raptiyeler3B(db: Db, toplantiId: number, cizimId: number): Promise<IsaretSatiri[]> {
  return db.sorgu<IsaretSatiri>(
    `SELECT ${ISARET_SUTUNLARI} FROM toplantilar_isaret WHERE toplanti_id = $1 AND cizim_id = $2 AND uc_boyut IS NOT NULL ORDER BY id`,
    [toplantiId, cizimId],
  );
}
export function isaret(db: Db, toplantiId: number, cizimId: number, isaretId: number): Promise<IsaretSatiri | null> {
  return db.tek<IsaretSatiri>(
    `SELECT ${ISARET_SUTUNLARI} FROM toplantilar_isaret WHERE toplanti_id = $1 AND cizim_id = $2 AND id = $3`, [toplantiId, cizimId, isaretId],
  );
}
export async function isaretEkle(
  db: Db, toplantiId: number, cizimId: number, g: { sayfa: number; tur: string; isaret: object; not: string | null }, kisiId: number,
): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO toplantilar_isaret (toplanti_id, cizim_id, tur, sayfa, isaret, not_metni, yazan_kisi_id)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7) RETURNING id`,
    [toplantiId, cizimId, g.tur, g.sayfa, JSON.stringify(g.isaret), g.not, kisiId],
  );
  return r!.id;
}
export async function raptiye3BEkle(
  db: Db, toplantiId: number, cizimId: number, g: { ucBoyut: object; not: string | null }, kisiId: number,
): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO toplantilar_isaret (toplanti_id, cizim_id, tur, uc_boyut, not_metni, yazan_kisi_id)
     VALUES ($1, $2, 'raptiye', $3::jsonb, $4, $5) RETURNING id`,
    [toplantiId, cizimId, JSON.stringify(g.ucBoyut), g.not, kisiId],
  );
  return r!.id;
}
export function raptiye3BDegistir(db: Db, isaretId: number, g: { ucBoyut: object; not: string | null }, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE toplantilar_isaret SET uc_boyut = $2::jsonb, not_metni = $3, surum = surum + 1 WHERE id = $1 AND surum = $4 AND uc_boyut IS NOT NULL RETURNING id`,
    [isaretId, JSON.stringify(g.ucBoyut), g.not, surum],
  );
}
export function isaretDegistir(
  db: Db, isaretId: number, g: { tur: string; isaret: object; not: string | null }, surum: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE toplantilar_isaret SET tur = $2, isaret = $3::jsonb, not_metni = $4, surum = surum + 1 WHERE id = $1 AND surum = $5 RETURNING id`,
    [isaretId, g.tur, JSON.stringify(g.isaret), g.not, surum],
  );
}
export function isaretSil(db: Db, isaretId: number, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>('DELETE FROM toplantilar_isaret WHERE id = $1 AND surum = $2 RETURNING id', [isaretId, surum]);
}
export async function cizimIsaretliMi(db: Db, toplantiId: number, cizimId: number): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM toplantilar_isaret WHERE toplanti_id = $1 AND cizim_id = $2) AS var', [toplantiId, cizimId],
  ))?.var === true;
}

// 4142: toplantının ilgili kayıtları sırasıyla (ana kayıt sıra 1).
export interface IlgiliSatiri { sira: number; ana: boolean; tur: IlgiliKayitTuru; kayitId: number }
export function ilgililer(db: Db, toplantiId: number): Promise<IlgiliSatiri[]> {
  return db.sorgu<IlgiliSatiri>(
    `SELECT i.sira, i.ana, ${ILGILI_TURU} AS tur, COALESCE(i.rfq_id, i.siparis_id, i.uretim_emri_id, i.proje_id, i.malzeme_no, i.firma_id) AS "kayitId"
       FROM toplantilar_ilgili i WHERE i.toplanti_id = $1 ORDER BY i.sira`,
    [toplantiId],
  );
}

// 4142-3: liste için bütün toplantıların ilgili kayıtları tek sorguda.
export interface ListeIlgiliSatiri extends IlgiliSatiri { toplantiId: number }
export function listeIlgilileri(db: Db, toplantiIdleri: readonly number[]): Promise<ListeIlgiliSatiri[]> {
  if (toplantiIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<ListeIlgiliSatiri>(
    `SELECT i.toplanti_id AS "toplantiId", i.sira, i.ana, ${ILGILI_TURU} AS tur,
            COALESCE(i.rfq_id, i.siparis_id, i.uretim_emri_id, i.proje_id, i.malzeme_no, i.firma_id) AS "kayitId"
       FROM toplantilar_ilgili i WHERE i.toplanti_id = ANY($1::int[]) ORDER BY i.toplanti_id, i.sira`,
    [toplantiIdleri],
  );
}

// İlgili kayıtlar bütünüyle yeniden yazılır (gündem gibi); sıra listedeki sıradır, ana kayıt varsa ilk sıradadır.
export async function ilgilileriYaz(db: Db, toplantiId: number, liste: readonly { tur: IlgiliKayitTuru; kayitId: number; ana: boolean }[]): Promise<void> {
  await db.sorgu('DELETE FROM toplantilar_ilgili WHERE toplanti_id = $1', [toplantiId]);
  if (liste.length === 0) return;
  await db.sorgu(
    `INSERT INTO toplantilar_ilgili (toplanti_id, sira, ana, rfq_id, siparis_id, uretim_emri_id, proje_id, malzeme_no, firma_id)
     SELECT $1, l.sira::int, l.ana,
            CASE WHEN l.tur = 'rfq' THEN l.kayit END, CASE WHEN l.tur = 'siparis' THEN l.kayit END, CASE WHEN l.tur = 'uretim-emri' THEN l.kayit END,
            CASE WHEN l.tur = 'proje' THEN l.kayit END, CASE WHEN l.tur = 'malzeme' THEN l.kayit END, CASE WHEN l.tur = 'firma' THEN l.kayit END
       FROM unnest($2::text[], $3::int[], $4::boolean[]) WITH ORDINALITY AS l(tur, kayit, ana, sira)`,
    [toplantiId, liste.map((l) => l.tur), liste.map((l) => l.kayitId), liste.map((l) => l.ana)],
  );
}

// Çizim Merkezi revizyonuna konmuş PDF işaretleri, bütün toplantılardan; kişiye göre süzülmez, çizimi gören hepsini görür
// (4184-3 karar b). 3B raptiye (sayfasız) gelmez.
export interface CizimIsaretiSatiri { toplantiId: number; baslik: string; sayfa: number; isaret: unknown }
export function cizimdekiToplantiIsaretleri(db: Db, revizyonId: number): Promise<CizimIsaretiSatiri[]> {
  return db.sorgu<CizimIsaretiSatiri>(
    `SELECT t.id AS "toplantiId", t.baslik, i.sayfa, i.isaret
       FROM toplantilar_isaret i
       JOIN toplantilar_cizim c ON c.id = i.cizim_id
       JOIN toplantilar_toplanti t ON t.id = i.toplanti_id
      WHERE c.revizyon_id = $1 AND i.sayfa IS NOT NULL AND i.isaret IS NOT NULL
      ORDER BY t.baslangic, t.id, i.id`,
    [revizyonId],
  );
}

// 4612 a (Risk D2 not 1): projeyle ilgili toplantı varsa silinen teklifin projesi arşive gitmez.
export async function projeyeBagliToplantiVarMi(db: Db, projeId: number): Promise<boolean> {
  const r = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM toplantilar_ilgili WHERE proje_id = $1) OR EXISTS (SELECT 1 FROM toplantilar_toplanti WHERE proje_id = $1) AS "var"`, [projeId],
  );
  return r?.var ?? false;
}
