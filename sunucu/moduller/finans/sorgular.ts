import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { Dilim as ListeDilimi } from '#cekirdek/liste.ts';
import { MALIYET_TABLOLARI } from './kurallar.ts';
import type { MaliyetTuru } from './kurallar.ts';
import { malzemeKartiIzParametreleri, type MalzemeKartiAnahtari, type MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';

// Örnek veri hesap adları ORNEK ile başlar; yüklü mü denetimi örnek kasaya bakar.
export async function ornekHesapVarMi(db: Db): Promise<boolean> {
  return (await db.tek("SELECT 1 FROM finans_hesap WHERE ad = 'ORNEK Kasa' LIMIT 1")) !== null;
}

// FNS-60: pasife almadan önce firmanın kapanmamış kayıtları (açık fatura, dağıtılmamış ödeme, sonuçlanmamış çek).
export interface AcikKayitlar { belge: number; belgeTl: string; avans: number; avansTl: string; cek: number; cekTl: string }
export async function firmaAcikKayitlari(db: Db, id: number): Promise<AcikKayitlar> {
  const s = await db.tek<AcikKayitlar>(
    `SELECT
       (SELECT count(*)::int FROM finans_belge b WHERE b.firma_id = $1 AND b.durum = 'acik') AS belge,
       (SELECT coalesce(sum(round((b.toplam - finans_belge_kapanan(b.id)) * b.kur, 2)), 0) FROM finans_belge b WHERE b.firma_id = $1 AND b.durum = 'acik') AS "belgeTl",
       (SELECT count(*)::int FROM finans_odeme o WHERE o.firma_id = $1 AND o.iptal_zamani IS NULL
          AND o.tutar > coalesce((SELECT sum(d.odeme_tutari) FROM finans_odeme_dagilimi d WHERE d.odeme_id = o.id AND d.iptal_zamani IS NULL), 0)) AS avans,
       (SELECT coalesce(sum(round((o.tutar - coalesce((SELECT sum(d.odeme_tutari) FROM finans_odeme_dagilimi d WHERE d.odeme_id = o.id AND d.iptal_zamani IS NULL), 0)) * o.kur, 2)), 0)
          FROM finans_odeme o WHERE o.firma_id = $1 AND o.iptal_zamani IS NULL) AS "avansTl",
       (SELECT count(*)::int FROM finans_cek c WHERE c.firma_id = $1 AND c.durum IN ('portfoy', 'tahsilde', 'bekliyor')) AS cek,
       (SELECT coalesce(sum(c.tutar_tl), 0) FROM finans_cek c WHERE c.firma_id = $1 AND c.durum IN ('portfoy', 'tahsilde', 'bekliyor')) AS "cekTl"`,
    [id]);
  return s ?? { belge: 0, belgeTl: '0', avans: 0, avansTl: '0', cek: 0, cekTl: '0' };
}

// =====================================================================
// Para kayıtları SQL'i
// =====================================================================
// Tarih (date) sütunu sürücüden zaten 'YYYY-AA-GG' metni olarak gelir (çekirdek tip ayrıştırıcısı).
const tarihMetni = (ifade: string): string => ifade;

const BELGE = `b.id, b.yon, b.tur, b.kategori, b.firma_id AS "firmaId", b.belge_no AS "belgeNo", b.aciklama,
  ${tarihMetni('b.belge_tarihi')} AS "belgeTarihi", ${tarihMetni('b.vade')} AS vade, rtrim(b.para_birimi) AS "paraBirimi", b.kur, b.tutar,
  b.kdv_orani AS "kdvOrani", b.tevkifat_pay AS "tevkifatPay", b.tevkifat_payda AS "tevkifatPayda", b.kdv_tutari AS "kdvTutari",
  b.tevkifat_tutari AS "tevkifatTutari", b.toplam, b.toplam_tl AS "toplamTl", finans_belge_kapanan(b.id) AS kapanan,
  CASE WHEN b.durum = 'iptal' THEN 0 ELSE b.toplam - finans_belge_kapanan(b.id) END AS kalan, b.durum, b.kaynak,
  b.logo_kayit_no AS "logoKayitNo", b.logo_esleme AS "logoEsleme", b.duzenli_odeme_id AS "duzenliOdemeId", b.iptal_nedeni AS "iptalNedeni",
  b.siparis_id AS "siparisId", b.sevkiyat_isi_id AS "sevkiyatIsiId", b.sevk_kalemi_id AS "sevkKalemiId", b.iade_belge_id AS "iadeBelgeId",
  CASE WHEN b.satin_alma_talep_id IS NULL THEN NULL
       ELSE json_build_object('talepId', b.satin_alma_talep_id, 'teklifId', b.satin_alma_teklif_id) END AS "satinAlmaSiparisi",
  b.butce_birim_no AS "butceBirimNo", b.butce_kalemi AS "butceKalemi",
  ${zamanMetni('b.olusturma')} AS olusturma, b.surum`;
const ODEME = `o.id, o.yon, o.firma_id AS "firmaId", ${tarihMetni('o.tarih')} AS tarih, o.yontem, o.hesap_id AS "hesapId", o.cek_id AS "cekId",
  rtrim(o.para_birimi) AS "paraBirimi", o.kur, o.tutar, o.tutar_tl AS "tutarTl",
  coalesce((SELECT sum(d.odeme_tutari) FROM finans_odeme_dagilimi d WHERE d.odeme_id = o.id AND d.iptal_zamani IS NULL), 0) AS dagitilan,
  CASE WHEN o.iptal_zamani IS NOT NULL THEN 0
       ELSE o.tutar - coalesce((SELECT sum(d.odeme_tutari) FROM finans_odeme_dagilimi d WHERE d.odeme_id = o.id AND d.iptal_zamani IS NULL), 0) END AS kalan,
  o.aciklama, o.kaynak, o.iptal_zamani IS NOT NULL AS iptal, o.iptal_nedeni AS "iptalNedeni", ${zamanMetni('o.olusturma')} AS olusturma, o.surum`;
const DAGILIM = `id, odeme_id AS "odemeId", belge_id AS "belgeId", belge_tutari AS "belgeTutari", odeme_tutari AS "odemeTutari",
  capraz_kur AS "caprazKur", kur_farki_tl AS "kurFarkiTl", ${tarihMetni('tarih')} AS tarih, iptal_zamani IS NOT NULL AS iptal`;
const MAHSUP = `id, firma_id AS "firmaId", satis_belge_id AS "satisBelgeId", alis_belge_id AS "alisBelgeId", satis_tutari AS "satisTutari",
  alis_tutari AS "alisTutari", capraz_kur AS "caprazKur", ${tarihMetni('tarih')} AS tarih, iptal_zamani IS NOT NULL AS iptal, surum`;
const CEK = `c.id, c.yon, c.tur, c.firma_id AS "firmaId", c.banka, c.seri_no AS "seriNo", ${tarihMetni('c.duzenleme_tarihi')} AS "duzenlemeTarihi",
  ${tarihMetni('c.vade')} AS vade, rtrim(c.para_birimi) AS "paraBirimi", c.kur, c.tutar, c.tutar_tl AS "tutarTl", c.durum,
  ${tarihMetni('c.sonuc_tarihi')} AS "sonucTarihi", c.sonuc_hesap_id AS "sonucHesapId",
  (SELECT o.id FROM finans_odeme o WHERE o.cek_id = c.id AND o.yontem IN ('cek', 'senet') AND o.iptal_zamani IS NULL) AS "odemeId",
  (SELECT o.id FROM finans_odeme o WHERE o.cek_id = c.id AND o.yontem = 'ciro' AND o.iptal_zamani IS NULL) AS "ciroOdemeId", c.surum`;
const HESAP = `id, ad, tur, rtrim(para_birimi) AS "paraBirimi", acilis_bakiyesi AS "acilisBakiyesi", ${tarihMetni('acilis_tarihi')} AS "acilisTarihi",
  banka_adi AS "bankaAdi", logo_kodu AS "logoKodu", aktif, finans_hesap_bakiyesi(id) AS bakiye, surum`;
const VIRMAN = `id, kaynak_hesap_id AS "kaynakHesapId", hedef_hesap_id AS "hedefHesapId", ${tarihMetni('tarih')} AS tarih, tutar, aciklama,
  iptal_zamani IS NOT NULL AS iptal, surum`;
const DUZENLI = `id, ad, kategori, firma_id AS "firmaId", hesap_id AS "hesapId", rtrim(para_birimi) AS "paraBirimi", tutar, kdv_orani AS "kdvOrani",
  ayin_gunu AS "ayinGunu", aktif, butce_birim_no AS "butceBirimNo", butce_kalemi AS "butceKalemi", ${zamanMetni('olusturma')} AS olusturma, surum`;
const AYAR = `sirket_adi AS "sirketAdi", sektor, nakit_esigi AS "nakitEsigi", beklenen_aylik_satis AS "beklenenAylikSatis",
  beklenen_tahsil_gunu AS "beklenenTahsilGunu", risk_toleransi AS "riskToleransi", simulasyon_sayisi AS "simulasyonSayisi",
  cek_karsiliksiz_olasiligi AS "cekKarsiliksizOlasiligi", batik_gunu AS "batikGunu", anomali_esigi AS "anomaliEsigi",
  agirlik_likidite AS "agirlikLikidite", agirlik_nakit AS "agirlikNakit", agirlik_karlilik AS "agirlikKarlilik",
  agirlik_verimlilik AS "agirlikVerimlilik", agirlik_borcluluk AS "agirlikBorcluluk", bilanco_donen AS "bilancoDonen",
  bilanco_stok AS "bilancoStok", bilanco_kvb AS "bilancoKvb", bilanco_toplam_borc AS "bilancoToplamBorc",
  bilanco_ozkaynak AS "bilancoOzkaynak", bilanco_birikmis_kar AS "bilancoBirikmisKar", kurulum_tamam AS "kurulumTamam",
  capraz_kur_payi AS "caprazKurPayi", faiz_birimi AS "faizBirimi", surum`;

// Listeler: tablo ve sütunlar sabittir; istekten yalnız sayfa ve "iptaller dahil mi" gelir.
const LISTELER = {
  belge: { secim: BELGE, kaynak: 'finans_belge b', iptal: "b.durum <> 'iptal'", sira: 'b.belge_tarihi, b.id' },
  odeme: { secim: ODEME, kaynak: 'finans_odeme o', iptal: 'o.iptal_zamani IS NULL', sira: 'o.tarih, o.id' },
  dagilim: { secim: DAGILIM, kaynak: 'finans_odeme_dagilimi', iptal: 'iptal_zamani IS NULL', sira: 'id' },
  mahsup: { secim: MAHSUP, kaynak: 'finans_mahsup', iptal: 'iptal_zamani IS NULL', sira: 'id' },
  cek: { secim: CEK, kaynak: 'finans_cek c', iptal: "c.durum <> 'iptal'", sira: 'c.vade, c.id' },
  hesap: { secim: HESAP, kaynak: 'finans_hesap', iptal: 'true', sira: 'id' },
  virman: { secim: VIRMAN, kaynak: 'finans_virman', iptal: 'iptal_zamani IS NULL', sira: 'tarih, id' },
  // 2238-1 c: finansın raporları ve değerlemesi (finans motoru) muhasebe kurunu, yani kur çiftinin alışını okur; eski tek kur okunmaz.
  kur: { secim: `rtrim(para_birimi) AS "paraBirimi", ${tarihMetni('tarih')} AS tarih, alis AS kur, surum`, kaynak: 'finans_kur_cifti', iptal: 'true', sira: 'para_birimi, tarih' },
  kurCifti: { secim: `rtrim(para_birimi) AS "paraBirimi", ${tarihMetni('tarih')} AS tarih, alis, satis, surum`, kaynak: 'finans_kur_cifti', iptal: 'true', sira: 'para_birimi, tarih' },
  oran: { secim: `id, tur, rtrim(para_birimi) AS "paraBirimi", ${tarihMetni('gecerlilik_baslangic')} AS "gecerlilikBaslangic", yillik_yuzde AS "yillikYuzde", "not", ${zamanMetni('olusturma')} AS olusturma`, kaynak: 'finans_oran', iptal: 'true', sira: 'id' },
  faiz: { secim: `id, rtrim(para_birimi) AS "paraBirimi", ${tarihMetni('gecerlilik_baslangic')} AS "gecerlilikBaslangic", aylik_yuzde AS "aylikYuzde", ${zamanMetni('olusturma')} AS olusturma`, kaynak: 'finans_faiz', iptal: 'true', sira: 'id' },
  genelGider: { secim: `id, ${tarihMetni('gecerlilik_baslangic')} AS "gecerlilikBaslangic", CASE WHEN personel_gizli THEN NULL ELSE aylik_genel_gider END AS "aylikGenelGider",
    aylik_makine_saati AS "aylikMakineSaati", CASE WHEN personel_gizli THEN NULL ELSE round(aylik_genel_gider / aylik_makine_saati, 4)::text END AS "saatBasi", personel_gizli AS gizli, amortisman_dahil AS "amortismanDahil", aciklama, ${zamanMetni('olusturma')} AS olusturma,
    kaynak, ${tarihMetni('donem_baslangic')} AS "donemBaslangic", ${tarihMetni('donem_bitis')} AS "donemBitis", kira::text, amortisman::text,
    dolayli_personel::text AS "dolayliPersonel", emilmeyen_dogrudan::text AS "emilmeyenDogrudan", diger::text, projesiz_satin_alma::text AS "projesizSatinAlma", elle_ek::text AS "elleEk", eksik`,
    kaynak: 'finans_genel_gider_orani', iptal: 'true', sira: 'gecerlilik_baslangic, id' },
  kdv: { secim: `oran, ${tarihMetni('gecerlilik_baslangic')} AS "gecerlilikBaslangic", ${tarihMetni('gecerlilik_bitis')} AS "gecerlilikBitis", surum`, kaynak: 'finans_kdv_orani', iptal: 'true', sira: 'oran, gecerlilik_baslangic' },
  duzenli: { secim: DUZENLI, kaynak: 'finans_duzenli_odeme', iptal: 'true', sira: 'id' },
  esitleme: { secim: `id, hesap_id AS "hesapId", ${tarihMetni('tarih')} AS tarih, gercek_bakiye AS "gercekBakiye", fark, neden, ${zamanMetni('olusturma')} AS olusturma`, kaynak: 'finans_bakiye_esitleme', iptal: 'true', sira: 'id' },
  oneri: { secim: `bulgu_kimligi AS "bulguKimligi", durum, ${tarihMetni('ertele_bitis')} AS "erteleBitis"`, kaynak: 'finans_oneri_durumu', iptal: 'true', sira: 'bulgu_kimligi' },
  kapanis: { secim: 'rtrim(donem) AS donem, madde, isaretli', kaynak: 'finans_kapanis', iptal: 'true', sira: 'donem, madde' },
  skor: { secim: `${tarihMetni('gun')} AS gun, skor, nakit`, kaynak: 'finans_skor', iptal: 'true', sira: 'gun' },
} as const;
export type ListeAdi = keyof typeof LISTELER;

// Hangi satırlar: yalnız geçerliler, iptaller dahil hepsi ya da yalnız iptaller. Koşul sabittir, istekten metin girmez.
export type ListeKapsami = 'gecerli' | 'hepsi' | 'iptal';
const kapsamKosulu = (iptal: string, kapsam: ListeKapsami): string => ({ gecerli: iptal, hepsi: 'true', iptal: `NOT (${iptal})` })[kapsam];
export async function listeSay(db: Db, ad: ListeAdi, kapsam: ListeKapsami): Promise<number> {
  const l = LISTELER[ad];
  return (await db.tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${l.kaynak} WHERE ${kapsamKosulu(l.iptal, kapsam)}`))?.n ?? 0;
}
// Günlük skor bütün geçmişi ister (ekranın sayfa sayfa okuduğu listenin tamamı, aynı sırayla).
export function listeTumu<T>(db: Db, ad: ListeAdi): Promise<T[]> {
  const l = LISTELER[ad];
  return db.sorgu<T>(`SELECT ${l.secim} FROM ${l.kaynak} WHERE ${l.iptal} ORDER BY ${l.sira}`);
}
export function listeSatirlari<T>(db: Db, ad: ListeAdi, kapsam: ListeKapsami, dilim: ListeDilimi): Promise<T[]> {
  const l = LISTELER[ad];
  return db.sorgu<T>(`SELECT ${l.secim} FROM ${l.kaynak} WHERE ${kapsamKosulu(l.iptal, kapsam)} ORDER BY ${l.sira} LIMIT $1 OFFSET $2`, [dilim.sinir, dilim.atla]);
}

// "Açan / düzenleyen" sütununun kaynağı (5047). İptal son dokunuştur. Ödemenin düzeltmesi yoktur, yalnız iptal edilir.
const IZ_TABLOLARI = {
  belge: { tablo: 'finans_belge', kisi: 'coalesce(iptal_eden_id, guncelleyen_id)', zaman: 'coalesce(iptal_zamani, guncelleme)' },
  odeme: { tablo: 'finans_odeme', kisi: 'iptal_eden_id', zaman: 'iptal_zamani' },
  cek: { tablo: 'finans_cek', kisi: 'guncelleyen_id', zaman: 'guncelleme' },
  // Faiz oranı düzeltilmez, yenisi girilir.
  oran: { tablo: 'finans_oran', kisi: 'NULL::int', zaman: 'NULL::timestamptz' },
} as const satisfies Partial<Record<ListeAdi, { tablo: string; kisi: string; zaman: string }>>;
export type IzliListe = keyof typeof IZ_TABLOLARI;
export const izliListeMi = (ad: ListeAdi): ad is IzliListe => ad in IZ_TABLOLARI;
// Düzelteni satırında tutmayan tablolar: açan satırdan, düzenleyen değişiklik defterinden okunur.
export interface FinansAcani { acanId: number; acilis: string }
export function finansAcanlari(db: Db, tablo: 'finans_hesap' | 'finans_sabit_kiymet', idler: readonly number[]): Promise<(FinansAcani & { id: number })[]> {
  return db.sorgu(`SELECT id, olusturan_id AS "acanId", ${zamanMetni('olusturma')} AS acilis FROM ${tablo} WHERE id = ANY($1::int[])`, [idler]);
}
export function kdvAcanlari(db: Db): Promise<(FinansAcani & { oran: string; gecerlilikBaslangic: string })[]> {
  return db.sorgu(`SELECT oran, ${tarihMetni('gecerlilik_baslangic')} AS "gecerlilikBaslangic", olusturan_id AS "acanId", ${zamanMetni('olusturma')} AS acilis FROM finans_kdv_orani`);
}
export interface FinansIzi { id: number; acanId: number; acilis: string; duzenleyenId: number | null; duzenleme: string | null }
export function finansIzleri(db: Db, ad: IzliListe, idler: readonly number[]): Promise<FinansIzi[]> {
  const t = IZ_TABLOLARI[ad];
  return db.sorgu<FinansIzi>(`SELECT id, olusturan_id AS "acanId", ${zamanMetni('olusturma')} AS acilis, ${t.kisi} AS "duzenleyenId", ${zamanMetni(t.zaman)} AS duzenleme
     FROM ${t.tablo} WHERE id = ANY($1::int[])`, [idler]);
}

// Kur çiftinin kimliği yoktur: para birimi ve gündür.
export const kurIzleri = (db: Db, ciftler: readonly { paraBirimi: string; tarih: string }[]) => db.sorgu<Omit<FinansIzi, 'id'> & { paraBirimi: string; tarih: string }>(
  `SELECT rtrim(k.para_birimi) AS "paraBirimi", ${tarihMetni('k.tarih')} AS tarih, k.olusturan_id AS "acanId", ${zamanMetni('k.olusturma')} AS acilis,
          k.guncelleyen_id AS "duzenleyenId", ${zamanMetni('k.guncelleme')} AS duzenleme
     FROM finans_kur_cifti k JOIN unnest($1::text[], $2::date[]) AS a(pb, gun) ON k.para_birimi = a.pb AND k.tarih = a.gun`,
  [ciftler.map((c) => c.paraBirimi), ciftler.map((c) => c.tarih)]);

// ---- tekil okumalar (kilitli) ----
export const belgeGetir = <T>(db: Db, id: number, kilit = false) => db.tek<T>(`SELECT ${BELGE} FROM finans_belge b WHERE b.id = $1${kilit ? ' FOR UPDATE OF b' : ''}`, [id]);
export const odemeGetir = <T>(db: Db, id: number, kilit = false) => db.tek<T>(`SELECT ${ODEME} FROM finans_odeme o WHERE o.id = $1${kilit ? ' FOR UPDATE OF o' : ''}`, [id]);
export const cekGetir = <T>(db: Db, id: number, kilit = false) => db.tek<T>(`SELECT ${CEK} FROM finans_cek c WHERE c.id = $1${kilit ? ' FOR UPDATE OF c' : ''}`, [id]);
export const hesapGetir = <T>(db: Db, id: number, kilit = false) => db.tek<T>(`SELECT ${HESAP} FROM finans_hesap WHERE id = $1${kilit ? ' FOR UPDATE' : ''}`, [id]);
// Hareket satırının yabancı anahtarı hesaba FOR KEY SHARE alır; bakiye denetiminin FOR UPDATE'i yazımdan sonra gelirse iki eşzamanlı
// yazım birbirini bekler (kilitlenme). Kilit yazımdan önce ve id sırasıyla alınır ki iki hesaplı yazım da çaprazlanmasın.
export const hesaplariKilitle = (db: Db, idler: readonly number[]) =>
  db.sorgu<{ id: number }>('SELECT id FROM finans_hesap WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [idler]);
export const mahsupGetir = <T>(db: Db, id: number, kilit = false) => db.tek<T>(`SELECT ${MAHSUP} FROM finans_mahsup WHERE id = $1${kilit ? ' FOR UPDATE' : ''}`, [id]);
export const virmanGetir = <T>(db: Db, id: number, kilit = false) => db.tek<T>(`SELECT ${VIRMAN} FROM finans_virman WHERE id = $1${kilit ? ' FOR UPDATE' : ''}`, [id]);
// 3675 D2: Logo faturası eşleşmesi için faturalar ve iadeler (başlangıçtan sonrası; iptaller dahil, durumuyla).
export interface LogoEslesmeBelgesi {
  id: number; yon: string; tur: string; firmaId: number | null; belgeNo: string; belgeTarihi: string; paraBirimi: string;
  tutar: string; kdvTutari: string; durum: string;
}
export const logoEslesmeBelgeleri = (db: Db, baslangic: string) => db.sorgu<LogoEslesmeBelgesi>(
  `SELECT b.id, b.yon, b.tur, b.firma_id AS "firmaId", b.belge_no AS "belgeNo", ${tarihMetni('b.belge_tarihi')} AS "belgeTarihi", rtrim(b.para_birimi) AS "paraBirimi",
          b.tutar, b.kdv_tutari AS "kdvTutari", b.durum
     FROM finans_belge b WHERE b.tur IN ('fatura', 'iade') AND b.belge_no IS NOT NULL AND b.belge_tarihi >= $1::date ORDER BY b.belge_tarihi, b.id`,
  [baslangic],
);
// 4947 LOG-3: numarasız girilmiş alış faturaları; Logo faturası onlardan birinin kendisi olabilir. Düzenli ödemenin tarihi dönem günüdür,
// fatura günü değildir: ay başından okunur ki pencerenin ilk ayı da bulunsun.
export const numarasizAlisBelgeleri = (db: Db, baslangic: string) => db.sorgu<{ id: number; firmaId: number; belgeTarihi: string; paraBirimi: string; toplam: string; duzenli: boolean }>(
  `SELECT id, firma_id AS "firmaId", ${tarihMetni('belge_tarihi')} AS "belgeTarihi", rtrim(para_birimi) AS "paraBirimi", (tutar + kdv_tutari)::text AS toplam,
          duzenli_odeme_id IS NOT NULL AS duzenli
     FROM finans_belge WHERE tur = 'fatura' AND yon = 'gider' AND durum <> 'iptal' AND belge_no IS NULL AND firma_id IS NOT NULL
      AND belge_tarihi >= date_trunc('month', $1::timestamp)::date ORDER BY id`,
  [baslangic],
);

export const duzenliGetir = <T>(db: Db, id: number, kilit = false) => db.tek<T>(`SELECT ${DUZENLI} FROM finans_duzenli_odeme WHERE id = $1${kilit ? ' FOR UPDATE' : ''}`, [id]);
export const duzenliAydaOdendiMi = async (db: Db, id: number, tarih: string) => (await db.tek<{ var: boolean }>(
  `SELECT EXISTS (SELECT 1 FROM finans_belge WHERE duzenli_odeme_id = $1 AND durum <> 'iptal'
     AND date_trunc('month', belge_tarihi::timestamp) = date_trunc('month', $2::date::timestamp)) AS var`, [id, tarih]))?.var === true;
// 5001: "Ödendi" denirken firmanın o dönemde kayıtlı, düzenli ödemeye bağlı olmayan gider belgeleri. Dönem, belge ya da vade ayıdır:
// ay sonunda kesilip sonraki ay ödenen fatura da görünsün. Tutarı en yakın olan önde.
export const duzenliFaturaAdaylari = (db: Db, g: { firmaId: number; donemGunu: string; tutar: string }) => db.sorgu<{
  id: number; belgeNo: string | null; aciklama: string | null; belgeTarihi: string; vade: string; paraBirimi: string; toplam: string; kalan: string; ayniAy: boolean;
}>(
  `SELECT b.id, b.belge_no AS "belgeNo", b.aciklama, ${tarihMetni('b.belge_tarihi')} AS "belgeTarihi", ${tarihMetni('b.vade')} AS vade, rtrim(b.para_birimi) AS "paraBirimi",
          b.toplam::text AS toplam, (b.toplam - finans_belge_kapanan(b.id))::text AS kalan,
          date_trunc('month', b.belge_tarihi::timestamp) = date_trunc('month', $2::date::timestamp) AS "ayniAy"
     FROM finans_belge b
    WHERE b.firma_id = $1 AND b.yon = 'gider' AND b.tur <> 'iade' AND b.durum <> 'iptal' AND b.duzenli_odeme_id IS NULL
      AND (date_trunc('month', b.belge_tarihi::timestamp) = date_trunc('month', $2::date::timestamp) OR date_trunc('month', b.vade::timestamp) = date_trunc('month', $2::date::timestamp))
    ORDER BY abs(b.toplam_tl - $3::numeric), b.id`,
  [g.firmaId, g.donemGunu, g.tutar]);
export const belgeDuzenliBagla = (db: Db, id: number, duzenliId: number, butce: { butceBirimNo: number | null; butceKalemi: string | null }, kisi: number) => db.tek<{ id: number }>(
  `UPDATE finans_belge SET duzenli_odeme_id = $2, guncelleyen_id = $3, butce_birim_no = $4, butce_kalemi = $5, guncelleme = now(), surum = surum + 1
    WHERE id = $1 AND duzenli_odeme_id IS NULL AND durum <> 'iptal' RETURNING id`, [id, duzenliId, kisi, butce.butceBirimNo, butce.butceKalemi]);
export const ayarGetir = <T>(db: Db, kilit = false) => db.tek<T>(`SELECT ${AYAR} FROM finans_ayar WHERE id = 1${kilit ? ' FOR UPDATE' : ''}`);
export const dagilimGetir = (db: Db, id: number) => db.tek<{ id: number; odemeId: number; belgeId: number; odemeTutari: string; iptal: boolean }>(`SELECT ${DAGILIM} FROM finans_odeme_dagilimi WHERE id = $1 FOR UPDATE`, [id]);
export const kdvOranlari = (db: Db) => db.sorgu<{ oran: string; gecerlilikBaslangic: string; gecerlilikBitis: string | null }>(
  `SELECT oran, ${tarihMetni('gecerlilik_baslangic')} AS "gecerlilikBaslangic", ${tarihMetni('gecerlilik_bitis')} AS "gecerlilikBitis" FROM finans_kdv_orani`);
// Belge no harf farkı gözetmeden aranır; iptal belge sayılmaz (finans_belge_no_tekil dizininin kapsamı).
export const belgeNoVarMi = async (db: Db, firmaId: number, yon: string, belgeNo: string, haricId: number | null) => (await db.tek<{ v: boolean }>(
  `SELECT EXISTS (SELECT 1 FROM finans_belge WHERE firma_id = $1 AND yon = $2 AND lower(belge_no) = lower($3) AND durum <> 'iptal' AND id IS DISTINCT FROM $4) AS v`,
  [firmaId, yon, belgeNo, haricId]))?.v ?? false;
// Aynı firmaya aynı gün, aynı yönde ve aynı net tutarla yazılmış son belge; iptal ve iade sayılmaz.
export const ayniFatura = (db: Db, g: { firmaId: number; yon: string; belgeTarihi: string; paraBirimi: string; tutar: string }) => db.tek<{ id: number; belgeNo: string | null }>(
  `SELECT id, belge_no AS "belgeNo" FROM finans_belge
    WHERE firma_id = $1 AND yon = $2 AND belge_tarihi = $3 AND para_birimi = $4 AND tutar = $5 AND durum <> 'iptal' AND tur <> 'iade' ORDER BY id DESC LIMIT 1`,
  [g.firmaId, g.yon, g.belgeTarihi, g.paraBirimi, g.tutar]);
// Firmaya o gün yapılan, iptal edilmemiş ödemeler (peşin alış, ödeme, verilen çek, ciro ve düzenli ödeme hepsi buradadır).
export const gununOdemeleri = (db: Db, firmaId: number, tarih: string) => db.sorgu<{ id: number; yontem: string; paraBirimi: string; kur: string; tutar: string; tarih: string }>(
  `SELECT id, yontem, rtrim(para_birimi) AS "paraBirimi", kur::text AS kur, tutar::text AS tutar, ${tarihMetni('tarih')} AS tarih
     FROM finans_odeme WHERE firma_id = $1 AND tarih = $2 AND yon = 'gider' AND iptal_zamani IS NULL ORDER BY id`, [firmaId, tarih]);
export const hesapHareketiVarMi = async (db: Db, id: number) => (await db.tek<{ v: boolean }>(
  `SELECT EXISTS (SELECT 1 FROM finans_odeme WHERE hesap_id = $1) OR EXISTS (SELECT 1 FROM finans_cek WHERE sonuc_hesap_id = $1)
     OR EXISTS (SELECT 1 FROM finans_virman WHERE kaynak_hesap_id = $1 OR hedef_hesap_id = $1)
     OR EXISTS (SELECT 1 FROM finans_bakiye_esitleme WHERE hesap_id = $1) AS v`, [id]))?.v ?? false;
export const varMi = async (db: Db, tablo: 'finans_belge' | 'finans_odeme' | 'finans_cek' | 'finans_hesap' | 'finans_mahsup' | 'finans_virman' | 'finans_duzenli_odeme', id: number) =>
  (await db.tek(`SELECT 1 FROM ${tablo} WHERE id = $1`, [id])) !== null;

// ---- yazmalar ----
export interface BelgeYazimi {
  yon: string; tur: string; kategori: string; firmaId: number | null; belgeNo: string | null; aciklama: string | null; belgeTarihi: string; vade: string;
  paraBirimi: string; kur: string; tutar: string; kdvOrani: string; tevkifatPay: number | null; tevkifatPayda: number | null; duzenliOdemeId?: number | null;
  siparisId?: number | null; sevkiyatIsiId?: number | null; sevkKalemiId?: number | null; iadeBelgeId?: number | null;
  butceBirimNo: number | null; butceKalemi: string | null;
}
export async function belgeEkle(db: Db, b: BelgeYazimi, kisi: number): Promise<number> {
  const s = await db.tek<{ id: number }>(
    `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_no, aciklama, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani,
       tevkifat_pay, tevkifat_payda, duzenli_odeme_id, siparis_id, sevkiyat_isi_id, iade_belge_id, olusturan_id, sevk_kalemi_id, butce_birim_no, butce_kalemi)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22) RETURNING id`,
    [b.yon, b.tur, b.kategori, b.firmaId, b.belgeNo, b.aciklama, b.belgeTarihi, b.vade, b.paraBirimi, b.kur, b.tutar, b.kdvOrani,
      b.tevkifatPay, b.tevkifatPayda, b.duzenliOdemeId ?? null, b.siparisId ?? null, b.sevkiyatIsiId ?? null, b.iadeBelgeId ?? null, kisi, b.sevkKalemiId ?? null, b.butceBirimNo, b.butceKalemi]);
  return (s as { id: number }).id;
}
export function belgeGuncelle(db: Db, id: number, surum: number, b: Omit<BelgeYazimi, 'yon' | 'tur'>, kisi: number) {
  return db.tek<{ id: number }>(
    `UPDATE finans_belge SET kategori = $3, firma_id = $4, belge_no = $5, aciklama = $6, belge_tarihi = $7, vade = $8, para_birimi = $9, kur = $10,
       tutar = $11, kdv_orani = $12, tevkifat_pay = $13, tevkifat_payda = $14, guncelleyen_id = $15, butce_birim_no = $16, butce_kalemi = $17, guncelleme = now(), surum = surum + 1
     WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, surum, b.kategori, b.firmaId, b.belgeNo, b.aciklama, b.belgeTarihi, b.vade, b.paraBirimi, b.kur, b.tutar, b.kdvOrani, b.tevkifatPay, b.tevkifatPayda, kisi, b.butceBirimNo, b.butceKalemi]);
}
export function belgeIptalYaz(db: Db, id: number, surum: number, neden: string | null, kisi: number) {
  return db.tek<{ id: number }>(
    `UPDATE finans_belge SET durum = 'iptal', iptal_eden_id = $3, iptal_zamani = now(), iptal_nedeni = $4, surum = surum + 1
     WHERE id = $1 AND surum = $2 RETURNING id`, [id, surum, kisi, neden]);
}
export interface OdemeYazimi {
  yon: string; firmaId: number | null; tarih: string; yontem: string; hesapId: number | null; cekId: number | null; paraBirimi: string; kur: string; tutar: string; aciklama: string | null;
}
export async function odemeEkle(db: Db, o: OdemeYazimi, kisi: number): Promise<number> {
  const s = await db.tek<{ id: number }>(
    `INSERT INTO finans_odeme (yon, firma_id, tarih, yontem, hesap_id, cek_id, para_birimi, kur, tutar, aciklama, olusturan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [o.yon, o.firmaId, o.tarih, o.yontem, o.hesapId, o.cekId, o.paraBirimi, o.kur, o.tutar, o.aciklama, kisi]);
  return (s as { id: number }).id;
}
export function odemeIptalYaz(db: Db, id: number, neden: string | null, kisi: number, surum: number | null) {
  return db.tek<{ id: number }>(
    `UPDATE finans_odeme SET iptal_eden_id = $2, iptal_zamani = now(), iptal_nedeni = $3, surum = surum + 1
     WHERE id = $1 AND iptal_zamani IS NULL AND ($4::int IS NULL OR surum = $4) RETURNING id`, [id, kisi, neden, surum]);
}
export function dagilimEkle(db: Db, odemeId: number, d: { belgeId: number; belgeTutari: string; odemeTutari: string; caprazKur: string }, tarih: string, kisi: number) {
  return db.sorgu(
    `INSERT INTO finans_odeme_dagilimi (odeme_id, belge_id, belge_tutari, odeme_tutari, capraz_kur, tarih, olusturan_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [odemeId, d.belgeId, d.belgeTutari, d.odemeTutari, d.caprazKur, tarih, kisi]);
}
export const dagilimIptal = (db: Db, kosul: 'odeme' | 'belge' | 'id', id: number, kisi: number) =>
  db.sorgu(`UPDATE finans_odeme_dagilimi SET iptal_eden_id = $2, iptal_zamani = now()
            WHERE ${kosul === 'odeme' ? 'odeme_id' : kosul === 'belge' ? 'belge_id' : 'id'} = $1 AND iptal_zamani IS NULL`, [id, kisi]);
export const mahsupIptal = (db: Db, kosul: 'belge' | 'id', id: number, kisi: number) =>
  db.sorgu(`UPDATE finans_mahsup SET iptal_eden_id = $2, iptal_zamani = now(), surum = surum + 1
            WHERE ${kosul === 'belge' ? '(satis_belge_id = $1 OR alis_belge_id = $1)' : 'id = $1'} AND iptal_zamani IS NULL`, [id, kisi]);
export async function mahsupEkle(db: Db, m: { firmaId: number; satisBelgeId: number; alisBelgeId: number; satisTutari: string; alisTutari: string; tarih: string }, kisi: number): Promise<number> {
  const s = await db.tek<{ id: number }>(
    `INSERT INTO finans_mahsup (firma_id, satis_belge_id, alis_belge_id, satis_tutari, alis_tutari, tarih, olusturan_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [m.firmaId, m.satisBelgeId, m.alisBelgeId, m.satisTutari, m.alisTutari, m.tarih, kisi]);
  return (s as { id: number }).id;
}
export async function cekEkle(db: Db, c: { yon: string; tur: string; firmaId: number; banka: string | null; seriNo: string | null; duzenlemeTarihi: string; vade: string; paraBirimi: string; kur: string; tutar: string }, kisi: number): Promise<number> {
  const s = await db.tek<{ id: number }>(
    `INSERT INTO finans_cek (yon, tur, firma_id, banka, seri_no, duzenleme_tarihi, vade, para_birimi, kur, tutar, durum, olusturan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CASE WHEN $1 = 'alinan' THEN 'portfoy' ELSE 'bekliyor' END, $11) RETURNING id`,
    [c.yon, c.tur, c.firmaId, c.banka, c.seriNo, c.duzenlemeTarihi, c.vade, c.paraBirimi, c.kur, c.tutar, kisi]);
  return (s as { id: number }).id;
}
export function cekDuzelt(db: Db, id: number, surum: number, c: { banka: string | null; seriNo: string | null; vade: string }, kisi: number) {
  return db.tek<{ id: number }>(`UPDATE finans_cek SET banka = $3, seri_no = $4, vade = $5, guncelleyen_id = $6, guncelleme = now(), surum = surum + 1
    WHERE id = $1 AND surum = $2 RETURNING id`, [id, surum, c.banka, c.seriNo, c.vade, kisi]);
}
export function cekDurumYaz(db: Db, id: number, surum: number, durum: string, sonucTarihi: string | null, hesapId: number | null, kisi: number) {
  return db.tek<{ id: number }>(`UPDATE finans_cek SET durum = $3, sonuc_tarihi = $4, sonuc_hesap_id = $5, guncelleyen_id = $6, guncelleme = now(), surum = surum + 1
    WHERE id = $1 AND surum = $2 RETURNING id`, [id, surum, durum, sonucTarihi, hesapId, kisi]);
}
export const cekOdemeleri = (db: Db, cekId: number) => db.sorgu<{ id: number; yontem: string; paraBirimi: string; kur: string; tutar: string; tarih: string }>(
  `SELECT id, yontem, rtrim(para_birimi) AS "paraBirimi", kur::text AS kur, tutar::text AS tutar, ${tarihMetni('tarih')} AS tarih
     FROM finans_odeme WHERE cek_id = $1 AND iptal_zamani IS NULL ORDER BY id FOR UPDATE`, [cekId]);
export async function hesapEkle(db: Db, h: { ad: string; tur: string; paraBirimi: string; acilisBakiyesi: string; acilisTarihi: string; bankaAdi: string | null; logoKodu: string | null }, kisi: number): Promise<number> {
  const s = await db.tek<{ id: number }>(`INSERT INTO finans_hesap (ad, tur, para_birimi, acilis_bakiyesi, acilis_tarihi, banka_adi, logo_kodu, olusturan_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, [h.ad, h.tur, h.paraBirimi, h.acilisBakiyesi, h.acilisTarihi, h.bankaAdi, h.logoKodu, kisi]);
  return (s as { id: number }).id;
}
export function hesapGuncelle(db: Db, id: number, surum: number, h: { ad: string; tur: string; paraBirimi: string; acilisBakiyesi: string; acilisTarihi: string; bankaAdi: string | null; logoKodu: string | null }) {
  return db.tek<{ id: number }>(`UPDATE finans_hesap SET ad = $3, tur = $4, para_birimi = $5, acilis_bakiyesi = $6, acilis_tarihi = $7, banka_adi = $8, logo_kodu = $9, surum = surum + 1
    WHERE id = $1 AND surum = $2 RETURNING id`, [id, surum, h.ad, h.tur, h.paraBirimi, h.acilisBakiyesi, h.acilisTarihi, h.bankaAdi, h.logoKodu]);
}
export const hesapAktiflik = (db: Db, id: number, surum: number, aktif: boolean) =>
  db.tek<{ id: number }>('UPDATE finans_hesap SET aktif = $3, surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id', [id, surum, aktif]);
export const esitlemeEkle = (db: Db, hesapId: number, tarih: string, gercek: string, fark: string, neden: string, kisi: number) =>
  db.tek<{ id: number }>('INSERT INTO finans_bakiye_esitleme (hesap_id, tarih, gercek_bakiye, fark, neden, olusturan_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [hesapId, tarih, gercek, fark, neden, kisi]);
export async function virmanEkle(db: Db, v: { kaynakHesapId: number; hedefHesapId: number; tarih: string; tutar: string; aciklama: string | null }, kisi: number): Promise<number> {
  const s = await db.tek<{ id: number }>(`INSERT INTO finans_virman (kaynak_hesap_id, hedef_hesap_id, tarih, tutar, aciklama, olusturan_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [v.kaynakHesapId, v.hedefHesapId, v.tarih, v.tutar, v.aciklama, kisi]);
  return (s as { id: number }).id;
}
export const virmanIptal = (db: Db, id: number, surum: number, kisi: number) =>
  db.tek<{ id: number }>('UPDATE finans_virman SET iptal_eden_id = $3, iptal_zamani = now(), surum = surum + 1 WHERE id = $1 AND surum = $2 AND iptal_zamani IS NULL RETURNING id', [id, surum, kisi]);
// B-008, B-009: referans çapraz kur iki para biriminin o günkü TL kurunun oranıdır; pay finans ayarındadır (göç 20261008154024).
const referansCevabi = (s: { k: string | null; pay: string } | null) => ({ referans: s?.k == null ? null : Number(s.k), payYuzde: Number(s?.pay ?? 20) });
export async function caprazReferansKuru(db: Db, kaynak: { pb: string; kur: string }, hedef: { pb: string; kur: string }, tarih: string) {
  return referansCevabi(await db.tek<{ k: string | null; pay: string }>(
    'SELECT (finans_referans_kur($1, $3, $2) / nullif(finans_referans_kur($4, $3, $5), 0))::text AS k, (finans_capraz_kur_payi() * 100)::text AS pay',
    [kaynak.pb, kaynak.kur, tarih, hedef.pb, hedef.kur]));
}
export async function dagitimReferansKuru(db: Db, belgePb: string, belgeKur: string, odemeId: number, tarih: string) {
  return referansCevabi(await db.tek<{ k: string | null; pay: string }>(
    `SELECT (finans_referans_kur($1, $3, $2) / nullif(finans_referans_kur(o.para_birimi, $3, o.kur), 0))::text AS k, (finans_capraz_kur_payi() * 100)::text AS pay
     FROM finans_odeme o WHERE o.id = $4`, [belgePb, belgeKur, tarih, odemeId]));
}
// Tarihte kur girilmemişse o güne kadar girilen son kur geçerlidir; sonraki günün kuru geçmişe yayılmaz.
export interface KurSatiri { paraBirimi: string; kur: string; tarih: string }
export const sonKurlar = (db: Db, paraBirimi: string | null, tarih: string) =>
  db.sorgu<KurSatiri>(
    `SELECT DISTINCT ON (para_birimi) rtrim(para_birimi) AS "paraBirimi", satis::text AS kur, ${tarihMetni('tarih')} AS tarih
       FROM finans_kur_cifti WHERE ($1::char(3) IS NULL OR para_birimi = $1) AND tarih <= $2::date
      ORDER BY para_birimi, tarih DESC`, [paraBirimi, tarih]);
export const faizEkle = (db: Db, f: { paraBirimi: string; gecerlilikBaslangic: string; aylikYuzde: string }, kisi: number) =>
  db.tek<{ id: number }>('INSERT INTO finans_faiz (para_birimi, gecerlilik_baslangic, aylik_yuzde, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [f.paraBirimi, f.gecerlilikBaslangic, f.aylikYuzde, kisi]);
// O güne kadar başlamış son oran geçerlidir; aynı güne ikinci giriş öncekini düzeltir (sonra girilen kazanır), eskisi listede kalır.
export interface FaizSatiri { paraBirimi: string; aylikYuzde: string; gecerlilikBaslangic: string }
export const sonFaizler = (db: Db, paraBirimi: string | null, tarih: string) =>
  db.sorgu<FaizSatiri>(
    `SELECT DISTINCT ON (para_birimi) rtrim(para_birimi) AS "paraBirimi", aylik_yuzde::text AS "aylikYuzde", ${tarihMetni('gecerlilik_baslangic')} AS "gecerlilikBaslangic"
       FROM finans_faiz WHERE ($1::char(3) IS NULL OR para_birimi = $1) AND gecerlilik_baslangic <= $2::date
      ORDER BY para_birimi, gecerlilik_baslangic DESC, id DESC`, [paraBirimi, tarih]);
// 1700 b: günlük faiz kendi tablosundadır; seçim kuralı aylıkla aynıdır.
export const gunlukFaizEkle = (db: Db, f: { paraBirimi: string; gecerlilikBaslangic: string; gunlukYuzde: string }, kisi: number) =>
  db.tek<{ id: number }>('INSERT INTO finans_gunluk_faiz (para_birimi, gecerlilik_baslangic, gunluk_yuzde, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [f.paraBirimi, f.gecerlilikBaslangic, f.gunlukYuzde, kisi]);
export interface GunlukFaizSatiri { paraBirimi: string; gunlukYuzde: string; gecerlilikBaslangic: string }
export const sonGunlukFaizler = (db: Db, paraBirimi: string | null, tarih: string) =>
  db.sorgu<GunlukFaizSatiri>(
    `SELECT DISTINCT ON (para_birimi) rtrim(para_birimi) AS "paraBirimi", gunluk_yuzde::text AS "gunlukYuzde", ${tarihMetni('gecerlilik_baslangic')} AS "gecerlilikBaslangic"
       FROM finans_gunluk_faiz WHERE ($1::char(3) IS NULL OR para_birimi = $1) AND gecerlilik_baslangic <= $2::date
      ORDER BY para_birimi, gecerlilik_baslangic DESC, id DESC`, [paraBirimi, tarih]);
export const faizBirimi = async (db: Db) => (await db.tek<{ b: 'aylik' | 'gunluk' }>('SELECT faiz_birimi AS b FROM finans_ayar WHERE id = 1'))?.b ?? 'aylik';
export const genelGiderOraniEkle = (db: Db, g: { gecerlilikBaslangic: string; aylikGenelGider: string; aylikMakineSaati: string; amortismanDahil: boolean; aciklama: string | null }, kisi: number) =>
  db.tek<{ id: number }>(
    `INSERT INTO finans_genel_gider_orani (gecerlilik_baslangic, aylik_genel_gider, aylik_makine_saati, amortisman_dahil, aciklama, olusturan_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [g.gecerlilikBaslangic, g.aylikGenelGider, g.aylikMakineSaati, g.amortismanDahil, g.aciklama, kisi]);
// Faizle aynı kural: o güne kadar başlamış son satır geçerlidir, aynı güne sonra girilen öncekini düzeltir.
export const sonGenelGiderOrani = (db: Db, gun: string) =>
  db.tek<{ aylikGenelGider: string; aylikMakineSaati: string; amortismanDahil: boolean; gizli: boolean }>(
    `SELECT aylik_genel_gider::text AS "aylikGenelGider", aylik_makine_saati::text AS "aylikMakineSaati", amortisman_dahil AS "amortismanDahil", personel_gizli AS gizli
       FROM finans_genel_gider_orani WHERE gecerlilik_baslangic <= $1::date ORDER BY gecerlilik_baslangic DESC, id DESC LIMIT 1`, [gun]);
// Kur ve faiz şeridi: o güne kadar geçerli son kur ve faiz, son yazanı ve zamanıyla (düzeltme de giriş sayılır).
// Önceki değer şeridin artış/azalış işaretidir (2083): kurda bir önceki tarihli satır, çünkü aynı günün düzeltmesi eski değeri tutmaz;
// faizde bir önceki geçerlilik tarihli son oran, çünkü aynı güne sonra girilen öncekini düzeltir. Yoksa null.
export interface KurOzetiSatiri { paraBirimi: string; tarih: string; kur: string; oncekiKur: string | null; girenId: number; giris: string; surum: number }
export const kurOzeti = (db: Db, tarih: string) => db.sorgu<KurOzetiSatiri>(
  `SELECT DISTINCT ON (k.para_birimi) rtrim(k.para_birimi) AS "paraBirimi", ${tarihMetni('k.tarih')} AS tarih, k.satis::text AS kur,
          (SELECT o.satis::text FROM finans_kur_cifti o WHERE o.para_birimi = k.para_birimi AND o.tarih < k.tarih ORDER BY o.tarih DESC LIMIT 1) AS "oncekiKur",
          coalesce(k.guncelleyen_id, k.olusturan_id) AS "girenId", ${zamanMetni('coalesce(k.guncelleme, k.olusturma)')} AS giris, k.surum
     FROM finans_kur_cifti k WHERE k.tarih <= $1::date ORDER BY k.para_birimi, k.tarih DESC`, [tarih]);
export interface FaizOzetiSatiri { paraBirimi: string; gecerlilikBaslangic: string; aylikYuzde: string; oncekiAylikYuzde: string | null; girenId: number; giris: string }
export const faizOzeti = (db: Db, tarih: string) => db.sorgu<FaizOzetiSatiri>(
  `SELECT DISTINCT ON (f.para_birimi) rtrim(f.para_birimi) AS "paraBirimi", ${tarihMetni('f.gecerlilik_baslangic')} AS "gecerlilikBaslangic",
          f.aylik_yuzde::text AS "aylikYuzde",
          (SELECT o.aylik_yuzde::text FROM finans_faiz o WHERE o.para_birimi = f.para_birimi AND o.gecerlilik_baslangic < f.gecerlilik_baslangic
            ORDER BY o.gecerlilik_baslangic DESC, o.id DESC LIMIT 1) AS "oncekiAylikYuzde",
          f.olusturan_id AS "girenId", ${zamanMetni('f.olusturma')} AS giris
     FROM finans_faiz f WHERE f.gecerlilik_baslangic <= $1::date ORDER BY f.para_birimi, f.gecerlilik_baslangic DESC, f.id DESC`, [tarih]);
export interface GunlukFaizOzetiSatiri { paraBirimi: string; gecerlilikBaslangic: string; gunlukYuzde: string; girenId: number; giris: string }
export const gunlukFaizOzeti = (db: Db, tarih: string) => db.sorgu<GunlukFaizOzetiSatiri>(
  `SELECT DISTINCT ON (para_birimi) rtrim(para_birimi) AS "paraBirimi", ${tarihMetni('gecerlilik_baslangic')} AS "gecerlilikBaslangic",
          gunluk_yuzde::text AS "gunlukYuzde", olusturan_id AS "girenId", ${zamanMetni('olusturma')} AS giris
     FROM finans_gunluk_faiz WHERE gecerlilik_baslangic <= $1::date ORDER BY para_birimi, gecerlilik_baslangic DESC, id DESC`, [tarih]);
// Şeridin son girişleri (939): kur satırı son yazılış anıyla (düzeltilmişse düzeltme), faiz satırı eklenişiyle; ileri tarihli dahil.
// Düzeltilen kurun önceki değeri tutulmaz; satır bugünkü değerini gösterir.
export interface KurFaizGecmisSatiri { tur: 'kur' | 'faiz' | 'gunluk_faiz'; paraBirimi: string; deger: string; tarih: string; duzeltme: boolean; girenId: number; giris: string }
export const kurFaizGecmisi = (db: Db, sinir: number) => db.sorgu<KurFaizGecmisSatiri>(
  `SELECT tur, "paraBirimi", deger, ${tarihMetni('gun')} AS tarih, duzeltme, "girenId", ${zamanMetni('an')} AS giris FROM (
     SELECT 'kur' AS tur, rtrim(para_birimi) AS "paraBirimi", satis::text AS deger, tarih AS gun, guncelleme IS NOT NULL AS duzeltme,
            coalesce(guncelleyen_id, olusturan_id) AS "girenId", coalesce(guncelleme, olusturma) AS an, 0 AS id FROM finans_kur_cifti
     UNION ALL SELECT 'faiz', rtrim(para_birimi), aylik_yuzde::text, gecerlilik_baslangic, false, olusturan_id, olusturma, id FROM finans_faiz
     UNION ALL SELECT 'gunluk_faiz', rtrim(para_birimi), gunluk_yuzde::text, gecerlilik_baslangic, false, olusturan_id, olusturma, id FROM finans_gunluk_faiz) g
   ORDER BY an DESC, id DESC LIMIT $1`, [sinir]);
// Toplu yükleme (1085 a): dosyadaki anahtarların kayıtlı değerleri. Faizde aynı güne sonra girilen geçerlidir.
// Alış ve satışı ayrı girilmiş gün dosyadaki tek değerle eşleşmez (-1 hiçbir kurla eşit olmaz): "farklı" sayılır, kayıtlı çift değişmez.
export const kayitliKurlar = (db: Db, anahtarlar: readonly { paraBirimi: string; tarih: string }[]) => db.sorgu<{ paraBirimi: string; tarih: string; kur: string }>(
  `SELECT rtrim(k.para_birimi) AS "paraBirimi", ${tarihMetni('k.tarih')} AS tarih, (CASE WHEN k.alis = k.satis THEN k.alis ELSE -1 END)::text AS kur
     FROM finans_kur_cifti k JOIN unnest($1::text[], $2::date[]) AS a(pb, gun) ON k.para_birimi = a.pb AND k.tarih = a.gun`,
  [anahtarlar.map((a) => a.paraBirimi), anahtarlar.map((a) => a.tarih)]);
export const kayitliFaizler = (db: Db, anahtarlar: readonly { paraBirimi: string; tarih: string }[]) => db.sorgu<{ paraBirimi: string; tarih: string; aylikYuzde: string }>(
  `SELECT DISTINCT ON (f.para_birimi, f.gecerlilik_baslangic) rtrim(f.para_birimi) AS "paraBirimi", ${tarihMetni('f.gecerlilik_baslangic')} AS tarih,
          f.aylik_yuzde::text AS "aylikYuzde"
     FROM finans_faiz f JOIN unnest($1::text[], $2::date[]) AS a(pb, gun) ON f.para_birimi = a.pb AND f.gecerlilik_baslangic = a.gun
    ORDER BY f.para_birimi, f.gecerlilik_baslangic, f.id DESC`,
  [anahtarlar.map((a) => a.paraBirimi), anahtarlar.map((a) => a.tarih)]);
export const kayitliGunlukFaizler = (db: Db, anahtarlar: readonly { paraBirimi: string; tarih: string }[]) => db.sorgu<{ paraBirimi: string; tarih: string; gunlukYuzde: string }>(
  `SELECT DISTINCT ON (f.para_birimi, f.gecerlilik_baslangic) rtrim(f.para_birimi) AS "paraBirimi", ${tarihMetni('f.gecerlilik_baslangic')} AS tarih,
          f.gunluk_yuzde::text AS "gunlukYuzde"
     FROM finans_gunluk_faiz f JOIN unnest($1::text[], $2::date[]) AS a(pb, gun) ON f.para_birimi = a.pb AND f.gecerlilik_baslangic = a.gun
    ORDER BY f.para_birimi, f.gecerlilik_baslangic, f.id DESC`,
  [anahtarlar.map((a) => a.paraBirimi), anahtarlar.map((a) => a.tarih)]);
// Önizleme ve kur grafiği (1089 a): aralıktaki kurlar; faizde aralıktaki başlangıçlar ve aralıktan önce başlamış son oran.
export const aralikKurlari = (db: Db, baslangic: string, bitis: string) => db.sorgu<{ paraBirimi: string; tarih: string; kur: string }>(
  `SELECT rtrim(para_birimi) AS "paraBirimi", ${tarihMetni('tarih')} AS tarih, satis::text AS kur
     FROM finans_kur_cifti WHERE tarih BETWEEN $1::date AND $2::date ORDER BY para_birimi, tarih`, [baslangic, bitis]);
export const aralikFaizleri = (db: Db, baslangic: string, bitis: string) => db.sorgu<{ paraBirimi: string; gecerlilikBaslangic: string; aylikYuzde: string }>(
  `SELECT "paraBirimi", ${tarihMetni('gun')} AS "gecerlilikBaslangic", "aylikYuzde" FROM (
     SELECT DISTINCT ON (para_birimi, gecerlilik_baslangic) rtrim(para_birimi) AS "paraBirimi", gecerlilik_baslangic AS gun, aylik_yuzde::text AS "aylikYuzde"
       FROM finans_faiz WHERE gecerlilik_baslangic BETWEEN $1::date AND $2::date ORDER BY para_birimi, gecerlilik_baslangic, id DESC) a
   UNION ALL SELECT "paraBirimi", ${tarihMetni('gun')}, "aylikYuzde" FROM (
     SELECT DISTINCT ON (para_birimi) rtrim(para_birimi) AS "paraBirimi", gecerlilik_baslangic AS gun, aylik_yuzde::text AS "aylikYuzde"
       FROM finans_faiz WHERE gecerlilik_baslangic < $1::date ORDER BY para_birimi, gecerlilik_baslangic DESC, id DESC) o
   ORDER BY 1, 2`, [baslangic, bitis]);
export const aralikGunlukFaizleri = (db: Db, baslangic: string, bitis: string) => db.sorgu<{ paraBirimi: string; gecerlilikBaslangic: string; gunlukYuzde: string }>(
  `SELECT "paraBirimi", ${tarihMetni('gun')} AS "gecerlilikBaslangic", "gunlukYuzde" FROM (
     SELECT DISTINCT ON (para_birimi, gecerlilik_baslangic) rtrim(para_birimi) AS "paraBirimi", gecerlilik_baslangic AS gun, gunluk_yuzde::text AS "gunlukYuzde"
       FROM finans_gunluk_faiz WHERE gecerlilik_baslangic BETWEEN $1::date AND $2::date ORDER BY para_birimi, gecerlilik_baslangic, id DESC) a
   UNION ALL SELECT "paraBirimi", ${tarihMetni('gun')}, "gunlukYuzde" FROM (
     SELECT DISTINCT ON (para_birimi) rtrim(para_birimi) AS "paraBirimi", gecerlilik_baslangic AS gun, gunluk_yuzde::text AS "gunlukYuzde"
       FROM finans_gunluk_faiz WHERE gecerlilik_baslangic < $1::date ORDER BY para_birimi, gecerlilik_baslangic DESC, id DESC) o
   ORDER BY 1, 2`, [baslangic, bitis]);
// İleri tarihli giriş dahil en son yazılan kur ya da faiz.
export const sonKurFaizGirisi = (db: Db) => db.tek<{ girenId: number; giris: string; tur: 'kur' | 'faiz' | 'gunluk_faiz' }>(
  `SELECT "girenId", ${zamanMetni('an')} AS giris, tur FROM (
     SELECT coalesce(guncelleyen_id, olusturan_id) AS "girenId", coalesce(guncelleme, olusturma) AS an, 'kur' AS tur FROM finans_kur_cifti
     UNION ALL SELECT olusturan_id, olusturma, 'faiz' FROM finans_faiz
     UNION ALL SELECT olusturan_id, olusturma, 'gunluk_faiz' FROM finans_gunluk_faiz) g ORDER BY an DESC LIMIT 1`);

// ---- Kur ve faiz matrisi (kart 2238) ----
// 2238-1 c: alış ve satış kuru birlikte; tarihte çift yoksa o güne kadar girilen son çift geçerlidir, eski tek kura düşülmez.
export type KurTuruSql = 'alis' | 'satis';
export interface KurCiftiSatiri { paraBirimi: string; tarih: string; alis: string; satis: string }
export const sonKurCiftleri = (db: Db, paraBirimi: string | null, tarih: string) =>
  db.sorgu<KurCiftiSatiri>(
    `SELECT DISTINCT ON (para_birimi) rtrim(para_birimi) AS "paraBirimi", alis::text AS alis, satis::text AS satis, ${tarihMetni('tarih')} AS tarih
       FROM finans_kur_cifti WHERE ($1::char(3) IS NULL OR para_birimi = $1) AND tarih <= $2::date
      ORDER BY para_birimi, tarih DESC`, [paraBirimi, tarih]);
// 3945 R1: günden önce kur yoksa onay eşiği günden sonraki ilk alış kuruyla hesaplanır.
export const ilkAlisKuruSonra = async (db: Db, pb: string, tarih: string): Promise<string | null> =>
  (await db.tek<{ alis: string }>('SELECT alis::text AS alis FROM finans_kur_cifti WHERE para_birimi = $1 AND tarih > $2::date ORDER BY tarih LIMIT 1', [pb, tarih]))?.alis ?? null;
export const kurCiftiGetir = (db: Db, pb: string, tarih: string) =>
  db.tek<KurCiftiSatiri & { surum: number }>(
    `SELECT rtrim(para_birimi) AS "paraBirimi", ${tarihMetni('tarih')} AS tarih, alis::text AS alis, satis::text AS satis, surum
       FROM finans_kur_cifti WHERE para_birimi = $1 AND tarih = $2 FOR UPDATE`, [pb, tarih]);
export const kurCiftiVarMi = async (db: Db, pb: string, tarih: string) =>
  (await db.tek('SELECT 1 FROM finans_kur_cifti WHERE para_birimi = $1 AND tarih = $2', [pb, tarih])) !== null;
export const kurCiftiEkle = (db: Db, k: { paraBirimi: string; tarih: string; alis: string; satis: string }, kisi: number) =>
  db.sorgu('INSERT INTO finans_kur_cifti (para_birimi, tarih, alis, satis, olusturan_id) VALUES ($1, $2, $3, $4, $5)', [k.paraBirimi, k.tarih, k.alis, k.satis, kisi]);
export const kurCiftiGuncelle = (db: Db, k: { paraBirimi: string; tarih: string; alis: string; satis: string; surum: number }, kisi: number) =>
  db.tek<{ surum: number }>(
    `UPDATE finans_kur_cifti SET alis = $3, satis = $4, guncelleyen_id = $6, guncelleme = now(), surum = surum + 1
      WHERE para_birimi = $1 AND tarih = $2 AND surum = $5 RETURNING surum`, [k.paraBirimi, k.tarih, k.alis, k.satis, k.surum, kisi]);
// 2238-2 a: tür ve para birimi başına o güne kadar başlamış son oran; aynı güne sonra girilen öncekini düzeltir.
export type FaizTuruSql = 'kredi' | 'mevduat' | 'politika';
export interface OranSatiri { tur: FaizTuruSql; paraBirimi: string; yillikYuzde: string; gecerlilikBaslangic: string }
export const sonOranlar = (db: Db, tur: FaizTuruSql | null, paraBirimi: string | null, tarih: string) =>
  db.sorgu<OranSatiri>(
    `SELECT DISTINCT ON (tur, para_birimi) tur, rtrim(para_birimi) AS "paraBirimi", yillik_yuzde::text AS "yillikYuzde",
            ${tarihMetni('gecerlilik_baslangic')} AS "gecerlilikBaslangic"
       FROM finans_oran WHERE ($1::text IS NULL OR tur = $1) AND ($2::char(3) IS NULL OR para_birimi = $2) AND gecerlilik_baslangic <= $3::date
      ORDER BY tur, para_birimi, gecerlilik_baslangic DESC, id DESC`, [tur, paraBirimi, tarih]);
export const oranEkle = (db: Db, o: { tur: FaizTuruSql; paraBirimi: string; gecerlilikBaslangic: string; yillikYuzde: string; not: string | null }, kisi: number) =>
  db.tek<{ id: number }>('INSERT INTO finans_oran (tur, para_birimi, gecerlilik_baslangic, yillik_yuzde, "not", olusturan_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [o.tur, o.paraBirimi, o.gecerlilikBaslangic, o.yillikYuzde, o.not, kisi]);
// Şerit ve matris: önceki değer artış/azalış işaretidir (2083); kural kurOzeti ve faizOzeti'ndekiyle aynıdır.
export interface KurCiftiOzetiSatiri extends KurCiftiSatiri { oncekiAlis: string | null; oncekiSatis: string | null; girenId: number; giris: string; surum: number }
export const kurCiftiOzeti = (db: Db, tarih: string) => db.sorgu<KurCiftiOzetiSatiri>(
  `SELECT DISTINCT ON (k.para_birimi) rtrim(k.para_birimi) AS "paraBirimi", ${tarihMetni('k.tarih')} AS tarih, k.alis::text AS alis, k.satis::text AS satis,
          o.alis::text AS "oncekiAlis", o.satis::text AS "oncekiSatis",
          coalesce(k.guncelleyen_id, k.olusturan_id) AS "girenId", ${zamanMetni('coalesce(k.guncelleme, k.olusturma)')} AS giris, k.surum
     FROM finans_kur_cifti k
     LEFT JOIN LATERAL (SELECT alis, satis FROM finans_kur_cifti p WHERE p.para_birimi = k.para_birimi AND p.tarih < k.tarih ORDER BY p.tarih DESC LIMIT 1) o ON true
    WHERE k.tarih <= $1::date ORDER BY k.para_birimi, k.tarih DESC`, [tarih]);
export interface OranOzetiSatiri extends OranSatiri { oncekiYillikYuzde: string | null; not: string | null; girenId: number; giris: string }
export const oranOzeti = (db: Db, tarih: string) => db.sorgu<OranOzetiSatiri>(
  `SELECT DISTINCT ON (f.tur, f.para_birimi) f.tur, rtrim(f.para_birimi) AS "paraBirimi", ${tarihMetni('f.gecerlilik_baslangic')} AS "gecerlilikBaslangic",
          f.yillik_yuzde::text AS "yillikYuzde",
          (SELECT o.yillik_yuzde::text FROM finans_oran o WHERE o.tur = f.tur AND o.para_birimi = f.para_birimi AND o.gecerlilik_baslangic < f.gecerlilik_baslangic
            ORDER BY o.gecerlilik_baslangic DESC, o.id DESC LIMIT 1) AS "oncekiYillikYuzde",
          f."not", f.olusturan_id AS "girenId", ${zamanMetni('f.olusturma')} AS giris
     FROM finans_oran f WHERE f.gecerlilik_baslangic <= $1::date ORDER BY f.tur, f.para_birimi, f.gecerlilik_baslangic DESC, f.id DESC`, [tarih]);
export type OranGirisTuru = 'kur' | FaizTuruSql;
export interface OranGecmisSatiri { tur: OranGirisTuru; paraBirimi: string; deger: string; ikinciDeger: string | null; tarih: string; duzeltme: boolean; girenId: number; giris: string }
export const oranGecmisi = (db: Db, sinir: number) => db.sorgu<OranGecmisSatiri>(
  `SELECT tur, "paraBirimi", deger, "ikinciDeger", ${tarihMetni('gun')} AS tarih, duzeltme, "girenId", ${zamanMetni('an')} AS giris FROM (
     SELECT 'kur' AS tur, rtrim(para_birimi) AS "paraBirimi", alis::text AS deger, satis::text AS "ikinciDeger", tarih AS gun, guncelleme IS NOT NULL AS duzeltme,
            coalesce(guncelleyen_id, olusturan_id) AS "girenId", coalesce(guncelleme, olusturma) AS an, 0 AS id FROM finans_kur_cifti
     UNION ALL SELECT tur, rtrim(para_birimi), yillik_yuzde::text, NULL, gecerlilik_baslangic, false, olusturan_id, olusturma, id FROM finans_oran) g
   ORDER BY an DESC, id DESC LIMIT $1`, [sinir]);
export const sonOranGirisi = (db: Db) => db.tek<{ girenId: number; giris: string; tur: OranGirisTuru }>(
  `SELECT "girenId", ${zamanMetni('an')} AS giris, tur FROM (
     SELECT coalesce(guncelleyen_id, olusturan_id) AS "girenId", coalesce(guncelleme, olusturma) AS an, 'kur' AS tur FROM finans_kur_cifti
     UNION ALL SELECT olusturan_id, olusturma, tur FROM finans_oran) g ORDER BY an DESC LIMIT 1`);
// Toplu yükleme (1085 a): dosyadaki anahtarların kayıtlı değerleri.
export const kayitliKurCiftleri = (db: Db, anahtarlar: readonly { paraBirimi: string; tarih: string }[]) => db.sorgu<KurCiftiSatiri>(
  `SELECT rtrim(k.para_birimi) AS "paraBirimi", ${tarihMetni('k.tarih')} AS tarih, k.alis::text AS alis, k.satis::text AS satis
     FROM finans_kur_cifti k JOIN unnest($1::text[], $2::date[]) AS a(pb, gun) ON k.para_birimi = a.pb AND k.tarih = a.gun`,
  [anahtarlar.map((a) => a.paraBirimi), anahtarlar.map((a) => a.tarih)]);
export const kayitliOranlar = (db: Db, anahtarlar: readonly { tur: FaizTuruSql; paraBirimi: string; tarih: string }[]) => db.sorgu<{ tur: FaizTuruSql; paraBirimi: string; tarih: string; yillikYuzde: string }>(
  `SELECT DISTINCT ON (f.tur, f.para_birimi, f.gecerlilik_baslangic) f.tur, rtrim(f.para_birimi) AS "paraBirimi", ${tarihMetni('f.gecerlilik_baslangic')} AS tarih,
          f.yillik_yuzde::text AS "yillikYuzde"
     FROM finans_oran f JOIN unnest($1::text[], $2::text[], $3::date[]) AS a(tur, pb, gun) ON f.tur = a.tur AND f.para_birimi = a.pb AND f.gecerlilik_baslangic = a.gun
    ORDER BY f.tur, f.para_birimi, f.gecerlilik_baslangic, f.id DESC`,
  [anahtarlar.map((a) => a.tur), anahtarlar.map((a) => a.paraBirimi), anahtarlar.map((a) => a.tarih)]);
// Önizleme ve grafik: aralıktaki kur çiftleri; oranda aralıktaki başlangıçlar ve aralıktan önce başlamış son oran.
export const aralikKurCiftleri = (db: Db, baslangic: string, bitis: string) => db.sorgu<KurCiftiSatiri>(
  `SELECT rtrim(para_birimi) AS "paraBirimi", ${tarihMetni('tarih')} AS tarih, alis::text AS alis, satis::text AS satis
     FROM finans_kur_cifti WHERE tarih BETWEEN $1::date AND $2::date ORDER BY para_birimi, tarih`, [baslangic, bitis]);
export const aralikOranlari = (db: Db, baslangic: string, bitis: string) => db.sorgu<OranSatiri>(
  `SELECT tur, "paraBirimi", ${tarihMetni('gun')} AS "gecerlilikBaslangic", "yillikYuzde" FROM (
     SELECT DISTINCT ON (tur, para_birimi, gecerlilik_baslangic) tur, rtrim(para_birimi) AS "paraBirimi", gecerlilik_baslangic AS gun, yillik_yuzde::text AS "yillikYuzde"
       FROM finans_oran WHERE gecerlilik_baslangic BETWEEN $1::date AND $2::date ORDER BY tur, para_birimi, gecerlilik_baslangic, id DESC) a
   UNION ALL SELECT tur, "paraBirimi", ${tarihMetni('gun')}, "yillikYuzde" FROM (
     SELECT DISTINCT ON (tur, para_birimi) tur, rtrim(para_birimi) AS "paraBirimi", gecerlilik_baslangic AS gun, yillik_yuzde::text AS "yillikYuzde"
       FROM finans_oran WHERE gecerlilik_baslangic < $1::date ORDER BY tur, para_birimi, gecerlilik_baslangic DESC, id DESC) o
   ORDER BY 1, 2, 3`, [baslangic, bitis]);

// ---- Sabit kıymet (yönetim amaçlı amortisman) ----
const SABIT_KIYMET = `id, ad, makine_kodu AS "makineKodu", rtrim(para_birimi) AS "paraBirimi", bedel, kur, ${tarihMetni('alis_tarihi')} AS "alisTarihi",
  omur_ay AS "omurAy", yontem, kalinti_degeri AS "kalintiDegeri", ${tarihMetni('devir_tarihi')} AS "devirTarihi", devir_birikmis_tl AS "devirBirikmisTl",
  ${tarihMetni('pasif_tarihi')} AS "pasifTarihi", aciklama, surum, ${zamanMetni('olusturma')} AS olusturma, makine_id AS "makineId"`;
export interface SabitKiymetKaydi {
  id: number; ad: string; makineKodu: string | null; paraBirimi: string; bedel: string; kur: string; alisTarihi: string; omurAy: number;
  yontem: 'normal' | 'azalan'; kalintiDegeri: string; devirTarihi: string | null; devirBirikmisTl: string | null; pasifTarihi: string | null;
  aciklama: string | null; surum: number; olusturma: string; makineId: number | null;
}
export const sabitKiymetSay = async (db: Db) => (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM finans_sabit_kiymet'))?.n ?? 0;
export const sabitKiymetSatirlari = (db: Db, dilim: ListeDilimi) =>
  db.sorgu<SabitKiymetKaydi>(`SELECT ${SABIT_KIYMET} FROM finans_sabit_kiymet ORDER BY id LIMIT $1 OFFSET $2`, [dilim.sinir, dilim.atla]);
export const sabitKiymetlerHepsi = (db: Db) => db.sorgu<SabitKiymetKaydi>(`SELECT ${SABIT_KIYMET} FROM finans_sabit_kiymet ORDER BY id`);
export const makineSabitKiymetleri = (db: Db, makineKodu: string) =>
  db.sorgu<SabitKiymetKaydi>(`SELECT ${SABIT_KIYMET} FROM finans_sabit_kiymet WHERE makine_kodu = $1 ORDER BY id`, [makineKodu]);
export const makineIdSabitKiymetleri = (db: Db, makineId: number) =>
  db.sorgu<SabitKiymetKaydi>(`SELECT ${SABIT_KIYMET} FROM finans_sabit_kiymet WHERE makine_id = $1 ORDER BY id`, [makineId]);
export const sabitKiymetGetir = (db: Db, id: number, kilit = false) =>
  db.tek<SabitKiymetKaydi>(`SELECT ${SABIT_KIYMET} FROM finans_sabit_kiymet WHERE id = $1${kilit ? ' FOR UPDATE' : ''}`, [id]);
export const sabitKiymetEkle = (db: Db, k: {
  ad: string; makineKodu: string | null; paraBirimi: string; bedel: string; kur: string; alisTarihi: string; omurAy: number; yontem: string;
  kalintiDegeri: string; devirTarihi: string | null; devirBirikmisTl: string | null; aciklama: string | null; makineId: number | null;
}, kisi: number) =>
  db.tek<{ id: number }>(
    `INSERT INTO finans_sabit_kiymet (ad, makine_kodu, para_birimi, bedel, kur, alis_tarihi, omur_ay, yontem, kalinti_degeri, devir_tarihi, devir_birikmis_tl, aciklama, olusturan_id, makine_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
    [k.ad, k.makineKodu, k.paraBirimi, k.bedel, k.kur, k.alisTarihi, k.omurAy, k.yontem, k.kalintiDegeri, k.devirTarihi, k.devirBirikmisTl, k.aciklama, kisi, k.makineId]);
// Düzeltme pasif kıymete yazmaz: pasif tarihi amortismanın bittiği yerdir, sonrası değişirse geçmiş aylar kayar.
export const sabitKiymetGuncelle = (db: Db, id: number, surum: number, k: {
  ad: string; makineKodu: string | null; paraBirimi: string; bedel: string; kur: string; alisTarihi: string; omurAy: number; yontem: string;
  kalintiDegeri: string; devirTarihi: string | null; devirBirikmisTl: string | null; aciklama: string | null; makineId: number | null;
}) =>
  db.tek<{ id: number }>(
    `UPDATE finans_sabit_kiymet SET ad = $3, makine_kodu = $4, para_birimi = $5, bedel = $6, kur = $7, alis_tarihi = $8, omur_ay = $9, yontem = $10,
       kalinti_degeri = $11, devir_tarihi = $12, devir_birikmis_tl = $13, aciklama = $14, makine_id = $15, surum = surum + 1
     WHERE id = $1 AND surum = $2 AND pasif_tarihi IS NULL RETURNING id`,
    [id, surum, k.ad, k.makineKodu, k.paraBirimi, k.bedel, k.kur, k.alisTarihi, k.omurAy, k.yontem, k.kalintiDegeri, k.devirTarihi, k.devirBirikmisTl, k.aciklama, k.makineId]);
export const sabitKiymetPasif = (db: Db, id: number, surum: number, pasifTarihi: string) =>
  db.tek<{ id: number }>('UPDATE finans_sabit_kiymet SET pasif_tarihi = $3, surum = surum + 1 WHERE id = $1 AND surum = $2 AND pasif_tarihi IS NULL RETURNING id', [id, surum, pasifTarihi]);
export const kdvOraniEkle = (db: Db, oran: string, baslangic: string, kisi: number) =>
  db.tek('INSERT INTO finans_kdv_orani (oran, gecerlilik_baslangic, olusturan_id) VALUES ($1, $2, $3) RETURNING oran', [oran, baslangic, kisi]);
export const kdvOraniKapat = (db: Db, oran: string, baslangic: string, bitis: string, surum: number) =>
  db.tek<{ surum: number }>('UPDATE finans_kdv_orani SET gecerlilik_bitis = $3, surum = surum + 1 WHERE oran = $1 AND gecerlilik_baslangic = $2 AND surum = $4 RETURNING surum', [oran, baslangic, bitis, surum]);
export const kdvOraniVarMi = async (db: Db, oran: string, baslangic: string) => (await db.tek('SELECT 1 FROM finans_kdv_orani WHERE oran = $1 AND gecerlilik_baslangic = $2', [oran, baslangic])) !== null;
export interface DuzenliYazimi { ad: string; kategori: string; firmaId: number | null; hesapId: number | null; paraBirimi: string; tutar: string; kdvOrani: string; ayinGunu: number; aktif: boolean; butceBirimNo: number | null; butceKalemi: string | null }
export async function duzenliEkle(db: Db, d: DuzenliYazimi, kisi: number): Promise<number> {
  const s = await db.tek<{ id: number }>(`INSERT INTO finans_duzenli_odeme (ad, kategori, firma_id, hesap_id, para_birimi, tutar, kdv_orani, ayin_gunu, aktif, olusturan_id, butce_birim_no, butce_kalemi)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
  [d.ad, d.kategori, d.firmaId, d.hesapId, d.paraBirimi, d.tutar, d.kdvOrani, d.ayinGunu, d.aktif, kisi, d.butceBirimNo, d.butceKalemi]);
  return (s as { id: number }).id;
}
export const duzenliGuncelle = (db: Db, id: number, surum: number, d: DuzenliYazimi) =>
  db.tek<{ id: number }>(`UPDATE finans_duzenli_odeme SET ad = $3, kategori = $4, firma_id = $5, hesap_id = $6, para_birimi = $7, tutar = $8, kdv_orani = $9, ayin_gunu = $10, aktif = $11, butce_birim_no = $12, butce_kalemi = $13, surum = surum + 1
    WHERE id = $1 AND surum = $2 RETURNING id`, [id, surum, d.ad, d.kategori, d.firmaId, d.hesapId, d.paraBirimi, d.tutar, d.kdvOrani, d.ayinGunu, d.aktif, d.butceBirimNo, d.butceKalemi]);
export const butceYaz = (db: Db, b: { kategori: string; baslangicAyi: string; aylikTutar: string }, kisi: number) =>
  db.tek(`INSERT INTO finans_butce (kategori, baslangic_ayi, aylik_tutar, olusturan_id) VALUES ($1, $2, $3, $4)
    ON CONFLICT (kategori, baslangic_ayi) DO UPDATE SET aylik_tutar = EXCLUDED.aylik_tutar, surum = finans_butce.surum + 1 RETURNING kategori`, [b.kategori, b.baslangicAyi, b.aylikTutar, kisi]);
const AYAR_SUTUNLARI: [string, string][] = [['sirketAdi', 'sirket_adi'], ['sektor', 'sektor'], ['nakitEsigi', 'nakit_esigi'], ['beklenenAylikSatis', 'beklenen_aylik_satis'],
  ['beklenenTahsilGunu', 'beklenen_tahsil_gunu'], ['riskToleransi', 'risk_toleransi'], ['simulasyonSayisi', 'simulasyon_sayisi'], ['cekKarsiliksizOlasiligi', 'cek_karsiliksiz_olasiligi'],
  ['batikGunu', 'batik_gunu'], ['anomaliEsigi', 'anomali_esigi'], ['agirlikLikidite', 'agirlik_likidite'], ['agirlikNakit', 'agirlik_nakit'], ['agirlikKarlilik', 'agirlik_karlilik'],
  ['agirlikVerimlilik', 'agirlik_verimlilik'], ['agirlikBorcluluk', 'agirlik_borcluluk'], ['bilancoDonen', 'bilanco_donen'], ['bilancoStok', 'bilanco_stok'], ['bilancoKvb', 'bilanco_kvb'],
  ['bilancoToplamBorc', 'bilanco_toplam_borc'], ['bilancoOzkaynak', 'bilanco_ozkaynak'], ['bilancoBirikmisKar', 'bilanco_birikmis_kar'], ['kurulumTamam', 'kurulum_tamam']];
export function ayarGuncelle(db: Db, surum: number, a: Record<string, unknown>, kisi: number) {
  const atama = AYAR_SUTUNLARI.map(([, s], i) => `${s} = $${i + 3}`).join(', ');
  const pay = AYAR_SUTUNLARI.length + 3;
  return db.tek<{ surum: number }>(`UPDATE finans_ayar SET ${atama}, capraz_kur_payi = coalesce($${pay}, capraz_kur_payi),
    faiz_birimi = coalesce($${pay + 1}, faiz_birimi), guncelleyen_id = $2, guncelleme = now(),
    surum = surum + 1 WHERE id = 1 AND surum = $1 RETURNING surum`, [surum, kisi, ...AYAR_SUTUNLARI.map(([a2]) => a[a2] ?? null), a['caprazKurPayi'] ?? null, a['faizBirimi'] ?? null]);
}
export const oneriYaz = (db: Db, kimlik: string, durum: string | null, ertele: string | null, kisi: number) => durum === null
  ? db.sorgu('DELETE FROM finans_oneri_durumu WHERE bulgu_kimligi = $1', [kimlik])
  : db.sorgu(`INSERT INTO finans_oneri_durumu (bulgu_kimligi, durum, ertele_bitis, guncelleyen_id) VALUES ($1, $2, $3, $4)
      ON CONFLICT (bulgu_kimligi) DO UPDATE SET durum = EXCLUDED.durum, ertele_bitis = EXCLUDED.ertele_bitis, guncelleyen_id = EXCLUDED.guncelleyen_id, guncelleme = now()`, [kimlik, durum, ertele, kisi]);
export const kapanisYaz = (db: Db, donem: string, madde: string, isaretli: boolean, kisi: number) =>
  db.sorgu(`INSERT INTO finans_kapanis (donem, madde, isaretli, guncelleyen_id) VALUES ($1, $2, $3, $4)
    ON CONFLICT (donem, madde) DO UPDATE SET isaretli = EXCLUDED.isaretli, guncelleyen_id = EXCLUDED.guncelleyen_id, guncelleme = now()`, [donem, madde, isaretli, kisi]);
export const isaretliKapanisMaddeleri = async (db: Db, donem: string): Promise<string[]> =>
  (await db.sorgu<{ madde: string }>('SELECT madde FROM finans_kapanis WHERE donem = $1 AND isaretli', [donem])).map((r) => r.madde);
export const donemKilitliMi = async (db: Db, donem: string): Promise<boolean> =>
  (await db.tek<{ kilitli: boolean }>(
    `SELECT coalesce((SELECT islem = 'kilitle' FROM finans_donem_kilidi WHERE donem = $1 ORDER BY id DESC LIMIT 1), false) AS kilitli`, [donem]))?.kilitli === true;
export const donemKilidiYaz = (db: Db, donem: string, islem: 'kilitle' | 'ac', neden: string | null, kisi: number) =>
  db.sorgu('INSERT INTO finans_donem_kilidi (donem, islem, neden, kisi_id) VALUES ($1, $2, $3, $4)', [donem, islem, neden, kisi]);
export const kilitliDonemler = async (db: Db): Promise<string[]> =>
  (await db.sorgu<{ donem: string }>(
    `SELECT donem FROM (SELECT DISTINCT ON (donem) rtrim(donem) AS donem, islem FROM finans_donem_kilidi ORDER BY donem, id DESC) son
      WHERE islem = 'kilitle' ORDER BY donem DESC`)).map((r) => r.donem);
export const donemKilidiGecmisi = (db: Db) =>
  db.sorgu<{ id: number; donem: string; islem: 'kilitle' | 'ac'; neden: string | null; kisiId: number; zaman: string }>(
    `SELECT id, rtrim(donem) AS donem, islem, neden, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman FROM finans_donem_kilidi ORDER BY id DESC LIMIT 200`);
// Günlük skoru zamanlayıcı yazar (1456 b): satırın kişisi yoktur; günün satırı varsa dokunulmaz.
export const skorVarMi = async (db: Db, gun: string) =>
  (await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM finans_skor WHERE gun = $1) AS var', [gun]))?.var === true;
export const skorYaz = (db: Db, gun: string, skor: number, nakit: string) =>
  db.sorgu(`INSERT INTO finans_skor (gun, skor, nakit, guncelleyen_id) VALUES ($1, $2, $3, NULL) ON CONFLICT (gun) DO NOTHING`, [gun, skor, nakit]);
// Ana sayfa panosu (finans.oku). Açık belgenin kalanı belgenin kendi kuruyla TL'ye çevrilir; yaklaşan ödeme bugün dahil 7 gündür.
export interface PanoRakamlari {
  gecikenSayi: number; gecikenTl: string; yaklasanSayi: number; yaklasanTl: string; cekSayi: number; cekTl: string; nakitTl: string | null;
  alacakTl: string; borcTl: string; aylikKarTl: string;
}
export async function panoRakamlari(db: Db, bugun: string): Promise<PanoRakamlari> {
  const r = await db.tek<PanoRakamlari>(
    `WITH acik AS (
       SELECT b.yon, b.vade, (b.toplam - finans_belge_kapanan(b.id)) * b.kur AS kalan_tl FROM finans_belge b WHERE b.durum = 'acik'),
     hesap AS (
       SELECT finans_hesap_bakiyesi(h.id) AS bakiye,
              CASE WHEN rtrim(h.para_birimi) = 'TRY' THEN 1
                   ELSE (SELECT k.alis FROM finans_kur_cifti k WHERE k.para_birimi = h.para_birimi AND k.tarih <= $1::date ORDER BY k.tarih DESC LIMIT 1) END AS kur
         FROM finans_hesap h WHERE h.aktif)
     SELECT (SELECT count(*)::int FROM acik WHERE yon = 'gelir' AND vade < $1::date) AS "gecikenSayi",
            (SELECT coalesce(sum(kalan_tl), 0)::numeric(18,2)::text FROM acik WHERE yon = 'gelir' AND vade < $1::date) AS "gecikenTl",
            (SELECT count(*)::int FROM acik WHERE yon = 'gider' AND vade BETWEEN $1::date AND $1::date + 7) AS "yaklasanSayi",
            (SELECT coalesce(sum(kalan_tl), 0)::numeric(18,2)::text FROM acik WHERE yon = 'gider' AND vade BETWEEN $1::date AND $1::date + 7) AS "yaklasanTl",
            (SELECT count(*)::int FROM finans_cek WHERE yon = 'alinan' AND durum IN ('portfoy', 'tahsilde')) AS "cekSayi",
            (SELECT coalesce(sum(tutar_tl), 0)::numeric(18,2)::text FROM finans_cek WHERE yon = 'alinan' AND durum IN ('portfoy', 'tahsilde')) AS "cekTl",
            (SELECT CASE WHEN bool_and(kur IS NOT NULL) THEN sum(bakiye * kur)::numeric(18,2)::text END FROM hesap) AS "nakitTl",
            -- Finans ana sayfasındaki "Alacağım", "Borcum" ve "Aylık ortalama kâr" ile aynı tanım: açık belge kalanı ile sonuçlanmamış çek;
            -- kâr son üç tamamlanmış ayın KDV hariç belge tutarıdır (açılış, KDV ödemesi ve kredi anaparası kâr/zarara girmez).
            ((SELECT coalesce(sum(kalan_tl), 0) FROM acik WHERE yon = 'gelir')
              + (SELECT coalesce(sum(tutar_tl), 0) FROM finans_cek WHERE yon = 'alinan' AND durum IN ('portfoy', 'tahsilde')))::numeric(18,2)::text AS "alacakTl",
            ((SELECT coalesce(sum(kalan_tl), 0) FROM acik WHERE yon = 'gider')
              + (SELECT coalesce(sum(tutar_tl), 0) FROM finans_cek WHERE yon = 'verilen' AND durum = 'bekliyor'))::numeric(18,2)::text AS "borcTl",
            (SELECT (coalesce(sum(CASE WHEN b.yon = 'gelir' THEN b.tutar ELSE -b.tutar END * b.kur), 0) / 3)::numeric(18,2)::text
               FROM finans_belge b
              WHERE b.durum <> 'iptal' AND b.tur <> 'acilis' AND b.kategori NOT IN ('kdv_vergi', 'kredi_anapara')
                AND b.belge_tarihi >= date_trunc('month', $1::date) - interval '3 months' AND b.belge_tarihi < date_trunc('month', $1::date)) AS "aylikKarTl"`,
    [bugun]);
  if (!r) throw new Error('Pano rakamları okunamadı.');
  return r;
}

// Aylık ortalama kârla aynı tanım: iptal, açılış, KDV ödemesi ve kredi anaparası dışında KDV hariç tutar, belgenin kuruyla TL.
export interface AylikTutar { ay: string; gelirTl: string; giderTl: string }
export const aylikGelirGider = (db: Db, ilkAy: string, sonAy: string) => db.sorgu<AylikTutar>(
  `SELECT to_char(a.ay, 'YYYY-MM') AS ay,
          coalesce(sum(CASE WHEN b.yon = 'gelir' THEN b.tutar * b.kur END), 0)::numeric(18,2)::text AS "gelirTl",
          coalesce(sum(CASE WHEN b.yon = 'gider' THEN b.tutar * b.kur END), 0)::numeric(18,2)::text AS "giderTl"
     FROM generate_series(($1 || '-01')::date, ($2 || '-01')::date, interval '1 month') AS a(ay)
     LEFT JOIN finans_belge b ON date_trunc('month', b.belge_tarihi::timestamp) = a.ay
      AND b.durum <> 'iptal' AND b.tur <> 'acilis' AND b.kategori NOT IN ('kdv_vergi', 'kredi_anapara')
    GROUP BY a.ay ORDER BY a.ay`, [ilkAy, sonAy]);
export const ilkBelgeAyi = async (db: Db): Promise<string | null> => (await db.tek<{ ay: string | null }>(
  "SELECT to_char(min(belge_tarihi), 'YYYY-MM') AS ay FROM finans_belge WHERE durum <> 'iptal' AND tur <> 'acilis'"))?.ay ?? null;
// Açılış bakiyesi dışındaki ilk kaydın (belge ya da ödeme) ayı; iptaller sayılmaz, kayıt yoksa null.
export const ilkKayitAyi = async (db: Db): Promise<string | null> => (await db.tek<{ ay: string | null }>(
  `SELECT to_char(least((SELECT min(belge_tarihi) FROM finans_belge WHERE durum <> 'iptal' AND tur <> 'acilis'),
                        (SELECT min(tarih) FROM finans_odeme WHERE iptal_zamani IS NULL)), 'YYYY-MM') AS ay`))?.ay ?? null;

export async function menuSayaclari(db: Db): Promise<{ firmalar: number; cekler: number }> {
  const s = await db.tek<{ firmalar: number; cekler: number }>(
    `SELECT (SELECT count(DISTINCT firma_id)::int FROM finans_belge b WHERE b.yon = 'gelir' AND b.durum = 'acik' AND b.vade < current_date) AS firmalar,
            (SELECT count(*)::int FROM finans_cek WHERE durum IN ('portfoy', 'tahsilde', 'bekliyor') AND vade <= current_date + 7) AS cekler`);
  return s ?? { firmalar: 0, cekler: 0 };
}

// FNS-62: sipariş bağı satın almanın ucundan finansın komutuyla yazılır; liste rakam taşımaz (FNS-48).
export const belgeSiparisYaz = (db: Db, id: number, surum: number, siparis: { talepId: string; teklifId: string } | null, kisi: number) =>
  db.tek<{ id: number }>(`UPDATE finans_belge SET satin_alma_talep_id = $3, satin_alma_teklif_id = $4, guncelleyen_id = $5, guncelleme = now(), surum = surum + 1
    WHERE id = $1 AND surum = $2 RETURNING id`, [id, surum, siparis?.talepId ?? null, siparis?.teklifId ?? null, kisi]);
// Kart #1124: siparişin ödeme planı ve bağlı faturaları; anahtar (talep, teklif) çiftidir.
export interface SiparisOdemesiSatiri {
  talepId: string; teklifId: string; siparisNo: string; sira: number; tur: 'avans' | 'vade'; vade: string; yontem: string; firmaId: number; paraBirimi: string; tutar: string;
}
const SIPARIS_ODEMESI = `o.satin_alma_talep_id AS "talepId", o.satin_alma_teklif_id AS "teklifId", o.siparis_no AS "siparisNo", o.sira, o.tur, ${tarihMetni('o.vade')} AS vade, o.yontem,
  o.firma_id AS "firmaId", o.para_birimi AS "paraBirimi", o.tutar`;
export const siparisOdemeleriOku = (db: Db, talepIdler: readonly string[], teklifIdler: readonly string[]) => db.sorgu<SiparisOdemesiSatiri>(
  `SELECT ${SIPARIS_ODEMESI} FROM finans_siparis_odemesi o
    JOIN unnest($1::uuid[], $2::uuid[]) AS a(talep_id, teklif_id) ON a.talep_id = o.satin_alma_talep_id AND a.teklif_id = o.satin_alma_teklif_id
   ORDER BY o.satin_alma_talep_id, o.satin_alma_teklif_id, o.sira`, [talepIdler, teklifIdler]);
export const siparisOdemeleriniSil = (db: Db, talepId: string, teklifId: string) =>
  db.sorgu('DELETE FROM finans_siparis_odemesi WHERE satin_alma_talep_id = $1 AND satin_alma_teklif_id = $2', [talepId, teklifId]);
// 2540 (Veri 1): plan satırı (talep, teklif, sıra) anahtarıyla yazılır; değişmeyen satıra dokunulmaz (değişiklik defterine yalnız fark düşer).
export async function siparisOdemesiYaz(db: Db, o: SiparisOdemesiSatiri, kisiId: number, kaynak: 'elle' | 'otomatik'): Promise<void> {
  await db.sorgu(`INSERT INTO finans_siparis_odemesi AS m (satin_alma_talep_id, satin_alma_teklif_id, siparis_no, sira, tur, vade, yontem, firma_id, para_birimi, tutar, olusturan_id, kaynak)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
    ON CONFLICT (satin_alma_talep_id, satin_alma_teklif_id, sira) DO UPDATE SET siparis_no = EXCLUDED.siparis_no, tur = EXCLUDED.tur, vade = EXCLUDED.vade,
      yontem = EXCLUDED.yontem, firma_id = EXCLUDED.firma_id, para_birimi = EXCLUDED.para_birimi, tutar = EXCLUDED.tutar, kaynak = EXCLUDED.kaynak
    WHERE (m.siparis_no, m.tur, m.vade, m.yontem, m.firma_id, m.para_birimi, m.tutar, m.kaynak)
      IS DISTINCT FROM (EXCLUDED.siparis_no, EXCLUDED.tur, EXCLUDED.vade, EXCLUDED.yontem, EXCLUDED.firma_id, EXCLUDED.para_birimi, EXCLUDED.tutar, EXCLUDED.kaynak)`,
  [o.talepId, o.teklifId, o.siparisNo, o.sira, o.tur, o.vade, o.yontem, o.firmaId, o.paraBirimi, o.tutar, kisiId, kaynak]);
}
// Plandan çıkan satırlar (sıra yeni satır sayısından büyük) silinir.
export const siparisOdemeleriniKirp = (db: Db, talepId: string, teklifId: string, satirSayisi: number) =>
  db.sorgu('DELETE FROM finans_siparis_odemesi WHERE satin_alma_talep_id = $1 AND satin_alma_teklif_id = $2 AND sira > $3', [talepId, teklifId, satirSayisi]);

// 2540: tedarikçi alacağı (kalanı kapatılmış siparişte gerçekleşen değeri aşan avans). Sipariş başına en çok bir kayıt.
export type TedarikciAlacagiDurumu = 'teyit_bekliyor' | 'acik' | 'dusuldu' | 'kapandi';
export interface TedarikciAlacagiSatiri {
  id: number; talepId: string; teklifId: string; siparisNo: string; firmaId: number; paraBirimi: string; tutar: string; durum: TedarikciAlacagiDurumu;
  aciklama: string | null; durumDegistirenId: number | null; durumZamani: string | null; olusturanId: number; olusturma: string; surum: number;
}
const TEDARIKCI_ALACAGI = `a.id, a.satin_alma_talep_id AS "talepId", a.satin_alma_teklif_id AS "teklifId", a.siparis_no AS "siparisNo", a.firma_id AS "firmaId",
  rtrim(a.para_birimi) AS "paraBirimi", a.tutar::text AS tutar, a.durum, a.aciklama, a.durum_degistiren_id AS "durumDegistirenId",
  ${zamanMetni('a.durum_zamani')} AS "durumZamani", a.olusturan_id AS "olusturanId", ${zamanMetni('a.olusturma')} AS olusturma, a.surum`;
export const siparisAlacagiOku = (db: Db, talepId: string, teklifId: string) => db.tek<TedarikciAlacagiSatiri>(
  `SELECT ${TEDARIKCI_ALACAGI} FROM finans_tedarikci_alacagi a WHERE a.satin_alma_talep_id = $1 AND a.satin_alma_teklif_id = $2 FOR UPDATE`, [talepId, teklifId]);
export const tedarikciAlacagiOku = (db: Db, id: number) => db.tek<TedarikciAlacagiSatiri>(
  `SELECT ${TEDARIKCI_ALACAGI} FROM finans_tedarikci_alacagi a WHERE a.id = $1`, [id]);
export const tedarikciAlacaklari = (db: Db) => db.sorgu<TedarikciAlacagiSatiri>(
  `SELECT ${TEDARIKCI_ALACAGI} FROM finans_tedarikci_alacagi a ORDER BY (a.durum IN ('teyit_bekliyor', 'acik')) DESC, a.id DESC`);
export const tedarikciAlacagiEkle = (db: Db, g: { talepId: string; teklifId: string; siparisNo: string; firmaId: number; paraBirimi: string; tutar: string }, kisiId: number) =>
  db.sorgu(`INSERT INTO finans_tedarikci_alacagi (satin_alma_talep_id, satin_alma_teklif_id, siparis_no, firma_id, para_birimi, tutar, olusturan_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7)`, [g.talepId, g.teklifId, g.siparisNo, g.firmaId, g.paraBirimi, g.tutar, kisiId]);
// Yalnız teyit bekleyen kaydın tutarı kendiliğinden değişir ya da kayıt kalkar; açılmış ya da kapanmış kayıt değişmez.
export const bekleyenAlacakTutariYaz = (db: Db, id: number, tutar: string) =>
  db.sorgu(`UPDATE finans_tedarikci_alacagi SET tutar = $2, surum = surum + 1 WHERE id = $1 AND durum = 'teyit_bekliyor' AND tutar <> $2`, [id, tutar]);
export const bekleyenAlacagiSil = (db: Db, id: number) =>
  db.sorgu(`DELETE FROM finans_tedarikci_alacagi WHERE id = $1 AND durum = 'teyit_bekliyor'`, [id]);
export const tedarikciAlacagiDurumYaz = (db: Db, g: { id: number; surum: number; eski: TedarikciAlacagiDurumu; durum: TedarikciAlacagiDurumu; aciklama: string | null }, kisiId: number) =>
  db.tek<{ id: number }>(`UPDATE finans_tedarikci_alacagi SET durum = $4, aciklama = $5, durum_degistiren_id = $6, durum_zamani = now(), surum = surum + 1
    WHERE id = $1 AND surum = $2 AND durum = $3 RETURNING id`, [g.id, g.surum, g.eski, g.durum, g.aciklama, kisiId]);
// Satın almanın karar kaydı için: verilen siparişlerden alacağı (herhangi bir durumda) olanlar.
export const alacakliSiparisler = (db: Db, talepId: string, teklifIdler: readonly string[]) => db.sorgu<{ teklifId: string }>(
  `SELECT satin_alma_teklif_id AS "teklifId" FROM finans_tedarikci_alacagi WHERE satin_alma_talep_id = $1 AND satin_alma_teklif_id = ANY($2::uuid[])`, [talepId, teklifIdler]);
// 2132-6: planın bütün satırları tekliften kurulduysa (otomatik) true; plan yoksa ya da bir satırı elle yazıldıysa false.
export const siparisPlaniOtomatikMi = async (db: Db, talepId: string, teklifId: string): Promise<boolean> => (await db.tek<{ v: boolean }>(
  `SELECT COALESCE(bool_and(kaynak = 'otomatik'), false) AS v FROM finans_siparis_odemesi WHERE satin_alma_talep_id = $1 AND satin_alma_teklif_id = $2`,
  [talepId, teklifId]))!.v;
export const siparisFaturasiVarMi = async (db: Db, talepId: string, teklifId: string): Promise<boolean> => (await db.tek(
  `SELECT 1 FROM finans_belge WHERE satin_alma_talep_id = $1 AND satin_alma_teklif_id = $2 AND durum <> 'iptal' LIMIT 1`, [talepId, teklifId])) !== null;
export interface SiparisFaturasiSatiri { talepId: string; teklifId: string; id: number; belgeNo: string | null; belgeTarihi: string; vade: string }
export const siparisFaturalariOku = (db: Db, talepIdler: readonly string[], teklifIdler: readonly string[]) => db.sorgu<SiparisFaturasiSatiri>(
  `SELECT b.satin_alma_talep_id AS "talepId", b.satin_alma_teklif_id AS "teklifId", b.id, b.belge_no AS "belgeNo",
          ${tarihMetni('b.belge_tarihi')} AS "belgeTarihi", ${tarihMetni('b.vade')} AS vade
     FROM finans_belge b
     JOIN unnest($1::uuid[], $2::uuid[]) AS a(talep_id, teklif_id) ON a.talep_id = b.satin_alma_talep_id AND a.teklif_id = b.satin_alma_teklif_id
    WHERE b.durum <> 'iptal' ORDER BY b.belge_tarihi, b.id`, [talepIdler, teklifIdler]);
// Finansın beklenen ödemeleri: faturası henüz bağlanmamış siparişlerin plan satırları, vadeye göre.
// Kart #162: TL karşılığı TRY'de tutarın kendisi, dövizde bugüne kadar girilmiş son kurladır; kur yoksa null (uydurulmaz).
// Borç B15: aynı tedarikçinin siparişe bağlanmamış alış faturası plan yazıldıktan sonra girildiyse ya da tarihliyse satır uyarı taşır;
// tutar düşülmez, çünkü faturanın hangi siparişe ait olduğu bilinmez.
export interface BeklenenOdemeSatiri extends SiparisOdemesiSatiri { id: number; tutarTl: string | null; bagsizFatura: boolean }
// 2132-5 a: siparişe bağlı alış faturalarının KDV dahil toplamı (iadesi düşülür) planın en erken vadeli satırlarından düşülür; kalan
// satırlar kalan tutarlarıyla beklenen ödemede durur. Planın para biriminden başka bir para biriminde bağlı belge varsa tutarlar
// karşılaştırılamaz: plan eskisi gibi tamamen düşer (vade faturadadır).
const BEKLENEN_ODEME = `FROM (
    SELECT p.id, p.satin_alma_talep_id, p.satin_alma_teklif_id, p.siparis_no, p.sira, p.tur, p.vade, p.yontem, p.firma_id, p.para_birimi, p.olusturma,
           LEAST(p.tutar, GREATEST(0, p.kum - p.faturalanan)) AS tutar
      FROM (SELECT x.*, sum(x.tutar) OVER (PARTITION BY x.satin_alma_talep_id, x.satin_alma_teklif_id ORDER BY x.vade, x.sira) AS kum,
                   COALESCE((SELECT sum(CASE WHEN b.tur = 'iade' THEN -b.toplam ELSE b.toplam END) FROM finans_belge b
                              WHERE b.satin_alma_talep_id = x.satin_alma_talep_id AND b.satin_alma_teklif_id = x.satin_alma_teklif_id
                                AND b.durum <> 'iptal' AND b.para_birimi = x.para_birimi
                                AND ((b.yon = 'gider' AND b.tur = 'fatura') OR (b.yon = 'gelir' AND b.tur = 'iade'))), 0) AS faturalanan
              FROM finans_siparis_odemesi x
             WHERE NOT EXISTS (SELECT 1 FROM finans_belge b WHERE b.satin_alma_talep_id = x.satin_alma_talep_id AND b.satin_alma_teklif_id = x.satin_alma_teklif_id
                                 AND b.durum <> 'iptal' AND b.para_birimi <> x.para_birimi)) p) o
    WHERE o.tutar > 0`;
const BAGSIZ_FATURA = `EXISTS (SELECT 1 FROM finans_belge f WHERE f.firma_id = o.firma_id AND f.yon = 'gider' AND f.tur = 'fatura' AND f.durum <> 'iptal'
    AND f.satin_alma_talep_id IS NULL AND (f.belge_tarihi >= o.olusturma::date OR f.olusturma >= o.olusturma))`;
// 2238-1 c: satın alma siparişinin ödenecek TL karşılığı satın alma maliyeti gibi satış kuruyla; satış siparişinin tahsilatı alışla.
const siparisTutariTl = (gun: string) => `(CASE WHEN rtrim(o.para_birimi) = 'TRY' THEN o.tutar
    ELSE o.tutar * (SELECT k.satis FROM finans_kur_cifti k WHERE k.para_birimi = o.para_birimi AND k.tarih <= ${gun}::date ORDER BY k.tarih DESC LIMIT 1) END)`;
// sonGun verilirse o güne kadarki bütün satırlar gelir (ana sayfa penceresi); verilmezse liste için ilk 500 satır.
export const beklenenOdemeler = (db: Db, bugun: string, sonGun?: string) => db.sorgu<BeklenenOdemeSatiri>(
  `SELECT o.id, ${SIPARIS_ODEMESI}, ${siparisTutariTl('$1')}::numeric(18,2)::text AS "tutarTl", ${BAGSIZ_FATURA} AS "bagsizFatura" ${BEKLENEN_ODEME}
    ${sonGun === undefined ? '' : 'AND o.vade <= $2::date'} ORDER BY o.vade, o.id ${sonGun === undefined ? 'LIMIT 500' : ''}`, sonGun === undefined ? [bugun] : [bugun, sonGun]);
// 2132c (karar 2132-1): satış siparişinden beklenen tahsilat. Yazım siparişlerin ucundan finansın komutuyla gelir; sipariş başına tek satır.
export interface BeklenenTahsilatYazimi {
  siparisId: number; siparisNo: string; firmaId: number; paraBirimi: string; tutar: string; sevkTarihi: string; sevkKaynagi: 'termin' | 'plan' | 'gercek'; vadeGun: number;
}
export async function beklenenTahsilatYaz(db: Db, t: BeklenenTahsilatYazimi, kisiId: number): Promise<void> {
  await db.sorgu(`INSERT INTO finans_beklenen_tahsilat (siparis_id, siparis_no, firma_id, para_birimi, tutar, sevk_tarihi, sevk_kaynagi, vade_gun, yazan_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    ON CONFLICT (siparis_id) DO UPDATE SET siparis_no = EXCLUDED.siparis_no, firma_id = EXCLUDED.firma_id, para_birimi = EXCLUDED.para_birimi,
      tutar = EXCLUDED.tutar, sevk_tarihi = EXCLUDED.sevk_tarihi, sevk_kaynagi = EXCLUDED.sevk_kaynagi, vade_gun = EXCLUDED.vade_gun,
      yazan_id = EXCLUDED.yazan_id, zaman = now()`,
  [t.siparisId, t.siparisNo, t.firmaId, t.paraBirimi, t.tutar, t.sevkTarihi, t.sevkKaynagi, t.vadeGun, kisiId]);
}
export const beklenenTahsilatSil = (db: Db, siparisId: number) => db.sorgu('DELETE FROM finans_beklenen_tahsilat WHERE siparis_id = $1', [siparisId]);
// Kalan: sipariş toplamından siparişe bağlı, iptal edilmemiş satış faturalarının toplamı düşülür, iadeleri geri eklenir. Yalnız siparişin para
// birimindeki belgeler sayılır (başka para birimindeki belge kurla çevrilmez; satır "başka para biriminde fatura" işareti taşır). Kalanı
// olmayan satır gelmez. TL karşılığı bugüne kadar girilmiş son kurladır; kur yoksa null.
export interface BeklenenTahsilatSatiri {
  id: number; siparisId: number; siparisNo: string; firmaId: number; paraBirimi: string; tutar: string; faturalanan: string; kalan: string; kalanTl: string | null;
  sevkTarihi: string; sevkKaynagi: 'termin' | 'plan' | 'gercek'; vadeGun: number; vade: string; baskaParaBirimi: boolean;
}
const SATIS_FATURASI_MI = "((b.yon = 'gelir' AND b.tur = 'fatura') OR (b.yon = 'gider' AND b.tur = 'iade'))";
const faturalanan = (siparis: string, para: string) => `COALESCE((SELECT sum(CASE WHEN b.tur = 'iade' THEN -b.toplam ELSE b.toplam END) FROM finans_belge b
                       WHERE b.siparis_id = ${siparis} AND b.durum <> 'iptal' AND b.para_birimi = ${para}
                         AND ${SATIS_FATURASI_MI}), 0)`;
const SIPARIS_FATURALANAN = faturalanan('t.siparis_id', 't.para_birimi');
// 4895: sipariş adedi azalırken alt sınır. Ölçü yukarıdakiyle aynıdır; beklenen tahsilatı olmayan sipariş de okunur.
export const siparisFaturalanani = (db: Db, siparisId: number, paraBirimi: string) => db.tek<{ tutar: string; baskaParaBirimi: boolean }>(
  `SELECT ${faturalanan('$1::int', '$2::text')}::numeric(18,2)::text AS tutar,
          EXISTS (SELECT 1 FROM finans_belge b WHERE b.siparis_id = $1 AND b.durum <> 'iptal' AND b.para_birimi <> $2::text AND ${SATIS_FATURASI_MI}) AS "baskaParaBirimi"`,
  [siparisId, paraBirimi]);
export const beklenenTahsilatlar = (db: Db, bugun: string) => db.sorgu<BeklenenTahsilatSatiri>(
  `WITH f AS (
     SELECT t.id, ${SIPARIS_FATURALANAN} AS faturalanan,
            EXISTS (SELECT 1 FROM finans_belge b WHERE b.siparis_id = t.siparis_id AND b.durum <> 'iptal' AND b.para_birimi <> t.para_birimi) AS baska
       FROM finans_beklenen_tahsilat t)
   SELECT t.id, t.siparis_id AS "siparisId", t.siparis_no AS "siparisNo", t.firma_id AS "firmaId", rtrim(t.para_birimi) AS "paraBirimi", t.tutar::text AS tutar,
          f.faturalanan::numeric(18,2)::text AS faturalanan, (t.tutar - f.faturalanan)::numeric(18,2)::text AS kalan,
          (CASE WHEN rtrim(t.para_birimi) = 'TRY' THEN t.tutar - f.faturalanan
                ELSE (t.tutar - f.faturalanan) * (SELECT k.alis FROM finans_kur_cifti k WHERE k.para_birimi = t.para_birimi AND k.tarih <= $1::date ORDER BY k.tarih DESC LIMIT 1) END)::numeric(18,2)::text AS "kalanTl",
          ${tarihMetni('t.sevk_tarihi')} AS "sevkTarihi", t.sevk_kaynagi AS "sevkKaynagi", t.vade_gun AS "vadeGun", ${tarihMetni('t.vade')} AS vade, f.baska AS "baskaParaBirimi"
     FROM finans_beklenen_tahsilat t JOIN f ON f.id = t.id
    WHERE t.tutar - f.faturalanan > 0
    ORDER BY t.vade, t.id LIMIT 500`, [bugun]);
// Fatura formunun kalanı: yukarıdaki listenin aksine kalanı sıfır ya da eksi olan sipariş de döner.
export const siparisFaturaKalanlari = (db: Db, siparisIdler: readonly number[]) => db.sorgu<{ siparisId: number; paraBirimi: string; kalan: string }>(
  `SELECT t.siparis_id AS "siparisId", rtrim(t.para_birimi) AS "paraBirimi", (t.tutar - ${SIPARIS_FATURALANAN})::numeric(18,2)::text AS kalan
     FROM finans_beklenen_tahsilat t WHERE t.siparis_id = ANY($1::int[])`, [siparisIdler]);
// Borç B15: firmaya yapılmış, iptal edilmemiş ve faturaya dağıtılmamış ödemelerin TL toplamı (avans); firma başına.
export const firmaAvanslari = (db: Db, firmaIdler: readonly number[]) => db.sorgu<{ firmaId: number; tl: string }>(
  `SELECT o.firma_id AS "firmaId",
          sum(round((o.tutar - coalesce((SELECT sum(d.odeme_tutari) FROM finans_odeme_dagilimi d WHERE d.odeme_id = o.id AND d.iptal_zamani IS NULL), 0)) * o.kur, 2))::numeric(18,2)::text AS tl
     FROM finans_odeme o WHERE o.yon = 'gider' AND o.iptal_zamani IS NULL AND o.firma_id = ANY($1::int[]) GROUP BY o.firma_id`, [firmaIdler]);
export const alisBelgeleri = <T>(db: Db, firmaId: number) => db.sorgu<T>(
  `SELECT b.id, b.belge_no AS "belgeNo", ${tarihMetni('b.belge_tarihi')} AS "belgeTarihi", b.aciklama, b.durum,
     CASE WHEN b.satin_alma_talep_id IS NULL THEN NULL
          ELSE json_build_object('talepId', b.satin_alma_talep_id, 'teklifId', b.satin_alma_teklif_id) END AS "satinAlmaSiparisi"
   FROM finans_belge b WHERE b.firma_id = $1 AND b.yon = 'gider' AND b.durum <> 'iptal' ORDER BY b.belge_tarihi DESC, b.id DESC LIMIT 200`, [firmaId]);

// 911 b, 940 c: proje maliyetine bağlanan üretim dışı gider belgeleri. Tutar KDV hariç TL'dir (tutar x belge kuru); KDV maliyet değildir.
export interface GiderBelgesiSatiri {
  id: number; belgeNo: string | null; belgeTarihi: string; kategori: string; aciklama: string | null; durum: string; tutarTl: string; satinAlmaBagli: boolean;
}
const GIDER_BELGESI = `b.id, b.belge_no AS "belgeNo", ${tarihMetni('b.belge_tarihi')} AS "belgeTarihi", b.kategori, b.aciklama, b.durum,
  round(b.tutar * b.kur, 2)::text AS "tutarTl", (b.satin_alma_talep_id IS NOT NULL) AS "satinAlmaBagli"`;
export const giderBelgeleriOku = (db: Db, idler: readonly number[]) => db.sorgu<GiderBelgesiSatiri>(
  `SELECT ${GIDER_BELGESI} FROM finans_belge b WHERE b.id = ANY($1::int[]) AND b.yon = 'gider'`, [idler]);
// Seçici: iptal edilmemiş gider belgeleri, verilen kategorilerde; kalıp belge no ve açıklamada aranır. Yeniden eskiye, en çok 20.
export const giderBelgesiSecenekleriOku = (db: Db, kalip: string | null, kategoriler: readonly string[]) => db.sorgu<GiderBelgesiSatiri>(
  `SELECT ${GIDER_BELGESI} FROM finans_belge b
    WHERE b.yon = 'gider' AND b.durum <> 'iptal' AND b.kategori = ANY($2::text[])
      AND ($1::text IS NULL OR b.belge_no ILIKE $1 OR b.aciklama ILIKE $1)
    ORDER BY b.belge_tarihi DESC, b.id DESC LIMIT 20`, [kalip, kategoriler]);

// ---- Birim maliyetleri (kart #1187) ----
const maliyetSecimi = (t: MaliyetTuru) => {
  const m = MALIYET_TABLOLARI[t];
  return { m, sutunlar: `${m.anahtar} AS anahtar, ${m.tutar} AS "birimMaliyet", rtrim(para_birimi) AS "paraBirimi", ${zamanMetni('guncelleme')} AS guncelleme, guncelleyen_id AS "guncelleyenId", surum` };
};
export interface MaliyetKaydi { anahtar: number; birimMaliyet: string; paraBirimi: string; guncelleme: string; guncelleyenId: number; surum: number }
export const maliyetSay = async (db: Db, t: MaliyetTuru) =>
  (await db.tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${MALIYET_TABLOLARI[t].tablo}`))?.n ?? 0;
export const maliyetSatirlari = (db: Db, t: MaliyetTuru, dilim: ListeDilimi) => {
  const { m, sutunlar } = maliyetSecimi(t);
  return db.sorgu<MaliyetKaydi>(`SELECT ${sutunlar} FROM ${m.tablo} ORDER BY ${m.anahtar} LIMIT $1 OFFSET $2`, [dilim.sinir, dilim.atla]);
};
export const maliyetGetir = (db: Db, t: MaliyetTuru, anahtar: number, kilit = false) => {
  const { m, sutunlar } = maliyetSecimi(t);
  return db.tek<MaliyetKaydi>(`SELECT ${sutunlar} FROM ${m.tablo} WHERE ${m.anahtar} = $1${kilit ? ' FOR UPDATE' : ''}`, [anahtar]);
};
export const maliyetEkle = (db: Db, t: MaliyetTuru, anahtar: number, tutar: string, paraBirimi: string, kisi: number) => {
  const m = MALIYET_TABLOLARI[t];
  return db.tek<{ anahtar: number }>(
    `INSERT INTO ${m.tablo} (${m.anahtar}, ${m.tutar}, para_birimi, guncelleyen_id) VALUES ($1, $2, $3, $4) RETURNING ${m.anahtar} AS anahtar`,
    [anahtar, tutar, paraBirimi, kisi]);
};
export const maliyetGuncelle = (db: Db, t: MaliyetTuru, anahtar: number, surum: number, tutar: string, paraBirimi: string, kisi: number) => {
  const m = MALIYET_TABLOLARI[t];
  return db.tek<{ anahtar: number }>(
    `UPDATE ${m.tablo} SET ${m.tutar} = $3, para_birimi = $4, guncelleyen_id = $5, guncelleme = now(), surum = surum + 1
      WHERE ${m.anahtar} = $1 AND surum = $2 RETURNING ${m.anahtar} AS anahtar`,
    [anahtar, surum, tutar, paraBirimi, kisi]);
};
export const maliyetHepsi = (db: Db, t: MaliyetTuru) => {
  const { m, sutunlar } = maliyetSecimi(t);
  return db.sorgu<MaliyetKaydi>(`SELECT ${sutunlar} FROM ${m.tablo} ORDER BY ${m.anahtar}`);
};

// 260 a: iadenin üst sınırı için asıl faturanın iptal edilmemiş öteki iadeleri (asıl FOR UPDATE ile kilitliyken okunur).
export async function iadeToplami(db: Db, asilId: number, haricId: number): Promise<string> {
  const s = await db.tek<{ toplam: string }>(
    `SELECT coalesce(sum(toplam), 0)::text AS toplam FROM finans_belge WHERE iade_belge_id = $1 AND id <> $2 AND durum <> 'iptal'`, [asilId, haricId]);
  return s?.toplam ?? '0';
}

// Faturanın sevki: sevkiyat işi ya da firmanın depodan aldığı kalem (4720).
export interface SevkBagi { isId: number | null; kalemId: number | null }
// FNS-68: sevkin iptal edilmemiş satış faturası. Aynı sevke eşzamanlı iki fatura girmesin diye önce sevk kimliğiyle işlem kilidi alınır.
export async function sevkFaturasi(db: Db, b: SevkBagi): Promise<{ id: number; belgeNo: string | null } | null> {
  if (b.isId !== null) await islemKilidiAl(db, 'finans_sevk_faturasi', b.isId);
  if (b.kalemId !== null) await islemKilidiAl(db, 'finans_sevk_kalemi_faturasi', b.kalemId);
  return db.tek<{ id: number; belgeNo: string | null }>(
    `SELECT id, belge_no AS "belgeNo" FROM finans_belge WHERE (sevkiyat_isi_id = $1 OR sevk_kalemi_id = $2) AND tur = 'fatura' AND durum <> 'iptal' ORDER BY id LIMIT 1`,
    [b.isId, b.kalemId]);
}
// Sevkin iptal edilmemiş faturaları ve iadeleri. İade asıl faturasından bulunur; sevk bağını taşımayan iade de sayılır.
export interface SevkFaturaSatiri { id: number; tur: 'fatura' | 'iade'; belgeNo: string | null; iadeBelgeId: number | null; toplam: string }
export const sevkFaturalari = (db: Db, b: SevkBagi) => db.sorgu<SevkFaturaSatiri>(
  `SELECT id, tur, belge_no AS "belgeNo", iade_belge_id AS "iadeBelgeId", toplam::text AS toplam
     FROM finans_belge WHERE durum <> 'iptal' AND (sevkiyat_isi_id = $1 OR sevk_kalemi_id = $2
       OR iade_belge_id IN (SELECT id FROM finans_belge WHERE sevkiyat_isi_id = $1 OR sevk_kalemi_id = $2)) ORDER BY id`, [b.isId, b.kalemId]);

// Aynı okumanın toplu biçimi: birçok kalemin (kendi kimliği ve işi) faturaları tek sorguda; isId ve kalemId bağın geldiği yerdir (iadede asıl faturanınki).
export const sevkFaturalariToplu = (db: Db, isIdleri: readonly number[], kalemIdleri: readonly number[]) => db.sorgu<SevkFaturaSatiri & { isId: number | null; kalemId: number | null }>(
  `SELECT b.id, b.tur, b.belge_no AS "belgeNo", b.iade_belge_id AS "iadeBelgeId", b.toplam::text AS toplam,
          coalesce(a.sevkiyat_isi_id, b.sevkiyat_isi_id) AS "isId", coalesce(a.sevk_kalemi_id, b.sevk_kalemi_id) AS "kalemId"
     FROM finans_belge b LEFT JOIN finans_belge a ON a.id = b.iade_belge_id
    WHERE b.durum <> 'iptal' AND (b.sevkiyat_isi_id = ANY($1::int[]) OR b.sevk_kalemi_id = ANY($2::int[]) OR a.sevkiyat_isi_id = ANY($1::int[]) OR a.sevk_kalemi_id = ANY($2::int[]))
    ORDER BY b.id`, [isIdleri, kalemIdleri]);

export interface SiparisFaturaSatiri {
  siparisId: number; id: number; tur: 'fatura' | 'iade'; belgeNo: string | null; belgeTarihi: string; durum: string; sevkiyatIsiId: number | null;
  iadeBelgeId: number | null; paraBirimi: string; tutar: string; toplam: string; netTl: string; toplamTl: string;
}
// Satış siparişinin iptal edilmemiş faturaları ve iadeleri; net TL = KDV hariç tutar x belge kuru.
export const siparisFaturalari = (db: Db, siparisIdler: readonly number[]) => db.sorgu<SiparisFaturaSatiri>(
  `SELECT b.siparis_id AS "siparisId", b.id, b.tur, b.belge_no AS "belgeNo", ${tarihMetni('b.belge_tarihi')} AS "belgeTarihi", b.durum,
          b.sevkiyat_isi_id AS "sevkiyatIsiId", b.iade_belge_id AS "iadeBelgeId", rtrim(b.para_birimi) AS "paraBirimi", b.tutar::text AS tutar,
          b.toplam::text AS toplam, round(b.tutar * b.kur, 2)::text AS "netTl", b.toplam_tl::text AS "toplamTl"
     FROM finans_belge b WHERE b.siparis_id = ANY($1::int[]) AND b.durum <> 'iptal' ORDER BY b.siparis_id, b.belge_tarihi, b.id`, [siparisIdler]);

// Vergi beyanı işaretleri (1846); satır yoksa beyan verilmemiştir.
export interface BeyanSatiri { sonGun: string; kod: string; isaretleyenId: number; isaretleme: string }
export const beyanlar = (db: Db, baslangic: string, bitis: string) =>
  db.sorgu<BeyanSatiri>(`SELECT to_char(son_gun, 'YYYY-MM-DD') AS "sonGun", kod, isaretleyen_id AS "isaretleyenId", ${zamanMetni('isaretleme')} AS isaretleme
       FROM finans_vergi_beyani WHERE son_gun BETWEEN $1::date AND $2::date ORDER BY son_gun, kod`, [baslangic, bitis]);
export const beyanYaz = (db: Db, sonGun: string, kod: string, verildi: boolean, kisi: number) => verildi
  ? db.sorgu(`INSERT INTO finans_vergi_beyani (son_gun, kod, isaretleyen_id) VALUES ($1, $2, $3) ON CONFLICT (son_gun, kod) DO NOTHING`, [sonGun, kod, kisi])
  : db.sorgu('DELETE FROM finans_vergi_beyani WHERE son_gun = $1 AND kod = $2', [sonGun, kod]);

// Arşivdeki silinmiş malzeme kartlarının bu modüldeki izi (2114c); malzemeler kablolamadan okur.
export async function malzemeKartiIzleri(db: Db, kartlar: readonly MalzemeKartiAnahtari[]): Promise<MalzemeKartiIzi[]> {
  if (kartlar.length === 0) return [];
  return db.sorgu<MalzemeKartiIzi>(
    `WITH k AS (SELECT * FROM unnest($1::int[], $2::text[], $3::text[]) AS k(no, kod, kimlik))
     SELECT k.no, 'Malzeme maliyeti' AS kayit, 'kesin' AS tur, count(*)::int AS adet, NULL::text AS ornek
       FROM k JOIN finans_malzeme_maliyet t ON t.malzeme_no = k.no GROUP BY k.no`,
    [...malzemeKartiIzParametreleri(kartlar)],
  );
}

// ---- 3673: ikinci kişi onayı ----
export interface OnayAyariSatiri { esikOdeme: string | null; esikIptal: string | null; esikEsitleme: string | null; surum: number; guncelleyenId: number | null; guncelleme: string | null }
export const onayAyari = (db: Db, kilit = false) => db.tek<OnayAyariSatiri>(
  `SELECT esik_odeme AS "esikOdeme", esik_iptal AS "esikIptal", esik_esitleme AS "esikEsitleme", surum, guncelleyen_id AS "guncelleyenId", ${zamanMetni('guncelleme')} AS guncelleme
     FROM finans_onay_ayari WHERE id = 1${kilit ? ' FOR UPDATE' : ''}`);
export const onayAyariYaz = (db: Db, surum: number, a: { esikOdeme: string | null; esikIptal: string | null; esikEsitleme: string | null }, kisi: number) => db.tek<{ surum: number }>(
  `UPDATE finans_onay_ayari SET esik_odeme = $2, esik_iptal = $3, esik_esitleme = $4, guncelleyen_id = $5, guncelleme = now(), surum = surum + 1
    WHERE id = 1 AND surum = $1 RETURNING surum`, [surum, a.esikOdeme, a.esikIptal, a.esikEsitleme, kisi]);

export interface OnaySatiri {
  id: number; tur: string; hedef: string; ozet: string; tutarTl: string; gerekce: string | null; talepEdenId: number; talepZamani: string;
  durum: string; kararVerenId: number | null; kararZamani: string | null; kararNotu: string | null; kullanimZamani: string | null; surum: number;
  govde: Record<string, unknown>;
}
const ONAY = `id, tur, hedef, ozet, tutar_tl AS "tutarTl", gerekce, talep_eden_id AS "talepEdenId", ${zamanMetni('talep_zamani')} AS "talepZamani", durum,
  karar_veren_id AS "kararVerenId", ${zamanMetni('karar_zamani')} AS "kararZamani", karar_notu AS "kararNotu", ${zamanMetni('kullanim_zamani')} AS "kullanimZamani", surum, govde`;
export const acikOdemeTalepleri = (db: Db) => db.sorgu<OnaySatiri>(`SELECT ${ONAY} FROM finans_onay WHERE tur = 'odeme' AND durum IN ('bekliyor', 'onaylandi') ORDER BY id`);
export const onayEkle = async (db: Db, o: { tur: string; hedef: string; ozet: string; govde: string; tutarTl: string; gerekce: string }, kisi: number): Promise<number> =>
  ((await db.tek<{ id: number }>(
    `INSERT INTO finans_onay (tur, hedef, ozet, govde, tutar_tl, gerekce, talep_eden_id) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7) RETURNING id`,
    [o.tur, o.hedef, o.ozet, o.govde, o.tutarTl, o.gerekce, kisi])) as { id: number }).id;
export const onayGetir = (db: Db, id: number, kilit = false) => db.tek<OnaySatiri>(`SELECT ${ONAY} FROM finans_onay WHERE id = $1${kilit ? ' FOR UPDATE' : ''}`, [id]);
export const onayListe = (db: Db, durum: string | null) => db.sorgu<OnaySatiri>(
  `SELECT ${ONAY} FROM finans_onay WHERE ($1::text IS NULL OR durum = $1) ORDER BY id DESC LIMIT 200`, [durum]);
// Karar tek geçişte yazılır; sürüm ve "bekliyor" koşulu eşzamanlı ikinci kararı eler.
export const onayKararYaz = (db: Db, id: number, surum: number, durum: 'onaylandi' | 'reddedildi', kisi: number, not: string | null) => db.tek<{ id: number }>(
  `UPDATE finans_onay SET durum = $3, karar_veren_id = $4, karar_zamani = now(), karar_notu = $5, surum = surum + 1
    WHERE id = $1 AND surum = $2 AND durum = 'bekliyor' RETURNING id`, [id, surum, durum, kisi, not]);
export const onayVazgecYaz = (db: Db, id: number, surum: number) => db.tek<{ id: number }>(
  `UPDATE finans_onay SET durum = 'vazgecildi', surum = surum + 1 WHERE id = $1 AND surum = $2 AND durum IN ('bekliyor', 'onaylandi') RETURNING id`, [id, surum]);
export const onayKullanYaz = (db: Db, id: number, surum: number) => db.tek<{ id: number }>(
  `UPDATE finans_onay SET durum = 'kullanildi', kullanim_zamani = now(), surum = surum + 1 WHERE id = $1 AND surum = $2 AND durum = 'onaylandi' RETURNING id`, [id, surum]);
