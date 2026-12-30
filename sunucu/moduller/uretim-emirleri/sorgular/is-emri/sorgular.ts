import type { Db } from '#cekirdek/db.ts';
import type { DonusKontrolu, FasonKontrol, FasonTuru } from '#paylasilan/fason-kontrol.ts';
import type { TamMuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';
import type { EmirDurumu, EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimOnculu } from '../../kurallar.ts';
import { DAL_VE_ONCUL, GIZLI_ADIM, ISO, NULLU_ISO, TARIH } from '../ortak/sorgular.ts';
import { adimBirKez, emirBirKez } from '../ortak/denetim-bellegi.ts';

export interface IsEmriSatiri {
  id: number;
  uretimEmriId: number;
  sira: number;
  opNo: number;
  operasyonTipiId: number;
  ad: string;
  makineId: number | null;
  kisiId: number | null;
  fasonFirmaId: number | null;
  // 2874: fason adım, firması henüz seçilmedi (kaynak ve istasyon boş).
  fasonFirmasiz: boolean;
  istasyonId: number | null;
  ayarSuresiDk: string | null;
  birimSureDk: string | null;
  terminGun: number | null;
  bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz';
  devirAdedi: number | null;
  firePayiYuzde: string;
  makineKullanimi: 'tek' | 'paralel';
  enKucukParca: number | null;
  cevrimdeParca: number;
  // 4366: adım bitince ardılın beklediği süre (dk, metin); tezgâh bu sürede boştur.
  beklemeDk: string | null;
  yenidenAyar: boolean;
  talimatSurumu: number | null;
  // 3708: fason adımın kontrol türü (rota adımından kopyalanır) ve kaynağında muayene süresi (saat, metin).
  kontrolTuru: FasonKontrol;
  muayeneSuresiSaat: string | null;
  // 4298: rotadaki dış kontrol adımının (GKK, kaynağında muayene) kopyası; kaynaksız, süresiz, gün beklemeli.
  kontrolDisi: boolean;
  // 4360: rotadaki fason türünün kopyası; boş = dış üretim, yalnız fasonda okunur.
  fasonTuru: FasonTuru | null;
  // 4477: rotadaki dönüş kontrolü (boş = GKK) ve kontrol beklemesi (gün); 'karantina' emirde GKK kararının kabul toplamı (serbest + şartlı).
  donusKontrolu: DonusKontrolu | null;
  kontrolBeklemeGun: number | null;
  gkkKabulAdet: number | null;
  // 5526: rotadan kopyalanan kaynağında muayene tanımı; dolu adım yeni düzendedir.
  muayene: TamMuayeneTanimi | null;
  tur: 'rota' | 'rework' | 'tamir' | 'ek';
  ekAciklama: string | null;
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
  baslama: string | null;
  bitis: string | null;
  saglamAdet: number | null;
  surum: number;
  // 1248 a: dal satırı olmayan iş emrinde ikisi de null (eski kural); satırı olanda onculler dizidir (boş: dal başı).
  dal: string | null;
  onculler: AdimOnculu[] | null;
  // 1257 a: bir mamul için bu adımda işlenen adet; boş 1. Hatalı parçanın kolunda 1 (5069), yazılı değer yaziliCarpan'dadır (kopya onu taşır).
  adetCarpani: number | null;
  yaziliCarpan: number | null;
}

const IS_EMRI = `i.id, i.uretim_emri_id AS "uretimEmriId", i.sira, i.op_no AS "opNo", i.operasyon_tipi_id AS "operasyonTipiId", i.ad,
  i.makine_id AS "makineId", i.kisi_id AS "kisiId", i.fason_firma_id AS "fasonFirmaId", i.fason_firmasiz AS "fasonFirmasiz", i.istasyon_id AS "istasyonId",
  i.ayar_suresi_dk::text AS "ayarSuresiDk", i.birim_sure_dk::text AS "birimSureDk", i.termin_gun AS "terminGun", i.bagimlilik,
  i.devir_adedi AS "devirAdedi", i.fire_payi_yuzde::text AS "firePayiYuzde", i.makine_kullanimi AS "makineKullanimi",
  i.en_kucuk_parca AS "enKucukParca", i.cevrimde_parca AS "cevrimdeParca", i.bekleme_dk::text AS "beklemeDk", i.yeniden_ayar AS "yenidenAyar", i.talimat_surumu AS "talimatSurumu", i.kontrol_turu AS "kontrolTuru", i.muayene_suresi_saat::text AS "muayeneSuresiSaat", i.kontrol_disi AS "kontrolDisi", i.fason_turu AS "fasonTuru", i.donus_kontrolu AS "donusKontrolu", i.kontrol_bekleme_gun AS "kontrolBeklemeGun", i.gkk_kabul_adet AS "gkkKabulAdet",
  CASE WHEN i.muayene_yeri IS NULL THEN NULL ELSE json_build_object('yer', i.muayene_yeri, 'yapan', i.muayene_yapan, 'haberGun', i.muayene_haber_gun, 'belgeler', coalesce(to_json(i.muayene_belgeleri), '[]'::json)) END AS muayene, i.tur, i.ek_aciklama AS "ekAciklama", i.durum,
  ${NULLU_ISO('i.baslama')} AS baslama, ${NULLU_ISO('i.bitis')} AS bitis, i.saglam_adet AS "saglamAdet", i.surum, ${DAL_VE_ONCUL}`;

export function isEmirleriGetir(db: Db, emirIdleri: readonly number[]): Promise<IsEmriSatiri[]> {
  return emirBirKez(db, 'isEmirleriGetir', emirIdleri, () => db.sorgu<IsEmriSatiri>(
    `SELECT ${IS_EMRI} FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = ANY($1::int[]) ORDER BY i.uretim_emri_id, i.sira`,
    [[...emirIdleri]],
  ));
}

export function isEmirleriBul(db: Db, idler: readonly number[]): Promise<IsEmriSatiri[]> {
  return adimBirKez(db, 'isEmirleriBul', idler, () => db.sorgu<IsEmriSatiri>(`SELECT ${IS_EMRI} FROM uretim_emirleri_is_emri i WHERE i.id = ANY($1::int[])`, [[...idler]]));
}

export function isEmriBul(db: Db, id: number, kilit = false): Promise<IsEmriSatiri | null> {
  return db.tek<IsEmriSatiri>(`SELECT ${IS_EMRI} FROM uretim_emirleri_is_emri i WHERE i.id = $1${kilit ? ' FOR UPDATE' : ''}`, [id]);
}

// Makine ayrımı denetimi için (393 d): iş emirlerinin emri, emir no'su, op no'su ve durumu.
// 1892 b: iptal edilen emrin iş emirleri 'bekliyor' kalır, canlı plandaki yeri plan yeniden kurulana dek durur; o yer makineyi ayırmaz.
export function isEmriAyrimBilgileri(db: Db, idler: readonly number[]): Promise<{
  id: number; uretimEmriId: number; emirNo: string; opNo: number; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; tur: string; ekAciklama: string | null;
}[]> {
  return db.sorgu(
    `SELECT i.id, i.uretim_emri_id AS "uretimEmriId", e.emir_no AS "emirNo", i.op_no AS "opNo", i.durum, i.tur, i.ek_aciklama AS "ekAciklama"
       FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = ANY($1::int[]) AND e.durum <> 'iptal'`,
    [[...idler]],
  );
}

// Plan için: verilen iş emirlerinden var olanların emir no'su, op no'su, durumu ve fasonda olup olmadığı (silinen iş emri listede yoktur).
export function isEmriVarliklari(db: Db, idler: readonly number[]): Promise<{ id: number; emirNo: string; opNo: number; durum: string; fason: boolean }[]> {
  return db.sorgu(
    `SELECT i.id, e.emir_no AS "emirNo", i.op_no AS "opNo", i.durum, (i.fason_firma_id IS NOT NULL OR i.fason_firmasiz) AS fason
       FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = ANY($1::int[])`,
    [[...idler]],
  );
}

// Verilen emirlerin karar beklediği için görünmeyen adımları (GIZLI_ADIM).
export async function gizliAdimlar(db: Db, emirIdleri: readonly number[]): Promise<Set<number>> {
  if (emirIdleri.length === 0) return new Set();
  const l = await db.sorgu<{ id: number }>(`SELECT i.id FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = ANY($1::int[]) AND ${GIZLI_ADIM('i')}`, [[...new Set(emirIdleri)]]);
  return new Set(l.map((x) => x.id));
}

// CNC kurulum için: açık (planlı ya da başlamış) emirlerin bitmemiş iş emirleri; istasyon süzgecini çağıran yapar.
export interface AcikIsEmri {
  id: number;
  uretimEmriId: number;
  emirNo: string;
  parcaNo: string;
  parcaAd: string;
  adet: number;
  opNo: number;
  ad: string;
  durum: 'bekliyor' | 'calisiyor';
  istasyonId: number | null;
}

const ACIK_IS_EMRI = `SELECT i.id, e.id AS "uretimEmriId", e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd", e.adet,
         i.op_no AS "opNo", i.ad, i.durum, i.istasyon_id AS "istasyonId"
    FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
   WHERE NOT e.arsiv AND NOT e.ust_kayit AND e.durum IN ('planli', 'basladi') AND i.durum IN ('bekliyor', 'calisiyor') AND NOT ${GIZLI_ADIM('i')}`;

export function acikIsEmirleri(db: Db): Promise<AcikIsEmri[]> {
  return db.sorgu<AcikIsEmri>(`${ACIK_IS_EMRI} ORDER BY e.id, i.sira`);
}

export function acikIsEmri(db: Db, isEmriId: number): Promise<AcikIsEmri | null> {
  return db.tek<AcikIsEmri>(`${ACIK_IS_EMRI} AND i.id = $1`, [isEmriId]);
}

// Plan için: açık (planlı ya da başlamış), arşivde olmayan emirlerin bitmemiş, fason olmayan iş emirleri.
export interface PlanEmriBilgisi {
  id: number;
  emirNo: string;
  malzemeNo: number | null;
  adet: number;
  teslim: string | null;
  oncelik: number;
  acilma: string;
  baslangic: string | null;
  kaynakRotaRevizyonId: number | null;
  ustEmirId: number | null;
  bolunmeSira: number | null;
  birlesmeOpNo: number | null;
  emirTuru: EmirTuru;
  durum: EmirDurumu;
  baslamis: boolean;
  siparisSatiriId: number | null;
}

export function planlanacakIsEmirleriGetir(db: Db, taslakDahil: boolean): Promise<(IsEmriSatiri & { emir: PlanEmriBilgisi })[]> {
  return db.sorgu(
    `SELECT ${IS_EMRI}, json_build_object(
              'id', e.id, 'emirNo', e.emir_no, 'malzemeNo', e.malzeme_no, 'adet', e.adet, 'teslim', ${TARIH('e.teslim')},
              'oncelik', e.oncelik, 'acilma', ${ISO('e.acilma')}, 'baslangic', ${TARIH('e.baslangic')}, 'kaynakRotaRevizyonId', e.kaynak_rota_revizyonu_id, 'ustEmirId', e.ust_emir_id,
              'bolunmeSira', e.bolunme_sira, 'birlesmeOpNo', e.birlesme_op_no, 'emirTuru', e.emir_turu, 'durum', e.durum, 'siparisSatiriId', e.siparis_satiri_id,
              'baslamis', EXISTS (SELECT 1 FROM uretim_emirleri_is_emri b WHERE b.uretim_emri_id = e.id AND b.durum <> 'bekliyor')) AS emir
       FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
      WHERE NOT e.arsiv AND NOT e.ust_kayit AND e.malzeme_no IS NOT NULL AND (e.durum IN ('planli', 'basladi') OR ($1 AND e.durum = 'taslak'))
        AND i.durum <> 'tamam' AND i.fason_firma_id IS NULL AND NOT i.fason_firmasiz AND NOT ${GIZLI_ADIM('i')}
      ORDER BY e.id, i.sira`,
    [taslakDahil],
  );
}

// 5217: bitmemiş fason ya da dış kontrol adımı olan, plana giren emirler (planlanacakIsEmirleriGetir ile aynı emir koşulu); iç işi kalmamış
// emir de gelir.
export type DisIsliEmir = Pick<PlanEmriBilgisi, 'id' | 'emirNo' | 'adet' | 'teslim' | 'oncelik' | 'siparisSatiriId'> & { malzemeNo: number; kaynakRotaRevizyonId: number };
export function disIsliEmirler(db: Db, taslakDahil: boolean): Promise<DisIsliEmir[]> {
  return db.sorgu(
    `SELECT e.id, e.emir_no AS "emirNo", e.malzeme_no AS "malzemeNo", e.adet, ${TARIH('e.teslim')} AS teslim, e.oncelik,
            e.kaynak_rota_revizyonu_id AS "kaynakRotaRevizyonId", e.siparis_satiri_id AS "siparisSatiriId"
       FROM uretim_emri e
      WHERE NOT e.arsiv AND NOT e.ust_kayit AND e.malzeme_no IS NOT NULL AND e.kaynak_rota_revizyonu_id IS NOT NULL
        AND (e.durum IN ('planli', 'basladi') OR ($1 AND e.durum = 'taslak'))
        AND EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum NOT IN ('tamam', 'iptal')
                       AND (i.fason_firma_id IS NOT NULL OR i.fason_firmasiz OR i.kontrol_disi) AND NOT ${GIZLI_ADIM('i')})
      ORDER BY e.id`,
    [taslakDahil],
  );
}

export interface IsEmriYazisi {
  sira: number;
  opNo: number;
  operasyonTipiId: number;
  ad: string;
  makineId: number | null;
  kisiId: number | null;
  fasonFirmaId: number | null;
  // 2874: fason adım, firması henüz seçilmedi (kaynak ve istasyon boş).
  fasonFirmasiz?: boolean;
  istasyonId: number | null;
  ayarSuresiDk: string | null;
  birimSureDk: string | null;
  terminGun: number | null;
  bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz';
  devirAdedi: number | null;
  firePayiYuzde: string;
  makineKullanimi: 'tek' | 'paralel';
  enKucukParca: number | null;
  // 3814 a: rota adımından kopyalanır; verilmezse 1 (ek adım, rotasız emir).
  cevrimdeParca?: number;
  // 4366: rota adımından kopyalanır; verilmezse yok (ek adım, rotasız emir).
  beklemeDk?: number | string | null;
  yenidenAyar: boolean;
  talimatSurumu: number | null;
  // 3708: verilmezse GKK (eski çağıran, ek adım).
  kontrolTuru?: FasonKontrol;
  muayeneSuresiSaat?: number | string | null;
  kontrolDisi?: boolean;
  fasonTuru?: FasonTuru | null;
  donusKontrolu?: DonusKontrolu | null;
  kontrolBeklemeGun?: number | null;
  muayene?: TamMuayeneTanimi | null;
  // Yalnız eklemede: verilmezse rota adımıdır. Güncelleme türü değiştirmez.
  tur?: 'rota' | 'rework' | 'tamir' | 'ek';
  ekAciklama?: string | null;
  // 1476: çok katmanlı emirde adımın düğümü (alt parça), rotadaki op numarası ve kök başına adedi; tek katmanlı emirde yok.
  dugum?: { ad: string; malzemeNo: number; kaynakOpNo: number; birimCarpani: string } | null;
  // Rota adımının operasyon kimliği (3250-2); verilen kimlik korunur, verilmezse tetikleyici adımdan çözer.
  operasyonId?: number | null;
  // Kopyalanan adımın parçası asıl adımın sayıldığı revizyonun hâlindedir; yalnız kopyada verilir.
  statuRevizyonId?: number | null;
  // Değerlerin geldiği revizyon; yalnız kopyada verilir.
  degerRevizyonId?: number | null;
}

const IS_EMRI_DEGERLERI = (y: IsEmriYazisi) => [
  y.sira, y.opNo, y.operasyonTipiId, y.ad, y.makineId, y.kisiId, y.fasonFirmaId, y.istasyonId, y.ayarSuresiDk, y.birimSureDk, y.terminGun,
  y.bagimlilik, y.devirAdedi, y.firePayiYuzde, y.makineKullanimi, y.enKucukParca, y.yenidenAyar, y.talimatSurumu, y.fasonFirmasiz ?? false,
];

const MUAYENE_DEGERLERI = (m: TamMuayeneTanimi | null | undefined) => [m?.yer ?? null, m?.yapan ?? null, m?.haberGun ?? null, m == null || m.belgeler.length === 0 ? null : m.belgeler];

export async function isEmriEkle(db: Db, emirId: number, y: IsEmriYazisi): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, makine_id, kisi_id, fason_firma_id, istasyon_id,
       ayar_suresi_dk, birim_sure_dk, termin_gun, bagimlilik, devir_adedi, fire_payi_yuzde, makine_kullanimi, en_kucuk_parca, yeniden_ayar,
       talimat_surumu, fason_firmasiz, tur, ek_aciklama, dugum, dugum_malzeme_id, kaynak_op_no, birim_carpani, operasyon_id, kontrol_turu, muayene_suresi_saat, cevrimde_parca, kontrol_disi, fason_turu, bekleme_dk, donus_kontrolu, kontrol_bekleme_gun, statu_revizyonu_id, deger_revizyonu_id,
       muayene_yeri, muayene_yapan, muayene_haber_gun, muayene_belgeleri)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26::numeric, $27, $28, $29, $30, $31, $32, $33::numeric, $34, $35, $36, $37, $38, $39, $40, $41::text[]) RETURNING id`,
    [emirId, ...IS_EMRI_DEGERLERI(y), y.tur ?? 'rota', y.ekAciklama ?? null,
      y.dugum?.ad ?? null, y.dugum?.malzemeNo ?? null, y.dugum?.kaynakOpNo ?? null, y.dugum?.birimCarpani ?? null, y.operasyonId ?? null, y.kontrolTuru ?? 'gkk', y.muayeneSuresiSaat ?? null, y.cevrimdeParca ?? 1, y.kontrolDisi ?? false, y.fasonTuru ?? null, y.beklemeDk ?? null,
      y.donusKontrolu ?? null, y.kontrolBeklemeGun ?? null, y.statuRevizyonId ?? null, y.degerRevizyonId ?? null, ...MUAYENE_DEGERLERI(y.muayene)],
  );
  if (satir === null) throw new Error('İş emri eklenemedi.');
  return satir.id;
}

// 1248 a: dal satırı silinince öncülleri de gider; iş emri eski kurala döner.
export async function onculleriSil(db: Db, isEmriId: number): Promise<void> {
  await db.sorgu('DELETE FROM uretim_emirleri_is_emri_dali WHERE is_emri_id = $1', [isEmriId]);
}

// 1248 a: iş emrinin dalı ve öncül listesi baştan yazılır; dal satırı iş emrini öncül listeli yapar (liste boşsa dal başıdır).
export async function onculleriYaz(
  db: Db, isEmriId: number, dal: string | null, onculler: readonly AdimOnculu[], adetCarpani: number | null,
): Promise<void> {
  await db.sorgu(
    `INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id, dal, adet_carpani) VALUES ($1, $2, $3)
     ON CONFLICT (is_emri_id) DO UPDATE SET dal = EXCLUDED.dal, adet_carpani = EXCLUDED.adet_carpani`,
    [isEmriId, dal, dal === null ? null : adetCarpani],
  );
  await db.sorgu('DELETE FROM uretim_emirleri_is_emri_onculu WHERE is_emri_id = $1', [isEmriId]);
  for (const o of onculler) {
    await db.sorgu(
      'INSERT INTO uretim_emirleri_is_emri_onculu (is_emri_id, oncul_is_emri_id, tur, devir_adedi) VALUES ($1, $2, $3, $4)',
      [isEmriId, o.id, o.tur, o.devirAdedi],
    );
  }
}

export async function isaretliListeVar(db: Db, isEmriId: number): Promise<boolean> {
  return (await isaretliListeliler(db, [isEmriId])).length > 0;
}
export async function isaretliListeliler(db: Db, isEmriIdleri: readonly number[]): Promise<number[]> {
  return (await db.sorgu<{ id: number }>('SELECT DISTINCT a.is_emri_id AS id FROM emir_adimi a JOIN emir_adimi_olayi o ON o.adim_id = a.id WHERE a.is_emri_id = ANY($1::int[])', [[...isEmriIdleri]])).map((x) => x.id);
}

// Yalnız bekleyen iş emri güncellenir; adayları ve bileşenleri yeniden yazılır (çağıran ekler). Rota adımı hâlâ firmasızken emirde
// seçilmiş firma silinmez (2874).
export async function bekleyenIsEmriniGuncelle(db: Db, id: number, y: IsEmriYazisi): Promise<void> {
  await db.sorgu(
    `UPDATE uretim_emirleri_is_emri SET sira = $2, op_no = $3, operasyon_tipi_id = $4, ad = $5, makine_id = $6, kisi_id = $7,
            fason_firma_id = CASE WHEN $20 AND fason_firma_id IS NOT NULL THEN fason_firma_id ELSE $8 END, istasyon_id = $9, ayar_suresi_dk = $10,
            birim_sure_dk = $11, termin_gun = $12, bagimlilik = $13, devir_adedi = $14, fire_payi_yuzde = $15, makine_kullanimi = $16,
            en_kucuk_parca = $17, yeniden_ayar = $18, talimat_surumu = $19, fason_firmasiz = $20 AND fason_firma_id IS NULL,
            operasyon_id = coalesce($21, operasyon_id), kontrol_turu = $22, muayene_suresi_saat = $23, cevrimde_parca = $24, kontrol_disi = $25, fason_turu = $26, bekleme_dk = $27::numeric,
            donus_kontrolu = $28, kontrol_bekleme_gun = $29,
            muayene_yeri = $30, muayene_yapan = $31, muayene_haber_gun = $32, muayene_belgeleri = $33::text[], deger_revizyonu_id = NULL, surum = surum + 1
      WHERE id = $1 AND durum = 'bekliyor'`,
    [id, ...IS_EMRI_DEGERLERI(y), y.operasyonId ?? null, y.kontrolTuru ?? 'gkk', y.muayeneSuresiSaat ?? null, y.cevrimdeParca ?? 1, y.kontrolDisi ?? false, y.fasonTuru ?? null, y.beklemeDk ?? null,
      y.donusKontrolu ?? null, y.kontrolBeklemeGun ?? null, ...MUAYENE_DEGERLERI(y.muayene)],
  );
  await db.sorgu('DELETE FROM uretim_emirleri_is_emri_adayi WHERE is_emri_id = $1', [id]);
  await db.sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id = $1', [id]);
  await db.sorgu('DELETE FROM emir_adimi WHERE is_emri_id = $1', [id]);
}

// Kişinin (elle ya da talepten) açtığı dış işlem belgesi olan iş emirleri; plandan kendiliğinden açılan dönmez.
export async function elleAcilanDisIslemEmirleri(db: Db, isEmriIdleri: readonly number[]): Promise<number[]> {
  return (await db.sorgu<{ id: number }>("SELECT is_emri_id AS id FROM uretim_emirleri_dis_islem_emri WHERE is_emri_id = ANY($1::int[]) AND acilis <> 'plan'", [[...isEmriIdleri]])).map((x) => x.id);
}

// 5693: patlatması değişen emirde kalan adımın düğümü. Emrin patlatma_id'si önce yazılmış olmalı: operasyon kimliğini tetikleyici ondan doldurur.
export function isEmriDugumuYaz(db: Db, id: number, d: { ad: string; malzemeNo: number; kaynakOpNo: number; birimCarpani: string }): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_is_emri SET dugum = $2, dugum_malzeme_id = $3, kaynak_op_no = $4, birim_carpani = $5::numeric
      WHERE id = $1 AND durum = 'bekliyor'`, [id, d.ad, d.malzemeNo, d.kaynakOpNo, d.birimCarpani]);
}

// Bekleyen iş emrinin işaretlenmemiş listesi onunla birlikte silinir; tetikleyici işaretliyi ve başlamışınkini reddeder.
// Adım satırı ayrı silinir: iş emri silinemezse ret yalnız gerçekten engelleyen kayıtları sayar (4632 a).
export async function bekleyenIsEmrininAdiminiSil(db: Db, id: number): Promise<void> {
  await db.sorgu('DELETE FROM emir_adimi WHERE is_emri_id = $1', [id]);
}

export async function bekleyenIsEmriniSil(db: Db, id: number): Promise<void> {
  await db.sorgu(`DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'`, [id]);
}

export function isEmriEkAciklamasiYaz(db: Db, id: number, aciklama: string | null): Promise<unknown> {
  return db.sorgu(`UPDATE uretim_emirleri_is_emri SET ek_aciklama = $2 WHERE id = $1 AND durum = 'bekliyor'`, [id, aciklama]);
}

export function isEmriSirasiYaz(db: Db, id: number, sira: number): Promise<unknown> {
  return db.sorgu('UPDATE uretim_emirleri_is_emri SET sira = $2 WHERE id = $1', [id, sira]);
}

export function adayEkle(
  db: Db, isEmriId: number, a: { makineId: number | null; kisiId: number | null; ayarSuresiDk: string | null; birimSureDk: string | null },
): Promise<unknown> {
  return db.sorgu(
    'INSERT INTO uretim_emirleri_is_emri_adayi (is_emri_id, makine_id, kisi_id, ayar_suresi_dk, birim_sure_dk) VALUES ($1, $2, $3, $4, $5)',
    [isEmriId, a.makineId, a.kisiId, a.ayarSuresiDk, a.birimSureDk],
  );
}

// 3437-3b-3b: emirde ikamesi olan ana kart, bileşen hangi yoldan yeniden yazılırsa yazılsın alternatif kartla girer (ikame kaybolmaz).
export function bilesenEkle(db: Db, isEmriId: number, b: { malzemeNo: number; miktar: string; fireYuzde: string }): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar, fire_yuzde)
     SELECT $1, coalesce((SELECT k.alternatif_malzeme_no FROM uretim_emirleri_bilesen_ikamesi k JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = k.uretim_emri_id
                           WHERE i.id = $1 AND k.ana_malzeme_no = $2), $2), $3, $4`,
    [isEmriId, b.malzemeNo, b.miktar, b.fireYuzde],
  );
}
// 4103: ikame alternatif kartla kabul edildiyse kartın kimliği ve o anki adıyla özeti (kopya); kartsız ya da eski ikamede null.
export interface IkameKarti { setId: number | null; metin: string }
export interface BilesenIkamesi { uretimEmriId: number; anaMalzemeNo: number; alternatifMalzemeNo: number; kaynak: string; kisiId: number; zaman: string; kart: IkameKarti | null }
export function bilesenIkameleri(db: Db, uretimEmriIdleri: readonly number[]): Promise<BilesenIkamesi[]> {
  return db.sorgu(
    `SELECT uretim_emri_id AS "uretimEmriId", ana_malzeme_no AS "anaMalzemeNo", alternatif_malzeme_no AS "alternatifMalzemeNo", kaynak, kisi_id AS "kisiId",
            ${ISO('zaman')} AS zaman,
            CASE WHEN alternatif_karti IS NOT NULL THEN json_build_object('setId', alternatif_seti_id, 'metin', alternatif_karti) END AS kart
       FROM uretim_emirleri_bilesen_ikamesi WHERE uretim_emri_id = ANY($1::int[]) ORDER BY uretim_emri_id, ana_malzeme_no`, [[...uretimEmriIdleri]]);
}
// Emrin kendi iş emirlerinde ana kartlı bileşen sayısı ve aynı iş emrinde alternatif kartın zaten bileşen olup olmadığı.
export async function ikameAdayBilesenleri(db: Db, uretimEmriId: number, anaNo: number, alternatifNo: number): Promise<{ ana: number; cakisan: number }> {
  return (await db.tek<{ ana: number; cakisan: number }>(
    `SELECT count(*) FILTER (WHERE b.malzeme_no = $2)::int AS ana,
            count(*) FILTER (WHERE b.malzeme_no = $3 AND EXISTS (SELECT 1 FROM uretim_emirleri_is_emri_bileseni x WHERE x.is_emri_id = b.is_emri_id AND x.malzeme_no = $2))::int AS cakisan
       FROM uretim_emirleri_is_emri_bileseni b JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id
      WHERE i.uretim_emri_id = $1`, [uretimEmriId, anaNo, alternatifNo]))!;
}
// 4280 D4: müşteri onayına dayanan ikame onayı ve onaydan düşülen miktarı taşır; elle seçimde miktar her zaman yazılır.
export async function bilesenIkamesiYaz(db: Db, g: {
  uretimEmriId: number; anaNo: number; alternatifNo: number; kaynak: string; kisiId: number; kart: IkameKarti | null; onayId?: number | null; miktar?: string | null;
}): Promise<number> {
  await db.sorgu(
    `INSERT INTO uretim_emirleri_bilesen_ikamesi (uretim_emri_id, ana_malzeme_no, alternatif_malzeme_no, kaynak, kisi_id, alternatif_seti_id, alternatif_karti, onay_id, miktar)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [g.uretimEmriId, g.anaNo, g.alternatifNo, g.kaynak, g.kisiId, g.kart?.setId ?? null, g.kart?.metin ?? null, g.onayId ?? null, g.miktar ?? null]);
  return (await db.sorgu(
    `UPDATE uretim_emirleri_is_emri_bileseni b SET malzeme_no = $3 FROM uretim_emirleri_is_emri i
      WHERE i.id = b.is_emri_id AND i.uretim_emri_id = $1 AND b.malzeme_no = $2 RETURNING b.id`, [g.uretimEmriId, g.anaNo, g.alternatifNo])).length;
}
// İkame geri alınır: bileşen ana karta döner, kayıt silinir. Kayıt yoksa 0.
export async function bilesenIkamesiKaldir(db: Db, uretimEmriId: number, alternatifNo: number): Promise<{ anaNo: number } | null> {
  const k = await db.tek<{ anaNo: number }>(
    'DELETE FROM uretim_emirleri_bilesen_ikamesi WHERE uretim_emri_id = $1 AND alternatif_malzeme_no = $2 RETURNING ana_malzeme_no AS "anaNo"', [uretimEmriId, alternatifNo]);
  if (k === null) return null;
  await db.sorgu(
    `UPDATE uretim_emirleri_is_emri_bileseni b SET malzeme_no = $3 FROM uretim_emirleri_is_emri i
      WHERE i.id = b.is_emri_id AND i.uretim_emri_id = $1 AND b.malzeme_no = $2`, [uretimEmriId, alternatifNo, k.anaNo]);
  return k;
}
export function emirSurumuArttir(db: Db, uretimEmriId: number): Promise<unknown> {
  return db.sorgu('UPDATE uretim_emri SET surum = surum + 1 WHERE id = $1', [uretimEmriId]);
}

export interface AdaySatiri {
  isEmriId: number;
  makineId: number | null;
  kisiId: number | null;
  ayarSuresiDk: string | null;
  birimSureDk: string | null;
}

export function adaylariGetir(db: Db, isEmriIdleri: readonly number[]): Promise<AdaySatiri[]> {
  return db.sorgu<AdaySatiri>(
    `SELECT is_emri_id AS "isEmriId", makine_id AS "makineId", kisi_id AS "kisiId", ayar_suresi_dk::text AS "ayarSuresiDk",
            birim_sure_dk::text AS "birimSureDk"
       FROM uretim_emirleri_is_emri_adayi WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, id`,
    [[...isEmriIdleri]],
  );
}

export function bilesenleriGetir(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; malzemeNo: number; miktar: string; fireYuzde: string }[]> {
  return adimBirKez(db, 'bilesenleriGetir', isEmriIdleri, () => db.sorgu(
    `SELECT is_emri_id AS "isEmriId", malzeme_no AS "malzemeNo", miktar::text AS miktar, fire_yuzde::text AS "fireYuzde"
       FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, malzeme_no`,
    [[...isEmriIdleri]],
  ));
}

// 5085: hatalı parçanın emirdeki tekrar adımı kendi malzemesini ve rota kimliğini taşımaz; asıl adım, tekrarların en başındaki hatalı adımdır.
// Tekrar olmayan adım listede yoktur. Derinlik sınırı bozuk veride (döngü) sorguyu durdurur.
export function tekrarlarinAsillari(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; asilId: number }[]> {
  return db.sorgu(
    `WITH RECURSIVE z(adim, id, derinlik) AS (
       SELECT h.tekrar_is_emri_id, h.is_emri_id, 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.tekrar_is_emri_id = ANY($1::int[])
       UNION SELECT z.adim, h.is_emri_id, z.derinlik + 1 FROM z JOIN uretim_emirleri_hatali_kaydi h ON h.tekrar_is_emri_id = z.id WHERE z.derinlik < 20)
     SELECT DISTINCT ON (z.adim) z.adim AS "isEmriId", z.id AS "asilId" FROM z ORDER BY z.adim, z.derinlik DESC, z.id`, [[...isEmriIdleri]]);
}
// 5199: hatalı ayrılan parçanın kalite, rework ve tekrar adımı başka bir adımın parçasını taşır; opNo o adımındır (yinelenen hatada en baştaki).
export function hataliAdimlarinAsilOpNosu(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; opNo: number }[]> {
  return db.sorgu(
    `WITH RECURSIVE z(adim, id, derinlik) AS (
       SELECT i, i, 0 FROM unnest($1::int[]) i
       UNION SELECT z.adim, h.is_emri_id, z.derinlik + 1 FROM z JOIN uretim_emirleri_hatali_kaydi h
           ON h.kalite_is_emri_id = z.id OR h.rework_is_emri_id = z.id OR h.tekrar_is_emri_id = z.id WHERE z.derinlik < 20)
     SELECT DISTINCT ON (z.adim) z.adim AS "isEmriId", i.op_no AS "opNo" FROM z JOIN uretim_emirleri_is_emri i ON i.id = z.id
      WHERE z.derinlik > 0 ORDER BY z.adim, z.derinlik DESC, z.id`, [[...isEmriIdleri]]);
}

// Kaynak bir makine ya da kişidir (null: atanmamış); istasyon kaynaktan türer. Yalnız bekleyen ve fason olmayan iş emri. Süre verilirse
// (1713: kaynak bir adaydan geldi) ayar ve birim süresi de yazılır; verilmezse kalır.
export function isEmriKaynagiYaz(
  db: Db, id: number, k: { makineId: number | null; kisiId: number | null; istasyonId: number | null }, surum: number | null,
  sure: { ayarSuresiDk: string | null; birimSureDk: string | null } | null = null,
): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE uretim_emirleri_is_emri SET makine_id = $2, kisi_id = $3, istasyon_id = $4, surum = surum + 1,
            ayar_suresi_dk = CASE WHEN $6::boolean THEN $7::numeric ELSE ayar_suresi_dk END,
            birim_sure_dk = CASE WHEN $6::boolean THEN $8::numeric ELSE birim_sure_dk END
      WHERE id = $1 AND durum = 'bekliyor' AND fason_firma_id IS NULL AND NOT fason_firmasiz AND ($5::int IS NULL OR surum = $5) RETURNING id`,
    [id, k.makineId, k.kisiId, k.istasyonId, surum, sure !== null, sure?.ayarSuresiDk ?? null, sure?.birimSureDk ?? null],
  );
}

export function adaySil(db: Db, isEmriId: number, k: { makineId: number | null; kisiId: number | null }): Promise<unknown> {
  return db.sorgu(
    'DELETE FROM uretim_emirleri_is_emri_adayi WHERE is_emri_id = $1 AND (makine_id = $2 OR kisi_id = $3)',
    [isEmriId, k.makineId, k.kisiId],
  );
}

// Üretim yeri değişimi: kaynak, istasyon, süreler ve termin birlikte yazılır (fason süresiz ve istasyonsuzdur). Yalnız bekleyen ve fasona
// gönderimi olmayan iş emri; sürüm ekranın okuduğudur.
export interface UretimYeriYazisi {
  makineId: number | null; kisiId: number | null; fasonFirmaId: number | null; istasyonId: number | null;
  ayarSuresiDk: string | null; birimSureDk: string | null; terminGun: number | null;
}

export function uretimYeriYaz(db: Db, id: number, y: UretimYeriYazisi): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE uretim_emirleri_is_emri i SET makine_id = $2, kisi_id = $3, fason_firma_id = $4, istasyon_id = $5, ayar_suresi_dk = $6,
            birim_sure_dk = $7, termin_gun = $8, fason_firmasiz = false, surum = surum + 1
      WHERE i.id = $1 AND i.durum = 'bekliyor' AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id = i.id
              GROUP BY f.yon HAVING sum(f.adet + COALESCE(f.hurda_adet, 0)) <> 0)
      RETURNING i.id`,
    [id, y.makineId, y.kisiId, y.fasonFirmaId, y.istasyonId, y.ayarSuresiDk, y.birimSureDk, y.terminGun],
  );
}

// Firması seçilmeden gidişi yazılmış fason adım: yalnız boş firma (ve verildiyse termin günü) dolar, adımın durumu değişmez.
export function gidenFasonaFirmaYaz(db: Db, id: number, firmaId: number, terminGun: number | null): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE uretim_emirleri_is_emri i SET fason_firma_id = $2, fason_firmasiz = false, termin_gun = $3, surum = surum + 1
      WHERE i.id = $1 AND i.fason_firmasiz AND i.fason_firma_id IS NULL
        AND EXISTS (SELECT 1 FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id = i.id AND f.yon = 'gidis')
      RETURNING i.id`, [id, firmaId, terminGun]);
}

export interface UretimYeriDegisimiSatiri {
  id: number; isEmriId: number;
  eskiMakineId: number | null; eskiKisiId: number | null; eskiFasonFirmaId: number | null; eskiIstasyonId: number | null;
  eskiAyarSuresiDk: string | null; eskiBirimSureDk: string | null; eskiTerminGun: number | null;
  yeniFasonFirmaId: number | null; yeniTerminGun: number | null; kisiId: number; zaman: string;
  eskiFasonFirmasiz: boolean;
}

const URETIM_YERI = `d.id, d.is_emri_id AS "isEmriId", d.eski_makine_id AS "eskiMakineId", d.eski_kisi_id AS "eskiKisiId",
  d.eski_fason_firma_id AS "eskiFasonFirmaId", d.eski_istasyon_id AS "eskiIstasyonId", d.eski_ayar_suresi_dk::text AS "eskiAyarSuresiDk",
  d.eski_birim_sure_dk::text AS "eskiBirimSureDk", d.eski_termin_gun AS "eskiTerminGun", d.yeni_fason_firma_id AS "yeniFasonFirmaId",
  d.yeni_termin_gun AS "yeniTerminGun", d.kisi_id AS "kisiId", ${ISO('d.zaman')} AS zaman, d.eski_fason_firmasiz AS "eskiFasonFirmasiz"`;

// İş emri başına değişimler, eskiden yeniye.
export function uretimYeriDegisimleriGetir(db: Db, isEmriIdleri: readonly number[]): Promise<UretimYeriDegisimiSatiri[]> {
  return db.sorgu<UretimYeriDegisimiSatiri>(
    `SELECT ${URETIM_YERI} FROM uretim_emirleri_uretim_yeri_degisimi d WHERE d.is_emri_id = ANY($1::int[]) ORDER BY d.is_emri_id, d.id`,
    [[...isEmriIdleri]],
  );
}

export async function uretimYeriDegisimiEkle(
  db: Db, isEmriId: number, eski: UretimYeriYazisi, yeni: { fasonFirmaId: number | null; terminGun: number | null }, kisiId: number, an: string,
  eskiFirmasiz = false,
): Promise<void> {
  await db.sorgu(
    `INSERT INTO uretim_emirleri_uretim_yeri_degisimi (is_emri_id, eski_makine_id, eski_kisi_id, eski_fason_firma_id, eski_istasyon_id,
       eski_ayar_suresi_dk, eski_birim_sure_dk, eski_termin_gun, yeni_fason_firma_id, yeni_termin_gun, kisi_id, zaman, eski_fason_firmasiz)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, $13)`,
    [isEmriId, eski.makineId, eski.kisiId, eski.fasonFirmaId, eski.istasyonId, eski.ayarSuresiDk, eski.birimSureDk, eski.terminGun,
      yeni.fasonFirmaId, yeni.terminGun, kisiId, an, eskiFirmasiz],
  );
}

// 1890 a: yalnız istasyonu boş, kişiye atanmış bekleyen adım; makineli ya da fason adıma yazılmaz.
export function kisiAdimiIstasyonunuYaz(db: Db, id: number, istasyonId: number): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, surum = surum + 1
      WHERE id = $1 AND durum = 'bekliyor' AND istasyon_id IS NULL AND kisi_id IS NOT NULL AND makine_id IS NULL AND fason_firma_id IS NULL AND NOT fason_firmasiz
      RETURNING id`,
    [id, istasyonId],
  );
}

export function isEmriBaslat(db: Db, id: number, an: string): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2::timestamptz, surum = surum + 1 WHERE id = $1 AND durum = 'bekliyor'`,
    [id, an],
  );
}

// Gidişi sıfıra düzeltilen fason adımda hiçbir parça gitmemiş demektir: adım yeniden başlamamış sayılır (5464).
export function fasonIsEmriniBaslamamisYap(db: Db, id: number): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL, surum = surum + 1 WHERE id = $1 AND durum = 'calisiyor'`,
    [id],
  );
}

// 5529: onaylanmış muayenenin önünde süren adım varsa parça firmaya yeniden gitmiş olabilir; muayene edilecek adet kalıp kalmadığını çağıran hesaplar.
const ONUNDE_SUREN_VAR = `EXISTS (SELECT 1 FROM uretim_emirleri_is_emri o WHERE o.uretim_emri_id = i.uretim_emri_id AND o.sira < i.sira AND o.durum = 'calisiyor')`;
// 3809: açık emirlerde otomatik muayene adımları (ek açıklamasıyla); Kalite Merkezi'nin görev listesi içindir.
export function acikKontrolAdimlari(db: Db, ekAciklama: string): Promise<{ id: number; uretimEmriId: number }[]> {
  return db.sorgu(
    `SELECT i.id, i.uretim_emri_id AS "uretimEmriId" FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
      WHERE NOT e.arsiv AND e.durum IN ('planli', 'basladi') AND i.tur = 'ek' AND i.ek_aciklama = $1 AND (i.durum <> 'tamam' OR ${ONUNDE_SUREN_VAR})
      ORDER BY i.uretim_emri_id, i.sira`,
    [ekAciklama],
  );
}

// 4298: rotadan gelen açık dış kontrol adımları (tipe göre: GKK ya da KYM).
export function acikDisKontrolAdimlari(db: Db, operasyonTipiId: number): Promise<{ id: number; uretimEmriId: number }[]> {
  return db.sorgu(
    `SELECT i.id, i.uretim_emri_id AS "uretimEmriId" FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
      WHERE NOT e.arsiv AND e.durum IN ('planli', 'basladi') AND i.kontrol_disi AND i.operasyon_tipi_id = $1 AND (i.durum <> 'tamam' OR ${ONUNDE_SUREN_VAR})
      ORDER BY i.uretim_emri_id, i.sira`,
    [operasyonTipiId],
  );
}

// 4477: fason GKK kararının kabul toplamı (serbest + şartlı); mutlak yazılır, çağıran satırı kilitlemiştir.
export function gkkKabulAdediYaz(db: Db, id: number, adet: number): Promise<unknown> {
  return db.sorgu('UPDATE uretim_emirleri_is_emri SET gkk_kabul_adet = $2 WHERE id = $1', [id, adet]);
}

export function isEmriBitir(db: Db, id: number, saglamAdet: number, an: string): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = $3::timestamptz, saglam_adet = $2, surum = surum + 1
      WHERE id = $1 AND durum = 'calisiyor'`,
    [id, saglamAdet, an],
  );
}

// 5166: işleyecek parçası kalmayan bekleyen adım, başlamadan sıfır sağlamla biter.
export function bosAdimiBitir(db: Db, id: number, an: string): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = $2::timestamptz, bitis = $2::timestamptz, saglam_adet = 0, surum = surum + 1 WHERE id = $1 AND durum = 'bekliyor'`, [id, an],
  );
}

// 4695: biten adım yeniden açılır; başlama anı ve sayımlar kalır, bitiş ve kapanış adedi boşalır.
export function isEmriniYenidenAc(db: Db, id: number): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', bitis = NULL, saglam_adet = NULL, surum = surum + 1 WHERE id = $1 AND durum = 'tamam'`, [id],
  );
}

// Adımın geri alınmamış son bitirme kaydı; terminalde bitirilmemiş adımda (fason, kalite kararı) yoktur.
export function sonBitirmeKaydi(db: Db, isEmriId: number): Promise<{ id: number; zaman: string; istasyonId: number } | null> {
  return db.tek<{ id: number; zaman: string; istasyonId: number }>(
    `SELECT k.id, ${ISO('k.zaman')} AS zaman, k.istasyon_id AS "istasyonId" FROM uretim_kaydi k
      WHERE k.is_emri_id = $1 AND k.olay = 'bitir' AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_bitis_geri_alma g WHERE g.bitir_kaydi_id = k.id)
      ORDER BY k.zaman DESC, k.id DESC LIMIT 1`,
    [isEmriId],
  );
}

export function bitisGeriAlmaEkle(db: Db, y: { isEmriId: number; bitirKaydiId: number; kisiId: number; an: string; eskiBitis: string; eskiSaglamAdet: number }): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_emirleri_bitis_geri_alma (is_emri_id, bitir_kaydi_id, kisi_id, zaman, eski_bitis, eski_saglam_adet)
     VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6)`,
    [y.isEmriId, y.bitirKaydiId, y.kisiId, y.an, y.eskiBitis, y.eskiSaglamAdet],
  );
}

// Arşive alınan emrin süren adımları kapanır; bekleyen ve biten adım değişmez. Koşul yalnız süreni seçer: ikinci kez yazmaz.
export function emrinSurenIsEmirleriniIptalEt(db: Db, emirId: number, an: string): Promise<{ id: number }[]> {
  return db.sorgu(
    `UPDATE uretim_emirleri_is_emri SET durum = 'iptal', bitis = $2::timestamptz, surum = surum + 1
      WHERE uretim_emri_id = $1 AND durum = 'calisiyor' RETURNING id`,
    [emirId, an],
  );
}

export interface FasonHareketiSatiri {
  id: number;
  // 'aktarim': kimlik aktarım tablosunun kendi kimliğidir (hareket kimliğiyle çakışabilir; kaynakla birlikte okunur).
  kaynak: 'hareket' | 'aktarim';
  isEmriId: number;
  yon: 'gidis' | 'donus';
  adet: number;
  hurdaAdet: number | null;
  kisiId: number;
  zaman: string;
  // 4410: ters satırda düzelttiği gidiş ve nedeni (adet eksi); öteki satırlarda null.
  tersHareketId: number | null;
  gerekce: string | null;
  // 5382: firması seçilmeden yazıldı.
  firmasiz: boolean;
  // 5526: dönenin içinde muayenede ret edilmiş adet; ayrılmadan yazılan dönüşte null.
  retAdet: number | null;
}

const FASON = `f.id, 'hareket' AS kaynak, f.is_emri_id AS "isEmriId", f.yon, f.adet, f.hurda_adet AS "hurdaAdet", f.kisi_id AS "kisiId", ${ISO('f.zaman')} AS zaman,
  f.ters_hareket_id AS "tersHareketId", f.gerekce, f.firmasiz, f.ret_adet AS "retAdet"`;
// 4410: ilk gidiş adayı: ters satır değil ve tamamı ters edilmemiş gidiş.
const CANLI_GIDIS = (f: string): string => `${f}.yon = 'gidis' AND ${f}.ters_hareket_id IS NULL
  AND ${f}.adet + COALESCE((SELECT sum(t.adet) FROM uretim_emirleri_fason_hareketi t WHERE t.ters_hareket_id = ${f}.id), 0) > 0`;

// 3708: firmaya aktarım (kaynağında muayene ya da kontrolsüz geçiş) fason adımını dönüş gibi kapatır; adet hesabı için dönüş satırı olarak
// (kaynak 'aktarim') katılır. Stok hareketi bu satırdan doğmaz: stok, yalnız gerçek dönüş kaydının kimliğine bağlanır.
export function fasonHareketleriGetir(db: Db, isEmriIdleri: readonly number[]): Promise<FasonHareketiSatiri[]> {
  return db.sorgu<FasonHareketiSatiri>(
    `SELECT ${FASON} FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id = ANY($1::int[])
     UNION ALL
     SELECT a.id AS id, 'aktarim' AS kaynak, a.is_emri_id AS "isEmriId", 'donus' AS yon, a.saglam_adet AS adet, a.hurda_adet AS "hurdaAdet", a.kisi_id AS "kisiId", ${ISO('a.zaman')} AS zaman,
            NULL::int AS "tersHareketId", NULL::text AS gerekce, false AS firmasiz, NULL::int AS "retAdet"
       FROM uretim_emirleri_fason_aktarimi a WHERE a.is_emri_id = ANY($1::int[])
     ORDER BY "isEmriId", zaman, kaynak, id`,
    [[...isEmriIdleri]],
  );
}

export async function fasonAktarimiEkle(db: Db, isEmriId: number, hedefFirmaId: number, saglamAdet: number, hurdaAdet: number, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_fason_aktarimi (is_emri_id, hedef_firma_id, saglam_adet, hurda_adet, kisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [isEmriId, hedefFirmaId, saglamAdet, hurdaAdet, kisiId],
  );
  if (satir === null) throw new Error('Aktarım kaydı yazılamadı.');
  return satir.id;
}

// Satın almanın dış operasyon listesi: bitmemiş fason iş emirleri ve hareket toplamları. Gün dönüşümü bağlantının saat dilimiyle
// (tesis, İstanbul) yapılır. Toplam yalnız o yönde hareket varsa doludur. Plan tarihi emirde tutulmaz; satın alma canlı plandan alır.
// Dönüşler gün sırasıyla (gün, adet, hurda): satın almanın adet ağırlıklı gecikmesi için. Üst kaydın (4282) bekleyen adımları hiç
// çalışmaz, iş partilerdedir (4391).
const ACIK_FASON_ADIMI = `(i.fason_firma_id IS NOT NULL OR i.fason_firmasiz) AND i.durum <> 'tamam' AND e.durum NOT IN ('iptal', 'bitti') AND NOT e.arsiv AND NOT e.ust_kayit AND NOT ${GIZLI_ADIM('i')}`;
export function fasonIsEmirleri(db: Db): Promise<FasonIsEmri[]> {
  return db.sorgu<FasonIsEmri>(
    `SELECT i.id AS "isEmriId", e.id AS "uretimEmriId", e.emir_no AS "emirNo", e.parca_ad AS urun, i.op_no AS "opNo", i.ad AS adim, i.fason_firma_id AS "firmaId",
       e.adet, e.malzeme_no AS "malzemeNo", i.termin_gun AS "terminGun", to_char(e.teslim, 'YYYY-MM-DD') AS teslim,
       i.kontrol_turu AS "kontrolTuru",
       (SELECT n.fason_firma_id FROM uretim_emirleri_is_emri n WHERE n.uretim_emri_id = i.uretim_emri_id AND n.tur = 'rota' AND n.sira > i.sira ORDER BY n.sira LIMIT 1) AS "sonrakiFirmaId",
       COALESCE((SELECT n.fason_firma_id IS NOT NULL OR n.fason_firmasiz FROM uretim_emirleri_is_emri n WHERE n.uretim_emri_id = i.uretim_emri_id AND n.tur = 'rota' AND n.sira > i.sira ORDER BY n.sira LIMIT 1), false) AS "sonrakiFason",
       ${NULLU_ISO('h.ilk_gidis')} AS "ilkGidis",
       CASE WHEN h.ilk_gidis IS NULL OR i.termin_gun IS NULL THEN NULL ELSE to_char(h.ilk_gidis::date + i.termin_gun, 'YYYY-MM-DD') END AS termin,
       ${NULLU_ISO('h.ilk_donus')} AS "ilkDonus", ${NULLU_ISO('h.son_donus')} AS "sonDonus", h.gonderilen, h.donen, h.hurda,
       (SELECT COALESCE(json_agg(json_build_object('gun', to_char(f.zaman::date, 'YYYY-MM-DD'), 'adet', f.adet, 'hurda', COALESCE(f.hurda_adet, 0)) ORDER BY f.zaman), '[]'::json)
          FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id = i.id AND f.yon = 'donus') AS donusler
     FROM uretim_emirleri_is_emri i
     JOIN uretim_emri e ON e.id = i.uretim_emri_id
     LEFT JOIN LATERAL (
       SELECT min(f.zaman) FILTER (WHERE ${CANLI_GIDIS('f')}) AS ilk_gidis, min(f.zaman) FILTER (WHERE f.yon = 'donus') AS ilk_donus,
         max(f.zaman) FILTER (WHERE f.yon = 'donus') AS son_donus, (sum(f.adet) FILTER (WHERE f.yon = 'gidis'))::int AS gonderilen,
         (sum(f.adet) FILTER (WHERE f.yon = 'donus'))::int AS donen, (sum(f.hurda_adet) FILTER (WHERE f.yon = 'donus'))::int AS hurda
       FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id = i.id
     ) h ON true
     WHERE ${ACIK_FASON_ADIMI}
     ORDER BY e.id, i.sira`,
  );
}
// 4708: verilen adımlardan fasonIsEmirleri'nin saydıkları (aynı koşul).
export function acikFasonAdimlari(db: Db, isEmriIdleri: readonly number[]): Promise<{ id: number }[]> {
  return db.sorgu(
    `SELECT i.id FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = ANY($1::int[]) AND ${ACIK_FASON_ADIMI} ORDER BY i.id`,
    [[...isEmriIdleri]]);
}

export interface FasonIsEmri {
  isEmriId: number;
  // Fason gidiş, dönüş ve tamamlama uçları emir kimliğiyle çağrılır (/adimli-emirler/:id/is-emirleri/:isEmriId/...).
  uretimEmriId: number;
  emirNo: string;
  urun: string | null;
  opNo: number;
  adim: string | null;
  firmaId: number | null;
  // Satın almanın fason ön talebi (898 a): emrin adedi, parçanın kartı, adımın fason günü ve emrin teslim günü.
  adet: number;
  malzemeNo: number | null;
  terminGun: number | null;
  teslim: string | null;
  // 3708: adımın kontrol türü ve sonraki rota adımı (fason mu, firması): fason siparişinde teslim yeri ve muayene notu bunlardan gelir.
  kontrolTuru: 'gkk' | 'kaynakta' | 'kontrolsuz';
  sonrakiFason: boolean;
  sonrakiFirmaId: number | null;
  ilkGidis: string | null;
  termin: string | null;
  ilkDonus: string | null;
  sonDonus: string | null;
  gonderilen: number | null;
  donen: number | null;
  hurda: number | null;
  donusler: { gun: string; adet: number; hurda: number }[];
}

// 4410: gidişin net adedi (kendi adedi ve tersleri); bulunamazsa null.
export async function gidisNetAdedi(db: Db, gidisId: number): Promise<number | null> {
  const r = await db.tek<{ net: number }>(
    `SELECT (f.adet + COALESCE((SELECT sum(t.adet) FROM uretim_emirleri_fason_hareketi t WHERE t.ters_hareket_id = f.id), 0))::int AS net
       FROM uretim_emirleri_fason_hareketi f WHERE f.id = $1`, [gidisId]);
  return r?.net ?? null;
}

// Gidişi yazan işlemin kimliği: satır yalnız eklenir (değişmez tetikleyicisi), xmin yazan işlemindir ve dondurmada korunur.
// 4708: dönüşlerin yazan işlemi (fasonHareketiIslemi'nin toplu hâli): mal kabul satırı aynı işlemde yazılır, belge bu eşlikten bulunur.
export function fasonDonusIslemleri(db: Db, isEmriIdleri: readonly number[]): Promise<{ id: number; isEmriId: number; adet: number; islem: string }[]> {
  return db.sorgu(
    `SELECT id, is_emri_id AS "isEmriId", adet, xmin::text AS islem FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = ANY($1::int[]) AND yon = 'donus' ORDER BY id`,
    [[...isEmriIdleri]]);
}
// 5020: adımın duran gidişleri, eskiden yeniye: düzeltilmiş net adet ve stok taşımasını bulduran işlem ile an.
export function acikFasonGidisleri(db: Db, isEmriId: number): Promise<{ id: number; net: number; islem: string; zaman: string }[]> {
  return db.sorgu(
    `SELECT f.id, (f.adet + COALESCE((SELECT sum(t.adet) FROM uretim_emirleri_fason_hareketi t WHERE t.ters_hareket_id = f.id), 0))::int AS net, f.xmin::text AS islem, ${ISO('f.zaman')} AS zaman
       FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id = $1 AND ${CANLI_GIDIS('f')} ORDER BY f.zaman, f.id`, [isEmriId]);
}
export async function fasonHareketiIslemi(db: Db, id: number): Promise<string | null> {
  return (await db.tek<{ x: string }>('SELECT xmin::text AS x FROM uretim_emirleri_fason_hareketi WHERE id = $1', [id]))?.x ?? null;
}

export function fasonHareketiBul(db: Db, id: number): Promise<FasonHareketiSatiri | null> {
  return db.tek<FasonHareketiSatiri>(`SELECT ${FASON} FROM uretim_emirleri_fason_hareketi f WHERE f.id = $1`, [id]);
}

export async function fasonHareketiEkle(
  db: Db, g: { isEmriId: number; yon: 'gidis' | 'donus'; adet: number; hurdaAdet: number | null; kisiId: number; an: string; tersHareketId?: number; gerekce?: string; retAdet?: number | null },
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman, ters_hareket_id, gerekce, ret_adet, firmasiz)
     VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9, (SELECT i.fason_firmasiz FROM uretim_emirleri_is_emri i WHERE i.id = $1)) RETURNING id`,
    [g.isEmriId, g.yon, g.adet, g.hurdaAdet, g.kisiId, g.an, g.tersHareketId ?? null, g.gerekce ?? null, g.retAdet ?? null],
  );
  if (satir === null) throw new Error('Fason hareketi eklenemedi.');
  return satir.id;
}

// 4827: dönüşte firmadaki açık adedi aşan ve stoğa girmeyen adet, kişinin bildirimi olarak yazılır; kayıt değişmez, silinmez.
export interface FasonFazlaBildirimi { isEmriId: number; malKabulSatirId: number; firmadaAdet: number; girilenAdet: number; fazlaAdet: number; kisiId: number }
export async function fasonFazlaBildirimiEkle(db: Db, g: FasonFazlaBildirimi): Promise<void> {
  await db.sorgu(
    `INSERT INTO uretim_emirleri_fason_fazla_bildirimi (is_emri_id, mal_kabul_satiri_id, firmada_adet, girilen_adet, fazla_adet, kisi_id, zaman)
     VALUES ($1, $2, $3, $4, $5, $6, now())`,
    [g.isEmriId, g.malKabulSatirId, g.firmadaAdet, g.girilenAdet, g.fazlaAdet, g.kisiId],
  );
}
// Mal kabul satırı -> bildirilen fazla; bildirimi olmayan satır haritada yoktur.
export async function fasonFazlaBildirimleri(db: Db, malKabulSatirIdler: readonly number[]): Promise<Map<number, number>> {
  if (malKabulSatirIdler.length === 0) return new Map();
  const l = await db.sorgu<{ satirId: number; fazlaAdet: number }>(
    'SELECT mal_kabul_satiri_id::int AS "satirId", fazla_adet AS "fazlaAdet" FROM uretim_emirleri_fason_fazla_bildirimi WHERE mal_kabul_satiri_id = ANY($1::bigint[])',
    [[...malKabulSatirIdler]],
  );
  return new Map(l.map((x) => [x.satirId, x.fazlaAdet]));
}

export interface FasonFazlaKaydi {
  id: number; isEmriId: number; malKabulSatirId: number; fazlaAdet: number; kisiId: number; zaman: string;
  kabulKisiId: number | null; kabulZamani: string | null; kabulAciklamasi: string | null;
}
// Bildirimler kabulleriyle; işler verilmezse hepsi.
export const fasonFazlaKayitlari = (db: Db, isEmriIdleri: readonly number[] | null = null): Promise<FasonFazlaKaydi[]> => db.sorgu<FasonFazlaKaydi>(
  `SELECT b.id, b.is_emri_id AS "isEmriId", b.mal_kabul_satiri_id::int AS "malKabulSatirId", b.fazla_adet AS "fazlaAdet", b.kisi_id AS "kisiId", ${ISO('b.zaman')} AS zaman,
          k.kisi_id AS "kabulKisiId", ${NULLU_ISO('k.zaman')} AS "kabulZamani", k.aciklama AS "kabulAciklamasi"
     FROM uretim_emirleri_fason_fazla_bildirimi b LEFT JOIN uretim_emirleri_fason_fazla_kabulu k ON k.bildirim_id = b.id
    WHERE $1::int[] IS NULL OR b.is_emri_id = ANY($1::int[]) ORDER BY b.id`, [isEmriIdleri]);
// Dönen: yazılan kabul sayısı; aynı anda başkasının kabul ettiği bildirim sayılmaz.
export async function fasonFazlaKabulleriEkle(db: Db, g: { bildirimIdler: readonly number[]; aciklama: string | null; kisiId: number }): Promise<number> {
  return (await db.sorgu(
    `INSERT INTO uretim_emirleri_fason_fazla_kabulu (bildirim_id, aciklama, kisi_id, zaman) SELECT id, $2, $3, now() FROM unnest($1::int[]) AS x(id)
     ON CONFLICT (bildirim_id) DO NOTHING RETURNING bildirim_id`, [[...g.bildirimIdler], g.aciklama, g.kisiId])).length;
}

// 4514 b: adımların stoğa yansıyanı (yalnız dolu olanlar; boş = sayılan).
export async function stogaYansiyanlariGetir(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> {
  if (isEmriIdleri.length === 0) return new Map();
  const satirlar = await db.sorgu<{ id: number; yansiyan: number }>(
    'SELECT id, stoga_yansiyan AS yansiyan FROM uretim_emirleri_is_emri WHERE id = ANY($1::int[]) AND stoga_yansiyan IS NOT NULL',
    [[...new Set(isEmriIdleri)]],
  );
  return new Map(satirlar.map((x) => [x.id, x.yansiyan]));
}

export async function stogaYansiyanYaz(db: Db, isEmriId: number, yansiyan: number | null): Promise<void> {
  await db.sorgu('UPDATE uretim_emirleri_is_emri SET stoga_yansiyan = $2 WHERE id = $1', [isEmriId, yansiyan]);
}

// 4514 b: sayımsız uzlaştırmanın kartı ve kalite durumu: adımın son sağlam akışı sayımınınki. Ayırmanın ve kararının satırı sayım değildir.
export function adimSonSaglamSayimi(db: Db, isEmriId: number): Promise<{ refakatPartisiId: number | null; kararBekliyor: boolean } | null> {
  return db.tek<{ refakatPartisiId: number | null; kararBekliyor: boolean }>(
    `SELECT refakat_partisi_id AS "refakatPartisiId", tur = 'karar_bekliyor' AS "kararBekliyor" FROM uretim_sayimi
      WHERE is_emri_id = $1 AND tur IN ('saglam', 'karar_bekliyor') AND adet > 0 AND (ayirma_id IS NULL OR NOT duzeltme) ORDER BY id DESC LIMIT 1`,
    [isEmriId],
  );
}

// 4514 b: adımın son sayım satırının istasyonu (her tür); sayımı olmayan adımda null.
export async function adimSonSayimIstasyonu(db: Db, isEmriId: number): Promise<number | null> {
  return (await db.tek<{ id: number }>('SELECT istasyon_id AS id FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id DESC LIMIT 1', [isEmriId]))?.id ?? null;
}

// 4514 b: emir bölme ağacında mı (kol ya da bölünmüş ana emir); öncülsüz adımın stok sınırı emir adedidir.
export async function bolunmusMu(db: Db, emirId: number): Promise<boolean> {
  return (await db.tek<{ b: boolean }>(
    'SELECT (e.ust_emir_id IS NOT NULL OR EXISTS (SELECT 1 FROM uretim_emri a WHERE a.ust_emir_id = e.id)) AS b FROM uretim_emri e WHERE e.id = $1', [emirId],
  ))?.b ?? false;
}

// 4549 D4: başlamamış iş emrinin dar düzenlemesi; aday, bileşen, kontrol listesi dokunulmaz. Eşanlı başlatmaya karşı durum yazımda denetlenir.
export function bekleyenIsEmriIceriginiYaz(db: Db, id: number, y: { ad: string; operasyonTipiId: number; ayarSuresiDk: string | null; birimSureDk: string | null }): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE uretim_emirleri_is_emri SET ad = $2, operasyon_tipi_id = $3, ayar_suresi_dk = $4::numeric, birim_sure_dk = $5::numeric, surum = surum + 1
      WHERE id = $1 AND durum = 'bekliyor' RETURNING id`,
    [id, y.ad, y.operasyonTipiId, y.ayarSuresiDk, y.birimSureDk],
  );
}

// 4658 D2 (Risk): siparişi düzenlemeye açılan fason adımın firması boşalır ve adım "firma bekleniyor" olur; gidiş firmasız adımda durur.
// Yalnız firması o siparişin tedarikçisi olan, başlamamış, gidişi olmayan ve başka kaynağı olmayan adım.
export function fasonFirmasiniBosalt(db: Db, id: number, firmaId: number): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE uretim_emirleri_is_emri i SET fason_firma_id = NULL, fason_firmasiz = true, surum = surum + 1
      WHERE i.id = $1 AND i.fason_firma_id = $2 AND i.durum = 'bekliyor' AND num_nonnulls(i.makine_id, i.kisi_id, i.istasyon_id) = 0
        AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id = i.id)
      RETURNING i.id`,
    [id, firmaId],
  );
}
