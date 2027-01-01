import type { Db } from '#cekirdek/db.ts';
import type { Dilim } from '#cekirdek/liste.ts';
import type { EmirDurumu, EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { TalimatAsamasi } from '#paylasilan/sozlesme/talimat-asamasi.ts';
import type { KontrolModeli } from '#paylasilan/fason-kontrol.ts';
import { ARAMA, HATALI_KOLU, ISO, KALDIRILMAMIS, KAPALI, NULLU_ISO, TARIH } from '../ortak/sorgular.ts';
import type { BitenSuzgeci } from '../emir/sorgular.ts';
import { emirBirKez } from '../ortak/denetim-bellegi.ts';

/* ---------------- iş emirli üretim emri (kart #262) ---------------- */

export interface UstEmirSatiri {
  id: number;
  emirNo: string;
  parcaNo: string;
  parcaAd: string;
  adet: number;
  istasyonId: number | null;
  malzemeNo: number | null;
  kaynakRotaRevizyonId: number | null;
  oncelik: number;
  baslangic: string | null;
  teslim: string | null;
  durum: EmirDurumu;
  arsiv: boolean;
  aciklama: string | null;
  acilma: string;
  baslama: string | null;
  bitis: string | null;
  saglamAdet: number | null;
  ustEmirId: number | null;
  bolunmeSira: number | null;
  birlestigiEmirId: number | null;
  birlesmeOpNo: number | null;
  emirTuru: EmirTuru;
  projeId: number | null;
  siparisSatiriId: number | null;
  iadeSiparisSatiriId: number | null;
  // 3244 b: teslim kalemin terminine bağlı mı; emir hangi kalem partisinden açıldı (partisiz emirde null).
  teslimBagli: boolean;
  siparisPartiId: number | null;
  // 3272: sipariş onayıyla kendiliğinden açıldı mı; yürürlükte rotası olmadığı için adımsız mı bekliyor.
  acilisKaynagi: 'siparis_onayi' | 'smartes' | null;
  // 4850: emri SmartES mi yönetiyor (kilit buna bakar); CORE'a devralınan SmartES emrinde false, acilisKaynagi 'smartes' kalır.
  smartesYonetiyor: boolean;
  rotaBekliyor: boolean;
  // 3755: emre sabitlenen parça (çizim) revizyonu; seçilmemiş emirde üçü de null.
  parcaRevizyonKodu: string | null;
  parcaCizimBelgeId: number | null;
  parcaCizimRevizyonId: number | null;
  // 4282: partilere dağıtılmış ana emir; açık adımları çalışmaz, durumu partilerden gelir.
  ustKayit: boolean;
  // 4323 a: partinin bağlı olduğu sipariş teslim takvimi satırı.
  siparisTakvimId: number | null;
  // 4322 a: telafi emrinin kaynağı (kök emir); telafi değilse null.
  telafiKaynakEmirId: number | null;
  // 4309 D2: bu emir seviyede patlatılan emrin kesilen alt parçası için açıldıysa beslediği emir ve düğüm; ana emir silinince emir null, düğüm kalır.
  besledigiEmirId: number | null;
  besledigiDugum: string | null;
  // 4298: 'eski' emirde fason arkasına kendiliğinden kontrol adımı ve aktarım; 'rota' emirde kontrol rotadan gelir, dönüş hep girişle.
  kontrolModeli: KontrolModeli;
  // 5069: hatalı parçanın kolu: adedi parçadır ve bu emrin mamul adedinden düşülmemiştir; carpan bir mamulün parçası. Öteki emirde ikisi de null.
  parcaEmirId: number | null;
  parcaCarpani: number | null;
  surum: number;
}

const UST = `e.id, e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd", e.adet, e.istasyon_id AS "istasyonId",
  e.malzeme_no AS "malzemeNo", e.kaynak_rota_revizyonu_id AS "kaynakRotaRevizyonId", e.oncelik::int AS oncelik,
  ${TARIH('e.baslangic')} AS baslangic, ${TARIH('e.teslim')} AS teslim, e.durum, e.arsiv, e.aciklama, ${ISO('e.acilma')} AS acilma,
  ${NULLU_ISO('e.baslama')} AS baslama, ${NULLU_ISO('e.bitis')} AS bitis, e.saglam_adet AS "saglamAdet",
  e.ust_emir_id AS "ustEmirId", e.bolunme_sira AS "bolunmeSira", e.birlestigi_emir_id AS "birlestigiEmirId",
  e.birlesme_op_no AS "birlesmeOpNo", e.emir_turu AS "emirTuru", e.proje_id AS "projeId", e.siparis_satiri_id AS "siparisSatiriId", e.iade_siparis_satiri_id AS "iadeSiparisSatiriId",
  e.teslim_bagli AS "teslimBagli", e.siparis_parti_id AS "siparisPartiId", e.siparis_takvim_id AS "siparisTakvimId",
  e.acilis_kaynagi AS "acilisKaynagi", uretim_emri_smartes_yonetir_mi(e.acilis_kaynagi, e.smartes_yonetim) AS "smartesYonetiyor", e.rota_bekliyor AS "rotaBekliyor",
  e.parca_revizyon_kodu AS "parcaRevizyonKodu", e.parca_cizim_belge_id AS "parcaCizimBelgeId", e.parca_cizim_revizyon_id AS "parcaCizimRevizyonId", e.ust_kayit AS "ustKayit",
  e.telafi_kaynak_emir_id AS "telafiKaynakEmirId", e.besledigi_emir_id AS "besledigiEmirId", e.besledigi_dugum AS "besledigiDugum", e.kontrol_modeli AS "kontrolModeli",
  e.parca_emir_id AS "parcaEmirId", e.parca_carpani AS "parcaCarpani", e.surum`;

// Liste iş emirli emirleri ya da arşivi verir; bugünkü adımsız (istasyonlu) emir bu listede yoktur.
// Arşiv ve proje listesi bütün durumları verir; ana liste `hepsi` değilse yalnız açık emirleri (kart #1323).
// 3855: `malzemeNo` verilince yalnız o ürünün emirleri; arşiv ve proje listesinde kullanılmaz.
export function ustEmirler(db: Db, arsiv: boolean, projeId: number | null = null, hepsi = true, malzemeNo: number | null = null): Promise<UstEmirSatiri[]> {
  if (projeId !== null) return db.sorgu(`SELECT ${UST} FROM uretim_emri e WHERE NOT e.arsiv AND e.malzeme_no IS NOT NULL AND e.proje_id = $1 ORDER BY e.id DESC`, [projeId]);
  if (!arsiv && malzemeNo !== null) {
    return db.sorgu<UstEmirSatiri>(
      `SELECT ${UST} FROM uretim_emri e WHERE NOT e.arsiv AND e.malzeme_no = $1${hepsi ? '' : ` AND NOT ${KAPALI}`} ORDER BY e.id DESC`, [malzemeNo],
    );
  }
  return db.sorgu<UstEmirSatiri>(
    `SELECT ${UST} FROM uretim_emri e WHERE ${arsiv ? 'e.arsiv' : `NOT e.arsiv AND e.malzeme_no IS NOT NULL${hepsi ? '' : ` AND NOT ${KAPALI}`}`} ORDER BY e.id DESC`,
  );
}

// Listeyle (ustEmirler, arşiv dışı) aynı emirler, durum, başlamış iş emri ve gecikmeye göre gruplu; kapsam süzgeci yok, biten de sayılır.
export function adimliOzetGruplari(db: Db, bugun: string, gizli: readonly number[]): Promise<{ durum: EmirDurumu; baslamis: boolean; gecikmis: boolean; sayi: number }[]> {
  return db.sorgu(
    `SELECT CASE WHEN e.durum = 'bitti' AND NOT ${KAPALI} THEN 'basladi' ELSE e.durum END AS durum,
            EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum <> 'bekliyor') AS baslamis,
            COALESCE(e.teslim < $1::date, false) AS gecikmis,
            count(*)::int AS sayi
       FROM uretim_emri e
      WHERE NOT e.arsiv AND e.malzeme_no IS NOT NULL AND NOT (e.id = ANY($2::int[]))
      GROUP BY 1, 2, 3`,
    [bugun, [...gizli]],
  );
}

const BITEN_UST = `FROM uretim_emri e WHERE NOT e.arsiv AND e.malzeme_no IS NOT NULL AND ${KAPALI} AND ($1::text IS NULL OR e.durum = $1) AND ${ARAMA('2')}
  AND NOT (e.id = ANY($3::int[]))`;
// Kimliği verilen emirler, durumu ne olursa olsun (biten listenin sayfasındaki emirlerin adımları).
export const ustEmirlerKimlikle = (db: Db, idler: readonly number[]): Promise<UstEmirSatiri[]> => db.sorgu<UstEmirSatiri>(
  `SELECT ${UST} FROM uretim_emri e WHERE NOT e.arsiv AND e.malzeme_no IS NOT NULL AND e.id = ANY($1::int[]) ORDER BY e.id DESC`, [[...idler]]);

export async function bitenUstEmirSay(db: Db, s: BitenSuzgeci): Promise<number> {
  return (await db.tek<{ n: number }>(`SELECT count(*)::int AS n ${BITEN_UST}`, [s.durum, s.ara, [...(s.gizli ?? [])]]))?.n ?? 0;
}

export function bitenUstEmirler(db: Db, s: BitenSuzgeci, d: Dilim): Promise<UstEmirSatiri[]> {
  return db.sorgu<UstEmirSatiri>(`SELECT ${UST} ${BITEN_UST} ORDER BY e.id DESC LIMIT $4 OFFSET $5`, [s.durum, s.ara, [...(s.gizli ?? [])], d.sinir, d.atla]);
}

export function ustEmirBul(db: Db, id: number, kilit = false): Promise<UstEmirSatiri | null> {
  return db.tek<UstEmirSatiri>(`SELECT ${UST} FROM uretim_emri e WHERE e.id = $1${kilit ? ' FOR UPDATE' : ''}`, [id]);
}

// 4298: 'eski' emirde fason arkasına kendiliğinden kontrol adımı girer, 'rota' emirde kontrol rotadan gelir.
export async function kontrolModeliGetir(db: Db, id: number): Promise<KontrolModeli | null> {
  return (await db.tek<{ m: KontrolModeli }>('SELECT kontrol_modeli AS m FROM uretim_emri WHERE id = $1', [id]))?.m ?? null;
}

export function kontrolModelleriGetir(db: Db, idler: readonly number[]): Promise<{ id: number; model: KontrolModeli }[]> {
  return db.sorgu('SELECT id, kontrol_modeli AS model FROM uretim_emri WHERE id = ANY($1::int[])', [[...idler]]);
}

export function ustEmirlerBul(db: Db, idler: readonly number[]): Promise<UstEmirSatiri[]> {
  return emirBirKez(db, 'ustEmirlerBul', idler, () => db.sorgu<UstEmirSatiri>(`SELECT ${UST} FROM uretim_emri e WHERE e.id = ANY($1::int[]) ORDER BY e.id`, [[...idler]]));
}

// Verilen malzemelerin ya da çizimi verilen belgeye sabit olan açık emirler (4951). Ürünü olan emir arşivlenmez.
export interface AcikEmirCizimi { id: number; emirNo: string; malzemeNo: number | null; belgeId: number | null; revizyonId: number | null; kod: string | null }
export function acikEmirCizimleriniGetir(db: Db, belgeId: number, malzemeNolar: readonly number[]): Promise<AcikEmirCizimi[]> {
  return db.sorgu<AcikEmirCizimi>(
    `SELECT e.id, e.emir_no AS "emirNo", e.malzeme_no AS "malzemeNo", e.parca_cizim_belge_id AS "belgeId", e.parca_cizim_revizyon_id AS "revizyonId", e.parca_revizyon_kodu AS kod
       FROM uretim_emri e
      WHERE e.durum IN ('taslak', 'planli', 'basladi') AND (e.parca_cizim_belge_id = $1 OR e.malzeme_no = ANY($2::int[]))
      ORDER BY e.emir_no, e.id`,
    [belgeId, [...malzemeNolar]],
  );
}

// Hatalı parçanın kolu (5069): parçanın çıktığı emir ve o adımda bir mamulün parçası.
export interface ParcaKolu { emirId: number; carpan: number }
export interface UstEmirYazisi {
  parcaNo: string;
  parcaAd: string;
  adet: number;
  istasyonId: number | null;
  malzemeNo: number;
  // Rotasız emirde null (B13).
  kaynakRotaRevizyonId: number | null;
  oncelik: number;
  baslangic: string | null;
  teslim: string | null;
  aciklama: string | null;
  durum: 'taslak' | 'planli';
  // 4298 madde 6: yeni emir 'rota'; türetilen emir (parti, kol) kaynağınınkini taşır. Zorunlu: her açılış yeri seçer.
  kontrolModeli: KontrolModeli;
  // Yalnız bölünen alt partide dolu.
  ustEmirId?: number;
  bolunmeSira?: number;
  birlesmeOpNo?: number | null;
  emirTuru: EmirTuru;
  // Boşsa tablo eski biçimi (UE-) yazar.
  emirNo?: string | null;
  projeId?: number | null;
  siparisSatiriId?: number | null;
  patlatmaId?: number | null;
  teslimBagli?: boolean;
  siparisPartiId?: number | null;
  // 5818: müşteriden dönenin yerine açılan emrin kalemi; siparisSatiriId ile birlikte dolu olmaz.
  iadeSiparisSatiriId?: number | null;
  acilisKaynagi?: 'siparis_onayi' | 'smartes' | null;
  smartesNo?: string | null;
  rotaBekliyor?: boolean;
  eskiRevizyonGerekcesi?: string | null;
  // 4322 a: telafi emrinin kaynağı (kök emir); yalnız telafi türünde dolu (CHECK uretim_emri_telafi_kaynakli).
  telafiKaynakEmirId?: number | null;
  parcaRevizyonu?: { kod: string | null; belgeId: number; revizyonId: number } | null;
  besledigiEmirId?: number | null;
  besledigiDugum?: string | null;
  parca?: ParcaKolu | null;
}

export async function ustEmirEkle(db: Db, e: UstEmirYazisi, acanId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id, oncelik, baslangic, teslim,
       aciklama, durum, ust_emir_id, bolunme_sira, birlesme_op_no, emir_turu, emir_no, proje_id, siparis_satiri_id, patlatma_id,
       teslim_bagli, siparis_parti_id, acilis_kaynagi, rota_bekliyor, eski_revizyon_gerekcesi, parca_revizyon_kodu, parca_cizim_belge_id, parca_cizim_revizyon_id,
       telafi_kaynak_emir_id, besledigi_emir_id, besledigi_dugum, kontrol_modeli, smartes_no, parca_emir_id, parca_carpani, iade_siparis_satiri_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10::date, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36) RETURNING id`,
    [e.parcaNo, e.parcaAd, e.adet, e.istasyonId, acanId, e.malzemeNo, e.kaynakRotaRevizyonId, e.oncelik, e.baslangic, e.teslim, e.aciklama, e.durum,
      e.ustEmirId ?? null, e.bolunmeSira ?? null, e.birlesmeOpNo ?? null, e.emirTuru, e.emirNo ?? null, e.projeId ?? null,
      e.siparisSatiriId ?? null, e.patlatmaId ?? null, e.teslimBagli ?? false, e.siparisPartiId ?? null, e.acilisKaynagi ?? null, e.rotaBekliyor ?? false,
      e.eskiRevizyonGerekcesi ?? null, e.parcaRevizyonu?.kod ?? null, e.parcaRevizyonu?.belgeId ?? null, e.parcaRevizyonu?.revizyonId ?? null,
      e.telafiKaynakEmirId ?? null, e.besledigiEmirId ?? null, e.besledigiDugum ?? null, e.kontrolModeli, e.smartesNo ?? null, e.parca?.emirId ?? null, e.parca?.carpan ?? null,
      e.iadeSiparisSatiriId ?? null],
  );
  if (satir === null) throw new Error('Üretim emri eklenemedi.');
  return satir.id;
}

// 1476-C: çok katmanlı emrin iş emirlerinin düğümü (rotadaki malzeme ve op numarası, kök başına adet); tek katmanlı emirde satır yok.
// dugumSonu: alt düğümün son adımı (düğüm içinde ardılı yok; çıktısı tüketen üst adıma gider); kökte her zaman false.
export interface DugumSatiri {
  isEmriId: number; uretimEmriId: number; opNo: number; dugum: string; malzemeNo: number; kaynakOpNo: number; birimCarpani: string; dugumSonu: boolean;
}
const DUGUMLER = `SELECT i.id AS "isEmriId", i.uretim_emri_id AS "uretimEmriId", i.op_no AS "opNo", i.dugum, i.dugum_malzeme_id AS "malzemeNo", i.kaynak_op_no AS "kaynakOpNo",
        i.birim_carpani::text AS "birimCarpani",
        i.dugum <> '0' AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri_onculu o JOIN uretim_emirleri_is_emri a ON a.id = o.is_emri_id
                                        WHERE o.oncul_is_emri_id = i.id AND a.dugum = i.dugum)
        -- 4304: kolun ardılsız adımı üstteki birleşme adımına döner; o adım aynı düğümdeyse parça düğümün ortasındadır.
        AND NOT EXISTS (SELECT 1 FROM uretim_emri k JOIN uretim_emirleri_is_emri b ON b.uretim_emri_id = k.ust_emir_id AND b.op_no = k.birlesme_op_no
                         WHERE k.id = i.uretim_emri_id AND b.dugum = i.dugum
                           AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri_onculu o WHERE o.oncul_is_emri_id = i.id)) AS "dugumSonu", i.sira
   FROM uretim_emirleri_is_emri i WHERE i.dugum IS NOT NULL`;
export function dugumleriGetir(db: Db, emirIdleri: readonly number[]): Promise<DugumSatiri[]> {
  return emirBirKez(db, 'dugumleriGetir', emirIdleri, () => db.sorgu<DugumSatiri>(`${DUGUMLER} AND i.uretim_emri_id = ANY($1::int[]) ORDER BY i.uretim_emri_id, i.sira`, [[...emirIdleri]]));
}

// 5019: bölünen işin stok zincirindeki üst adımların düğümü de; aynı op numarasında alttaki işinki geçerlidir. emirId: bölünen iş.
export function zincirDugumleriGetir(db: Db, emirIdleri: readonly number[]): Promise<(DugumSatiri & { emirId: number })[]> {
  return db.sorgu<DugumSatiri & { emirId: number }>(
    `WITH RECURSIVE ata(kok, emir_id, derinlik) AS (
       SELECT e.id, e.id, 0 FROM uretim_emri e WHERE e.id = ANY($1::int[]) AND e.patlatma_id IS NOT NULL
       UNION ALL SELECT a.kok, e.ust_emir_id, a.derinlik + 1 FROM ata a JOIN uretim_emri e ON e.id = a.emir_id WHERE e.ust_emir_id IS NOT NULL)
     SELECT DISTINCT ON (a.kok, x."opNo") a.kok AS "emirId", x.* FROM ata a JOIN (${DUGUMLER}) x ON x."uretimEmriId" = a.emir_id
      ORDER BY a.kok, x."opNo", a.derinlik, x.sira`,
    [[...emirIdleri]],
  );
}

// 5528: emrinPatlatmasi'nın toplu biçimi; bölünen iş patlatmayı kendi satırında taşır. Tek katmanlı emir listede yoktur.
export function emirlerinPatlatmalari(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; patlatmaId: number }[]> {
  return db.sorgu('SELECT id AS "emirId", patlatma_id AS "patlatmaId" FROM uretim_emri WHERE id = ANY($1::int[]) AND patlatma_id IS NOT NULL', [[...new Set(emirIdleri)]]);
}

// 1476: emrin açıldığı patlamış rota; tek katmanlı emirde null.
export async function emrinPatlatmasi(db: Db, emirId: number): Promise<number | null> {
  return (await db.tek<{ p: number | null }>('SELECT patlatma_id AS p FROM uretim_emri WHERE id = $1', [emirId]))?.p ?? null;
}

// 4309 D2: emri besleyen alt parça emirleri (iptal dahil; ekran durumu gösterir), düğüm sırasıyla.
export function besleyenEmirler(db: Db, emirId: number): Promise<{ id: number; emirNo: string; durum: string; dugum: string }[]> {
  return db.sorgu(
    `SELECT id, emir_no AS "emirNo", durum, besledigi_dugum AS dugum FROM uretim_emri WHERE besledigi_emir_id = $1 ORDER BY string_to_array(besledigi_dugum, '.')::int[], id`,
    [emirId],
  );
}

// 5551: işi (partiyse bölündüğü işi de) besleyen alt işler, partileriyle. İptal edilmişin girmiş parçası da işindir; bağsız alt iş gelmez.
export const besleyenIsler = (db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; id: number; malzemeId: number }[]> => (emirIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
  `WITH RECURSIVE yukari(bas, id) AS (
     SELECT id, id FROM uretim_emri WHERE id = ANY($1::int[])
     UNION SELECT y.bas, u.id FROM yukari y JOIN uretim_emri k ON k.id = y.id JOIN uretim_emri u ON u.id = k.ust_emir_id AND u.malzeme_no = k.malzeme_no
   ), besleyen(bas, id) AS (
     SELECT y.bas, a.id FROM yukari y JOIN uretim_emri a ON a.besledigi_emir_id = y.id
     UNION SELECT b.bas, k.id FROM besleyen b JOIN uretim_emri u ON u.id = b.id JOIN uretim_emri k ON k.ust_emir_id = u.id AND k.malzeme_no = u.malzeme_no
   ) SELECT b.bas AS "emirId", e.id, e.malzeme_no AS "malzemeId" FROM besleyen b JOIN uretim_emri e ON e.id = b.id WHERE e.malzeme_no IS NOT NULL ORDER BY b.bas, e.id`, [[...emirIdleri]]));

export async function emirNoVarMi(db: Db, emirNo: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM uretim_emri WHERE emir_no = $1', [emirNo])) !== null;
}

// Emir numarasından kimlik; bulunamayan numara haritada yok, boş dizide sorgu yok.
export async function emirIdleri(db: Db, emirNolari: readonly string[]): Promise<Map<string, number>> {
  const tekil = [...new Set(emirNolari)];
  if (tekil.length === 0) return new Map();
  const satirlar = await db.sorgu<{ id: number; emirNo: string }>('SELECT id, emir_no AS "emirNo" FROM uretim_emri WHERE emir_no = ANY($1::text[])', [tekil]);
  return new Map(satirlar.map((x) => [x.emirNo, x.id]));
}

export async function kolSayisi(db: Db, ustEmirId: number): Promise<number> {
  return (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri WHERE ust_emir_id = $1', [ustEmirId]))?.n ?? 0;
}

// Sürüm denetimli yazmalar satır döndürmezse kayıt yoktur ya da sürüm ilerlemiştir (surumluGuncelle ayırır).
export function planaAlYaz(db: Db, id: number, surum: number): Promise<{ id: number } | null> {
  return db.tek(`UPDATE uretim_emri SET durum = 'planli', surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id`, [id, surum]);
}

// Bölme ve birleştirme emrin adedini değiştirir; sürüm denetimlidir.
export function adetYaz(db: Db, id: number, adet: number, surum: number): Promise<{ id: number } | null> {
  return db.tek('UPDATE uretim_emri SET adet = $2, surum = surum + 1 WHERE id = $1 AND surum = $3 RETURNING id', [id, adet, surum]);
}

// 4282 madde 6: üst kaydın doğrudan partileri; kapanışı bunlardan çıkar (kural ustKaydinKapanisi).
export function ustKaydinPartileri(db: Db, id: number): Promise<{ durum: EmirDurumu; birlesti: boolean; adet: number; baslama: string | null; bitis: string | null }[]> {
  return db.sorgu(
    `SELECT durum, birlestigi_emir_id IS NOT NULL AS birlesti, adet, ${NULLU_ISO('baslama')} AS baslama, ${NULLU_ISO('bitis')} AS bitis
       FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id`,
    [id],
  );
}

// Üst kaydın kapanışı: bitti sağlamsız (üretim partilerde sayılır), iptal; yalnız açık üst kayıt yazılır. Bitiş olayı verilmez (kapanış
// listesine düşmez, stok ve sevkiyat partilerin bitişinden yazar).
export function ustKaydiKapanisYaz(
  db: Db, id: number, k: { durum: 'bitti'; baslama: string | null; bitis: string | null } | { durum: 'iptal' },
): Promise<{ id: number } | null> {
  return k.durum === 'bitti'
    ? db.tek(
      `UPDATE uretim_emri SET durum = 'bitti', istasyon_id = NULL, saglam_adet = 0, baslama = COALESCE($2::timestamptz, $3::timestamptz, now()),
              bitis = COALESCE($3::timestamptz, now()), surum = surum + 1
        WHERE id = $1 AND ust_kayit AND durum IN ('taslak', 'planli', 'basladi') RETURNING id`,
      [id, k.baslama, k.bitis],
    )
    : db.tek(
      `UPDATE uretim_emri SET durum = 'iptal', iptal = now(), surum = surum + 1
        WHERE id = $1 AND ust_kayit AND durum IN ('taslak', 'planli', 'basladi') RETURNING id`,
      [id],
    );
}

// 4384: listelerin üst kayıt özeti için verilen üst kayıtların doğrudan partileri (ustKaydinPartileri'nin toplu biçimi).
export function ustKayitlarinPartileri(db: Db, idler: readonly number[]): Promise<{ ustEmirId: number; durum: EmirDurumu; birlesti: boolean; adet: number }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT ust_emir_id AS "ustEmirId", durum, birlestigi_emir_id IS NOT NULL AS birlesti, adet
       FROM uretim_emri WHERE ust_emir_id = ANY($1::int[]) ORDER BY id`,
    [[...idler]],
  );
}

// 4391: emirlerin üst kayıt ataları: emirden yukarı, üst dağıtım kaydı (ust_kayit) olduğu sürece çıkılır (telafi kökü kuralı, 4322 Risk
// x4). Üstü üst kayıt olmayan emrin atası yoktur; partinin partisi (üst kayıtsız bölme) kendi işini taşır.
export function ustKayitAtalariGetir(db: Db, idler: readonly number[]): Promise<{ emirId: number; ataId: number }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE yol(emir_id, ust, derinlik) AS (
       SELECT e.id, e.ust_emir_id, 0 FROM uretim_emri e WHERE e.id = ANY($1::int[])
       UNION ALL
       SELECT y.emir_id, u.ust_emir_id, y.derinlik + 1 FROM yol y JOIN uretim_emri u ON u.id = y.ust WHERE u.ust_kayit AND y.derinlik < 50
     )
     SELECT y.emir_id AS "emirId", y.ust AS "ataId" FROM yol y JOIN uretim_emri u ON u.id = y.ust WHERE u.ust_kayit ORDER BY y.emir_id, y.derinlik`,
    [[...idler]],
  );
}

// İşin müşterisini taşıyan en yakın kayıtlar: emrin kendi sipariş satırı ya da projesi, yoksa bağlı olduğu işinki (bölünen iş ve kol üst
// emrine, alt parça beslediği emre, ayrılan parça çıktığı emre, telafi ve rework kaynağına bakar). Bulunan dalda daha yukarı çıkılmaz.
export function emirMusteriBaglari(db: Db, idler: readonly number[]): Promise<{ emirId: number; siparisSatiriId: number | null; projeId: number | null }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE yol(emir_id, id, siparis_satiri_id, proje_id, derinlik) AS (
       SELECT e.id, e.id, COALESCE(e.siparis_satiri_id, e.iade_siparis_satiri_id), e.proje_id, 0 FROM uretim_emri e WHERE e.id = ANY($1::int[])
       UNION
       SELECT y.emir_id, u.id, COALESCE(u.siparis_satiri_id, u.iade_siparis_satiri_id), u.proje_id, y.derinlik + 1
         FROM yol y JOIN uretim_emri e ON e.id = y.id
              CROSS JOIN LATERAL unnest(ARRAY[e.ust_emir_id, e.besledigi_emir_id, e.parca_emir_id, e.telafi_kaynak_emir_id]) b(ust)
              JOIN uretim_emri u ON u.id = b.ust
        WHERE y.siparis_satiri_id IS NULL AND y.proje_id IS NULL AND y.derinlik < 50
     )
     SELECT DISTINCT emir_id AS "emirId", siparis_satiri_id AS "siparisSatiriId", CASE WHEN siparis_satiri_id IS NULL THEN proje_id END AS "projeId"
       FROM yol WHERE siparis_satiri_id IS NOT NULL OR proje_id IS NOT NULL`,
    [[...idler]],
  );
}

// Emrin hangi siparişin işi olduğunu taşıyan en yakın kayıtlar: kendi kalemi ya da onayı geri alınınca yazılan siparişi, yoksa üst işinki
// (yollar emirMusteriBaglari ile aynı). Proje durdurmaz: alt parça emri projesini taşır, siparişini taşımaz. Bağı olmayan emir gelmez.
export function emirSiparisSahipleri(db: Db, idler: readonly number[]): Promise<{ emirId: number; siparisSatiriId: number | null; siparisId: number | null }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE yol(emir_id, id, siparis_satiri_id, cozulen_siparis_id, derinlik) AS (
       SELECT e.id, e.id, COALESCE(e.siparis_satiri_id, e.iade_siparis_satiri_id), e.cozulen_siparis_id, 0 FROM uretim_emri e WHERE e.id = ANY($1::int[])
       UNION
       SELECT y.emir_id, u.id, COALESCE(u.siparis_satiri_id, u.iade_siparis_satiri_id), u.cozulen_siparis_id, y.derinlik + 1
         FROM yol y JOIN uretim_emri e ON e.id = y.id
              CROSS JOIN LATERAL unnest(ARRAY[e.ust_emir_id, e.besledigi_emir_id, e.parca_emir_id, e.telafi_kaynak_emir_id]) b(ust)
              JOIN uretim_emri u ON u.id = b.ust
        WHERE y.siparis_satiri_id IS NULL AND y.cozulen_siparis_id IS NULL AND y.derinlik < 50
     )
     SELECT DISTINCT emir_id AS "emirId", siparis_satiri_id AS "siparisSatiriId", CASE WHEN siparis_satiri_id IS NULL THEN cozulen_siparis_id END AS "siparisId"
       FROM yol WHERE siparis_satiri_id IS NOT NULL OR cozulen_siparis_id IS NOT NULL`,
    [[...idler]],
  );
}

// Ekranın üst kayıt durumu: verilen üst kayıtlardan partilerinden biri başlamış (ya da bitmiş) olanlar.
export async function partisiBaslamisUstKayitlar(db: Db, idler: readonly number[]): Promise<Set<number>> {
  if (idler.length === 0) return new Set();
  const satirlar = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT u.id FROM uretim_emri u JOIN uretim_emri p ON p.ust_emir_id = u.id AND p.birlestigi_emir_id IS NULL
      WHERE u.id = ANY($1::int[]) AND u.ust_kayit
        AND (p.durum IN ('basladi', 'bitti') OR EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = p.id AND i.durum <> 'bekliyor'))`,
    [[...idler]],
  );
  return new Set(satirlar.map((x) => x.id));
}

// 4282: dağıtımdan sonra ana emrin adedi ve üst kayıt bayrağı birlikte yazılır (adet 0 yalnız üst kayıtta olur).
export function dagitimYaz(db: Db, id: number, adet: number, ustKayit: boolean, surum: number): Promise<{ id: number } | null> {
  return db.tek('UPDATE uretim_emri SET adet = $2, ust_kayit = $3, surum = surum + 1 WHERE id = $1 AND surum = $4 RETURNING id', [id, adet, ustKayit, surum]);
}

export interface AltPartiSatiri {
  id: number;
  ustEmirId: number;
  bolunmeSira: number;
  adet: number;
  durum: EmirDurumu;
  birlesmeOpNo: number | null;
  // 5069: adedi parça olan kol; üst emrin mamul adediyle toplanmaz.
  parcaKolu: boolean; parcaEmirId: number | null;
  // Kolun kendi adımları: birleşmesiz kolun almadığı paralel dalın adımını üst emir kol için de yapar (5532).
  opNolari: number[];
}

// Verilen emirlerin bütün alt partileri (torunlar dahil); bölme ağacı derinlik sınırsızdır.
// UNION: birden çok kökten okunan ağaçta torun bir kez gelir.
export function altPartilerGetir(db: Db, idler: readonly number[]): Promise<AltPartiSatiri[]> {
  return db.sorgu<AltPartiSatiri>(
    `WITH RECURSIVE agac AS (
       SELECT id, ust_emir_id, bolunme_sira, adet, durum, birlesme_op_no, parca_emir_id FROM uretim_emri WHERE ust_emir_id = ANY($1::int[])
       UNION
       SELECT e.id, e.ust_emir_id, e.bolunme_sira, e.adet, e.durum, e.birlesme_op_no, e.parca_emir_id FROM uretim_emri e JOIN agac a ON e.ust_emir_id = a.id
     )
     SELECT id, ust_emir_id AS "ustEmirId", bolunme_sira AS "bolunmeSira", adet, durum, birlesme_op_no AS "birlesmeOpNo", parca_emir_id IS NOT NULL AS "parcaKolu", parca_emir_id AS "parcaEmirId",
       ARRAY(SELECT i.op_no FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = agac.id AND i.tur = 'rota') AS "opNolari" FROM agac ORDER BY id`,
    [[...idler]],
  );
}

export function kontrolListesiGetir(
  db: Db, isEmriIdleri: readonly number[],
): Promise<{ isEmriId: number; sira: number; ad: string; aciklama: string | null; asama: TalimatAsamasi; zorunlu: boolean; kontrol: object | null }[]> {
  return db.sorgu(
    `SELECT a.is_emri_id AS "isEmriId", a.sira, a.ad, a.aciklama, a.asama, a.zorunlu, a.kontrol FROM emir_adimi a
      WHERE a.is_emri_id = ANY($1::int[]) AND ${KALDIRILMAMIS('a')} ORDER BY a.is_emri_id, a.sira`,
    [[...isEmriIdleri]],
  );
}

export function ustIptalYaz(db: Db, id: number, surum: number): Promise<{ id: number } | null> {
  return db.tek(`UPDATE uretim_emri SET durum = 'iptal', iptal = now(), surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id`, [id, surum]);
}

// 4637 D6: hatalı kaydı iptal edilen kol kapanır; adedi üste döner (çağıran yazar), adımları bekler hâlde kalır (adimliIptal gibi).
export function hataliKoluIptalYaz(db: Db, id: number, surum: number): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE uretim_emri SET durum = 'iptal', iptal = now(), istasyon_id = NULL, surum = surum + 1
      WHERE id = $1 AND surum = $2 AND durum IN ('taslak', 'planli') RETURNING id`, [id, surum]);
}

// Dalın parçasını taşıyan kol ayrı ilerleyince adedi mamule çevrilir; sürümünü birleşme planının yazımı artırır.
export function parcaKolunuMamuleCevir(db: Db, id: number, adet: number): Promise<unknown> {
  return db.sorgu('UPDATE uretim_emri SET adet = $2, parca_emir_id = NULL, parca_carpani = NULL WHERE id = $1', [id, adet]);
}

// Birleşmeden iptal edilmiş kollar (mamul adediyle): emrin adedi onlar kadar düşmüştür. Hatalı kaydı iptal edilen kolun adedi emre dönmüştür, gelmez.
export function vazgecilenKollar(db: Db, emirId: number): Promise<{ sira: number; mamul: number }[]> {
  return db.sorgu(
    `SELECT k.bolunme_sira AS sira, k.adet AS mamul FROM uretim_emri k
      WHERE k.ust_emir_id = $1 AND k.durum = 'iptal' AND k.birlestigi_emir_id IS NULL AND k.parca_emir_id IS NULL AND k.bolunme_sira IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = k.id AND h.uretim_emri_id <> k.id AND h.iptal_zamani IS NOT NULL)`,
    [emirId],
  );
}

// Birleşme adımının op numarası kaynakta kalır: hedef o adıma gelen sağlamı buradan sayar (UE-PB7). parcaKalir: kol dalda iş yapıp üste döndü,
// parçası üstün parçasıdır; yapmadan dönen ya da kardeşine katılan kolun ayrılığı biter.
export function birlesenPartiyiKapat(db: Db, id: number, hedefId: number, surum: number, birlesmeOpNo: number, parcaKalir: boolean): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2, birlesme_op_no = $4, surum = surum + 1,
            parca_emir_id = CASE WHEN $5 THEN parca_emir_id END, parca_carpani = CASE WHEN $5 THEN parca_carpani END
      WHERE id = $1 AND surum = $3 RETURNING id`,
    [id, hedefId, surum, birlesmeOpNo, parcaKalir],
  );
}

// Planlı birleşmeli kolun son adımı bitince kol kendiliğinden katılır (UE-PB6c): başlamış satır iptal kısıtına uysun diye
// başlama ve istasyon da boşalır (iş emirleri kendi zamanlarını tutar). Komut emri zaten kilitlemiştir.
export function kolKatildi(db: Db, id: number, hedefId: number): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emri SET durum = 'iptal', iptal = now(), baslama = NULL, istasyon_id = NULL, birlestigi_emir_id = $2, surum = surum + 1
      WHERE id = $1`,
    [id, hedefId],
  );
}

export function adetEkle(db: Db, id: number, ek: number): Promise<unknown> {
  return db.sorgu('UPDATE uretim_emri SET adet = adet + $2, surum = surum + 1 WHERE id = $1', [id, ek]);
}

export function birlesmePlaniKaldir(db: Db, id: number): Promise<unknown> {
  return db.sorgu('UPDATE uretim_emri SET birlesme_op_no = NULL, surum = surum + 1 WHERE id = $1', [id]);
}
export function birlesmePlaniYaz(db: Db, id: number, opNo: number | null, surum: number): Promise<{ id: number } | null> {
  return db.tek('UPDATE uretim_emri SET birlesme_op_no = $2, surum = surum + 1 WHERE id = $1 AND surum = $3 RETURNING id', [id, opNo, surum]);
}

// Emirden bölünmüş bütün kollar (katılmış olanlar dahil: katılan kolun yaptığı adımlar da bu sıradan okunur). Tek ifadede yazılır, zincirleme kaymaz;
// sürüm artmaz, kolun açık ekranı ret almaz. Dağıtılmış parti (bölünme sırası 1, birleşmesi yok) işi baştan yapar: önüne adım girse de 1'de kalır.
const PARTI_DEGIL = 'NOT (e.bolunme_sira = 1 AND e.birlesme_op_no IS NULL)';
export function kollariKilitle(db: Db, ustEmirId: number): Promise<unknown> {
  return db.sorgu(`SELECT e.id FROM uretim_emri e WHERE e.ust_emir_id = $1 AND ${PARTI_DEGIL} ORDER BY e.id FOR NO KEY UPDATE`, [ustEmirId]);
}
export function bolunmeSiralariniYaz(db: Db, ustEmirId: number, siralar: readonly { eski: number; yeni: number }[]): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emri e SET bolunme_sira = y.yeni FROM unnest($2::int[], $3::int[]) y(eski, yeni) WHERE e.ust_emir_id = $1 AND e.bolunme_sira = y.eski AND ${PARTI_DEGIL}`,
    [ustEmirId, siralar.map((x) => x.eski), siralar.map((x) => x.yeni)],
  );
}

// Adımın durumu emrin görünen durumunu değiştirir (ör. ilk fason gidişi emri "başladı" gösterir); eski sürümü tutan ekran bunu
// sürüm çakışması olarak görsün diye emrin sürümü de artar.
export function emirSurumunuArtir(db: Db, id: number): Promise<unknown> {
  return db.sorgu('UPDATE uretim_emri SET surum = surum + 1 WHERE id = $1', [id]);
}

export function surumArtir(db: Db, id: number, surum: number): Promise<{ id: number } | null> {
  return db.tek('UPDATE uretim_emri SET surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id', [id, surum]);
}

export interface BirlesenKolSatiri {
  id: number;
  ustEmirId: number | null;
  bolunmeSira: number | null;
  birlesmeOpNo: number | null;
  adet: number;
  // Kolun son biten iş emrinin sağlamı; kol hiç adım bitirmediyse null (parçalar olduğu gibi katıldı).
  cikis: number | null;
  parcaKolu: boolean;
}

// Bu emre katılmış kollar: elde kalan hesabı katıldıkları adıma gelen sağlamı sayar.
export const birlesenKollarGetir = (db: Db, hedefId: number): Promise<BirlesenKolSatiri[]> => emirlereBirlesenKollar(db, [hedefId]);
export function emirlereBirlesenKollar(db: Db, hedefIdleri: readonly number[]): Promise<(BirlesenKolSatiri & { hedefId: number })[]> {
  return db.sorgu(
    `SELECT e.birlestigi_emir_id AS "hedefId", e.id, e.ust_emir_id AS "ustEmirId", e.bolunme_sira AS "bolunmeSira", e.birlesme_op_no AS "birlesmeOpNo", e.adet,
            (SELECT i.saglam_adet FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum = 'tamam' ORDER BY i.sira DESC LIMIT 1) AS cikis,
            e.parca_emir_id IS NOT NULL AS "parcaKolu"
       FROM uretim_emri e WHERE e.birlestigi_emir_id = ANY($1::int[]) ORDER BY e.id`,
    [[...hedefIdleri]],
  );
}

// 5069, 5164: adedi parça olan kollar emir başına. kaynak: parça bu emirden ayrıldı (adımı burada yapılmadı); gelir: kol bu emre katılır.
// Kolun son adımından ayrılan parça kardeş koldur: kaynağı kol, katılacağı yer üst emirdir. sira: ayrıldığı adımın bu emirdeki sırası: hatalı
// parçada hatalı adım, planlamanın kolunda bölünme sırası. siralar: bu emrin adımlarından kolun yaptıkları; ardlarına emrin kalan parçası için
// girmiş kalite ve rework adımları da sayılır, kolun parçası onlardan geçmez (5196). cikan: kolun getirdiği parça, katılana kadar null.
// Hatalı kaydı koldan sonra yazılır; o ana kadar adım kolun kopyasından okunur. Kaydı iptal edilen kolun parçası emre dönmüştür, gelmez.
export interface ParcaKoluSatiri {
  emirId: number; id: number; kaynak: boolean; gelir: boolean; sira: number | null; birlesmeOpNo: number | null; adet: number; carpan: number; acik: boolean; cikan: number | null;
  siralar: number[];
}
export function parcaKollariGetir(db: Db, emirIdleri: readonly number[]): Promise<ParcaKoluSatiri[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<ParcaKoluSatiri>(
    `SELECT p.*, ARRAY(SELECT a.sira FROM uretim_emirleri_is_emri a WHERE a.uretim_emri_id = p."emirId" AND (a.sira = p.sira OR (a.sira > p.sira
                         AND (p."birlesmeOpNo" IS NULL OR a.op_no < p."birlesmeOpNo") AND CASE WHEN a.tur = 'rota'
                         THEN EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = ANY(p.zincir) AND i.op_no = a.op_no)
                         ELSE (SELECT r.sira <= p.sira OR EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = ANY(p.zincir) AND i.op_no = r.op_no)
                                 FROM uretim_emirleri_is_emri r WHERE r.uretim_emri_id = a.uretim_emri_id AND r.tur = 'rota' AND r.sira < a.sira ORDER BY r.sira DESC LIMIT 1) END))
                        ORDER BY a.sira) AS siralar
       FROM (SELECT x.id AS "emirId", k.id, k.parca_emir_id = x.id AS kaynak, COALESCE(k.birlestigi_emir_id, k.ust_emir_id) = x.id AS gelir,
            CASE WHEN b.op_no IS NULL AND b.ust_emir_id = x.id THEN b.bolunme_sira ELSE (SELECT a.sira FROM uretim_emirleri_is_emri a WHERE a.uretim_emri_id = x.id AND a.op_no = COALESCE(b.op_no,
              (SELECT i.op_no FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = b.id ORDER BY i.sira DESC LIMIT 1))) END AS sira, b.zincir,
            k.birlesme_op_no AS "birlesmeOpNo", k.adet, k.parca_carpani AS carpan, k.durum NOT IN ('iptal', 'bitti') AS acik,
            CASE WHEN k.birlestigi_emir_id IS NOT NULL THEN COALESCE((SELECT i.saglam_adet FROM uretim_emirleri_is_emri i
              WHERE i.uretim_emri_id = k.id AND i.durum = 'tamam' ORDER BY i.sira DESC LIMIT 1), k.adet) END AS cikan
       FROM uretim_emri k
       JOIN unnest($1::int[]) x(id) ON x.id IN (k.parca_emir_id, COALESCE(k.birlestigi_emir_id, k.ust_emir_id))
       LEFT JOIN LATERAL (SELECT i.op_no, h.iptal_zamani FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
                           WHERE h.hedef_emir_id = k.id AND h.uretim_emri_id <> k.id ORDER BY h.id LIMIT 1) h ON true
       JOIN LATERAL (WITH RECURSIVE z AS (
                       SELECT k.id, k.ust_emir_id, k.bolunme_sira, ARRAY[k.id] AS zincir
                       UNION ALL
                       SELECT u.id, u.ust_emir_id, u.bolunme_sira, z.zincir || u.id FROM z JOIN uretim_emri u ON u.parca_emir_id = x.id AND u.id <> ALL(z.zincir)
                          AND u.id = COALESCE((SELECT y.uretim_emri_id FROM uretim_emirleri_hatali_kaydi y WHERE y.hedef_emir_id = z.id AND y.uretim_emri_id <> z.id ORDER BY y.id LIMIT 1), z.ust_emir_id))
                     SELECT z.*, (SELECT i.op_no FROM uretim_emirleri_hatali_kaydi y JOIN uretim_emirleri_is_emri i ON i.id = y.is_emri_id
                                   WHERE y.hedef_emir_id = z.id AND y.uretim_emri_id <> z.id ORDER BY y.id LIMIT 1) AS op_no
                       FROM z ORDER BY cardinality(z.zincir) DESC LIMIT 1) b ON true
      WHERE k.parca_emir_id IS NOT NULL AND h.iptal_zamani IS NULL) p ORDER BY p.id`,
    [[...new Set(emirIdleri)]],
  );
}

// 4335: bu emre birleşmiş kollar (birleşmiş kolun kendisine birleşmiş kolları dahil). Açık kol yoktur: üretimi daha kolda sürer.
export async function birlesmisKolKimlikleri(db: Db, emirId: number): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    `WITH RECURSIVE k AS (SELECT id FROM uretim_emri WHERE birlestigi_emir_id = $1
                          UNION SELECT e.id FROM uretim_emri e JOIN k ON e.birlestigi_emir_id = k.id)
     SELECT id FROM k ORDER BY id`,
    [emirId],
  )).map((r) => r.id);
}

// 5176: seçimsiz emir diliminin birleşme bağları (arşiv dışı, kartlı kol); kol kapalı emirdir, açık emirlerin diliminde yoktur.
export const birlesmeBaglari = (db: Db): Promise<{ id: number; birlestigiEmirId: number }[]> =>
  db.sorgu('SELECT id, birlestigi_emir_id AS "birlestigiEmirId" FROM uretim_emri WHERE birlestigi_emir_id IS NOT NULL AND NOT arsiv AND malzeme_no IS NOT NULL ORDER BY id DESC');

// 5167: adımdan önce ya da o adımda katılmış kollar, içlerine katılmış olanlarla: bu adımda işlenecek parçada onların hurdası da eksiktir.
export async function adimdaKatilmisKollar(db: Db, isEmriId: number): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    `WITH RECURSIVE k AS (SELECT e.id FROM uretim_emirleri_is_emri a JOIN uretim_emri e ON e.birlestigi_emir_id = a.uretim_emri_id
                            JOIN uretim_emirleri_is_emri b ON b.uretim_emri_id = a.uretim_emri_id AND b.op_no = e.birlesme_op_no AND b.sira <= a.sira WHERE a.id = $1
                          UNION SELECT e.id FROM uretim_emri e JOIN k ON e.birlestigi_emir_id = k.id)
     SELECT id FROM k ORDER BY id`,
    [isEmriId],
  )).map((r) => r.id);
}

// Emrin katılmış partileri (içlerine katılmış olanlarla) ve emirde katıldıkları adım; elle birleştirilende adım yoktur. Hatalı parçanın kolu parti değildir.
export const katilmisPartiler = (db: Db, emirId: number): Promise<{ id: number; isEmriId: number | null }[]> => db.sorgu(
  `WITH RECURSIVE k AS (SELECT e.id, b.id AS is_emri_id FROM uretim_emri e LEFT JOIN uretim_emirleri_is_emri b ON b.uretim_emri_id = e.birlestigi_emir_id AND b.op_no = e.birlesme_op_no
                         WHERE e.birlestigi_emir_id = $1
                        UNION SELECT e.id, k.is_emri_id FROM uretim_emri e JOIN k ON e.birlestigi_emir_id = k.id)
   SELECT id, is_emri_id AS "isEmriId" FROM k
    WHERE NOT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = k.id AND h.uretim_emri_id <> k.id) ORDER BY id`, [emirId]);

export function birlesmisKollar(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; kolId: number }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE k AS (SELECT birlestigi_emir_id AS emir_id, id FROM uretim_emri WHERE birlestigi_emir_id = ANY($1::int[])
                          UNION SELECT k.emir_id, e.id FROM uretim_emri e JOIN k ON e.birlestigi_emir_id = k.id)
     SELECT emir_id AS "emirId", id AS "kolId" FROM k ORDER BY emir_id, id`,
    [[...new Set(emirIdleri)]],
  );
}

const PARCANIN_KOMSU_EMIRLERI = (yon: 'geri' | 'ileri'): string => {
  const [bilinen, aranan] = yon === 'geri' ? ['h', 'k'] : ['k', 'h'];
  return `SELECT ${aranan}.id, false AS ust FROM uretim_emri k JOIN uretim_emri h ON h.id = k.birlestigi_emir_id WHERE ${bilinen}.id = z.id
         UNION ALL
         SELECT ${aranan}.id, true FROM uretim_emri h JOIN uretim_emri k ON k.id = h.ust_emir_id AND k.malzeme_no IS NOT DISTINCT FROM h.malzeme_no WHERE ${bilinen}.id = z.id`;
};
// Malzeme izi: düşüm yazıldığı emirde kalır, parça bölünme ve birleşmeyle başka emirde sürebilir. geri: verilen emirlerdeki parçanın geçmiş
// olabileceği emirler (katılan kollar, bölünmeden önceki üst emir), ileri: bu emirlerden geçen parçanın sürebileceği emirler; ikisi birbirinin
// tersidir. Verilenler dahildir. ust: emre yalnız üst emir üzerinden varılıyorsa true. Başka ürünü üreten üst emir izlenmez.
export function parcaninEmirleri(db: Db, emirIdleri: readonly number[], yon: 'geri' | 'ileri'): Promise<{ id: number; ust: boolean }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE z(id, ust) AS (
       SELECT unnest($1::int[]), false
       UNION SELECT x.id, z.ust OR x.ust FROM z CROSS JOIN LATERAL (${PARCANIN_KOMSU_EMIRLERI(yon)}) x)
     SELECT id, bool_and(ust) AS ust FROM z GROUP BY id ORDER BY id`, [[...new Set(emirIdleri)]]);
}
// Aynı okumanın geriye doğru, verilen her emir için ayrı sonuç veren biçimi (5702).
export function parcaninEmirleriAyri(db: Db, emirIdleri: readonly number[]): Promise<{ sorulan: number; id: number }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE z(sorulan, id) AS (
       SELECT x.id, x.id FROM unnest($1::int[]) x(id)
       UNION SELECT z.sorulan, x.id FROM z CROSS JOIN LATERAL (${PARCANIN_KOMSU_EMIRLERI('geri')}) x)
     SELECT sorulan, id FROM z ORDER BY 1, 2`, [[...new Set(emirIdleri)]]);
}

// 5702: emrin ürettiği her malzemenin (ürün ve çok katmanlı emrin alt parçaları) kendi ham maddesi: onu üreten operasyonların ilk girdisi ve o
// girdinin emirde yerine geçen ya da yerine geçtiği kartlar. Bölünmüş işte bölünmeden önceki emrin girdisidir. altParcali: parça emrin kendi
// alt parçalarından yapılır, tek ham maddesi yoktur.
export interface UrunHammaddesi { uretimEmriId: number; urunNo: number; hammaddeler: number[]; altParcali: boolean }
export function emirlerinHammaddeleri(db: Db, emirIdleri: readonly number[]): Promise<UrunHammaddesi[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE z(sorulan, id, ust, malzeme) AS (
       SELECT e.id, e.id, e.ust_emir_id, e.malzeme_no FROM uretim_emri e WHERE e.id = ANY($1::int[])
       UNION SELECT z.sorulan, u.id, u.ust_emir_id, u.malzeme_no FROM z JOIN uretim_emri u ON u.id = z.ust AND u.malzeme_no IS NOT DISTINCT FROM z.malzeme),
     kok AS (SELECT * FROM z WHERE NOT EXISTS (SELECT 1 FROM uretim_emri u WHERE u.id = z.ust AND u.malzeme_no IS NOT DISTINCT FROM z.malzeme)),
     ilk AS (
       SELECT DISTINCT ON (k.sorulan, i.dugum) k.sorulan, k.id AS emir, i.dugum, COALESCE(i.dugum_malzeme_id, k.malzeme) AS urun, b.malzeme_no AS girdi
         FROM kok k JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = k.id LEFT JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = i.id
        ORDER BY k.sorulan, i.dugum, b.id IS NULL, i.sira, b.id)
     SELECT ilk.sorulan AS "uretimEmriId", ilk.urun AS "urunNo",
            ARRAY(SELECT ilk.girdi WHERE ilk.girdi IS NOT NULL
                  UNION SELECT CASE WHEN x.ana_malzeme_no = ilk.girdi THEN x.alternatif_malzeme_no ELSE x.ana_malzeme_no END
                    FROM uretim_emirleri_bilesen_ikamesi x JOIN z ON z.sorulan = ilk.sorulan AND z.id = x.uretim_emri_id
                   WHERE ilk.girdi IN (x.ana_malzeme_no, x.alternatif_malzeme_no) ORDER BY 1) AS hammaddeler,
            EXISTS (SELECT 1 FROM uretim_emirleri_is_emri a WHERE a.uretim_emri_id = ilk.emir AND starts_with(a.dugum, ilk.dugum || '.')) AS "altParcali"
       FROM ilk WHERE ilk.urun IS NOT NULL ORDER BY 1, ilk.dugum NULLS FIRST`, [[...new Set(emirIdleri)]]);
}

// Emre birleşmiş kolun bugün sürdüğü emir (iç içe birleşmede sonuncusu) ve ona katıldığı adım; birleşmemiş emir listede yoktur.
export function katildigiEmirler(db: Db, emirIdleri: readonly number[]): Promise<{ id: number; emirId: number; opNo: number | null }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE z(id, emir_id, op_no, derinlik) AS (
       SELECT id, birlestigi_emir_id, birlesme_op_no, 1 FROM uretim_emri WHERE id = ANY($1::int[]) AND birlestigi_emir_id IS NOT NULL
       UNION ALL SELECT z.id, e.birlestigi_emir_id, e.birlesme_op_no, z.derinlik + 1 FROM z JOIN uretim_emri e ON e.id = z.emir_id
                  WHERE e.birlestigi_emir_id IS NOT NULL AND z.derinlik < 20)
     SELECT DISTINCT ON (id) id, emir_id AS "emirId", op_no AS "opNo" FROM z ORDER BY id, derinlik DESC`,
    [[...new Set(emirIdleri)]],
  );
}

// 5247: duran parçanın sahibini bulan kural için işlerin soyu, tek sorguda. ustleri: ust_emir_id zinciri, en yakından en üste. ana: işin katıldığı en üst iş;
// üstüne katılmak üzere ayrılmış kol kapanınca da üstünündür. ayrildiklari: hatalı parçasıyla bu kolu açan işler. kapanis: kapanma anı (saniye), açık işte 0.
export interface EmirSoyu { id: number; ustleri: number[]; ana: number; ayrildiklari: number[]; kapali: boolean; kapanis: number }
export const emirSoylari = (db: Db, emirIdleri: readonly number[]): Promise<EmirSoyu[]> => emirIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
  `WITH RECURSIVE u(id, ust, sira) AS (
     SELECT e.id, e.ust_emir_id, 1 FROM uretim_emri e WHERE e.id = ANY($1::int[]) AND e.ust_emir_id IS NOT NULL
     UNION ALL
     SELECT u.id, e.ust_emir_id, u.sira + 1 FROM u JOIN uretim_emri e ON e.id = u.ust WHERE e.ust_emir_id IS NOT NULL AND u.sira < 20),
   k(id, ana, sira) AS (
     SELECT e.id, e.id, 0 FROM uretim_emri e WHERE e.id = ANY($1::int[])
     UNION ALL
     SELECT k.id, COALESCE(e.birlestigi_emir_id, e.ust_emir_id), k.sira + 1 FROM k JOIN uretim_emri e ON e.id = k.ana
      WHERE k.sira < 20 AND (e.birlestigi_emir_id IS NOT NULL OR (e.durum IN ('bitti', 'iptal') AND e.birlesme_op_no IS NOT NULL AND e.ust_emir_id IS NOT NULL)))
   SELECT e.id, ARRAY(SELECT u.ust FROM u WHERE u.id = e.id ORDER BY u.sira) AS ustleri, (SELECT k.ana FROM k WHERE k.id = e.id ORDER BY k.sira DESC LIMIT 1) AS ana,
          ARRAY(SELECT DISTINCT h.uretim_emri_id FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = e.id AND h.uretim_emri_id <> e.id) AS ayrildiklari,
          e.durum IN ('bitti', 'iptal') AS kapali, COALESCE(extract(epoch FROM COALESCE(e.bitis, e.iptal)), 0)::float8 AS kapanis
     FROM uretim_emri e WHERE e.id = ANY($1::int[])`, [[...new Set(emirIdleri)]]);

export async function ustEmirVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM uretim_emri WHERE id = $1', [id])) !== null;
}

export function planBilgisiYaz(
  db: Db, id: number, g: { oncelik: number; baslangic: string | null; teslim: string | null },
): Promise<unknown> {
  return db.sorgu(
    // 3244 b: teslim gerçekten değişirse kalem termini bağı kopar.
    `UPDATE uretim_emri SET oncelik = $2, baslangic = $3::date, teslim = $4::date,
            teslim_bagli = teslim_bagli AND teslim IS NOT DISTINCT FROM $4::date, surum = surum + 1 WHERE id = $1`,
    [id, g.oncelik, g.baslangic, g.teslim],
  );
}

// 3244 b: teslim kalemin güncel terminine yeniden bağlanır; sürüm tutmazsa satır dönmez.
export function teslimBagla(db: Db, id: number, surum: number, teslim: string): Promise<{ id: number } | null> {
  return db.tek('UPDATE uretim_emri SET teslim = $3::date, teslim_bagli = true, surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id', [id, surum, teslim]);
}

// 3244 b, 3254 a: satırın termini değişip sipariş yeniden onaylanınca bağlı, başlamamış (taslak ya da planlı, hiçbir adımı başlamamış),
// arşivsiz emirlerin teslimi yeni termine kayar; başlangıcı yeni terminden sonra olan emir değişmez. Değişen emirler döner.
export function bagliTeslimleriKaydir(db: Db, satirId: number, termin: string): Promise<{ id: number }[]> {
  return db.sorgu<{ id: number }>(
    `UPDATE uretim_emri e SET teslim = $2::date, surum = e.surum + 1
      WHERE e.siparis_satiri_id = $1 AND e.siparis_takvim_id IS NULL AND e.teslim_bagli AND NOT e.arsiv AND e.durum IN ('taslak', 'planli')
        AND e.teslim IS DISTINCT FROM $2::date AND (e.baslangic IS NULL OR e.baslangic <= $2::date)
        AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum <> 'bekliyor')
      RETURNING e.id`,
    [satirId, termin],
  );
}

// 4323 a: teslim takvimi satırına bağlı parti emri kalemin değil satırın terminine kayar; koşullar kalemdekiyle aynıdır (bağlı, başlamamış,
// arşivsiz, başlangıcı yeni terminden sonra değil). Elle değişmiş teslim bağsızdır, kaymaz.
export function takvimTeslimleriniKaydir(db: Db, takvimId: number, termin: string): Promise<{ id: number }[]> {
  return db.sorgu<{ id: number }>(
    `UPDATE uretim_emri e SET teslim = $2::date, surum = e.surum + 1
      WHERE e.siparis_takvim_id = $1 AND e.teslim_bagli AND NOT e.arsiv AND e.durum IN ('taslak', 'planli')
        AND e.teslim IS DISTINCT FROM $2::date AND (e.baslangic IS NULL OR e.baslangic <= $2::date)
        AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum <> 'bekliyor')
      RETURNING e.id`,
    [takvimId, termin],
  );
}

// 4323 a: sipariş onayında dağıtılan parti takvim satırına bağlanır; teslimi satırın terminidir ve ona bağlıdır.
export function takvimBagla(db: Db, id: number, takvimId: number, teslim: string): Promise<{ id: number } | null> {
  return db.tek(
    'UPDATE uretim_emri SET siparis_takvim_id = $2, teslim = $3::date, teslim_bagli = true, surum = surum + 1 WHERE id = $1 RETURNING id',
    [id, takvimId, teslim],
  );
}

export async function emrinTakvimSatiri(db: Db, id: number): Promise<number | null> {
  return (await db.tek<{ takvim: number | null }>('SELECT siparis_takvim_id AS takvim FROM uretim_emri WHERE id = $1', [id]))?.takvim ?? null;
}

// 4702: emirlerin sipariş kalemi ve teslim takvimi satırı; kalemsiz emir gelmez.
export function emirSiparisBaglari(db: Db, emirIdleri: readonly number[]): Promise<{ id: number; siparisSatiriId: number; siparisTakvimId: number | null }[]> {
  return db.sorgu(
    `SELECT id, siparis_satiri_id AS "siparisSatiriId", siparis_takvim_id AS "siparisTakvimId"
       FROM uretim_emri WHERE id = ANY($1::int[]) AND siparis_satiri_id IS NOT NULL`, [[...emirIdleri]]);
}

// 5143: plana girebilen açık emirler (planlanacakIsEmirleriGetir ile aynı emir koşulu, taslak dahil). Adıma bakmaz: kalan adımı yalnız fason
// olan emir de gelir.
export function planAcikEmirleri(db: Db): Promise<{ id: number; adet: number; siparisSatiriId: number | null }[]> {
  return db.sorgu(
    `SELECT e.id, e.adet, e.siparis_satiri_id AS "siparisSatiriId" FROM uretim_emri e
      WHERE NOT e.arsiv AND NOT e.ust_kayit AND e.malzeme_no IS NOT NULL AND e.durum IN ('taslak', 'planli', 'basladi') ORDER BY e.id`);
}

// 4323 a: açık (iptal ve bitmiş olmayan) emre bağlı teslim takvimi satırları; sipariş düzenlemesi bunların adedini değiştirmez.
export async function emreBagliTakvimSatirlari(db: Db, takvimIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  if (takvimIdleri.length === 0) return new Set();
  const satirlar = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT siparis_takvim_id AS id FROM uretim_emri WHERE siparis_takvim_id = ANY($1::int[]) AND durum <> 'iptal'`, [[...new Set(takvimIdleri)]]);
  return new Set(satirlar.map((x) => x.id));
}

export function oncelikYaz(db: Db, id: number, surum: number, oncelik: number): Promise<{ id: number } | null> {
  return db.tek('UPDATE uretim_emri SET oncelik = $3, surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id', [id, surum, oncelik]);
}

// 3755: yalnız revizyonu boş emre yazılır (sabittir); sürüm denetlenir.
export function parcaRevizyonuYaz(db: Db, id: number, surum: number, r: { kod: string | null; belgeId: number; revizyonId: number }): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE uretim_emri SET parca_revizyon_kodu = $3, parca_cizim_belge_id = $4, parca_cizim_revizyon_id = $5, surum = surum + 1
      WHERE id = $1 AND surum = $2 AND parca_cizim_revizyon_id IS NULL RETURNING id`,
    [id, surum, r.kod, r.belgeId, r.revizyonId],
  );
}

export function emirTuruYaz(db: Db, id: number, surum: number, emirTuru: EmirTuru): Promise<{ id: number } | null> {
  return db.tek('UPDATE uretim_emri SET emir_turu = $3, surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id', [id, surum, emirTuru]);
}

export async function turDegisimiEkle(db: Db, emirId: number, eski: EmirTuru, yeni: EmirTuru, kisiId: number, an: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO uretim_emirleri_tur_degisimi (uretim_emri_id, eski_tur, yeni_tur, kisi_id, zaman) VALUES ($1, $2, $3, $4, $5::timestamptz)`,
    [emirId, eski, yeni, kisiId, an],
  );
}

// 4474 D3: iş emrinin üst emri paylaşımlı kilitlenir; adet değişimi (FOR UPDATE) ile paket yayını sıraya girer. Yoksa sessiz geçer.
export async function isEmrininUstEmriniPaylas(db: Db, isEmriId: number): Promise<void> {
  await db.sorgu('SELECT e.id FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1 FOR SHARE OF e', [isEmriId]);
}

// 4620 D7c2b: emirler artan sırayla paylaşımlı kilitlenir; stok lot birleştirmesi emrin sayımı (FOR UPDATE) ile aynı sırada (emir -> lot) bekler.
export async function emirleriPaylas(db: Db, emirIdler: readonly number[]): Promise<void> {
  if (emirIdler.length > 0) await db.sorgu('SELECT id FROM uretim_emri WHERE id = ANY($1::int[]) ORDER BY id FOR SHARE', [emirIdler]);
}
// 5754: stok satırlarını tutan işlem başka işin hareketini yazmadan önce sorar; o iş sürüyorsa beklemez (iş stok satırlarını bekliyor olabilir, kilitlenirdi).
// Dönen: emirlerin hepsi alınabildi mi.
export const emirleriBeklemedenPaylas = async (db: Db, emirIdler: readonly number[]): Promise<boolean> =>
  (await db.sorgu('SELECT id FROM uretim_emri WHERE id = ANY($1::int[]) ORDER BY id FOR KEY SHARE SKIP LOCKED', [[...new Set(emirIdler)]])).length === new Set(emirIdler).size;

// 4756: kolun sayımı üst emrin ayrılanından pay alır (kol-payi). Üstler kolu kilitlemeden önce kimlik sırasıyla paylaşımlı kilitlenir; bölme,
// katılma ve iptal de üstten kola kilitler.
export async function ustleriPaylas(db: Db, emirId: number): Promise<void> {
  await db.sorgu(
    `WITH RECURSIVE u(id, derinlik) AS (
       SELECT e.ust_emir_id, 1 FROM uretim_emri e WHERE e.id = $1
       UNION ALL
       SELECT e.ust_emir_id, u.derinlik + 1 FROM u JOIN uretim_emri e ON e.id = u.id WHERE u.derinlik < 20)
     SELECT e.id FROM uretim_emri e WHERE e.id IN (SELECT u.id FROM u) ORDER BY e.id FOR KEY SHARE`, [emirId]);
}

// 5285: sayıyı azaltan işlem, aynı işten bölünmüş partilerin sayısına ve ayrılanına bakar; hepsinin ortak üstü önce kilitlendiği için sıraya girerler.
export async function emirleriUstleriyleKilitle(db: Db, emirIdler: readonly number[]): Promise<void> {
  if (emirIdler.length === 0) return;
  await db.sorgu(
    `WITH RECURSIVE z(id) AS (
       SELECT unnest($1::int[])
       UNION
       SELECT e.ust_emir_id FROM z JOIN uretim_emri e ON e.id = z.id WHERE e.ust_emir_id IS NOT NULL)
     SELECT e.id FROM uretim_emri e WHERE e.id IN (SELECT z.id FROM z) ORDER BY e.id FOR UPDATE`, [[...emirIdler]]);
}

// Emre bağlı satır açan işlem emri yabancı anahtarla zaten kilitler; stok bunu lot ve bakiyeden önce alır, çünkü sayım ve hatalı kaydı da önce emri
// kilitler. Aynı emre yazan stok işlemleri birbirini beklemez.
export async function emriStoktanOnceKilitle(db: Db, emirId: number | null): Promise<void> {
  if (emirId !== null) await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR KEY SHARE', [emirId]);
}
export async function emirleriStoktanOnceKilitle(db: Db, emirIdler: readonly number[]): Promise<void> {
  if (emirIdler.length > 0) await db.sorgu('SELECT id FROM uretim_emri WHERE id = ANY($1::int[]) ORDER BY id FOR KEY SHARE', [[...emirIdler]]);
}
// 4862: emirler, üstleri ve katıldıkları emirlerle (zincirle) birlikte tek sırada kilitlenir; birleşme ve sayım da üstten kola kilitler. Kolun
// parçasını katıldığı emir kullanır: kolun eksisi kapanırken o emrin çıkışı yeniden yazılabilir. Dönen: kilitlenen emir ve katıldığı.
// katilanlar: verilen emirlere katılmış kollar da kilitlenir.
export async function ustleriyleStoktanOnceKilitle(db: Db, emirIdler: readonly number[], g: { katilanlar?: true } = {}): Promise<Map<number, number | null>> {
  if (emirIdler.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; katildigi: number | null }>(
    `WITH RECURSIVE a(id) AS (
       SELECT unnest($1::int[])
       UNION
       SELECT e.id FROM a JOIN uretim_emri e ON e.birlestigi_emir_id = a.id WHERE $2::boolean),
     z(id) AS (
       SELECT a.id FROM a
       UNION
       SELECT k.id FROM z JOIN uretim_emri e ON e.id = z.id CROSS JOIN LATERAL (VALUES (e.ust_emir_id), (e.birlestigi_emir_id)) k(id) WHERE k.id IS NOT NULL)
     SELECT e.id, e.birlestigi_emir_id AS katildigi FROM uretim_emri e WHERE e.id IN (SELECT z.id FROM z) ORDER BY e.id FOR KEY SHARE`, [[...emirIdler], g.katilanlar === true]);
  return new Map(r.map((x) => [x.id, x.katildigi]));
}

// 4474: adet değişimi yalnız eklenir; emrin kayıt defteri sırayla okur.
export async function adetDegisimiEkle(db: Db, g: { emirId: number; eski: number; yeni: number; neden: string; kisiId: number; an: string }): Promise<void> {
  await db.sorgu(
    `INSERT INTO uretim_emirleri_adet_degisimi (uretim_emri_id, eski_adet, yeni_adet, neden, kisi_id, zaman) VALUES ($1, $2, $3, $4, $5, $6::timestamptz)`,
    [g.emirId, g.eski, g.yeni, g.neden, g.kisiId, g.an],
  );
}
export interface AdetDegisimiSatiri { id: number; eski: number; yeni: number; neden: string; kisiId: number; zaman: string }
export function adetDegisimleri(db: Db, emirId: number): Promise<AdetDegisimiSatiri[]> {
  return db.sorgu<AdetDegisimiSatiri>(
    `SELECT id, eski_adet AS eski, yeni_adet AS yeni, neden, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman
       FROM uretim_emirleri_adet_degisimi WHERE uretim_emri_id = $1 ORDER BY id`,
    [emirId],
  );
}

export async function oncelikDegisimiEkle(db: Db, emirId: number, eski: number, yeni: number, kisiId: number, an: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO uretim_emirleri_oncelik_degisimi (uretim_emri_id, eski_oncelik, yeni_oncelik, kisi_id, zaman)
     VALUES ($1, $2, $3, $4, $5::timestamptz)`,
    [emirId, eski, yeni, kisiId, an],
  );
}

// Emrin satırdaki istasyonu yalnız planlıyken sıradaki iş emrini izler; başlamış emrin istasyonu çalışan iş emrinindir.
export function emirIstasyonuYaz(db: Db, id: number, istasyonId: number | null): Promise<unknown> {
  return db.sorgu(`UPDATE uretim_emri SET istasyon_id = $2, surum = surum + 1 WHERE id = $1 AND durum IN ('taslak', 'planli')`, [id, istasyonId]);
}

export function emirKaynakRevizyonuYaz(db: Db, id: number, revizyonId: number): Promise<unknown> {
  // 3272-2 a: rota uygulanan emir artık rota beklemez.
  return db.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = $2, rota_bekliyor = false, surum = surum + 1 WHERE id = $1', [id, revizyonId]);
}

// 5666: rota bekleyen emir alt parçalarıyla dolarken patlamış rotasına bağlanır; sürümü emirKaynakRevizyonuYaz ilerletir.
export function emirPatlatmasiYaz(db: Db, id: number, revizyonId: number, patlatmaId: number): Promise<unknown> {
  return db.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = $2, patlatma_id = $3, rota_bekliyor = false WHERE id = $1', [id, revizyonId, patlatmaId]);
}

// Biten iş emrinden sonra iş emri kalırsa emir, sıradakinin istasyonunda yeniden planlı olur (ilk sistemdeki gibi).
export function sonrakiIsEmrineGec(db: Db, id: number, istasyonId: number | null): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emri SET durum = 'planli', baslama = NULL, istasyon_id = $2, surum = surum + 1 WHERE id = $1 AND durum = 'basladi'`,
    [id, istasyonId],
  );
}

// 4695: adımlar arasındaki (planlı) ya da son adımıyla bitmiş emir, biten adımı yeniden açılınca o adımın istasyonunda başlamış olur.
// Bitmiş emrin başlama anı korunur.
export function yenidenBaslat(db: Db, id: number, istasyonId: number, baslama: string): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emri SET durum = 'basladi', baslama = COALESCE(baslama, $3::timestamptz), istasyon_id = $2, bitis = NULL, saglam_adet = NULL, surum = surum + 1
      WHERE id = $1 AND durum IN ('planli', 'bitti')`,
    [id, istasyonId, baslama],
  );
}

// 4695: partisi yeniden açılan üst kayıt, partileriyle birlikte kapandıysa açılır ('planli'; görünen durumu partilerinden gelir).
export function ustKaydiYenidenAc(db: Db, id: number): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE uretim_emri SET durum = 'planli', baslama = NULL, bitis = NULL, saglam_adet = NULL, surum = surum + 1
      WHERE id = $1 AND ust_kayit AND durum = 'bitti' RETURNING id`, [id],
  );
}

// Emrin eksiğini üreten açık telafi emrinin numarası.
export async function acikTelafi(db: Db, emirId: number): Promise<string | null> {
  return (await db.tek<{ emirNo: string }>(
    `SELECT emir_no AS "emirNo" FROM uretim_emri WHERE telafi_kaynak_emir_id = $1 AND durum NOT IN ('bitti', 'iptal') AND NOT arsiv ORDER BY id LIMIT 1`, [emirId],
  ))?.emirNo ?? null;
}

// Son iş emri fasonsa emir terminalde başlamadan biter: başlama ilk iş emrinin başlamasıdır.
export function fasonlaBitir(db: Db, id: number, saglamAdet: number, an: string): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emri SET durum = 'bitti', istasyon_id = NULL, saglam_adet = $2, bitis = $3::timestamptz, surum = surum + 1,
            baslama = (SELECT min(baslama) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)
      WHERE id = $1 AND durum = 'planli'`,
    [id, saglamAdet, an],
  );
}

export function emirDurumlariGetir(db: Db, idler: readonly number[]): Promise<{ id: number; durum: EmirDurumu }[]> {
  return db.sorgu(`SELECT id, durum FROM uretim_emri WHERE id = ANY($1::int[])`, [[...idler]]);
}

const DEVRALAN = `SELECT coalesce(e.birlestigi_emir_id, CASE WHEN EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h
  WHERE h.hedef_emir_id = e.id AND h.uretim_emri_id <> e.id AND h.iptal_zamani IS NOT NULL) THEN e.ust_emir_id END) AS devralan`;
// 4898: iptal yazılan her emrin ihtiyacı bitmiş değildir. Başka emre katılan kaynağın ihtiyacı hedefte, hatalı kaydı geri alınan kolunki üst
// emirde sürer; bağ sonuna kadar izlenir ve sondaki emir iptalse ihtiyaç bitmiştir. UNION yineleneni attığı için bağ döngüsü sonsuza gitmez.
export function ihtiyaciBitenEmirleriGetir(db: Db, idler: readonly number[]): Promise<{ id: number }[]> {
  return db.sorgu(
    `WITH RECURSIVE z AS (
       SELECT id AS kok, id FROM uretim_emri WHERE id = ANY($1::int[])
       UNION
       SELECT z.kok, d.devralan FROM z JOIN uretim_emri e ON e.id = z.id AND e.durum = 'iptal' CROSS JOIN LATERAL (${DEVRALAN}) d
        WHERE d.devralan IS NOT NULL)
     SELECT DISTINCT z.kok AS id FROM z JOIN uretim_emri e ON e.id = z.id AND e.durum = 'iptal' CROSS JOIN LATERAL (${DEVRALAN}) d
      WHERE d.devralan IS NULL ORDER BY 1`,
    [[...idler]],
  );
}
export function yeniBitenEmirleriGetir(db: Db, idler: readonly number[], gun: number): Promise<{ id: number }[]> {
  return db.sorgu(`SELECT id FROM uretim_emri WHERE id = ANY($1::int[]) AND durum = 'bitti' AND bitis >= now() - make_interval(days => $2)`, [[...idler], gun]);
}

export function siparisSatiriEmirleriGetir(db: Db, satirIdleri: readonly number[]): Promise<{ satirId: number; emirIdleri: number[] }[]> {
  return db.sorgu(
    `SELECT siparis_satiri_id AS "satirId", array_agg(id ORDER BY id) AS "emirIdleri"
       FROM uretim_emri WHERE siparis_satiri_id = ANY($1::int[]) GROUP BY siparis_satiri_id`, [[...satirIdleri]]);
}

// 4324 D1: satıra bağlı emirler ve bağlı oldukları teslim takvimi satırı (iptal dahil: sevk kaydı emrin durumundan bağımsızdır).
export function satirlarinEmirTakvimleriGetir(db: Db, satirIdleri: readonly number[]): Promise<{ emirId: number; satirId: number; takvimId: number | null }[]> {
  return db.sorgu(
    `SELECT id AS "emirId", siparis_satiri_id AS "satirId", siparis_takvim_id AS "takvimId"
       FROM uretim_emri WHERE siparis_satiri_id = ANY($1::int[]) ORDER BY id`, [[...satirIdleri]]);
}

// Açılış önerisi: satıra bağlı bütün emirlerin adet toplamı, iptal hariç. Bölmede ana emrin adedi alt partiye geçtiği için partiler de
// sayılır (4282 madde 7; üst kayıt 0 adetle girer). Birleşip kapanan parti iptal yazılır, adedi hedefinde sayılır. Adedi parça olan kol
// (5069) sayılmaz: mamulü üst emrin adedindedir.
export function satirlarinAcikAdetleri(db: Db, satirIdleri: readonly number[]): Promise<{ satirId: number; adet: string }[]> {
  return db.sorgu(
    `SELECT siparis_satiri_id AS "satirId", sum(adet)::text AS adet FROM uretim_emri
      WHERE siparis_satiri_id = ANY($1::int[]) AND durum <> 'iptal' AND parca_emir_id IS NULL GROUP BY siparis_satiri_id`,
    [[...new Set(satirIdleri)]]);
}

// 4370: kaleme bağlı adet (T); gelir, plan payı ve açılış uyarısı aynı ölçüyü okur. İptal, telafi (hurdanın yerini tutar) ve rework (aynı parçayı
// yeniden işler) sayılmaz; taslak sayılır (gelire pay veren kümeyle aynı). Bölünen emrin üst kaydı 0 adetle girer, partiler sayılır.
export function satirlarinGelirAdetleri(db: Db, satirIdleri: readonly number[]): Promise<{ satirId: number; adet: string }[]> {
  return db.sorgu(
    `SELECT siparis_satiri_id AS "satirId", sum(adet)::text AS adet FROM uretim_emri
      WHERE siparis_satiri_id = ANY($1::int[]) AND durum <> 'iptal' AND parca_emir_id IS NULL AND emir_turu NOT IN ('telafi', 'rework') GROUP BY siparis_satiri_id`,
    [[...new Set(satirIdleri)]]);
}

// Biten emrin kapanış sağlamı. Ne sayımı ne bitmiş adımı olan eski emirde 0 ölçülmüş değildir; bilinmez (null) döner.
const KAPANIS_SAGLAMI = (e: string) => `CASE WHEN ${e}.durum = 'bitti' AND (${e}.saglam_adet > 0 OR EXISTS (SELECT 1 FROM uretim_sayimi s WHERE s.emir_id = ${e}.id)
         OR EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = ${e}.id AND i.durum = 'tamam')) THEN ${e}.saglam_adet END`;

// 4370 (Risk k2): gelir payı emir başına dağıtılır; küme satirlarinGelirAdetleri ile aynıdır.
export function satirlarinGelirEmirleri(
  db: Db, satirIdleri: readonly number[],
): Promise<{ satirId: number; emirId: number; durum: string; adet: string; saglam: number | null; baslama: string | null; bitis: string | null }[]> {
  return db.sorgu(
    `SELECT e.siparis_satiri_id AS "satirId", e.id AS "emirId", e.durum, e.adet::text AS adet, ${KAPANIS_SAGLAMI('e')} AS saglam,
            e.baslama::text AS baslama, e.bitis::text AS bitis FROM uretim_emri e
      WHERE e.siparis_satiri_id = ANY($1::int[]) AND e.durum <> 'iptal' AND e.parca_emir_id IS NULL AND e.emir_turu NOT IN ('telafi', 'rework') ORDER BY e.siparis_satiri_id, e.id`,
    [[...new Set(satirIdleri)]]);
}

// Kaynak emri satıra bağlı telafiler: kaynağın eksiğini kapatır, kendi başına gelir payı almaz.
export function satirlarinGelirTelafileri(
  db: Db, satirIdleri: readonly number[],
): Promise<{ satirId: number; emirId: number; kaynakEmirId: number; durum: string; adet: string; saglam: number | null }[]> {
  return db.sorgu(
    `SELECT k.siparis_satiri_id AS "satirId", t.id AS "emirId", k.id AS "kaynakEmirId", t.durum, t.adet::text AS adet, ${KAPANIS_SAGLAMI('t')} AS saglam
       FROM uretim_emri k JOIN uretim_emri t ON t.telafi_kaynak_emir_id = k.id
      WHERE k.siparis_satiri_id = ANY($1::int[]) AND t.durum <> 'iptal' ORDER BY t.id`,
    [[...new Set(satirIdleri)]]);
}

// 5818: kalemin müşteriden dönen parçası yerine açılmış emirler, partileri ve telafileriyle (kokId işaretli emirdir). Hurda kolu ve rework
// aynı parçayı taşıdığından sayılmaz.
export interface IadeYerineEmri { satirId: number; kokId: number; id: number; emirNo: string; durum: EmirDurumu; arsiv: boolean; telafi: boolean; adet: number; saglam: number | null; acilma: string }
export function iadeYerineEmirleri(db: Db, satirIdleri: readonly number[]): Promise<IadeYerineEmri[]> {
  if (satirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<IadeYerineEmri>(
    `WITH RECURSIVE yol(satir_id, kok_id, id, telafi, derinlik) AS (
       SELECT e.iade_siparis_satiri_id, e.id, e.id, false, 0 FROM uretim_emri e WHERE e.iade_siparis_satiri_id = ANY($1::int[])
       UNION
       SELECT y.satir_id, y.kok_id, a.id, y.telafi OR a.telafi_kaynak_emir_id IS NOT NULL, y.derinlik + 1
         FROM yol y JOIN uretim_emri a ON (a.ust_emir_id = y.id OR a.telafi_kaynak_emir_id = y.id) AND a.parca_emir_id IS NULL AND a.emir_turu <> 'rework'
        WHERE y.derinlik < 50
     )
     SELECT DISTINCT ON (e.id) y.satir_id AS "satirId", y.kok_id AS "kokId", e.id, e.emir_no AS "emirNo", e.durum, e.arsiv, y.telafi, e.adet, ${KAPANIS_SAGLAMI('e')} AS saglam,
            ${ISO('e.acilma')} AS acilma
       FROM yol y JOIN uretim_emri e ON e.id = y.id ORDER BY e.id`,
    [[...new Set(satirIdleri)]]);
}
// Verilenlerden müşteriden dönenin yerine açılmış işler ve kalemleri; bölünen iş, kol, telafi ve rework çıktığı işten okunur.
export function iadeYerineIsleri(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; satirId: number }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE yol(emir_id, id, satir_id, derinlik) AS (
       SELECT e.id, e.id, e.iade_siparis_satiri_id, 0 FROM uretim_emri e WHERE e.id = ANY($1::int[])
       UNION
       SELECT y.emir_id, u.id, u.iade_siparis_satiri_id, y.derinlik + 1
         FROM yol y JOIN uretim_emri e ON e.id = y.id
              CROSS JOIN LATERAL unnest(ARRAY[e.ust_emir_id, e.parca_emir_id, e.telafi_kaynak_emir_id]) b(ust)
              JOIN uretim_emri u ON u.id = b.ust
        WHERE y.satir_id IS NULL AND y.derinlik < 50
     )
     SELECT DISTINCT emir_id AS "emirId", satir_id AS "satirId" FROM yol WHERE satir_id IS NOT NULL`,
    [[...new Set(emirIdleri)]]);
}

// 5548: projeye bağlı, sipariş kalemi boş bitmiş emirler ve telafileri; proje kalemini hangi emrin karşıladığı ürünle eşlenir.
const BAGSIZ_BITMIS = `e.proje_id = ANY($1::int[]) AND e.siparis_satiri_id IS NULL AND e.durum = 'bitti' AND e.parca_emir_id IS NULL AND e.emir_turu NOT IN ('telafi', 'rework')`;
export function projelerinBagsizBitmisleri(
  db: Db, projeIdleri: readonly number[],
): Promise<{ projeId: number; malzemeNo: number; emirId: number; durum: string; adet: string; saglam: number | null }[]> {
  return db.sorgu(
    `SELECT e.proje_id AS "projeId", e.malzeme_no AS "malzemeNo", e.id AS "emirId", e.durum, e.adet::text AS adet, ${KAPANIS_SAGLAMI('e')} AS saglam
       FROM uretim_emri e WHERE ${BAGSIZ_BITMIS} AND e.malzeme_no IS NOT NULL ORDER BY e.id`,
    [[...new Set(projeIdleri)]]);
}
export function projelerinBagsizTelafileri(
  db: Db, projeIdleri: readonly number[],
): Promise<{ emirId: number; kaynakEmirId: number; durum: string; adet: string; saglam: number | null }[]> {
  return db.sorgu(
    `SELECT t.id AS "emirId", e.id AS "kaynakEmirId", t.durum, t.adet::text AS adet, ${KAPANIS_SAGLAMI('t')} AS saglam
       FROM uretim_emri e JOIN uretim_emri t ON t.telafi_kaynak_emir_id = e.id WHERE ${BAGSIZ_BITMIS} AND t.durum <> 'iptal' ORDER BY t.id`,
    [[...new Set(projeIdleri)]]);
}

export function emirNolariGetir(db: Db, idler: readonly number[]): Promise<{ id: number; emirNo: string }[]> {
  return db.sorgu(`SELECT id, emir_no AS "emirNo" FROM uretim_emri WHERE id = ANY($1::int[])`, [[...idler]]);
}
export const emirParcalariGetir = (db: Db, idler: readonly number[]): Promise<{ id: number; emirNo: string; parcaNo: string; parcaAd: string }[]> => db.sorgu(
  'SELECT id, emir_no AS "emirNo", parca_no AS "parcaNo", parca_ad AS "parcaAd" FROM uretim_emri WHERE id = ANY($1::int[])', [[...idler]]);

// Değişiklik etkisi (1644): malzemenin bitmemiş emirleri. Başladı: emir ya da bir iş emri başladı. Fasonda: bir fason iş emrinde
// gidenden dönmeyen (sağlam + hurda) adet var. Üst kayıt (4282) sayılmaz, partileri sayılır (4391).
export interface EtkilenenEmirSatiri {
  id: number; emirNo: string; malzemeNo: number; durum: 'taslak' | 'planli' | 'basladi'; baslangic: string | null; basladi: boolean; fasonda: boolean;
  adet: number; parcaRevizyonKodu: string | null;
}
export function malzemelerinAcikEmirleriniKilitle(db: Db, malzemeNolari: readonly number[]): Promise<unknown> {
  return db.sorgu(
    `SELECT id FROM uretim_emri WHERE malzeme_no = ANY($1::int[]) AND durum IN ('taslak', 'planli', 'basladi') AND NOT ust_kayit
      ORDER BY id FOR UPDATE`, [[...malzemeNolari]],
  );
}
export function malzemelerinAcikEmirleriGetir(db: Db, malzemeNolari: readonly number[]): Promise<EtkilenenEmirSatiri[]> {
  return db.sorgu(
    `SELECT e.id, e.emir_no AS "emirNo", e.malzeme_no AS "malzemeNo", e.durum, ${TARIH('e.baslangic')} AS baslangic, e.adet, e.parca_revizyon_kodu AS "parcaRevizyonKodu",
            (e.baslama IS NOT NULL OR EXISTS (
              SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.baslama IS NOT NULL)) AS basladi,
            EXISTS (
              SELECT 1 FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_fason_hareketi f ON f.is_emri_id = i.id
               WHERE i.uretim_emri_id = e.id
               GROUP BY i.id
              HAVING sum(f.adet) FILTER (WHERE f.yon = 'gidis') > coalesce(sum(f.adet + f.hurda_adet) FILTER (WHERE f.yon = 'donus'), 0)) AS fasonda
       FROM uretim_emri e
      WHERE e.malzeme_no = ANY($1::int[]) AND e.durum IN ('taslak', 'planli', 'basladi') AND NOT e.ust_kayit
      ORDER BY e.id`,
    [[...malzemeNolari]],
  );
}

// Değişiklik yönetimi konfigürasyonu (3827): parçanın son emirleri ve emre sabitlenen rota ve çizim revizyonu; en yeni üstte.
export interface KonfigurasyonEmriSatiri {
  id: number; emirNo: string; durum: 'taslak' | 'planli' | 'basladi' | 'bitti' | 'iptal'; adet: number; kaynakRotaRevizyonId: number | null; parcaRevizyonKodu: string | null;
}
export function malzemeninSonEmirleriGetir(db: Db, malzemeNo: number, sinir: number): Promise<KonfigurasyonEmriSatiri[]> {
  return db.sorgu(
    `SELECT e.id, e.emir_no AS "emirNo", e.durum, e.adet, e.kaynak_rota_revizyonu_id AS "kaynakRotaRevizyonId", e.parca_revizyon_kodu AS "parcaRevizyonKodu"
       FROM uretim_emri e
      WHERE e.malzeme_no = $1 AND e.ust_emir_id IS NULL
      ORDER BY e.id DESC
      LIMIT $2`,
    [malzemeNo, sinir],
  );
}

// ECO kapanışının üretim kanıtı (4944): malzemelerin emirleri, emre sabitlenen rota ve çizim revizyonu ve sağlam adetle biten adımların en son
// başlayanının başlama anı (adımı olmayan eski emirde emrin kendisi). İptal emrin bitmiş adımı da üretimdir; üst kayıt üretmez. Yarım kaldı:
// son adımı sağlamla bitmeden iptal edilen emir; ondan bitmiş parça çıkmamıştır.
export interface UretimIziSatiri {
  id: number; emirNo: string; malzemeNo: number; bitti: boolean; acik: boolean; ustKayit: boolean; rotasiDegisir: boolean; acilma: string; baslamaGunu: string | null; rotaRevizyonId: number | null;
  cizimRevizyonId: number | null; sonBitenBaslama: string | null; yarimKaldi: boolean;
}
const URETIM_IZI = `e.id, e.emir_no AS "emirNo", e.malzeme_no AS "malzemeNo", e.durum = 'bitti' AS bitti, e.durum IN ('taslak', 'planli', 'basladi') AND NOT e.arsiv AS acik, e.ust_kayit AS "ustKayit", ${ISO('e.acilma')} AS acilma,
  (e.durum IN ('taslak', 'planli', 'basladi') AND NOT e.arsiv AND e.ust_emir_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM uretim_emri c WHERE c.ust_emir_id = e.id AND c.durum <> 'iptal')) AS "rotasiDegisir",
  (e.durum = 'iptal' AND NOT coalesce((SELECT i.durum = 'tamam' AND i.saglam_adet > 0 FROM uretim_emirleri_is_emri i
    WHERE i.uretim_emri_id = e.id ORDER BY i.sira DESC LIMIT 1), false)) AS "yarimKaldi",
  ${TARIH('e.baslama')} AS "baslamaGunu", e.kaynak_rota_revizyonu_id AS "rotaRevizyonId", e.parca_cizim_revizyon_id AS "cizimRevizyonId",
  (SELECT ${NULLU_ISO('b.an')} FROM (
     SELECT CASE WHEN EXISTS (SELECT 1 FROM uretim_emirleri_is_emri v WHERE v.uretim_emri_id = e.id)
       THEN (SELECT max(i.baslama) FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum = 'tamam' AND i.saglam_adet > 0)
       WHEN e.durum = 'bitti' AND e.saglam_adet > 0 THEN e.baslama END AS an) b) AS "sonBitenBaslama"`;
// Partilere dağıtılan ana emir de gelir: dağıtımdan önce markalanan seri onda kalır.
export const malzemelerinUretimIzleriniGetir = (db: Db, malzemeNolari: readonly number[]): Promise<UretimIziSatiri[]> => db.sorgu(
  `SELECT ${URETIM_IZI} FROM uretim_emri e WHERE e.malzeme_no = ANY($1::int[]) ORDER BY e.id`, [[...malzemeNolari]],
);
// Emrin (partiyse bölündüğü emrin de) altındaki ve onu besleyen bileşen emirleri.
export const bilesenIzleriniGetir = (db: Db, emirIdleri: readonly number[], malzemeNolari: readonly number[]): Promise<(UretimIziSatiri & { emirId: number })[]> => db.sorgu(
  `WITH RECURSIVE yukari(bas, id) AS (
     SELECT id, id FROM uretim_emri WHERE id = ANY($1::int[])
     UNION SELECT y.bas, u.id FROM yukari y JOIN uretim_emri k ON k.id = y.id JOIN uretim_emri u ON u.id = k.ust_emir_id AND u.malzeme_no = k.malzeme_no
   ), asagi(bas, id) AS (
     SELECT bas, id FROM yukari
     UNION SELECT a.bas, c.id FROM asagi a JOIN uretim_emri c ON c.ust_emir_id = a.id OR c.besledigi_emir_id = a.id
   )
   SELECT a.bas AS "emirId", ${URETIM_IZI} FROM asagi a JOIN uretim_emri e ON e.id = a.id
    WHERE e.malzeme_no = ANY($2::int[]) AND NOT e.ust_kayit ORDER BY a.bas, e.id`, [[...emirIdleri], [...malzemeNolari]],
);

// Planlama kaynağının emir dilimi (2216-1 a): açık emirler, son `gun` günde kapananlar ve çağıranın verdiği kimlikler. Kapanış anı biten
// emirde bitiş, iptalde iptal anıdır. Bütün kapalı tarihçe her okumada gitmesin diye süzgeç sorgudadır.
export function dilimUstEmirleri(db: Db, gun: number, dahil: readonly number[]): Promise<UstEmirSatiri[]> {
  return db.sorgu<UstEmirSatiri>(
    `SELECT ${UST} FROM uretim_emri e
      WHERE NOT e.arsiv AND e.malzeme_no IS NOT NULL
        AND (NOT ${KAPALI} OR COALESCE(e.bitis, e.iptal) >= now() - make_interval(days => $1) OR e.id = ANY($2::int[]))
      ORDER BY e.id DESC`,
    [gun, [...dahil]],
  );
}

// 3429-3 G: sipariş satırlarına bağlı emirler (öneri listesi): teslim, durum, başlamışlık, sürüm.
export interface SatirEmriSatiri {
  id: number; emirNo: string; siparisSatiriId: number; teslim: string | null; durum: string; arsiv: boolean; baslangic: string | null; baslamis: boolean; surum: number;
  // 4323 a: teslim takvimi satırına bağlı parti emri; öneri o satırın terminiyle karşılaştırılır.
  siparisTakvimId: number | null;
}
export function satirlarinEmirleri(db: Db, satirIdleri: readonly number[]): Promise<SatirEmriSatiri[]> {
  return db.sorgu<SatirEmriSatiri>(
    `SELECT e.id, e.emir_no AS "emirNo", e.siparis_satiri_id AS "siparisSatiriId", to_char(e.teslim, 'YYYY-MM-DD') AS teslim, e.durum, e.arsiv,
            to_char(e.baslangic, 'YYYY-MM-DD') AS baslangic, e.surum, e.siparis_takvim_id AS "siparisTakvimId",
            (e.durum NOT IN ('taslak', 'planli') OR EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum <> 'bekliyor')) AS baslamis
       FROM uretim_emri e WHERE e.siparis_satiri_id = ANY($1::int[]) ORDER BY e.siparis_satiri_id, e.id`,
    [[...new Set(satirIdleri)]],
  );
}
export function terminKararlari(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; termin: string; eskiTeslim: string | null }[]> {
  return db.sorgu(
    `SELECT uretim_emri_id AS "emirId", to_char(termin, 'YYYY-MM-DD') AS termin, to_char(eski_teslim, 'YYYY-MM-DD') AS "eskiTeslim"
       FROM uretim_emri_termin_karari WHERE uretim_emri_id = ANY($1::int[])`,
    [[...new Set(emirIdleri)]]);
}
export function terminKarariYaz(db: Db, k: { emirId: number; termin: string; karar: 'uygula' | 'yoksay'; eskiTeslim: string | null; kisiId: number }): Promise<unknown> {
  return db.sorgu('INSERT INTO uretim_emri_termin_karari (uretim_emri_id, termin, karar, eski_teslim, kisi_id) VALUES ($1, $2::date, $3, $4::date, $5)',
    [k.emirId, k.termin, k.karar, k.eskiTeslim, k.kisiId]);
}
// Teslim termine yazılır ve bağ işaretlenir; kendiliğinden kayma yalnız başlamamış emirde çalışır (3244 b), başlamış emirde işaret
// yalnız "teslim kalem terminidir" bilgisidir.
// 4323 D3b: Bölme'de elle verilen parti teslimi; kalemin terminine bağlı değildir (elle değişen teslim gibi).
export function teslimElleYaz(db: Db, id: number, teslim: string): Promise<{ id: number } | null> {
  return db.tek('UPDATE uretim_emri SET teslim = $2::date, teslim_bagli = false, surum = surum + 1 WHERE id = $1 RETURNING id', [id, teslim]);
}
export function teslimYaz(db: Db, id: number, surum: number, teslim: string): Promise<{ id: number } | null> {
  return db.tek('UPDATE uretim_emri SET teslim = $3::date, teslim_bagli = true, surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id', [id, surum, teslim]);
}

// 4498 D1: açık emrin (talep kümesiyle aynı: planlı, başlamış; taslak, kapanmış, arşiv ve üst kayıt değil) ürün çıktısı. Son kök adım
// emrin çıktısını sayar (alt düğüm adımı düğümün parçasıdır); karar bekleyen sağlam sayılır (adimSaglamlari ile aynı). İş emirsiz emirde
// son adım yoktur, sağlam 0'dır.
export interface AcikEmirCiktisi { emirId: number; malzemeNo: number; adet: number; teslim: string | null; sonIsEmriId: number | null; saglam: number }
// 5221: çıktısı fasondan dönecek emri bulmak için son kök adımlar (sondan başa) ve kolun katılacağı emir.
export interface CiktiAdimi { emirId: number; isEmriId: number; sira: number; fason: boolean; tur: string; ekAciklama: string | null; kontrolDisi: boolean }
export function ciktiAdimlariGetir(db: Db, emirIdleri: readonly number[]): Promise<CiktiAdimi[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<CiktiAdimi>(
    `SELECT i.uretim_emri_id AS "emirId", i.id AS "isEmriId", i.sira, (i.fason_firma_id IS NOT NULL OR i.fason_firmasiz) AS fason, i.tur,
            i.ek_aciklama AS "ekAciklama", i.kontrol_disi AS "kontrolDisi"
       FROM uretim_emirleri_is_emri i
      WHERE i.uretim_emri_id = ANY($1::int[]) AND (i.dugum IS NULL OR i.dugum = '0') AND i.durum <> 'iptal' ORDER BY i.uretim_emri_id, i.sira DESC`,
    [[...new Set(emirIdleri)]],
  );
}
export function katilacakKollariGetir(db: Db, emirIdleri: readonly number[]): Promise<{ id: number; ustEmirId: number }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  // Üst emir kapalıysa kol artık katılamaz; kendi başına ilerler.
  return db.sorgu(
    `WITH RECURSIVE k AS (
       SELECT e.id, e.ust_emir_id FROM uretim_emri e JOIN uretim_emri u ON u.id = e.ust_emir_id
        WHERE e.id = ANY($1::int[]) AND e.birlesme_op_no IS NOT NULL AND u.durum IN ('planli', 'basladi')
       UNION
       SELECT e.id, e.ust_emir_id FROM k JOIN uretim_emri e ON e.id = k.ust_emir_id JOIN uretim_emri u ON u.id = e.ust_emir_id
        WHERE e.birlesme_op_no IS NOT NULL AND u.durum IN ('planli', 'basladi'))
     SELECT id, ust_emir_id AS "ustEmirId" FROM k ORDER BY id`,
    [[...new Set(emirIdleri)]],
  );
}
export interface DagitimUyesi { id: number; adet: number; ustKayit: boolean; kapali: boolean; katildi: boolean }
// Partilere dağıtılmış ana emrin altındaki emirler: verilen emir -> en üstteki dağıtılmış ana (kok) ve kökün bütün altı, kapanmış partiler
// dahil. Dağıtılmamış emir listede yoktur.
export function dagitimAgaclariGetir(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; kok: number; uyeler: DagitimUyesi[] }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE yol AS (
       SELECT e.id AS emir, u.id AS ust, 1 AS derinlik FROM uretim_emri e JOIN uretim_emri u ON u.id = e.ust_emir_id AND u.ust_kayit WHERE e.id = ANY($1::int[])
       UNION
       SELECT y.emir, u.id, y.derinlik + 1 FROM yol y JOIN uretim_emri e ON e.id = y.ust JOIN uretim_emri u ON u.id = e.ust_emir_id AND u.ust_kayit),
     kokler AS (SELECT DISTINCT ON (emir) emir, ust AS kok FROM yol ORDER BY emir, derinlik DESC),
     alt AS (SELECT DISTINCT kok, kok AS id FROM kokler UNION SELECT a.kok, e.id FROM alt a JOIN uretim_emri e ON e.ust_emir_id = a.id)
     SELECT k.emir AS "emirId", k.kok, jsonb_agg(jsonb_build_object('id', e.id, 'adet', e.adet::int, 'ustKayit', e.ust_kayit,
              'kapali', e.durum IN ('bitti', 'iptal'), 'katildi', e.birlestigi_emir_id IS NOT NULL) ORDER BY e.id) AS uyeler
       FROM kokler k JOIN alt a ON a.kok = k.kok JOIN uretim_emri e ON e.id = a.id GROUP BY 1, 2 ORDER BY 1`,
    [[...new Set(emirIdleri)]],
  );
}
export function acikEmirCiktilariGetir(db: Db, malzemeNolar: readonly number[]): Promise<AcikEmirCiktisi[]> {
  if (malzemeNolar.length === 0) return Promise.resolve([]);
  return db.sorgu<AcikEmirCiktisi>(
    `SELECT e.id AS "emirId", e.malzeme_no AS "malzemeNo", e.adet::int AS adet, ${TARIH('e.teslim')} AS teslim, s.id AS "sonIsEmriId",
            COALESCE((SELECT sum(u.adet) FROM uretim_sayimi u WHERE u.is_emri_id = s.id AND u.tur IN ('saglam', 'karar_bekliyor')), 0)::int AS saglam
       FROM uretim_emri e
       LEFT JOIN LATERAL (
         SELECT i.id FROM uretim_emirleri_is_emri i
          WHERE i.uretim_emri_id = e.id AND (i.dugum IS NULL OR i.dugum = '0') AND i.durum <> 'iptal'
          ORDER BY i.sira DESC LIMIT 1) s ON true
      WHERE e.malzeme_no = ANY($1::int[]) AND e.durum IN ('planli', 'basladi') AND NOT e.arsiv AND NOT e.ust_kayit AND e.parca_emir_id IS NULL
      ORDER BY e.id`,
    [[...new Set(malzemeNolar)]],
  );
}

// 4549 D4: emrin başlangıç, teslim ve açıklaması; sürüm yazımda denetlenir.
export function emirAlanlariYaz(db: Db, id: number, surum: number, y: { baslangic: string | null; teslim: string | null; aciklama: string | null; oncelik: number }): Promise<{ id: number } | null> {
  return db.tek(
    'UPDATE uretim_emri SET baslangic = $3::date, teslim = $4::date, aciklama = $5, oncelik = $6, surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id',
    [id, surum, y.baslangic, y.teslim, y.aciklama, y.oncelik],
  );
}

// 5439: hatalı parçanın kolunda sırası gelmiş, emirde daha önce başlamış operasyonlar. Zincir en üstteki emre kadar çıkılır: kolun içinde
// yeniden hatalı çıkan parçanın üstü ana emir değil koldur. baslamislar: üst emirlerin başlamış aynı adımları; oncekiler: ailenin aynı
// operasyonu yapan öteki adımları. Kalite ve tekrar işleme adımı burada değildir.
export interface GelenParcaAdimi { isEmriId: number; anaEmirNo: string; baslamislar: number[]; oncekiler: number[] }
export function gelenParcaAdimlari(db: Db, isEmriIdleri: readonly number[]): Promise<GelenParcaAdimi[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<GelenParcaAdimi>(
    `WITH RECURSIVE yukari(ie, op, emir, n) AS (
       SELECT i.id, i.op_no, i.uretim_emri_id, 0 FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
        WHERE i.id = ANY($1::int[]) AND i.tur = 'rota' AND i.durum <> 'tamam' AND ${HATALI_KOLU('e')}
          AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri o WHERE o.uretim_emri_id = i.uretim_emri_id AND o.sira < i.sira AND o.durum <> 'tamam')
       UNION ALL
       SELECT y.ie, y.op, k.ust_emir_id, y.n + 1 FROM yukari y JOIN uretim_emri k ON k.id = y.emir WHERE k.ust_emir_id IS NOT NULL AND ${HATALI_KOLU('k')}
     ), kok AS (SELECT DISTINCT ON (ie) ie, op, emir FROM yukari ORDER BY ie, n DESC),
     asagi(ie, op, emir) AS (
       SELECT ie, op, emir FROM kok
       UNION ALL
       SELECT a.ie, a.op, k.id FROM asagi a JOIN uretim_emri k ON k.ust_emir_id = a.emir WHERE ${HATALI_KOLU('k')}
     ), baslamis AS (
       SELECT y.ie, array_agg(b.id ORDER BY b.id) AS idler FROM yukari y
         JOIN uretim_emirleri_is_emri b ON b.uretim_emri_id = y.emir AND b.op_no = y.op AND b.id <> y.ie AND b.durum IN ('calisiyor', 'tamam') GROUP BY y.ie
     )
     SELECT k.ie AS "isEmriId", e.emir_no AS "anaEmirNo", b.idler AS baslamislar,
            ARRAY(SELECT i.id FROM asagi a JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = a.emir AND i.op_no = a.op AND i.id <> a.ie AND i.tur = 'rota' WHERE a.ie = k.ie ORDER BY i.id) AS oncekiler
       FROM kok k JOIN baslamis b ON b.ie = k.ie JOIN uretim_emri e ON e.id = k.emir ORDER BY k.ie`, [[...new Set(isEmriIdleri)]]);
}
