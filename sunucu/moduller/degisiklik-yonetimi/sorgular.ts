import type { Db } from '#cekirdek/db.ts';
import { siralamaSql } from '#cekirdek/liste.ts';
import type { Dilim, SiralamaIstegi, SiralamaTanimi } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type {
  Aciliyet, EcnBolumu, EmirDurumu, EtkiAnalizi, FaiDurumu, FaiTuru, GecerlilikTuru, GecmisOlayi, KararHedefi, KararKodu, KararModu, ListeKapsami,
  KilitKaynagi, OgeTuru, OlayIlgilisi, OlayTuru, Sinif, TalepDurumu,
} from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { Cevaplar, KurulImzasi, KurulKonuTuru } from './kurallar.ts';
import type { KayitIziHam } from '../kisiler/disari.ts';
import { MALZEME_KARTI_IZ_YOLU, malzemeKartiIzParametreleri, type MalzemeKartiAnahtari, type MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';

// Değişiklik yönetiminin SQL'i. Her durum değiştiren yazma sürüm koşulludur ve ana satırın sürümünü artırır.

/* ---------------- Talep ---------------- */

export interface TalepSatiri {
  id: number; no: string; baslik: string; aciklama: string | null; onSinif: Sinif | null; sinif: Sinif | null; aciliyet: Aciliyet;
  durum: TalepDurumu; cevaplar: Cevaplar | null; etki: EtkiAnalizi | null; musteriReferansi: string | null;
  acanKisiId: number; acilis: string; surum: number;
}

const TALEP_SECIMI = `t.id, t.no, t.baslik, t.aciklama, t.on_sinif AS "onSinif", t.sinif, t.aciliyet, t.durum, t.cevaplar, t.etki,
  t.musteri_referansi AS "musteriReferansi", t.acan_kisi_id AS "acanKisiId", ${zamanMetni('t.acilis')} AS acilis, t.surum`;

export async function talepEkle(
  db: Db, g: { baslik: string; aciklama: string | null; onSinif: Sinif | null; aciliyet: Aciliyet; acanKisiId: number; malzemeIdleri: readonly number[] },
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO degisiklik_yonetimi_talep (baslik, aciklama, on_sinif, aciliyet, acan_kisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [g.baslik, g.aciklama, g.onSinif, g.aciliyet, g.acanKisiId],
  );
  if (satir === null) throw new Error('Talep yazılamadı.');
  await db.sorgu(
    `INSERT INTO degisiklik_yonetimi_talep_kalemi (talep_id, malzeme_id, sira)
     SELECT $1, m.id, m.sira FROM unnest($2::int[]) WITH ORDINALITY AS m(id, sira)`,
    [satir.id, g.malzemeIdleri],
  );
  return satir.id;
}

export function talepGetir(db: Db, id: number): Promise<TalepSatiri | null> {
  return db.tek<TalepSatiri>(`SELECT ${TALEP_SECIMI} FROM degisiklik_yonetimi_talep t WHERE t.id = $1`, [id]);
}

// Komut önce satırı kilitler: durum kuralı ve sürüm denetimi eşzamanlı komutla sırayla koşar.
export function talepKilitle(db: Db, id: number): Promise<TalepSatiri | null> {
  return db.tek<TalepSatiri>(`SELECT ${TALEP_SECIMI} FROM degisiklik_yonetimi_talep t WHERE t.id = $1 FOR UPDATE`, [id]);
}

// İmza talebin sürümünü artırır: açık ekranlar yenisini okur, geri çekme eskimiş ekrandan geçmez.
export async function talepSurumArtir(db: Db, id: number): Promise<void> {
  await db.sorgu('UPDATE degisiklik_yonetimi_talep SET surum = surum + 1 WHERE id = $1', [id]);
}

export interface KurulImzaSatiri extends KurulImzasi { konuId: number }
const IMZA_KONUSU: Readonly<Record<KurulKonuTuru, string>> = { talep: 'talep_id', yururluk: 'yururluk_kaydi_id' };

export function kurulImzalari(db: Db, konu: KurulKonuTuru, idler: readonly number[]): Promise<KurulImzaSatiri[]> {
  return db.sorgu<KurulImzaSatiri>(
    `SELECT i.${IMZA_KONUSU[konu]} AS "konuId", i.birim, i.karar, i.kisi_id AS "kisiId", ${zamanMetni('i.zaman')} AS zaman, i.aciklama, i.yerine
       FROM degisiklik_yonetimi_kurul_imzasi i WHERE i.${IMZA_KONUSU[konu]} = ANY($1::int[]) ORDER BY i.id`,
    [idler],
  );
}

export async function kurulImzasiEkle(db: Db, konu: KurulKonuTuru, id: number, i: Omit<KurulImzasi, 'zaman'>): Promise<void> {
  await db.sorgu(
    `INSERT INTO degisiklik_yonetimi_kurul_imzasi (${IMZA_KONUSU[konu]}, birim, karar, kisi_id, aciklama, yerine) VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, i.birim, i.karar, i.kisiId, i.aciklama, i.yerine],
  );
}

export async function talepVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM degisiklik_yonetimi_talep WHERE id = $1', [id])) !== null;
}

export interface TalepYazimi {
  durum: TalepDurumu;
  sinif?: Sinif;
  aciliyet?: Aciliyet;
  cevaplar?: Cevaplar;
  etki?: EtkiAnalizi;
  musteriReferansi?: string;
}

// Verilmeyen alan değişmez.
export function talepGuncelle(db: Db, id: number, surum: number, y: TalepYazimi): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE degisiklik_yonetimi_talep
        SET durum = $3, sinif = COALESCE($4, sinif), aciliyet = COALESCE($5, aciliyet), cevaplar = COALESCE($6::jsonb, cevaplar),
            etki = COALESCE($7::jsonb, etki), musteri_referansi = COALESCE($8, musteri_referansi), surum = surum + 1
      WHERE id = $1 AND surum = $2
      RETURNING id`,
    [id, surum, y.durum, y.sinif ?? null, y.aciliyet ?? null, y.cevaplar === undefined ? null : JSON.stringify(y.cevaplar),
      y.etki === undefined ? null : JSON.stringify(y.etki), y.musteriReferansi ?? null],
  );
}

export async function talebinEmri(db: Db, talepId: number): Promise<number | null> {
  return (await db.tek<{ id: number }>('SELECT id FROM degisiklik_yonetimi_emir WHERE talep_id = $1', [talepId]))?.id ?? null;
}

export async function talepMalzemeleri(db: Db, talepIdleri: readonly number[]): Promise<{ talepId: number; malzemeId: number }[]> {
  if (talepIdleri.length === 0) return [];
  return db.sorgu(
    `SELECT talep_id AS "talepId", malzeme_id AS "malzemeId" FROM degisiklik_yonetimi_talep_kalemi
      WHERE talep_id = ANY($1::int[]) ORDER BY talep_id, sira`,
    [talepIdleri],
  );
}

const TALEP_ACIK = `t.durum NOT IN ('emir_acildi', 'reddedildi', 'geri_cekildi')`;
const kapsamKosulu = (kapsam: ListeKapsami, acik: string): string => (kapsam === 'acik' ? acik : kapsam === 'kapali' ? `NOT (${acik})` : 'true');

export interface TalepSuzgeci { kapsam: ListeKapsami; durum?: TalepDurumu | undefined; sinif?: Sinif | undefined; ara?: string | undefined }

function talepNerede(s: TalepSuzgeci): { sql: string; parametreler: unknown[] } {
  return {
    sql: `WHERE ${kapsamKosulu(s.kapsam, TALEP_ACIK)} AND ($1::text IS NULL OR t.durum = $1) AND ($2::text IS NULL OR t.sinif = $2)
            AND ($3::text IS NULL OR t.no ILIKE '%' || $3 || '%' OR t.baslik ILIKE '%' || $3 || '%')`,
    parametreler: [s.durum ?? null, s.sinif ?? null, s.ara?.replace(/[\\%_]/g, '\\$&') ?? null],
  };
}

export async function talepSay(db: Db, s: TalepSuzgeci): Promise<number> {
  const n = talepNerede(s);
  return (await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam FROM degisiklik_yonetimi_talep t ${n.sql}`, n.parametreler))?.toplam ?? 0;
}

export interface TalepListeSatiriHam {
  id: number; no: string; baslik: string; sinif: Sinif | null; aciliyet: Aciliyet; durum: TalepDurumu; acilis: string; acanKisiId: number;
  emirNo: string | null;
}

export function talepListesi(db: Db, s: TalepSuzgeci, dilim: Dilim): Promise<TalepListeSatiriHam[]> {
  const n = talepNerede(s);
  return db.sorgu<TalepListeSatiriHam>(
    `SELECT t.id, t.no, t.baslik, t.sinif, t.aciliyet, t.durum, ${zamanMetni('t.acilis')} AS acilis, t.acan_kisi_id AS "acanKisiId",
            e.no AS "emirNo"
       FROM degisiklik_yonetimi_talep t
       LEFT JOIN degisiklik_yonetimi_emir e ON e.talep_id = t.id
       ${n.sql}
      ORDER BY t.id DESC
      LIMIT $4 OFFSET $5`,
    [...n.parametreler, dilim.sinir, dilim.atla],
  );
}

/* ---------------- Emir ---------------- */

export interface EmirSatiri {
  id: number; no: string; talepId: number | null; talepNo: string | null; baslik: string; sinif: Sinif; aciliyet: Aciliyet; durum: EmirDurumu;
  musteriReferansi: string | null; gecerlilikTuru: GecerlilikTuru | null; gecerlilikSonUrunId: number | null; gecerlilikIlkSeri: number | null;
  gecerlilikTarihi: string | null; kararKaynagiBagli: boolean | null; koordinatorKisiId: number; acilis: string; acilisTarihi: string;
  yayinZamani: string | null; kapanis: string | null; surum: number;
}

const EMIR_SECIMI = `e.id, e.no, e.talep_id AS "talepId", t.no AS "talepNo", e.baslik, e.sinif, e.aciliyet, e.durum,
  e.musteri_referansi AS "musteriReferansi", e.gecerlilik_turu AS "gecerlilikTuru", e.gecerlilik_son_urun_id AS "gecerlilikSonUrunId",
  e.gecerlilik_ilk_seri AS "gecerlilikIlkSeri", e.gecerlilik_tarihi::text AS "gecerlilikTarihi", e.karar_kaynagi_bagli AS "kararKaynagiBagli",
  e.koordinator_kisi_id AS "koordinatorKisiId", ${zamanMetni('e.acilis')} AS acilis, (e.acilis::date)::text AS "acilisTarihi",
  ${zamanMetni('e.yayin_zamani')} AS "yayinZamani", e.kapanis::text AS kapanis, e.surum`;
const EMIR_KAYNAGI = 'degisiklik_yonetimi_emir e LEFT JOIN degisiklik_yonetimi_talep t ON t.id = e.talep_id';

// Talebin parçaları sırasıyla kaleme geçer.
export async function emirEkle(
  db: Db, g: { talepId: number; baslik: string; sinif: Sinif; aciliyet: Aciliyet; musteriReferansi: string | null; koordinatorKisiId: number },
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO degisiklik_yonetimi_emir (talep_id, baslik, sinif, aciliyet, musteri_referansi, koordinator_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [g.talepId, g.baslik, g.sinif, g.aciliyet, g.musteriReferansi, g.koordinatorKisiId],
  );
  if (satir === null) throw new Error('Değişiklik emri yazılamadı.');
  await db.sorgu(
    `INSERT INTO degisiklik_yonetimi_emir_kalemi (emir_id, malzeme_id, sira)
     SELECT $1, malzeme_id, sira FROM degisiklik_yonetimi_talep_kalemi WHERE talep_id = $2`,
    [satir.id, g.talepId],
  );
  return satir.id;
}

export function emirGetir(db: Db, id: number): Promise<EmirSatiri | null> {
  return db.tek<EmirSatiri>(`SELECT ${EMIR_SECIMI} FROM ${EMIR_KAYNAGI} WHERE e.id = $1`, [id]);
}

export function emirKilitle(db: Db, id: number): Promise<EmirSatiri | null> {
  return db.tek<EmirSatiri>(`SELECT ${EMIR_SECIMI} FROM ${EMIR_KAYNAGI} WHERE e.id = $1 FOR UPDATE OF e`, [id]);
}

export async function emirVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM degisiklik_yonetimi_emir WHERE id = $1', [id])) !== null;
}

export interface EmirYazimi {
  durum: EmirDurumu;
  gecerlilik?: { tur: GecerlilikTuru; sonUrunId: number | null; ilkSeri: number | null; tarih: string | null };
  kararKaynagiBagli?: boolean;
  yayinlandi?: boolean;
  kapandi?: boolean;
}

// Durum ve (yayında) geçerlilik; alt tabloyu değiştiren yazmalar da sürümü bununla artırır.
export function emirGuncelle(db: Db, id: number, surum: number, y: EmirYazimi): Promise<{ id: number } | null> {
  const g = y.gecerlilik;
  return db.tek<{ id: number }>(
    `UPDATE degisiklik_yonetimi_emir
        SET durum = $3,
            gecerlilik_turu = CASE WHEN $4::boolean THEN $5 ELSE gecerlilik_turu END,
            gecerlilik_son_urun_id = CASE WHEN $4::boolean THEN $6::int ELSE gecerlilik_son_urun_id END,
            gecerlilik_ilk_seri = CASE WHEN $4::boolean THEN $7::int ELSE gecerlilik_ilk_seri END,
            gecerlilik_tarihi = CASE WHEN $4::boolean THEN $8::date ELSE gecerlilik_tarihi END,
            karar_kaynagi_bagli = COALESCE($9, karar_kaynagi_bagli),
            yayin_zamani = CASE WHEN $10::boolean THEN now() ELSE yayin_zamani END,
            kapanis = CASE WHEN $11::boolean THEN current_date ELSE kapanis END,
            surum = surum + 1
      WHERE id = $1 AND surum = $2
      RETURNING id`,
    [id, surum, y.durum, g !== undefined, g?.tur ?? null, g?.sonUrunId ?? null, g?.ilkSeri ?? null, g?.tarih ?? null,
      y.kararKaynagiBagli ?? null, y.yayinlandi === true, y.kapandi === true],
  );
}

const EMIR_ACIK = `e.durum <> 'kapandi'`;

export interface EmirSuzgeci { kapsam: ListeKapsami; durum?: EmirDurumu | undefined; sinif?: Sinif | undefined; ara?: string | undefined }

function emirNerede(s: EmirSuzgeci): { sql: string; parametreler: unknown[] } {
  return {
    sql: `WHERE ${kapsamKosulu(s.kapsam, EMIR_ACIK)} AND ($1::text IS NULL OR e.durum = $1) AND ($2::text IS NULL OR e.sinif = $2)
            AND ($3::text IS NULL OR e.no ILIKE '%' || $3 || '%' OR e.baslik ILIKE '%' || $3 || '%')`,
    parametreler: [s.durum ?? null, s.sinif ?? null, s.ara?.replace(/[\\%_]/g, '\\$&') ?? null],
  };
}

export async function emirSay(db: Db, s: EmirSuzgeci): Promise<number> {
  const n = emirNerede(s);
  return (await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam FROM degisiklik_yonetimi_emir e ${n.sql}`, n.parametreler))?.toplam ?? 0;
}

export interface EmirListeSatiriHam extends EmirSatiri { bekleyenKarar: number; bekleyenFai: number }

export function emirListesi(db: Db, s: EmirSuzgeci, dilim: Dilim): Promise<EmirListeSatiriHam[]> {
  const n = emirNerede(s);
  return db.sorgu<EmirListeSatiriHam>(
    `SELECT ${EMIR_SECIMI},
            (SELECT count(*)::int FROM degisiklik_yonetimi_karar k WHERE k.emir_id = e.id AND k.verilen_kod IS NULL) AS "bekleyenKarar",
            (SELECT count(*)::int FROM degisiklik_yonetimi_ilk_parca f WHERE f.emir_id = e.id AND f.durum = 'bekliyor') AS "bekleyenFai"
       FROM ${EMIR_KAYNAGI}
       ${n.sql}
      ORDER BY e.id DESC
      LIMIT $4 OFFSET $5`,
    [...n.parametreler, dilim.sinir, dilim.atla],
  );
}

/* ---------------- Kalem ---------------- */

// Çizim ve rota revizyonu artık öğe tablosundadır (1642); kalemin eski dört sütunu okunmaz ve yazılmaz.
export interface KalemSatiri {
  id: number; emirId: number; malzemeId: number; eskiYeniyeUyar: 'evet' | 'hayir' | null;
  yeniEskiyeUyar: 'evet' | 'hayir' | null; yeniParcaNo: string | null; yeniParcaAdi: string | null; yeniParcaRevizyonu: string | null; ozet: string;
}

const KALEM_SECIMI = `id, emir_id AS "emirId", malzeme_id AS "malzemeId",
  eski_yeniye_uyar AS "eskiYeniyeUyar", yeni_eskiye_uyar AS "yeniEskiyeUyar", yeni_parca_no AS "yeniParcaNo", yeni_parca_adi AS "yeniParcaAdi",
  yeni_parca_revizyonu AS "yeniParcaRevizyonu", ozet`;

export function emirKalemleri(db: Db, emirId: number): Promise<KalemSatiri[]> {
  return db.sorgu<KalemSatiri>(`SELECT ${KALEM_SECIMI} FROM degisiklik_yonetimi_emir_kalemi WHERE emir_id = $1 ORDER BY sira`, [emirId]);
}

export function kalemYaz(
  db: Db, emirId: number, kalemId: number,
  k: Omit<KalemSatiri, 'id' | 'emirId' | 'malzemeId'>,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE degisiklik_yonetimi_emir_kalemi
        SET eski_yeniye_uyar = $3, yeni_eskiye_uyar = $4, yeni_parca_no = $5, yeni_parca_adi = $6, yeni_parca_revizyonu = $7, ozet = $8
      WHERE id = $2 AND emir_id = $1
      RETURNING id`,
    [emirId, kalemId, k.eskiYeniyeUyar, k.yeniEskiyeUyar, k.yeniParcaNo, k.yeniParcaAdi, k.yeniParcaRevizyonu, k.ozet],
  );
}

/* ---------------- Öğe ve konfigürasyon ---------------- */

// Sürümler yalnız NC öğesinde dolar (3998): program kimliği aynı kalıp sürümü değişebilir.
export interface OgeSatiri {
  kalemId: number; tur: OgeTuru; eskiRevizyonId: number | null; yeniRevizyonId: number | null; eskiSurum: number | null; yeniSurum: number | null;
}
const OGE_SURUMLERI = 'o.eski_surum AS "eskiSurum", o.yeni_surum AS "yeniSurum"';

export function emirOgeleri(db: Db, emirId: number): Promise<OgeSatiri[]> {
  return db.sorgu<OgeSatiri>(
    `SELECT o.kalem_id AS "kalemId", o.tur, o.eski_revizyon_id AS "eskiRevizyonId", o.yeni_revizyon_id AS "yeniRevizyonId", ${OGE_SURUMLERI}
       FROM degisiklik_yonetimi_emir_ogesi o JOIN degisiklik_yonetimi_emir_kalemi k ON k.id = o.kalem_id
      WHERE k.emir_id = $1 ORDER BY o.kalem_id, o.tur, o.id`,
    [emirId],
  );
}

// Kalemin öğeleri yeniden yazılır; yalnız `turler` içindeki türler silinip yazılır, öbürleri kalır.
export async function ogeleriYaz(
  db: Db, kalemId: number, turler: readonly OgeTuru[], ogeler: readonly Omit<OgeSatiri, 'kalemId'>[],
): Promise<void> {
  await db.sorgu('DELETE FROM degisiklik_yonetimi_emir_ogesi WHERE kalem_id = $1 AND tur = ANY ($2::text[])', [kalemId, turler]);
  for (const o of ogeler) {
    await db.sorgu(
      `INSERT INTO degisiklik_yonetimi_emir_ogesi (kalem_id, tur, eski_revizyon_id, yeni_revizyon_id, eski_surum, yeni_surum)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [kalemId, o.tur, o.eskiRevizyonId, o.yeniRevizyonId, o.eskiSurum, o.yeniSurum],
    );
  }
}

// Öğe sürümü yalnız NC programında dolar (3998); öncesinde yazılan konfigürasyonda bilinmez (null).
export interface KonfigurasyonOgesiSatiri { tur: OgeTuru; revizyonId: number; surum: number | null }
export interface KonfigurasyonSatiri {
  id: number; malzemeId: number; sira: number; parcaRevizyonu: string | null; prosesSurumu: number; kaynak: KilitKaynagi;
  emirId: number | null; emirNo: string | null; zaman: string; ogeler: KonfigurasyonOgesiSatiri[];
}

const KONFIGURASYON_SECIMI = `c.id, c.malzeme_id AS "malzemeId", c.sira, c.parca_revizyonu AS "parcaRevizyonu", c.proses_surumu AS "prosesSurumu",
  c.kaynak, c.emir_id AS "emirId", e.no AS "emirNo", ${zamanMetni('c.zaman')} AS zaman,
  COALESCE((SELECT json_agg(json_build_object('tur', o.tur, 'revizyonId', o.revizyon_id, 'surum', o.surum) ORDER BY o.tur, o.revizyon_id)
              FROM degisiklik_yonetimi_konfigurasyon_ogesi o WHERE o.konfigurasyon_id = c.id), '[]'::json) AS ogeler
  FROM degisiklik_yonetimi_konfigurasyon c LEFT JOIN degisiklik_yonetimi_emir e ON e.id = c.emir_id`;

// Malzemenin yürürlükteki (en büyük sıralı) konfigürasyonu; yoksa null.
export function sonKonfigurasyon(db: Db, malzemeId: number): Promise<KonfigurasyonSatiri | null> {
  return db.tek<KonfigurasyonSatiri>(`SELECT ${KONFIGURASYON_SECIMI} WHERE c.malzeme_id = $1 ORDER BY c.sira DESC LIMIT 1`, [malzemeId]);
}

// Bütün konfigürasyonlar öğeleriyle, son yayın üstte (3998 geçmiş matrisi).
export function konfigurasyonlar(db: Db, malzemeId: number): Promise<KonfigurasyonSatiri[]> {
  return db.sorgu<KonfigurasyonSatiri>(`SELECT ${KONFIGURASYON_SECIMI} WHERE c.malzeme_id = $1 ORDER BY c.sira DESC`, [malzemeId]);
}

export function konfigurasyonGecmisi(db: Db, malzemeId: number): Promise<{
  sira: number; parcaRevizyonu: string | null; emirId: number | null; degisiklikNo: string | null; kaynak: KilitKaynagi; yururluk: string;
  ecnToplam: number; ecnUygulandi: number;
}[]> {
  return db.sorgu(
    `SELECT c.sira, c.parca_revizyonu AS "parcaRevizyonu", e.id AS "emirId", e.no AS "degisiklikNo", c.kaynak, ${zamanMetni('c.zaman')} AS yururluk,
            (SELECT count(*)::int FROM degisiklik_yonetimi_ecn_teyidi t WHERE t.emir_id = e.id) AS "ecnToplam",
            (SELECT count(*)::int FROM degisiklik_yonetimi_ecn_teyidi t WHERE t.emir_id = e.id AND t.uygulandi IS NOT NULL) AS "ecnUygulandi"
       FROM degisiklik_yonetimi_konfigurasyon c LEFT JOIN degisiklik_yonetimi_emir e ON e.id = c.emir_id
      WHERE c.malzeme_id = $1
      ORDER BY c.sira DESC`,
    [malzemeId],
  );
}

// Sıra çağıranın okuduğu son sıranın bir fazlasıdır; aynı anda iki yayın aynı sırayı yazarsa tekil kısıt ikincisini durdurur.
// İlk kilitte emir yoktur ve sıra 1'dir (göç kısıtı); aynı anda iki ilk kilitte de tekil sıra ikincisini durdurur.
export async function konfigurasyonEkle(
  db: Db, g: { malzemeId: number; sira: number; parcaRevizyonu: string | null; prosesSurumu: number; kaynak: KilitKaynagi; emirId: number | null;
    kisiId: number; ogeler: readonly { tur: OgeTuru; revizyonId: number; surum: number | null }[] },
): Promise<void> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO degisiklik_yonetimi_konfigurasyon (malzeme_id, sira, parca_revizyonu, proses_surumu, kaynak, emir_id, kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [g.malzemeId, g.sira, g.parcaRevizyonu, g.prosesSurumu, g.kaynak, g.emirId, g.kisiId],
  );
  if (satir === null) throw new Error('Konfigürasyon yazılamadı.');
  for (const o of g.ogeler) {
    await db.sorgu(
      'INSERT INTO degisiklik_yonetimi_konfigurasyon_ogesi (konfigurasyon_id, tur, revizyon_id, surum) VALUES ($1, $2, $3, $4)',
      [satir.id, o.tur, o.revizyonId, o.surum],
    );
  }
}

/* ---------------- Karar ---------------- */

export interface KararSatiriHam {
  id: number; emirId: number; hedef: KararHedefi; hedefId: number; onerilenKod: KararKodu; mod: KararModu; gerekce: string;
  izinliKodlar: KararKodu[]; verilenKod: KararKodu | null; verenKisiId: number | null; verilme: string | null; sapmaReferansi: string | null;
  not: string | null;
}

const KARAR_SECIMI = `id, emir_id AS "emirId", hedef, hedef_id AS "hedefId", onerilen_kod AS "onerilenKod", mod, gerekce, izinli_kodlar AS "izinliKodlar",
  verilen_kod AS "verilenKod", veren_kisi_id AS "verenKisiId", ${zamanMetni('verilme')} AS verilme, sapma_referansi AS "sapmaReferansi", not_metni AS "not"`;

export async function kararEkle(
  db: Db, g: { emirId: number; hedef: KararHedefi; hedefId: number; onerilenKod: KararKodu; mod: KararModu; gerekce: string; izinliKodlar: readonly KararKodu[] },
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO degisiklik_yonetimi_karar (emir_id, hedef, hedef_id, onerilen_kod, mod, gerekce, izinli_kodlar)
     VALUES ($1, $2, $3, $4, $5, $6, $7::text[]) RETURNING id`,
    [g.emirId, g.hedef, g.hedefId, g.onerilenKod, g.mod, g.gerekce, g.izinliKodlar],
  );
  if (satir === null) throw new Error('Karar yazılamadı.');
  return satir.id;
}

export function emirKararlari(db: Db, emirId: number): Promise<KararSatiriHam[]> {
  return db.sorgu<KararSatiriHam>(`SELECT ${KARAR_SECIMI} FROM degisiklik_yonetimi_karar WHERE emir_id = $1 ORDER BY id`, [emirId]);
}

// 4943: verilen üretim emirlerinin yayınlanmış ECO'lardaki kararları; kisiId ECO'yu yayınlayandır.
export function uretimEmriKararlari(db: Db, uretimEmriIdleri: readonly number[]): Promise<{ uretimEmriId: number; no: string; yayin: string; kisiId: number; verilenKod: KararKodu | null }[]> {
  return db.sorgu(
    `SELECT k.hedef_id AS "uretimEmriId", e.no, ${zamanMetni('e.yayin_zamani')} AS yayin, k.verilen_kod AS "verilenKod",
            COALESCE((SELECT g.kisi_id FROM degisiklik_yonetimi_gecmis g WHERE g.emir_id = e.id AND g.olay = 'yayinlandi' ORDER BY g.id DESC LIMIT 1),
              e.koordinator_kisi_id) AS "kisiId"
       FROM degisiklik_yonetimi_karar k JOIN degisiklik_yonetimi_emir e ON e.id = k.emir_id
      WHERE k.hedef = 'emir' AND k.hedef_id = ANY($1::int[]) AND e.yayin_zamani IS NOT NULL
      ORDER BY k.id`,
    [[...uretimEmriIdleri]],
  );
}

// Karar bir kez verilir: verilmiş satır yeniden yazılmaz.
export function kararVer(
  db: Db, g: { emirId: number; kararId: number; kod: KararKodu; kisiId: number; sapmaReferansi: string | null; not: string | null },
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE degisiklik_yonetimi_karar
        SET verilen_kod = $3, veren_kisi_id = $4, verilme = now(), sapma_referansi = $5, not_metni = COALESCE($6, not_metni)
      WHERE id = $2 AND emir_id = $1 AND verilen_kod IS NULL
      RETURNING id`,
    [g.emirId, g.kararId, g.kod, g.kisiId, g.sapmaReferansi, g.not],
  );
}

export function kararNotuYaz(db: Db, emirId: number, kararId: number, not: string): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    'UPDATE degisiklik_yonetimi_karar SET not_metni = $3 WHERE id = $2 AND emir_id = $1 AND verilen_kod IS NULL RETURNING id',
    [emirId, kararId, not],
  );
}

/* ---------------- İlk parça ---------------- */

export interface IlkParcaSatiri {
  id: number; emirId: number; kalemId: number; tur: FaiTuru; durum: FaiDurumu; onaylayanKisiId: number | null; onayZamani: string | null;
}

export async function ilkParcaEkle(db: Db, emirId: number, kalemId: number, tur: FaiTuru): Promise<void> {
  await db.sorgu('INSERT INTO degisiklik_yonetimi_ilk_parca (emir_id, kalem_id, tur) VALUES ($1, $2, $3)', [emirId, kalemId, tur]);
}

export function emirIlkParcalari(db: Db, emirId: number): Promise<IlkParcaSatiri[]> {
  return db.sorgu<IlkParcaSatiri>(
    `SELECT id, emir_id AS "emirId", kalem_id AS "kalemId", tur, durum, onaylayan_kisi_id AS "onaylayanKisiId", ${zamanMetni('onay_zamani')} AS "onayZamani"
       FROM degisiklik_yonetimi_ilk_parca WHERE emir_id = $1 ORDER BY id`,
    [emirId],
  );
}

export function ilkParcaOnayla(db: Db, emirId: number, faiId: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE degisiklik_yonetimi_ilk_parca SET durum = 'onaylandi', onaylayan_kisi_id = $3, onay_zamani = now()
      WHERE id = $2 AND emir_id = $1 AND durum = 'bekliyor' RETURNING id`,
    [emirId, faiId, kisiId],
  );
}

/* ---------------- ECN teyidi (3832) ---------------- */

export interface EcnTeyitSatiri {
  bolum: EcnBolumu; okuyanKisiId: number | null; okundu: string | null; uygulayanKisiId: number | null; uygulandi: string | null;
  aciklama: string | null;
}

export async function ecnTeyitleriAc(db: Db, emirId: number, bolumler: readonly EcnBolumu[]): Promise<void> {
  await db.sorgu(
    'INSERT INTO degisiklik_yonetimi_ecn_teyidi (emir_id, bolum) SELECT $1, b FROM unnest($2::text[]) AS b',
    [emirId, bolumler],
  );
}

export function emirEcnTeyitleri(db: Db, emirId: number): Promise<EcnTeyitSatiri[]> {
  return db.sorgu<EcnTeyitSatiri>(
    `SELECT bolum, okuyan_kisi_id AS "okuyanKisiId", ${zamanMetni('okundu')} AS okundu,
            uygulayan_kisi_id AS "uygulayanKisiId", ${zamanMetni('uygulandi')} AS uygulandi, aciklama
       FROM degisiklik_yonetimi_ecn_teyidi WHERE emir_id = $1
      ORDER BY array_position(ARRAY['uretim', 'kalite', 'takimhane', 'satin_alma', 'depo'], bolum)`,
    [emirId],
  );
}

// Teyit yalnız boş alanı doldurur: verilen teyit geri alınmaz ve yarışta ikinci yazma satır bulamaz (null döner).
export function ecnOkunduYaz(db: Db, emirId: number, bolum: EcnBolumu, kisiId: number, aciklama: string | null): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE degisiklik_yonetimi_ecn_teyidi SET okuyan_kisi_id = $3, okundu = now(), aciklama = coalesce($4, aciklama)
      WHERE emir_id = $1 AND bolum = $2 AND okundu IS NULL RETURNING id`,
    [emirId, bolum, kisiId, aciklama],
  );
}

export function ecnUygulandiYaz(db: Db, emirId: number, bolum: EcnBolumu, kisiId: number, aciklama: string | null): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    // Okuma notu ezilmez: uygulama notu arkasına eklenir (ikisi de geçmişte ayrıca durur).
    `UPDATE degisiklik_yonetimi_ecn_teyidi SET uygulayan_kisi_id = $3, uygulandi = now(),
       aciklama = CASE WHEN $4::text IS NULL THEN aciklama WHEN aciklama IS NULL THEN $4 ELSE left(aciklama || ' / ' || $4, 1000) END
      WHERE emir_id = $1 AND bolum = $2 AND okundu IS NOT NULL AND uygulandi IS NULL RETURNING id`,
    [emirId, bolum, kisiId, aciklama],
  );
}

export async function emirSurumArtir(db: Db, emirId: number): Promise<void> {
  await db.sorgu('UPDATE degisiklik_yonetimi_emir SET surum = surum + 1 WHERE id = $1', [emirId]);
}

/* ---------------- Geçmiş ve olay ---------------- */

export interface GecmisSatiriHam {
  talepId: number | null; emirId: number | null; kayitNo: string; olay: GecmisOlayi; kisiId: number; zaman: string; imzaAnlami: string | null;
  aciklama: string | null; ozet: string;
}

const GECMIS_SECIMI = `g.talep_id AS "talepId", g.emir_id AS "emirId", COALESCE(t.no, e.no) AS "kayitNo", g.olay, g.kisi_id AS "kisiId",
  ${zamanMetni('g.zaman')} AS zaman, g.imza_anlami AS "imzaAnlami", g.aciklama, g.ozet`;
const GECMIS_KAYNAGI = `degisiklik_yonetimi_gecmis g
  LEFT JOIN degisiklik_yonetimi_talep t ON t.id = g.talep_id LEFT JOIN degisiklik_yonetimi_emir e ON e.id = g.emir_id`;

export async function gecmisEkle(
  db: Db, g: { talepId?: number; emirId?: number; olay: GecmisOlayi; kisiId: number; imzaAnlami: string | null; aciklama: string | null; ozet: string },
): Promise<void> {
  await db.sorgu(
    'INSERT INTO degisiklik_yonetimi_gecmis (talep_id, emir_id, olay, kisi_id, imza_anlami, aciklama, ozet) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [g.talepId ?? null, g.emirId ?? null, g.olay, g.kisiId, g.imzaAnlami, g.aciklama, g.ozet.slice(0, 300)],
  );
}

export function talepGecmisi(db: Db, talepId: number): Promise<GecmisSatiriHam[]> {
  return db.sorgu<GecmisSatiriHam>(`SELECT ${GECMIS_SECIMI} FROM ${GECMIS_KAYNAGI} WHERE g.talep_id = $1 ORDER BY g.id`, [talepId]);
}

export function emirGecmisi(db: Db, emirId: number): Promise<GecmisSatiriHam[]> {
  return db.sorgu<GecmisSatiriHam>(`SELECT ${GECMIS_SECIMI} FROM ${GECMIS_KAYNAGI} WHERE g.emir_id = $1 ORDER BY g.id`, [emirId]);
}

export function sonGecmis(db: Db, adet: number): Promise<GecmisSatiriHam[]> {
  return db.sorgu<GecmisSatiriHam>(`SELECT ${GECMIS_SECIMI} FROM ${GECMIS_KAYNAGI} ORDER BY g.zaman DESC, g.id DESC LIMIT $1`, [adet]);
}

// Listenin açan ve düzenleyeni kaydın kendi geçmişinden: ilk ve son satır. Okundu teyidi kaydı değiştirmediğinden düzenleme sayılmaz.
export function listeIzleri(db: Db, talepIdleri: readonly number[], emirIdleri: readonly number[]): Promise<(KayitIziHam & { tur: 'talep' | 'emir'; id: number })[]> {
  return db.sorgu(
    `SELECT CASE WHEN g.talep_id IS NULL THEN 'emir' ELSE 'talep' END AS tur, COALESCE(g.talep_id, g.emir_id) AS id,
            (array_agg(g.kisi_id ORDER BY g.id))[1] AS "acanId", ${zamanMetni('min(g.zaman)')} AS acilis,
            (array_agg(g.kisi_id ORDER BY g.id DESC))[1] AS "duzenleyenId", ${zamanMetni('max(g.zaman)')} AS duzenleme
       FROM degisiklik_yonetimi_gecmis g
      WHERE (g.talep_id = ANY($1::int[]) OR g.emir_id = ANY($2::int[])) AND g.olay <> 'ecn_okundu'
      GROUP BY g.talep_id, g.emir_id`,
    [talepIdleri, emirIdleri],
  );
}

export async function olayEkle(db: Db, g: { tur: OlayTuru; ilgili: OlayIlgilisi | null; kayitNo: string; alanlar: Record<string, string> }): Promise<void> {
  await db.sorgu('INSERT INTO degisiklik_yonetimi_olay (tur, ilgili, kayit_no, alanlar) VALUES ($1, $2, $3, $4::jsonb)', [
    g.tur, g.ilgili, g.kayitNo, JSON.stringify(g.alanlar),
  ]);
}

export interface OlaySuzgeci { ilgili?: OlayIlgilisi | undefined; tur?: OlayTuru | undefined; ara?: string | undefined }

// Arama kayıt numarasında ve olayın veri alanlarının değerlerinde (1175 a).
function olayNerede(s: OlaySuzgeci): { sql: string; parametreler: unknown[] } {
  return {
    sql: `WHERE ($1::text IS NULL OR ilgili = $1) AND ($2::text IS NULL OR tur = $2)
            AND ($3::text IS NULL OR kayit_no ILIKE '%' || $3 || '%'
              OR EXISTS (SELECT 1 FROM jsonb_each_text(alanlar) a WHERE a.value ILIKE '%' || $3 || '%'))`,
    parametreler: [s.ilgili ?? null, s.tur ?? null, s.ara?.replace(/[\\%_]/g, '\\$&') ?? null],
  };
}

export async function olaySay(db: Db, s: OlaySuzgeci): Promise<number> {
  const n = olayNerede(s);
  return (await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam FROM degisiklik_yonetimi_olay ${n.sql}`, n.parametreler))?.toplam ?? 0;
}

const OLAY_SIRALAMASI: SiralamaTanimi<'zaman'> = { sutunlar: { zaman: 'o.zaman' }, ikincil: 'o.id', varsayilan: { sutun: 'o.zaman', yon: 'azalan' } };
export function olayListesi(
  db: Db, s: OlaySuzgeci, siralama: SiralamaIstegi<'zaman'>, dilim: Dilim,
): Promise<{ id: number; zaman: string; tur: OlayTuru; ilgili: OlayIlgilisi | null; kayitNo: string; alanlar: Record<string, string> }[]> {
  const n = olayNerede(s);
  return db.sorgu(
    `SELECT id, ${zamanMetni('zaman')} AS zaman, tur, ilgili, kayit_no AS "kayitNo", alanlar FROM degisiklik_yonetimi_olay o
      ${n.sql} ORDER BY ${siralamaSql(OLAY_SIRALAMASI, siralama)} LIMIT $4 OFFSET $5`,
    [...n.parametreler, dilim.sinir, dilim.atla],
  );
}

/* ---------------- Görevlerim ---------------- */

export interface AcikTalepGorevi {
  id: number; no: string; baslik: string; sinif: Sinif | null; aciliyet: Aciliyet; durum: TalepDurumu; acanKisiId: number; sonAdim: string;
}

// Görevin yaşı son adımın tesis günündedir.
export function acikTalepGorevleri(db: Db): Promise<AcikTalepGorevi[]> {
  return db.sorgu<AcikTalepGorevi>(
    `SELECT t.id, t.no, t.baslik, t.sinif, t.aciliyet, t.durum, t.acan_kisi_id AS "acanKisiId",
            (SELECT max(g.zaman)::date FROM degisiklik_yonetimi_gecmis g WHERE g.talep_id = t.id)::text AS "sonAdim"
       FROM degisiklik_yonetimi_talep t WHERE ${TALEP_ACIK} ORDER BY t.id`,
  );
}

export interface AcikEmirGorevi {
  id: number; no: string; baslik: string; sinif: Sinif; aciliyet: Aciliyet; durum: EmirDurumu; sonAdim: string;
  bekleyenKarar: number; bekleyenMrb: number; bekleyenFai: number;
  // Uygulandı demeyen ECN bölümleri ve bunlardan okuduğunu söyleyenler (3832).
  ecnBekleyen: EcnBolumu[]; ecnOkunan: EcnBolumu[];
}

// MRB sayısı mod ya da MRB koduyla; kural sözleşmedeki mrbKarariMi ile aynıdır (öneri MRB koduysa karar MRB'dedir).
export function acikEmirGorevleri(db: Db, mrbKodlari: readonly string[]): Promise<AcikEmirGorevi[]> {
  return db.sorgu<AcikEmirGorevi>(
    `SELECT e.id, e.no, e.baslik, e.sinif, e.aciliyet, e.durum,
            (SELECT max(g.zaman)::date FROM degisiklik_yonetimi_gecmis g WHERE g.emir_id = e.id)::text AS "sonAdim",
            (SELECT count(*)::int FROM degisiklik_yonetimi_karar k
              WHERE k.emir_id = e.id AND k.verilen_kod IS NULL AND NOT (k.mod = 'mrb' OR k.onerilen_kod = ANY($1::text[]))) AS "bekleyenKarar",
            (SELECT count(*)::int FROM degisiklik_yonetimi_karar k
              WHERE k.emir_id = e.id AND k.verilen_kod IS NULL AND (k.mod = 'mrb' OR k.onerilen_kod = ANY($1::text[]))) AS "bekleyenMrb",
            (SELECT count(*)::int FROM degisiklik_yonetimi_ilk_parca f WHERE f.emir_id = e.id AND f.durum = 'bekliyor') AS "bekleyenFai",
            ARRAY(SELECT t.bolum FROM degisiklik_yonetimi_ecn_teyidi t WHERE t.emir_id = e.id AND t.uygulandi IS NULL ORDER BY t.id) AS "ecnBekleyen",
            ARRAY(SELECT t.bolum FROM degisiklik_yonetimi_ecn_teyidi t
                   WHERE t.emir_id = e.id AND t.uygulandi IS NULL AND t.okundu IS NOT NULL ORDER BY t.id) AS "ecnOkunan"
       FROM degisiklik_yonetimi_emir e WHERE ${EMIR_ACIK} ORDER BY e.id`,
    [mrbKodlari],
  );
}

export async function bugun(db: Db): Promise<string> {
  return (await db.tek<{ bugun: string }>('SELECT current_date::text AS bugun'))?.bugun ?? '';
}

export async function simdi(db: Db): Promise<string> {
  return (await db.tek<{ an: string }>(`SELECT ${zamanMetni('now()')} AS an`))?.an ?? '';
}

/* ---------------- Konfigürasyon ve raporlar ---------------- */

// Kalemlerde, seri geçerliliklerinde ve konfigürasyonda (ilk kilit, 3998) geçen malzemeler.
export function sonUrunAdaylari(db: Db): Promise<number[]> {
  return db.sorgu<{ id: number }>(
    `SELECT DISTINCT id FROM (
       SELECT malzeme_id AS id FROM degisiklik_yonetimi_emir_kalemi
       UNION SELECT malzeme_id FROM degisiklik_yonetimi_talep_kalemi
       UNION SELECT gecerlilik_son_urun_id FROM degisiklik_yonetimi_emir WHERE gecerlilik_son_urun_id IS NOT NULL
       UNION SELECT malzeme_id FROM degisiklik_yonetimi_konfigurasyon
     ) m ORDER BY id`,
  ).then((s) => s.map((x) => x.id));
}

export function malzemeninAcikDegisiklikleri(db: Db, malzemeId: number): Promise<
  { tur: 'talep' | 'emir'; id: number; no: string; baslik: string; sinif: Sinif | null; durum: string }[]
> {
  return db.sorgu(
    `SELECT 'talep' AS tur, t.id, t.no, t.baslik, t.sinif, t.durum FROM degisiklik_yonetimi_talep t
      WHERE ${TALEP_ACIK} AND EXISTS (SELECT 1 FROM degisiklik_yonetimi_talep_kalemi k WHERE k.talep_id = t.id AND k.malzeme_id = $1)
     UNION ALL
     SELECT 'emir', e.id, e.no, e.baslik, e.sinif, e.durum FROM degisiklik_yonetimi_emir e
      WHERE ${EMIR_ACIK} AND (e.gecerlilik_son_urun_id = $1
        OR EXISTS (SELECT 1 FROM degisiklik_yonetimi_emir_kalemi k WHERE k.emir_id = e.id AND k.malzeme_id = $1))
     ORDER BY tur, id`,
    [malzemeId],
  );
}

// 4206 D2b-2b: PPAP öğe 2 için malzemenin değişiklik kayıtları. Emir her durumda (kapanan yürürlüğe girmiştir); talep yalnız açıkken
// (emre dönen emir satırıyla görünür; reddedilen ve geri çekilen gösterilmez). Toplam ve liste aynı kümeden; en yeni önce, sınırlı.
export interface MalzemeDegisikligi {
  tur: 'talep' | 'emir'; no: string; baslik: string; sinif: Sinif | null; durum: string; acilis: string; kapanis: string | null;
}
export async function malzemeninDegisiklikleri(db: Db, malzemeId: number, sinir: number): Promise<{ toplam: number; kayitlar: MalzemeDegisikligi[] }> {
  const satirlar = await db.sorgu<MalzemeDegisikligi & { toplam: number }>(
    `WITH k AS (
       SELECT 'emir' AS tur, 0 AS sira, e.id, e.no, e.baslik, e.sinif, e.durum, ${zamanMetni('e.acilis')} AS acilis, e.kapanis::text AS kapanis
         FROM degisiklik_yonetimi_emir e
        WHERE e.gecerlilik_son_urun_id = $1 OR EXISTS (SELECT 1 FROM degisiklik_yonetimi_emir_kalemi x WHERE x.emir_id = e.id AND x.malzeme_id = $1)
       UNION ALL
       SELECT 'talep', 1, t.id, t.no, t.baslik, t.sinif, t.durum, ${zamanMetni('t.acilis')}, NULL
         FROM degisiklik_yonetimi_talep t
        WHERE ${TALEP_ACIK} AND EXISTS (SELECT 1 FROM degisiklik_yonetimi_talep_kalemi x WHERE x.talep_id = t.id AND x.malzeme_id = $1)
     )
     SELECT tur, no, baslik, sinif, durum, acilis, kapanis, (count(*) OVER ())::int AS toplam FROM k ORDER BY sira, id DESC LIMIT $2`,
    [malzemeId, sinir],
  );
  return { toplam: satirlar[0]?.toplam ?? 0, kayitlar: satirlar.map(({ toplam: _t, ...x }) => x) };
}

export function seriGecerlilikleri(db: Db, sonUrunId: number): Promise<{ emirId: number; emirNo: string; ilkSeri: number; durum: EmirDurumu }[]> {
  return db.sorgu(
    `SELECT id AS "emirId", no AS "emirNo", gecerlilik_ilk_seri AS "ilkSeri", durum FROM degisiklik_yonetimi_emir
      WHERE gecerlilik_turu = 'seri' AND gecerlilik_son_urun_id = $1 ORDER BY gecerlilik_ilk_seri, id`,
    [sonUrunId],
  );
}

export function sonUrunSapmalari(db: Db, sonUrunId: number): Promise<{ referans: string; degisiklikNo: string }[]> {
  return db.sorgu(
    `SELECT k.sapma_referansi AS referans, e.no AS "degisiklikNo" FROM degisiklik_yonetimi_karar k
       JOIN degisiklik_yonetimi_emir e ON e.id = k.emir_id
      WHERE k.sapma_referansi IS NOT NULL AND e.gecerlilik_son_urun_id = $1 ORDER BY k.id`,
    [sonUrunId],
  );
}

// Çevrim talebin açılışından emrin kapanışına; müşteri onayını bekleme, CCB onayından müşteri onayına kadardır (gün olarak).
export function kapananEmirler(db: Db, baslangic: string, bitis: string): Promise<{
  emirNo: string; sinif: Sinif; acilis: string; kapanis: string; musteriBeklemeBaslangici: string | null; musteriBeklemeBitisi: string | null;
}[]> {
  return db.sorgu(
    `SELECT e.no AS "emirNo", e.sinif, (t.acilis::date)::text AS acilis, e.kapanis::text AS kapanis,
            (SELECT (max(g.zaman)::date)::text FROM degisiklik_yonetimi_gecmis g WHERE g.talep_id = t.id AND g.olay = 'ccb_onay') AS "musteriBeklemeBaslangici",
            (SELECT (max(g.zaman)::date)::text FROM degisiklik_yonetimi_gecmis g WHERE g.talep_id = t.id AND g.olay = 'musteri_onayi') AS "musteriBeklemeBitisi"
       FROM degisiklik_yonetimi_emir e JOIN degisiklik_yonetimi_talep t ON t.id = e.talep_id
      WHERE e.kapanis BETWEEN $1::date AND $2::date ORDER BY e.kapanis, e.id`,
    [baslangic, bitis],
  );
}

// Son 90 tesis gününde (bugün dahil) kapanan emirler.
export async function kapanan90Gun(db: Db): Promise<number> {
  const r = await db.sorgu<{ adet: number }>(
    `SELECT count(*)::int AS adet FROM degisiklik_yonetimi_emir WHERE kapanis > current_date - 90 AND kapanis <= current_date`,
  );
  return r[0]?.adet ?? 0;
}

// Karar beklediği için atölyede başlatılamayan üretim emirleri (4943) ve onay bekleyen ilk parça kontrolleri.
export async function bekleyenSayilari(db: Db): Promise<{ bekletilenEmir: number; bekleyenIlkParca: number }> {
  const r = await db.tek<{ bekletilenEmir: number; bekleyenIlkParca: number }>(
    `SELECT (SELECT count(DISTINCT k.hedef_id)::int FROM degisiklik_yonetimi_karar k JOIN degisiklik_yonetimi_emir e ON e.id = k.emir_id
              WHERE k.hedef = 'emir' AND k.verilen_kod IS NULL AND ${EMIR_ACIK}) AS "bekletilenEmir",
            (SELECT count(*)::int FROM degisiklik_yonetimi_ilk_parca f JOIN degisiklik_yonetimi_emir e ON e.id = f.emir_id
              WHERE f.durum = 'bekliyor' AND ${EMIR_ACIK}) AS "bekleyenIlkParca"`);
  return r ?? { bekletilenEmir: 0, bekleyenIlkParca: 0 };
}

// Aralıkta açılan emirlerin verilmiş kararları, moda göre.
export function kararDagilimi(db: Db, baslangic: string, bitis: string): Promise<{ emirNo: string; otomatik: number; onayli: number; mrb: number }[]> {
  return db.sorgu(
    `SELECT e.no AS "emirNo",
            count(*) FILTER (WHERE k.mod = 'otomatik')::int AS otomatik,
            count(*) FILTER (WHERE k.mod = 'onayli')::int AS onayli,
            count(*) FILTER (WHERE k.mod = 'mrb')::int AS mrb
       FROM degisiklik_yonetimi_karar k JOIN degisiklik_yonetimi_emir e ON e.id = k.emir_id
      WHERE k.verilen_kod IS NOT NULL AND e.acilis::date BETWEEN $1::date AND $2::date
      GROUP BY e.id, e.no ORDER BY e.id`,
    [baslangic, bitis],
  );
}

export function emirNolari(db: Db, baslangic: string, bitis: string): Promise<{ emirNo: string }[]> {
  return db.sorgu('SELECT no AS "emirNo" FROM degisiklik_yonetimi_emir WHERE acilis::date BETWEEN $1::date AND $2::date ORDER BY id', [baslangic, bitis]);
}

export async function oncekiYil(db: Db): Promise<{ baslangic: string; bitis: string }> {
  return (await db.tek<{ baslangic: string; bitis: string }>(
    `SELECT (current_date - interval '12 months')::date::text AS baslangic, current_date::text AS bitis`,
  )) ?? { baslangic: '', bitis: '' };
}

// Arşivdeki silinmiş malzeme kartlarının bu modüldeki izi (2114c); malzemeler kablolamadan okur.
export async function malzemeKartiIzleri(db: Db, kartlar: readonly MalzemeKartiAnahtari[]): Promise<MalzemeKartiIzi[]> {
  if (kartlar.length === 0) return [];
  return db.sorgu<MalzemeKartiIzi>(
    `WITH k AS (SELECT * FROM unnest($1::int[], $2::text[], $3::text[]) AS k(no, kod, kimlik))
     SELECT k.no, 'Değişiklik emri (son ürün)' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN degisiklik_yonetimi_emir t ON t.gecerlilik_son_urun_id = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Değişiklik emri kalemi' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN degisiklik_yonetimi_emir_kalemi t ON t.malzeme_id = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Konfigürasyon' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN degisiklik_yonetimi_konfigurasyon t ON t.malzeme_id = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Değişiklik talebi kalemi' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN degisiklik_yonetimi_talep_kalemi t ON t.malzeme_id = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Değişiklik olayı' AS kayit, 'olasi' AS tur, count(*)::int AS adet, NULL::text AS ornek
       FROM k JOIN degisiklik_yonetimi_olay t ON jsonb_path_exists(t.alanlar, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Değişiklik talebi cevabı' AS kayit, 'olasi' AS tur, count(*)::int AS adet, NULL::text AS ornek
       FROM k JOIN degisiklik_yonetimi_talep t ON jsonb_path_exists(t.cevaplar, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Değişiklik talebi etkisi' AS kayit, 'olasi' AS tur, count(*)::int AS adet, NULL::text AS ornek
       FROM k JOIN degisiklik_yonetimi_talep t ON jsonb_path_exists(t.etki, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no`,
    [...malzemeKartiIzParametreleri(kartlar), MALZEME_KARTI_IZ_YOLU],
  );
}

/* ---------------- Değişiklikler listesi (3908) ---------------- */

const aramaKalibi = (ara: string | undefined): string | null => ara?.replace(/[\\%_]/g, '\\$&') ?? null;

export interface ListeTalebi extends AcikTalepGorevi { acilisTarihi: string }

// Emir açılmış talep listede emrin içindedir; burada yalnız emirsiz talepler gelir. Son adım yoksa açılış günü.
export function listeTalepleri(db: Db, kapsam: ListeKapsami, ara: string | undefined): Promise<ListeTalebi[]> {
  return db.sorgu<ListeTalebi>(
    `SELECT t.id, t.no, t.baslik, t.sinif, t.aciliyet, t.durum, t.acan_kisi_id AS "acanKisiId", (t.acilis::date)::text AS "acilisTarihi",
            coalesce((SELECT max(g.zaman)::date FROM degisiklik_yonetimi_gecmis g WHERE g.talep_id = t.id), t.acilis::date)::text AS "sonAdim"
       FROM degisiklik_yonetimi_talep t
      WHERE t.durum <> 'emir_acildi' AND ${kapsamKosulu(kapsam, TALEP_ACIK)}
        AND ($1::text IS NULL OR t.no ILIKE '%' || $1 || '%' OR t.baslik ILIKE '%' || $1 || '%')`,
    [aramaKalibi(ara)],
  );
}

export interface ListeEmri extends AcikEmirGorevi, EmirSatiri { ecnVar: boolean }

export function listeEmirleri(db: Db, kapsam: ListeKapsami, ara: string | undefined, mrbKodlari: readonly string[]): Promise<ListeEmri[]> {
  return db.sorgu<ListeEmri>(
    `SELECT ${EMIR_SECIMI},
            coalesce((SELECT max(g.zaman)::date FROM degisiklik_yonetimi_gecmis g WHERE g.emir_id = e.id), e.acilis::date)::text AS "sonAdim",
            (SELECT count(*)::int FROM degisiklik_yonetimi_karar k
              WHERE k.emir_id = e.id AND k.verilen_kod IS NULL AND NOT (k.mod = 'mrb' OR k.onerilen_kod = ANY($2::text[]))) AS "bekleyenKarar",
            (SELECT count(*)::int FROM degisiklik_yonetimi_karar k
              WHERE k.emir_id = e.id AND k.verilen_kod IS NULL AND (k.mod = 'mrb' OR k.onerilen_kod = ANY($2::text[]))) AS "bekleyenMrb",
            (SELECT count(*)::int FROM degisiklik_yonetimi_ilk_parca f WHERE f.emir_id = e.id AND f.durum = 'bekliyor') AS "bekleyenFai",
            ARRAY(SELECT y.bolum FROM degisiklik_yonetimi_ecn_teyidi y WHERE y.emir_id = e.id AND y.uygulandi IS NULL ORDER BY y.id) AS "ecnBekleyen",
            ARRAY(SELECT y.bolum FROM degisiklik_yonetimi_ecn_teyidi y
                   WHERE y.emir_id = e.id AND y.uygulandi IS NULL AND y.okundu IS NOT NULL ORDER BY y.id) AS "ecnOkunan",
            EXISTS (SELECT 1 FROM degisiklik_yonetimi_ecn_teyidi y WHERE y.emir_id = e.id) AS "ecnVar"
       FROM ${EMIR_KAYNAGI}
      WHERE ${kapsamKosulu(kapsam, EMIR_ACIK)}
        AND ($1::text IS NULL OR e.no ILIKE '%' || $1 || '%' OR e.baslik ILIKE '%' || $1 || '%')`,
    [aramaKalibi(ara), mrbKodlari],
  );
}

export interface ListeOgesi extends OgeSatiri { emirId: number; malzemeId: number }

export async function emirlerinKalemOgeleri(db: Db, emirIdleri: readonly number[]): Promise<{ kalemler: { emirId: number; malzemeId: number }[]; ogeler: ListeOgesi[] }> {
  if (emirIdleri.length === 0) return { kalemler: [], ogeler: [] };
  const kalemler = await db.sorgu<{ emirId: number; malzemeId: number }>(
    `SELECT emir_id AS "emirId", malzeme_id AS "malzemeId" FROM degisiklik_yonetimi_emir_kalemi WHERE emir_id = ANY($1::int[]) ORDER BY emir_id, sira`,
    [emirIdleri],
  );
  const ogeler = await db.sorgu<ListeOgesi>(
    `SELECT k.emir_id AS "emirId", k.malzeme_id AS "malzemeId", o.kalem_id AS "kalemId", o.tur,
            o.eski_revizyon_id AS "eskiRevizyonId", o.yeni_revizyon_id AS "yeniRevizyonId", ${OGE_SURUMLERI}
       FROM degisiklik_yonetimi_emir_ogesi o JOIN degisiklik_yonetimi_emir_kalemi k ON k.id = o.kalem_id
      WHERE k.emir_id = ANY($1::int[]) ORDER BY k.emir_id, k.sira, o.tur, o.id`,
    [emirIdleri],
  );
  return { kalemler, ogeler };
}

// 3908: revizyon, yayına girmiş (karar ve sonrası) bir ECO kaleminde bu parçanın bu türdeki yeni revizyonu mu.
// NC öğesinde sürüm de verilirse yalnız o sürümü getiren öğe sayılır (3998).
export async function yayindakiEcoOgesiVarMi(db: Db, g: { tur: OgeTuru; malzemeId: number; revizyonId: number; yeniSurum?: number | null }): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM degisiklik_yonetimi_emir_ogesi o
         JOIN degisiklik_yonetimi_emir_kalemi k ON k.id = o.kalem_id
         JOIN degisiklik_yonetimi_emir e ON e.id = k.emir_id
        WHERE o.tur = $1 AND k.malzeme_id = $2 AND o.yeni_revizyon_id = $3 AND ($4::int IS NULL OR o.yeni_surum = $4)
          AND e.durum IN ('karar', 'uygulamada', 'dogrulama', 'kapandi')
     ) AS var`,
    [g.tur, g.malzemeId, g.revizyonId, g.yeniSurum ?? null],
  ))?.var ?? false;
}
