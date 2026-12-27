import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type {
  AlanGovdesi, BirimDurumu, BirimOlayi, BirimOlayKaydi, HurdaYazilmamaNedeni, MarkalamaAlani, MarkalamaBirimi, SayacKapsami,
} from '#paylasilan/sozlesme/markalama.ts';
import type { KayitIziHam } from '../kisiler/disari.ts';
import { malzemeKartiIzParametreleri, type MalzemeKartiAnahtari, type MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';

export interface TanimSatiri {
  id: number;
  malzemeId: number;
  opNo: number;
  operasyonId: number | null;
  uretimEmriId: number | null;
  cizimRevizyonKodu: string | null;
  seriSablonu: string;
  sayacKapsami: SayacKapsami;
  baslangicSirasi: number;
  dogrulama: boolean;
  aktif: boolean;
  modelBelgeId: number | null;
  modelRevizyon: string | null;
  surum: number;
  degismeZamani: string;
}

const TANIM_SUTUNLARI = `id, malzeme_id AS "malzemeId", op_no AS "opNo", operasyon_id AS "operasyonId", uretim_emri_id AS "uretimEmriId",
  cizim_revizyon_kodu AS "cizimRevizyonKodu", seri_sablonu AS "seriSablonu", sayac_kapsami AS "sayacKapsami",
  baslangic_sirasi AS "baslangicSirasi", dogrulama, aktif, model_belge_id AS "modelBelgeId", model_revizyon AS "modelRevizyon", surum,
  ${zamanMetni('degisme_zamani')} AS "degismeZamani"`;

export function tanimlariOku(db: Db, malzemeId: number | null): Promise<TanimSatiri[]> {
  return db.sorgu<TanimSatiri>(
    `SELECT ${TANIM_SUTUNLARI} FROM markalama_tanimi WHERE ($1::int IS NULL OR malzeme_id = $1) ORDER BY malzeme_id, op_no, uretim_emri_id NULLS LAST, cizim_revizyon_kodu NULLS LAST, id`,
    [malzemeId],
  );
}

export function tanimOku(db: Db, id: number): Promise<TanimSatiri | null> {
  return db.tek<TanimSatiri>(`SELECT ${TANIM_SUTUNLARI} FROM markalama_tanimi WHERE id = $1`, [id]);
}

export interface TanimYazimi {
  seriSablonu: string;
  sayacKapsami: SayacKapsami;
  baslangicSirasi: number;
  dogrulama: boolean;
  modelBelgeId: number | null;
  modelRevizyon: string | null;
}

export interface TanimAnahtari { uretimEmriId: number | null; cizimRevizyonKodu: string | null }

// Operasyonu bilinen tanımda op_no operasyonun kayıtlı numarasıdır (eski (malzeme, op_no) tetikleyicisi aynı kimliği bulur) ve aynı
// operasyonun aynı emir ve revizyonlu ikinci tanımı numara yeniden dizilmiş olsa da eklenmez (null döner). Yürürlükte rotası olmayan
// malzemede numara olduğu gibi yazılır. Revizyon kodu tekil dizinle aynı biçimde (büyük harf, kırpılmış) karşılaştırılır.
export async function tanimEkle(
  db: Db, malzemeId: number, opNo: number, operasyon: { id: number; kayitliOpNo: number } | null, anahtar: TanimAnahtari, y: TanimYazimi, kisiId: number,
): Promise<number | null> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO markalama_tanimi (malzeme_id, op_no, seri_sablonu, sayac_kapsami, baslangic_sirasi, dogrulama, model_belge_id,
       model_revizyon, degistiren_kisi_id, uretim_emri_id, cizim_revizyon_kodu)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $11, $12
      WHERE $10::int IS NULL OR NOT EXISTS (
        SELECT 1 FROM markalama_tanimi WHERE operasyon_id = $10 AND uretim_emri_id IS NOT DISTINCT FROM $11::int
           AND coalesce(upper(btrim(cizim_revizyon_kodu)), '') = coalesce(upper(btrim($12::text)), ''))
     RETURNING id`,
    [malzemeId, operasyon?.kayitliOpNo ?? opNo, y.seriSablonu, y.sayacKapsami, y.baslangicSirasi, y.dogrulama, y.modelBelgeId, y.modelRevizyon, kisiId,
      operasyon?.id ?? null, anahtar.uretimEmriId, anahtar.cizimRevizyonKodu],
  );
  return satir?.id ?? null;
}

// Sürüm tutmazsa satır dönmez; çağıran surumluGuncelle ile 404/409 ayırır.
export function tanimGuncelle(db: Db, id: number, y: TanimYazimi & { surum: number }, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE markalama_tanimi
        SET seri_sablonu = $2, sayac_kapsami = $3, baslangic_sirasi = $4, dogrulama = $5, model_belge_id = $6, model_revizyon = $7,
            degistiren_kisi_id = $8, degisme_zamani = now(), surum = surum + 1
      WHERE id = $1 AND surum = $9
      RETURNING id`,
    [id, y.seriSablonu, y.sayacKapsami, y.baslangicSirasi, y.dogrulama, y.modelBelgeId, y.modelRevizyon, kisiId, y.surum],
  );
}

// Sürüm tutmazsa satır dönmez; çağıran surumluGuncelle ile 404/409 ayırır.
export function tanimAktiflikYaz(db: Db, id: number, aktif: boolean, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE markalama_tanimi SET aktif = $2, degistiren_kisi_id = $3, degisme_zamani = now(), surum = surum + 1
      WHERE id = $1 AND surum = $4 RETURNING id`,
    [id, aktif, kisiId, surum],
  );
}

export async function tanimVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM markalama_tanimi WHERE id = $1', [id])) !== null;
}

// Yazılan sürümün değişmez kaydı (3998-6): yazımdan hemen sonra tanımın bugünkü hâli markalarıyla donar. İçerik biçimi göç
// 20261201082000'deki doldurmayla aynıdır; aynı sürüm ikinci kez yazılmaz (tekil kısıt, ON CONFLICT ile sessizce geçer).
export async function tanimSurumuYaz(db: Db, tanimId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO markalama_tanimi_surumu (tanim_id, surum, malzeme_id, op_no, yazan_kisi_id, zaman, icerik)
     SELECT t.id, t.surum, t.malzeme_id, t.op_no, t.degistiren_kisi_id, t.degisme_zamani, jsonb_build_object(
         'bicim', 1,
         'tanim', jsonb_build_object('opNo', t.op_no, 'operasyonId', t.operasyon_id, 'uretimEmriId', t.uretim_emri_id,
           'cizimRevizyonKodu', t.cizim_revizyon_kodu, 'seriSablonu', t.seri_sablonu, 'sayacKapsami', t.sayac_kapsami,
           'baslangicSirasi', t.baslangic_sirasi, 'dogrulama', t.dogrulama, 'aktif', t.aktif,
           'modelBelgeId', t.model_belge_id, 'modelRevizyon', t.model_revizyon),
         'alanlar', coalesce((SELECT jsonb_agg(jsonb_build_object('sira', a.sira, 'ad', a.ad, 'icerik', a.icerik, 'sabitMetin', a.sabit_metin,
             'kodTuru', a.kod_turu, 'yontem', a.yontem, 'yaziYuksekligiMm', a.yazi_yuksekligi_mm::text, 'yaziDerinligiMm', a.yazi_derinligi_mm::text,
             'yaziTipi', a.yazi_tipi, 'program', a.program, 'yuzey', a.yuzey,
             'yer', CASE WHEN a.merkez_x IS NULL THEN NULL ELSE jsonb_build_object(
               'merkez', jsonb_build_array(a.merkez_x::text, a.merkez_y::text, a.merkez_z::text),
               'normal', jsonb_build_array(a.normal_x::text, a.normal_y::text, a.normal_z::text),
               'enMm', a.en_mm::text, 'boyMm', a.boy_mm::text, 'aciDerece', a.aci_derece::text) END) ORDER BY a.sira)
           FROM markalama_alani a WHERE a.tanim_id = t.id), '[]'::jsonb))
       FROM markalama_tanimi t WHERE t.id = $1
     ON CONFLICT (tanim_id, surum) DO NOTHING`,
    [tanimId]);
}

// Listenin izi yazılan sürümlerden: ilk sürüm açan, sonuncusu düzenleyendir. İlk sürümü kayıtlı olmayan eski tanımda açan bilinmez.
export function tanimIzleri(db: Db, tanimIdleri: readonly number[]): Promise<(KayitIziHam & { id: number })[]> {
  return db.sorgu(
    `SELECT t.id, ilk.yazan_kisi_id AS "acanId", ${zamanMetni('ilk.zaman')} AS acilis,
            CASE WHEN t.surum > 1 THEN t.degistiren_kisi_id END AS "duzenleyenId",
            CASE WHEN t.surum > 1 THEN ${zamanMetni('t.degisme_zamani')} END AS duzenleme
       FROM markalama_tanimi t LEFT JOIN markalama_tanimi_surumu ilk ON ilk.tanim_id = t.id AND ilk.surum = 1
      WHERE t.id = ANY($1::int[])`, [tanimIdleri],
  );
}

// Son iki sürümün donmuş içeriği, yeni önce.
export interface TanimSurumIcerigi {
  tanim: { opNo: number; operasyonId: number | null; sayacKapsami: string; modelBelgeId: number | null; modelRevizyon: string | null } & Record<string, unknown>;
  alanlar: ({
    sira: number; ad: string; icerik: string; kodTuru: string; yontem: string; yaziTipi: string | null; yer: { merkez: string[]; normal: string[]; enMm: string; boyMm: string; aciDerece: string } | null;
  } & Record<string, unknown>)[];
}
export function sonTanimSurumleri(db: Db, tanimId: number): Promise<{ surum: number; opNo: number; icerik: TanimSurumIcerigi }[]> {
  return db.sorgu('SELECT surum, op_no AS "opNo", icerik FROM markalama_tanimi_surumu WHERE tanim_id = $1 ORDER BY surum DESC LIMIT 2', [tanimId]);
}

// Parçanın markalama tanımlarının kayıtlı sürümleri (yeni önce). Op no yazıldığı numaradır; bugünkü numara için operasyon kimliği verilir.
export interface MarkalamaSurumKaydi {
  tanimId: number; surum: number; opNo: number; operasyonId: number | null; uretimEmriId: number | null; cizimRevizyonKodu: string | null;
  aktif: boolean; alanSayisi: number; yazanKisiId: number; zaman: string; guncel: boolean;
}

export function parcaninMarkalamaSurumleri(db: Db, malzemeId: number): Promise<MarkalamaSurumKaydi[]> {
  return db.sorgu<MarkalamaSurumKaydi>(
    `SELECT s.tanim_id AS "tanimId", s.surum, s.op_no AS "opNo", (s.icerik -> 'tanim' ->> 'operasyonId')::int AS "operasyonId",
            (s.icerik -> 'tanim' ->> 'uretimEmriId')::int AS "uretimEmriId", s.icerik -> 'tanim' ->> 'cizimRevizyonKodu' AS "cizimRevizyonKodu",
            (s.icerik -> 'tanim' ->> 'aktif')::boolean AS aktif, jsonb_array_length(s.icerik -> 'alanlar') AS "alanSayisi",
            s.yazan_kisi_id AS "yazanKisiId", ${zamanMetni('s.zaman')} AS zaman, s.surum = t.surum AS guncel
       FROM markalama_tanimi_surumu s JOIN markalama_tanimi t ON t.id = s.tanim_id
      WHERE s.malzeme_id = $1 ORDER BY s.op_no, s.tanim_id, s.surum DESC`,
    [malzemeId]);
}

interface AlanSatiri extends Omit<MarkalamaAlani, 'yer'> {
  tanimId: number;
  mx: number | null; my: number | null; mz: number | null;
  nx: number | null; ny: number | null; nz: number | null;
  en: number | null; boy: number | null; aci: number | null;
}

export async function alanlariOku(db: Db, tanimIdleri: readonly number[]): Promise<Map<number, MarkalamaAlani[]>> {
  const sonuc = new Map<number, MarkalamaAlani[]>();
  if (tanimIdleri.length === 0) return sonuc;
  const satirlar = await db.sorgu<AlanSatiri>(
    `SELECT tanim_id AS "tanimId", sira, ad, icerik, sabit_metin AS "sabitMetin", kod_turu AS "kodTuru", yontem,
            yazi_yuksekligi_mm::float8 AS "yaziYuksekligiMm",
            yazi_derinligi_mm::float8 AS "yaziDerinligiMm", yazi_tipi AS "yaziTipi", program, yuzey,
            merkez_x::float8 AS mx, merkez_y::float8 AS my, merkez_z::float8 AS mz,
            normal_x::float8 AS nx, normal_y::float8 AS ny, normal_z::float8 AS nz,
            en_mm::float8 AS en, boy_mm::float8 AS boy, aci_derece::float8 AS aci
       FROM markalama_alani WHERE tanim_id = ANY($1::int[]) ORDER BY tanim_id, sira`,
    [[...new Set(tanimIdleri)]],
  );
  for (const s of satirlar) {
    const yer = s.mx === null ? null : {
      merkez: [s.mx, s.my ?? 0, s.mz ?? 0] as [number, number, number],
      normal: [s.nx ?? 0, s.ny ?? 0, s.nz ?? 0] as [number, number, number],
      enMm: s.en ?? 0, boyMm: s.boy ?? 0, aciDerece: s.aci ?? 0,
    };
    const liste = sonuc.get(s.tanimId) ?? [];
    liste.push({
      sira: s.sira, ad: s.ad, icerik: s.icerik, sabitMetin: s.sabitMetin, kodTuru: s.kodTuru, yontem: s.yontem,
      yaziYuksekligiMm: s.yaziYuksekligiMm,
      yaziDerinligiMm: s.yaziDerinligiMm, yaziTipi: s.yaziTipi, program: s.program, yuzey: s.yuzey, yer,
    });
    sonuc.set(s.tanimId, liste);
  }
  return sonuc;
}

// Markalar tanımla birlikte bütün olarak yazılır; ana satırın sürümü çağıranın güncellemesiyle artar.
export async function alanlariYaz(db: Db, tanimId: number, alanlar: readonly AlanGovdesi[]): Promise<void> {
  await db.sorgu('DELETE FROM markalama_alani WHERE tanim_id = $1', [tanimId]);
  for (const [i, a] of alanlar.entries()) {
    const y = a.yer;
    await db.sorgu(
      `INSERT INTO markalama_alani (tanim_id, sira, ad, icerik, sabit_metin, kod_turu, yontem, yazi_yuksekligi_mm, yazi_derinligi_mm, yazi_tipi,
         program, yuzey, merkez_x, merkez_y, merkez_z, normal_x, normal_y, normal_z, en_mm, boy_mm, aci_derece)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
      [tanimId, i + 1, a.ad, a.icerik, a.sabitMetin, a.kodTuru, a.yontem, a.yaziYuksekligiMm, a.yaziDerinligiMm, a.yaziTipi, a.program, a.yuzey,
        y?.merkez[0] ?? null, y?.merkez[1] ?? null, y?.merkez[2] ?? null, y?.normal[0] ?? null, y?.normal[1] ?? null, y?.normal[2] ?? null,
        y?.enMm ?? null, y?.boyMm ?? null, y?.aciDerece ?? null],
    );
  }
}

// Sayaç tek satırda artar; ilk numara tanımın başlangıç sırasıdır. Satır kilidi aynı kapsamdaki eşzamanlı markalamayı sıraya koyar.
export async function sayaciArtir(db: Db, malzemeId: number, anahtar: string, baslangic: number): Promise<number> {
  const satir = await db.tek<{ sira: number }>(
    `INSERT INTO markalama_sayaci (malzeme_id, kapsam_anahtari, son_sira) VALUES ($1, $2, $3)
     ON CONFLICT (malzeme_id, kapsam_anahtari) DO UPDATE SET son_sira = markalama_sayaci.son_sira + 1
     RETURNING son_sira AS sira`,
    [malzemeId, anahtar, baslangic],
  );
  if (satir === null) throw new Error('markalama_sayaci artırılamadı');
  return satir.sira;
}

// Sayaç yalnız ileri alınır: aynı anda verilen numara sayacı zaten geçtiyse dokunulmaz.
export async function sayaciIlerlet(db: Db, malzemeId: number, anahtar: string, sonSira: number): Promise<void> {
  await db.sorgu(
    'UPDATE markalama_sayaci SET son_sira = $3 WHERE malzeme_id = $1 AND kapsam_anahtari = $2 AND son_sira < $3',
    [malzemeId, anahtar, sonSira],
  );
}

export async function sonSira(db: Db, malzemeId: number, anahtar: string): Promise<number | null> {
  return (await db.tek<{ sira: number }>(
    'SELECT son_sira AS sira FROM markalama_sayaci WHERE malzeme_id = $1 AND kapsam_anahtari = $2', [malzemeId, anahtar],
  ))?.sira ?? null;
}

const BIRIM_SUTUNLARI = `id, seri_no AS "seriNo", tanim_id AS "tanimId", malzeme_id AS "malzemeId", uretim_emri_id AS "uretimEmriId",
  istasyon_id AS "istasyonId", durum, ${zamanMetni('dogrulama_zamani')} AS "dogrulamaZamani", surum, ${zamanMetni('zaman')} AS zaman`;

export interface BirimYazimi {
  seriNo: string;
  tanimId: number;
  malzemeId: number;
  uretimEmriId: number;
  istasyonId: number | null;
  sira: number;
  durum: BirimDurumu;
  // Hatalı markalamanın hurdasının yazıldığı iş emri.
  hurdaIsEmriId: number | null;
}

export async function birimEkle(db: Db, y: BirimYazimi, kisiId: number): Promise<MarkalamaBirimi> {
  const satir = await db.tek<MarkalamaBirimi>(
    `INSERT INTO markalama_birimi (seri_no, tanim_id, malzeme_id, uretim_emri_id, istasyon_id, sira, durum, kisi_id, hurda_is_emri_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${BIRIM_SUTUNLARI}`,
    [y.seriNo, y.tanimId, y.malzemeId, y.uretimEmriId, y.istasyonId, y.sira, y.durum, kisiId, y.hurdaIsEmriId],
  );
  if (satir === null) throw new Error('markalama_birimi eklenemedi');
  return satir;
}

export function birimOku(db: Db, id: number, kilitle = false): Promise<MarkalamaBirimi | null> {
  return db.tek<MarkalamaBirimi>(`SELECT ${BIRIM_SUTUNLARI} FROM markalama_birimi WHERE id = $1${kilitle ? ' FOR UPDATE' : ''}`, [id]);
}

export function seridenBirimOku(db: Db, seriNo: string, kilitle = false): Promise<MarkalamaBirimi | null> {
  return db.tek<MarkalamaBirimi>(
    `SELECT ${BIRIM_SUTUNLARI} FROM markalama_birimi WHERE seri_no = $1${kilitle ? ' FOR UPDATE' : ''}`, [seriNo],
  );
}

// Seri no parçası büyük-küçük harften bağımsız, numaranın içinde aranır; okutulan tam numara önde gelir.
const likeKacir = (q: string): string => q.replace(/[\\%_]/g, (c) => `\\${c}`);

export function birimleriOku(
  db: Db, s: { seriNo: string | null; emirId: number | null; tanimId: number | null; durum: BirimDurumu | null }, sinir: number,
): Promise<MarkalamaBirimi[]> {
  return db.sorgu<MarkalamaBirimi>(
    `SELECT ${BIRIM_SUTUNLARI} FROM markalama_birimi
      WHERE ($1::text IS NULL OR upper(seri_no) LIKE $2) AND ($3::int IS NULL OR uretim_emri_id = $3) AND ($4::text IS NULL OR durum = $4)
        AND ($5::int IS NULL OR tanim_id = $5)
      ORDER BY (upper(seri_no) = upper($1)) DESC NULLS LAST, id DESC LIMIT $6`,
    [s.seriNo, s.seriNo === null ? null : `%${likeKacir(s.seriNo.toUpperCase())}%`, s.emirId, s.durum, s.tanimId, sinir],
  );
}

// ECO kapanışı (4944): emir başına hurda dışı serilerin sıra aralığı, verilen andan öncesi ve sonrası ayrı satır.
export interface EmirSeriOzeti {
  uretimEmriId: number; sonra: boolean; enKucukSira: number; enBuyukSira: number; saglamEnBuyukSira: number | null; malzemeSayaci: boolean;
}
export async function emirSeriOzetleri(db: Db, emirler: readonly { uretimEmriId: number; esik: string }[]): Promise<EmirSeriOzeti[]> {
  if (emirler.length === 0) return [];
  return db.sorgu<EmirSeriOzeti>(
    `SELECT b.uretim_emri_id AS "uretimEmriId", b.zaman >= g.esik AS sonra, min(b.sira) AS "enKucukSira", max(b.sira) AS "enBuyukSira",
            max(b.sira) FILTER (WHERE b.durum = 'saglam') AS "saglamEnBuyukSira", bool_and(t.sayac_kapsami = 'malzeme') AS "malzemeSayaci"
       FROM unnest($1::int[], $2::timestamptz[]) AS g(emir_id, esik)
       JOIN markalama_birimi b ON b.uretim_emri_id = g.emir_id AND b.durum <> 'hurda'
       JOIN markalama_tanimi t ON t.id = b.tanim_id
      GROUP BY 1, 2 ORDER BY 1, 2`,
    [emirler.map((e) => e.uretimEmriId), emirler.map((e) => e.esik)],
  );
}

const ACIKLAMA_METNI = "CASE WHEN o.olay = 'yeniden_yazildi' THEN 'Yeniden yazıldı: ' || o.aciklama ELSE o.aciklama END";
// Markalayan ve birimin açıklamaları (gerekçe, yeniden yazım nedeni, hurda ya da red notu) yazılış sırasıyla.
export function birimIzleri(db: Db, idler: readonly number[]): Promise<{ birimId: number; kisiId: number; aciklama: string | null }[]> {
  return idler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.id AS "birimId", b.kisi_id AS "kisiId",
        (SELECT string_agg(${ACIKLAMA_METNI}, ' · ' ORDER BY o.id) FROM markalama_birim_olayi o WHERE o.birim_id = b.id AND o.aciklama IS NOT NULL) AS aciklama
       FROM markalama_birimi b WHERE b.id = ANY($1::int[])`, [[...idler]]);
}
// Emir ve tanım başına markalayanlar ve yazılmış açıklamalar; ikisi de ilk geçtiği sıradadır.
export function grupIzleri(db: Db, emirIdleri: readonly number[]): Promise<{ uretimEmriId: number; tanimId: number; kisiler: number[]; aciklamalar: string[] }[]> {
  return emirIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.uretim_emri_id AS "uretimEmriId", b.tanim_id AS "tanimId",
        (SELECT array_agg(k.kisi_id ORDER BY k.ilk) FROM (SELECT x.kisi_id, min(x.id) AS ilk FROM markalama_birimi x
           WHERE x.uretim_emri_id = b.uretim_emri_id AND x.tanim_id = b.tanim_id GROUP BY x.kisi_id) k) AS kisiler,
        COALESCE((SELECT array_agg(a.aciklama ORDER BY a.ilk) FROM (SELECT ${ACIKLAMA_METNI} AS aciklama, min(o.id) AS ilk FROM markalama_birim_olayi o JOIN markalama_birimi x ON x.id = o.birim_id
           WHERE x.uretim_emri_id = b.uretim_emri_id AND x.tanim_id = b.tanim_id AND o.aciklama IS NOT NULL GROUP BY 1) a), '{}') AS aciklamalar
       FROM (SELECT DISTINCT uretim_emri_id, tanim_id FROM markalama_birimi WHERE uretim_emri_id = ANY($1::int[])) b`, [[...emirIdleri]]);
}

// Genel arama: seri noda geçen birimler, tam eşleşme ve baştan eşleşme önde. Seri yalnız markalanabilir ASCII'dir;
// sadeleştirme gerekmez, büyük harfe çevrilir.
export function seriKayitAra(db: Db, q: string, sinir: number): Promise<{ id: number; seriNo: string; durum: BirimDurumu; uretimEmriId: number }[]> {
  const u = q.toUpperCase();
  return db.sorgu<{ id: number; seriNo: string; durum: BirimDurumu; uretimEmriId: number }>(
    `SELECT id, seri_no AS "seriNo", durum, uretim_emri_id AS "uretimEmriId" FROM markalama_birimi
      WHERE upper(seri_no) LIKE $2
      ORDER BY (upper(seri_no) = $1) DESC, (upper(seri_no) LIKE $3) DESC, id DESC LIMIT $4`,
    [u, `%${likeKacir(u)}%`, `${likeKacir(u)}%`, sinir],
  );
}

export function birimDurumuYaz(db: Db, id: number, durum: BirimDurumu): Promise<MarkalamaBirimi | null> {
  return db.tek<MarkalamaBirimi>(
    `UPDATE markalama_birimi SET durum = $2, surum = surum + 1 WHERE id = $1 RETURNING ${BIRIM_SUTUNLARI}`, [id, durum],
  );
}

export function birimDogrulandi(db: Db, id: number): Promise<MarkalamaBirimi | null> {
  return db.tek<MarkalamaBirimi>(
    `UPDATE markalama_birimi SET dogrulama_zamani = now(), surum = surum + 1 WHERE id = $1 RETURNING ${BIRIM_SUTUNLARI}`, [id],
  );
}

// Marka değişti: önceki okutma yeni yazımı doğrulamaz.
export function birimYenidenYazildi(db: Db, id: number): Promise<MarkalamaBirimi | null> {
  return db.tek<MarkalamaBirimi>(
    `UPDATE markalama_birimi SET dogrulama_zamani = NULL, surum = surum + 1 WHERE id = $1 RETURNING ${BIRIM_SUTUNLARI}`, [id],
  );
}

export async function olayYaz(
  db: Db, birimId: number, olay: BirimOlayi, kisiId: number, ek: { hurdaNedeniId?: number | null; aciklama?: string | null } = {},
): Promise<void> {
  await db.sorgu(
    'INSERT INTO markalama_birim_olayi (birim_id, olay, hurda_nedeni_id, aciklama, kisi_id) VALUES ($1, $2, $3, $4, $5)',
    [birimId, olay, ek.hurdaNedeniId ?? null, ek.aciklama ?? null, kisiId],
  );
}

export function olaylariOku(db: Db, birimId: number): Promise<Omit<BirimOlayKaydi, 'hurdaNedeni' | 'kisiAd'>[]> {
  return db.sorgu<Omit<BirimOlayKaydi, 'hurdaNedeni' | 'kisiAd'>>(
    `SELECT id::int AS id, olay, hurda_nedeni_id AS "hurdaNedeniId", aciklama, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman
       FROM markalama_birim_olayi WHERE birim_id = $1 ORDER BY id`,
    [birimId],
  );
}

export async function emirSayilari(
  db: Db, emirId: number, tanimId: number | null,
): Promise<{ durum: BirimDurumu; adet: number; dogrulanan: number }[]> {
  return db.sorgu<{ durum: BirimDurumu; adet: number; dogrulanan: number }>(
    `SELECT durum, count(*)::int AS adet, count(dogrulama_zamani)::int AS dogrulanan
       FROM markalama_birimi WHERE uretim_emri_id = $1 AND ($2::int IS NULL OR tanim_id = $2) GROUP BY durum`,
    [emirId, tanimId],
  );
}

export async function verilenSeriler(db: Db, emirId: number, tanimIdleri: readonly number[]): Promise<{ verilen: number; iyi: number }> {
  return (await db.tek<{ verilen: number; iyi: number }>(
    `SELECT count(*)::int AS verilen, count(*) FILTER (WHERE durum <> 'hurda')::int AS iyi
       FROM markalama_birimi WHERE uretim_emri_id = $1 AND tanim_id = ANY($2::int[])`,
    [emirId, tanimIdleri],
  )) ?? { verilen: 0, iyi: 0 };
}

// Emrin hurda birimleri. eskiHatali: iş emri bağı tutulmadan önce hatalı markalanıp nedeniyle emrin hurdasına yazılmış; bağı da nedeni de
// boş olan ötekiler emre hiç yazılmamış eski kayıttır.
export interface HurdaBirimi {
  id: number; seriNo: string; tanimId: number; malzemeId: number; isEmriId: number | null; ayniBirimId: number | null; yazilmamaNedeni: HurdaYazilmamaNedeni | null; eskiHatali: boolean;
}
export function hurdaBirimleri(db: Db, emirId: number): Promise<HurdaBirimi[]> {
  return db.sorgu<HurdaBirimi>(
    `SELECT b.id, b.seri_no AS "seriNo", b.tanim_id AS "tanimId", b.malzeme_id AS "malzemeId", b.hurda_is_emri_id AS "isEmriId",
            b.hurda_ayni_birim_id AS "ayniBirimId", b.hurda_yazilmama_nedeni AS "yazilmamaNedeni",
            b.hurda_is_emri_id IS NULL AND b.hurda_yazilmama_nedeni IS NULL
              AND EXISTS (SELECT 1 FROM markalama_birim_olayi o WHERE o.birim_id = b.id AND o.olay = 'hatali_markalama')
              AND EXISTS (SELECT 1 FROM markalama_birim_olayi o WHERE o.birim_id = b.id AND o.olay = 'hurda') AS "eskiHatali"
       FROM markalama_birimi b WHERE b.uretim_emri_id = $1 AND b.durum = 'hurda' ORDER BY b.id`,
    [emirId],
  );
}

export function birimiHurdayaAyir(
  db: Db, id: number, h: { isEmriId: number | null; ayniBirimId: number | null; yazilmamaNedeni: HurdaYazilmamaNedeni | null },
): Promise<MarkalamaBirimi | null> {
  return db.tek<MarkalamaBirimi>(
    `UPDATE markalama_birimi SET durum = 'hurda', surum = surum + 1, hurda_is_emri_id = $2, hurda_ayni_birim_id = $3, hurda_yazilmama_nedeni = $4
      WHERE id = $1 RETURNING ${BIRIM_SUTUNLARI}`, [id, h.isEmriId, h.ayniBirimId, h.yazilmamaNedeni],
  );
}

export async function birimiMarkalayan(db: Db, id: number): Promise<number | null> {
  return (await db.tek<{ kisiId: number }>('SELECT kisi_id AS "kisiId" FROM markalama_birimi WHERE id = $1', [id]))?.kisiId ?? null;
}

// Arşivdeki silinmiş malzeme kartlarının bu modüldeki izi (2114c); malzemeler kablolamadan okur.
export async function malzemeKartiIzleri(db: Db, kartlar: readonly MalzemeKartiAnahtari[]): Promise<MalzemeKartiIzi[]> {
  if (kartlar.length === 0) return [];
  return db.sorgu<MalzemeKartiIzi>(
    `WITH k AS (SELECT * FROM unnest($1::int[], $2::text[], $3::text[]) AS k(no, kod, kimlik))
     SELECT k.no, 'Markalama tanımı' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN markalama_tanimi t ON t.malzeme_id = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Markalı birim' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN markalama_birimi t ON t.malzeme_id = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Seri sayacı' AS kayit, 'kesin' AS tur, count(*)::int AS adet, NULL::text AS ornek
       FROM k JOIN markalama_sayaci t ON t.malzeme_id = k.no GROUP BY k.no`,
    [...malzemeKartiIzParametreleri(kartlar)],
  );
}

// 4527: markalanan malzemeler, emir ve tanım başına bir grup. Aralık sıraya göredir; dönem gün sayısıyla (null: sınırsız) ve isteğe bağlı
// seri parçasıyla süzülür. Sayfalama ve emir no araması servistedir (emir no uretim-emirleri'nden gelir); dönüş `sinir`le kesilir.
export interface MarkalamaGrubu {
  uretimEmriId: number; tanimId: number; malzemeId: number; ilkSira: number; sonSira: number; ilkSeri: string; sonSeri: string;
  adet: number; saglam: number; red: number; rework: number; hurda: number; ilkZaman: string; sonZaman: string;
}
export function markalamaGruplari(db: Db, s: { gun: number | null; seri: string | null }, sinir: number): Promise<MarkalamaGrubu[]> {
  return db.sorgu<MarkalamaGrubu>(
    `SELECT uretim_emri_id AS "uretimEmriId", tanim_id AS "tanimId", min(malzeme_id) AS "malzemeId",
        min(sira) AS "ilkSira", max(sira) AS "sonSira",
        (array_agg(seri_no ORDER BY sira))[1] AS "ilkSeri", (array_agg(seri_no ORDER BY sira DESC))[1] AS "sonSeri",
        count(*)::int AS adet, count(*) FILTER (WHERE durum = 'saglam')::int AS saglam, count(*) FILTER (WHERE durum = 'red')::int AS red,
        count(*) FILTER (WHERE durum = 'rework')::int AS rework, count(*) FILTER (WHERE durum = 'hurda')::int AS hurda,
        ${zamanMetni('min(zaman)')} AS "ilkZaman", ${zamanMetni('max(zaman)')} AS "sonZaman"
       FROM markalama_birimi
      WHERE ($1::int IS NULL OR zaman >= now() - make_interval(days => $1::int))
      GROUP BY uretim_emri_id, tanim_id
     HAVING ($2::text IS NULL OR bool_or(upper(seri_no) LIKE $2))
      ORDER BY max(zaman) DESC, uretim_emri_id DESC, tanim_id DESC
      LIMIT $3`,
    [s.gun, s.seri === null ? null : `%${likeKacir(s.seri.toUpperCase())}%`, sinir],
  );
}
