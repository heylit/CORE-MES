import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { SAYILAN } from '../olcum-cevabi/sorgular.ts';
import type { PpapElleDurumu, PpapMusteriGeregi, PpapMusteriKarari, PpapNedeni, PpapPswDurumu } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import type { KayitIziHam } from '../../kisiler/disari.ts';

export interface DosyaSatiri {
  id: number; resimId: number; malzemeNo: number; merkezBelgeId: number; ozet: string; seviye: number; neden: PpapNedeni; aciklama: string | null;
  pswDurumu: PpapPswDurumu; acanId: number; acilis: string; surum: number;
  musteriFirmaId: number | null; siparisNo: string | null; parcaAgirligiKg: string | null;
}
const DOSYA = `d.id, d.resim_id AS "resimId", r.malzeme_no AS "malzemeNo", r.merkez_belge_id AS "merkezBelgeId", r.ozet, d.seviye, d.neden, d.aciklama, d.psw_durumu AS "pswDurumu",
  d.acan_id AS "acanId", ${zamanMetni('d.acilis')} AS acilis, d.surum,
  d.musteri_firma_id AS "musteriFirmaId", d.siparis_no AS "siparisNo", d.parca_agirligi_kg::text AS "parcaAgirligiKg"`;

export function dosyalar(db: Db, malzemeNo: number | null): Promise<DosyaSatiri[]> {
  return db.sorgu(
    `SELECT ${DOSYA} FROM kalite_merkezi_ppap_dosyasi d JOIN kalite_merkezi_resim r ON r.id = d.resim_id
      WHERE $1::int IS NULL OR r.malzeme_no = $1 ORDER BY d.id DESC LIMIT 500`,
    [malzemeNo],
  );
}

// Listenin "Açan / düzenleyen" sütunu (5047).
export function dosyaIzleri(db: Db, idler: readonly number[]): Promise<(KayitIziHam & { id: number })[]> {
  return db.sorgu(
    `SELECT id, acan_id AS "acanId", ${zamanMetni('acilis')} AS acilis, guncelleyen_id AS "duzenleyenId", ${zamanMetni('guncelleme')} AS duzenleme
       FROM kalite_merkezi_ppap_dosyasi WHERE id = ANY($1::int[])`, [idler]);
}
// Listenin "Onaylayan" sütunu: dosyanın son paketi; onaysızsa önceki paketin onayı sayılmaz.
export function sonPaketOnaylari(db: Db, idler: readonly number[]): Promise<{ dosyaId: number; kisiId: number | null; zaman: string | null }[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (dosya_id) dosya_id AS "dosyaId", onaylayan_id AS "kisiId", ${zamanMetni('onaylandi')} AS zaman
       FROM kalite_merkezi_ppap_paketi WHERE dosya_id = ANY($1::int[]) ORDER BY dosya_id, paket_no DESC`, [idler]);
}

export function dosya(db: Db, id: number): Promise<DosyaSatiri | null> {
  return db.tek(`SELECT ${DOSYA} FROM kalite_merkezi_ppap_dosyasi d JOIN kalite_merkezi_resim r ON r.id = d.resim_id WHERE d.id = $1`, [id]);
}

// Yazmadan önce satır kilitlenir: aynı dosyaya eşzamanlı yazma sırayla işlenir, sürüm denetimi tutarlı kalır.
export function dosyaKilitle(db: Db, id: number): Promise<DosyaSatiri | null> {
  return db.tek(
    `SELECT ${DOSYA} FROM kalite_merkezi_ppap_dosyasi d JOIN kalite_merkezi_resim r ON r.id = d.resim_id WHERE d.id = $1 FOR UPDATE OF d`,
    [id],
  );
}

export function acikDosyalar(db: Db, resimIdler: readonly number[]): Promise<{ resimId: number; id: number }[]> {
  if (resimIdler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT resim_id AS "resimId", id FROM kalite_merkezi_ppap_dosyasi WHERE resim_id = ANY($1::int[]) AND psw_durumu NOT IN ('onaylandi', 'ret')`,
    [resimIdler],
  );
}

export async function dosyaEkle(db: Db, g: { resimId: number; seviye: number; neden: PpapNedeni; aciklama: string | null; kisiId: number }): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO kalite_merkezi_ppap_dosyasi (resim_id, seviye, neden, aciklama, acan_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [g.resimId, g.seviye, g.neden, g.aciklama, g.kisiId],
  );
  return r!.id;
}

// 4206 D4: PSW alanları sürümle yazılır; üçü birlikte (boş değer alanı temizler).
export async function pswAlanlariYaz(
  db: Db, id: number, surum: number, g: { musteriFirmaId: number | null; siparisNo: string | null; parcaAgirligiKg: string | null }, kisiId: number,
): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE kalite_merkezi_ppap_dosyasi SET musteri_firma_id = $3, siparis_no = $4, parca_agirligi_kg = $5::numeric,
       surum = surum + 1, guncelleyen_id = $6, guncelleme = now()
     WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, surum, g.musteriFirmaId, g.siparisNo, g.parcaAgirligiKg, kisiId],
  );
  return r !== null;
}

// Sürüm eşleşirse yazar; arada değişmişse satır dönmez (409).
export async function dosyaGuncelle(db: Db, id: number, surum: number, g: { seviye?: number; pswDurumu?: PpapPswDurumu }, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE kalite_merkezi_ppap_dosyasi SET seviye = COALESCE($3, seviye), psw_durumu = COALESCE($4, psw_durumu),
       surum = surum + 1, guncelleyen_id = $5, guncelleme = now()
     WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, surum, g.seviye ?? null, g.pswDurumu ?? null, kisiId],
  );
  return r !== null;
}

export interface OgeSatiri {
  oge: number; durum: PpapElleDurumu | null; musteriGeregi: PpapMusteriGeregi | null; aciklama: string | null; guncelleyenId: number; guncelleme: string;
}
export function ogeler(db: Db, dosyaId: number): Promise<OgeSatiri[]> {
  return db.sorgu(
    `SELECT oge, durum, musteri_geregi AS "musteriGeregi", aciklama, guncelleyen_id AS "guncelleyenId", ${zamanMetni('guncelleme')} AS guncelleme
       FROM kalite_merkezi_ppap_ogesi WHERE dosya_id = $1 ORDER BY oge`,
    [dosyaId],
  );
}

// İşaretin üçü de boşsa satır kalkar (işaretsiz öğe satırsızdır).
export async function ogeYaz(
  db: Db, dosyaId: number, oge: number, g: { durum: PpapElleDurumu | null; musteriGeregi: PpapMusteriGeregi | null; aciklama: string | null }, kisiId: number,
): Promise<void> {
  if (g.durum === null && g.musteriGeregi === null && g.aciklama === null) {
    await db.sorgu('DELETE FROM kalite_merkezi_ppap_ogesi WHERE dosya_id = $1 AND oge = $2', [dosyaId, oge]);
    return;
  }
  await db.sorgu(
    `INSERT INTO kalite_merkezi_ppap_ogesi (dosya_id, oge, durum, musteri_geregi, aciklama, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (dosya_id, oge) DO UPDATE SET durum = EXCLUDED.durum, musteri_geregi = EXCLUDED.musteri_geregi, aciklama = EXCLUDED.aciklama,
       guncelleyen_id = EXCLUDED.guncelleyen_id, guncelleme = now()`,
    [dosyaId, oge, g.durum, g.musteriGeregi, g.aciklama, kisiId],
  );
}

// Dosya açılabilecek resimler: etkin teknik resimler (model değil). Eski revizyon ayrımı serviste yapılır.
export function adayResimler(db: Db): Promise<{ resimId: number; malzemeNo: number; merkezBelgeId: number; ozet: string }[]> {
  return db.sorgu(
    `SELECT id AS "resimId", malzeme_no AS "malzemeNo", merkez_belge_id AS "merkezBelgeId", ozet FROM kalite_merkezi_resim WHERE aktif AND tur = 'resim' ORDER BY malzeme_no, id DESC LIMIT 2000`,
  );
}

// 4206 D1a: resmin balonlarından en az birini isteyen numuneler, yeniden eskiye (örnek parçalar öğesi). Balon sayısı numunenin istediği
// balonlardan bu resimde olanlardır.
export interface ResimNumunesi {
  id: number; uretimEmriId: number; opNo: number; neden: string; balonSayisi: number; parcaSayisi: number | null; karar: 'onay' | 'ret' | 'sapma' | null; istendi: string;
}
export function resimNumuneleri(db: Db, resimId: number, sinir: number): Promise<ResimNumunesi[]> {
  return db.sorgu(
    `SELECT n.id::int AS id, n.uretim_emri_id AS "uretimEmriId", n.op_no AS "opNo", n.neden,
        (SELECT count(*)::int FROM kalite_merkezi_balon b WHERE b.resim_id = $1 AND b.id = ANY(n.balonlar)) AS "balonSayisi",
        n.parca_sayisi AS "parcaSayisi", k.karar, ${zamanMetni('n.istendi')} AS istendi
       FROM kalite_merkezi_numune n LEFT JOIN kalite_merkezi_numune_karari k ON k.numune_id = n.id
      WHERE EXISTS (SELECT 1 FROM kalite_merkezi_balon b WHERE b.resim_id = $1 AND b.id = ANY(n.balonlar))
      ORDER BY n.istendi DESC, n.id DESC LIMIT $2`,
    [resimId, sinir],
  );
}

/* ---------------- 4206 D1b: 7 kontrol planı yayını, 9 boyutsal sonuçlar, seçim ---------------- */

export interface YayinSatiri { revizyon: number; resimId: number; asama: string | null; yayin: string }
// Parçanın kontrol planı yayınları, yeniden eskiye (aşama yayının donmuş içeriğindendir).
export function parcaYayinlari(db: Db, malzemeNo: number): Promise<YayinSatiri[]> {
  return db.sorgu(
    `SELECT revizyon, resim_id AS "resimId", icerik->>'asama' AS asama, ${zamanMetni('yayin')} AS yayin
       FROM kalite_merkezi_kontrol_plani_yayin WHERE malzeme_no = $1 ORDER BY revizyon DESC LIMIT 500`,
    [malzemeNo],
  );
}

export interface SecimSatiri { yayinRevizyon: number | null; numuneId: number | null; secenId: number; secildi: string }
export function secimler(db: Db, dosyaId: number, oge: number): Promise<SecimSatiri[]> {
  return db.sorgu(
    `SELECT yayin_revizyon AS "yayinRevizyon", numune_id::int AS "numuneId", secen_id AS "secenId", ${zamanMetni('secildi')} AS secildi
       FROM kalite_merkezi_ppap_secimi WHERE dosya_id = $1 AND oge = $2 ORDER BY id`,
    [dosyaId, oge],
  );
}

// Seçilen yayın revizyonlarından parçaya ait olanlar.
export async function parcaninYayinlari(db: Db, malzemeNo: number, revizyonlar: readonly number[]): Promise<number[]> {
  const r = await db.sorgu<{ revizyon: number }>(
    'SELECT revizyon FROM kalite_merkezi_kontrol_plani_yayin WHERE malzeme_no = $1 AND revizyon = ANY($2::int[])',
    [malzemeNo, revizyonlar],
  );
  return r.map((x) => x.revizyon);
}

// Seçilen numunelerden resme ait olanlar: resimNumuneleri ile aynı zincir (numunenin balonlarından en az biri resmin balonu).
export async function resmeAitNumuneler(db: Db, resimId: number, numuneIdler: readonly number[]): Promise<number[]> {
  const r = await db.sorgu<{ id: number }>(
    `SELECT n.id::int AS id FROM kalite_merkezi_numune n
      WHERE n.id = ANY($2::bigint[]) AND EXISTS (SELECT 1 FROM kalite_merkezi_balon b WHERE b.resim_id = $1 AND b.id = ANY(n.balonlar))`,
    [resimId, numuneIdler],
  );
  return r.map((x) => x.id);
}

// 4206 D2b-2a: seçilen numunelerden resme ait olanların emirleri (tekil, sıralı).
export async function numuneEmirleri(db: Db, resimId: number, numuneIdler: readonly number[]): Promise<number[]> {
  if (numuneIdler.length === 0) return [];
  const r = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT n.uretim_emri_id AS id FROM kalite_merkezi_numune n
      WHERE n.id = ANY($2::bigint[]) AND EXISTS (SELECT 1 FROM kalite_merkezi_balon b WHERE b.resim_id = $1 AND b.id = ANY(n.balonlar))
      ORDER BY 1`,
    [resimId, numuneIdler],
  );
  return r.map((x) => x.id);
}

// Öğenin seçimi bütün yazılır: eski satırlar silinir, yenileri eklenir (dosya sürümü önce artırılmış ve satır kilitlidir).
export async function secimYaz(db: Db, dosyaId: number, oge: 7 | 9, malzemeNo: number, kayitlar: readonly number[], kisiId: number): Promise<void> {
  await db.sorgu('DELETE FROM kalite_merkezi_ppap_secimi WHERE dosya_id = $1 AND oge = $2', [dosyaId, oge]);
  if (oge === 7) {
    await db.sorgu(
      `INSERT INTO kalite_merkezi_ppap_secimi (dosya_id, oge, yayin_malzeme_no, yayin_revizyon, secen_id)
       SELECT $1, 7, $2, r, $4 FROM unnest($3::int[]) AS r`,
      [dosyaId, malzemeNo, kayitlar, kisiId],
    );
    return;
  }
  await db.sorgu(
    `INSERT INTO kalite_merkezi_ppap_secimi (dosya_id, oge, numune_id, secen_id) SELECT $1, 9, n, $3 FROM unnest($2::bigint[]) AS n`,
    [dosyaId, kayitlar, kisiId],
  );
}

// Seçili numunelerin bu resimdeki balonlarına son ölçümü (düzeltme yeni ölçümdür; balon başına en yenisi).
export interface NumuneOlcumu {
  numuneId: number; balonNo: number | null; nominal: string | null; tolerans: string | null; alt: string | null; ust: string | null;
  deger: string | null; nitel: 'gecer' | 'gecmez' | null; uygun: boolean; zaman: string;
}
export function numuneOlcumleri(db: Db, resimId: number, numuneIdler: readonly number[]): Promise<NumuneOlcumu[]> {
  if (numuneIdler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT * FROM (
       SELECT DISTINCT ON (o.numune_id, o.balon_id) o.numune_id::int AS "numuneId", b.no AS "balonNo", b.nominal, b.tolerans, b.alt::text AS alt,
              b.ust::text AS ust, o.deger::text AS deger, o.nitel, o.uygun, ${zamanMetni('o.zaman')} AS zaman
         FROM kalite_merkezi_olcum o JOIN kalite_merkezi_balon b ON b.id = o.balon_id AND b.resim_id = $1
        WHERE o.numune_id = ANY($2::bigint[]) AND ${SAYILAN('o')}
        ORDER BY o.numune_id, o.balon_id, o.zaman DESC, o.id DESC
     ) s ORDER BY "numuneId", "balonNo"`,
    [resimId, numuneIdler],
  );
}

// 4206 D3a: paket defteri. Numara dosya başına artar; çağıran dosya satırını kilitlemiştir (FOR UPDATE), aynı numara iki kez alınmaz.
export interface PaketSatiri {
  no: number; hazirlayanId: number; hazirlama: string; pdfOzeti: string | null;
  hazirlayanUnvan: string | null; onaylayanId: number | null; onaylayanUnvan: string | null; onaylandi: string | null;
  hazirlananSurum: number | null; gonderenId: number | null; gonderme: string | null;
  musteriKarari: PpapMusteriKarari | null; musteriKararNotu: string | null; kararVerenId: number | null; kararZamani: string | null; musteriPswOzeti: string | null;
}
const PAKET = `paket_no AS no, hazirlayan_id AS "hazirlayanId", ${zamanMetni('hazirlama')} AS hazirlama, pdf_ozeti AS "pdfOzeti",
  hazirlayan_unvan AS "hazirlayanUnvan", onaylayan_id AS "onaylayanId", onaylayan_unvan AS "onaylayanUnvan", ${zamanMetni('onaylandi')} AS onaylandi,
  hazirlanan_surum AS "hazirlananSurum", gonderen_id AS "gonderenId", ${zamanMetni('gonderme')} AS gonderme, musteri_karari AS "musteriKarari",
  musteri_karar_notu AS "musteriKararNotu", karar_veren_id AS "kararVerenId", ${zamanMetni('karar_zamani')} AS "kararZamani", musteri_psw_ozeti AS "musteriPswOzeti"`;
// 4206 D5: paket hazırlandığı andaki dosya sürümünü taşır (Risk 23.1 b); gönderim kapısı paketten sonra değişen dosyayı ayırır.
export async function paketEkle(db: Db, dosyaId: number, icerik: unknown, kisiId: number, unvan: string | null, surum: number): Promise<number> {
  const r = await db.tek<{ no: number }>(
    `INSERT INTO kalite_merkezi_ppap_paketi (dosya_id, paket_no, icerik, hazirlayan_id, hazirlayan_unvan, hazirlanan_surum)
     SELECT $1, COALESCE(max(paket_no), 0) + 1, $2::jsonb, $3, $4, $5 FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1
     RETURNING paket_no AS no`,
    [dosyaId, JSON.stringify(icerik), kisiId, unvan, surum],
  );
  if (r === null) throw new Error(`PPAP paketi yazılamadı: ${String(dosyaId)}`);
  return r.no;
}
export function paketler(db: Db, dosyaId: number): Promise<PaketSatiri[]> {
  return db.sorgu(`SELECT ${PAKET} FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1 ORDER BY paket_no DESC`, [dosyaId]);
}
export function paket(db: Db, dosyaId: number, no: number): Promise<(PaketSatiri & { icerik: Record<string, unknown> }) | null> {
  return db.tek(`SELECT ${PAKET}, icerik FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1 AND paket_no = $2`, [dosyaId, no]);
}

// 4206 D3c: PDF özeti bir kez yazılır (tetikleyici de yalnız boşken izin verir); dolu ise satır dönmez, çağıran 409 verir.
export async function paketPdfYaz(db: Db, dosyaId: number, no: number, ozet: string, kisiId: number): Promise<boolean> {
  const r = await db.tek(
    `UPDATE kalite_merkezi_ppap_paketi SET pdf_ozeti = $3, pdf_ureten_id = $4, pdf_uretildi = now()
      WHERE dosya_id = $1 AND paket_no = $2 AND pdf_ozeti IS NULL RETURNING paket_no`, [dosyaId, no, ozet, kisiId]);
  return r !== null;
}
// 4206 D4: onay bir kez ve yalnız PDF'siz pakete (tetikleyici de aynısını ister); olmazsa satır dönmez, çağıran 409 verir.
export async function paketOnayla(db: Db, dosyaId: number, no: number, kisiId: number, unvan: string | null): Promise<boolean> {
  const r = await db.tek(
    `UPDATE kalite_merkezi_ppap_paketi SET onaylayan_id = $3, onaylayan_unvan = $4, onaylandi = now()
      WHERE dosya_id = $1 AND paket_no = $2 AND onaylayan_id IS NULL AND pdf_ozeti IS NULL RETURNING paket_no`, [dosyaId, no, kisiId, unvan]);
  return r !== null;
}
export async function sonPaketNo(db: Db, dosyaId: number): Promise<number | null> {
  const r = await db.tek<{ no: number | null }>('SELECT max(paket_no) AS no FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1', [dosyaId]);
  return r?.no ?? null;
}

// 4206 D5: gönderim ve müşteri kararı bir kez (tetikleyici de aynısını ister); olmazsa satır dönmez, çağıran 409 verir.
export async function paketGonder(db: Db, dosyaId: number, no: number, kisiId: number): Promise<boolean> {
  const r = await db.tek(
    `UPDATE kalite_merkezi_ppap_paketi SET gonderen_id = $3, gonderme = now()
      WHERE dosya_id = $1 AND paket_no = $2 AND gonderen_id IS NULL AND onaylayan_id IS NOT NULL AND pdf_ozeti IS NOT NULL RETURNING paket_no`,
    [dosyaId, no, kisiId]);
  return r !== null;
}
export async function paketKarari(
  db: Db, dosyaId: number, no: number, g: { karar: PpapMusteriKarari; not: string | null; pswOzeti: string | null }, kisiId: number,
): Promise<boolean> {
  const r = await db.tek(
    `UPDATE kalite_merkezi_ppap_paketi SET musteri_karari = $3, musteri_karar_notu = $4, musteri_psw_ozeti = $5, karar_veren_id = $6, karar_zamani = now()
      WHERE dosya_id = $1 AND paket_no = $2 AND gonderen_id IS NOT NULL AND musteri_karari IS NULL RETURNING paket_no`,
    [dosyaId, no, g.karar, g.not, g.pswOzeti, kisiId]);
  return r !== null;
}
// Son gönderilen paket (karar ona yazılır); D5 öncesi gönderilmiş dosyada yoktur.
export function sonGonderilenPaket(db: Db, dosyaId: number): Promise<PaketSatiri | null> {
  return db.tek(
    `SELECT ${PAKET} FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1 AND gonderen_id IS NOT NULL ORDER BY paket_no DESC LIMIT 1`, [dosyaId]);
}
