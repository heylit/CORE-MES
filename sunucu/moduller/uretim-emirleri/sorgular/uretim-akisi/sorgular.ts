import type { Db } from '#cekirdek/db.ts';
import type { BekleyenSayimSatiri } from '../../kurallar.ts';
import type { RetGirilen } from '../../ret-kaydi-kurallar.ts';
import type { UretimAkisiImleci, UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { AKIS_IMLEC_ANI, AKIS_KOLU, AKIS_SIRASI, akisParametreleri, AYIRMA_SATIRI, ISO, KARAR_SATIRI, NULLU_ISO } from '../ortak/sorgular.ts';

// 4218 dilim 1: üretim akışı listesinin bu modüldeki kaynakları (başlat/bitir, duraklat/durdur/devam, sayımlar, reddedilen komutlar).
// Adlar (kişi, istasyon, makine, neden) sahibi modülden okunur; burada yalnız kimlikler.
export type AkisKaynakTuru =
  | 'baslat' | 'bitir' | 'duraklat' | 'durdur' | 'devam' | 'ayar'
  | 'saglam' | 'hurda' | 'duzeltme' | 'karar_bekliyor' | 'bekleyen_azaltma' | 'kalite_onay' | 'kalite_red' | 'kalite_ayirma' | 'ret';

export interface AkisKaynakSatiri extends UretimAkisiImleci {
  id: string;
  tur: AkisKaynakTuru;
  emirId: number | null;
  emirNo: string | null;
  parcaNo: string | null;
  parcaAd: string | null;
  isEmriId: number | null;
  opNo: number | null;
  isEmriAd: string | null;
  istasyonId: number | null;
  makineId: number | null;
  kisiId: number | null;
  adet: number | null;
  durusNedeniId: number | null;
  hurdaNedeniId: number | null;
  // Sayımın kaynağı (terminal, smartes, gecmis, elle) ya da reddin kaynağı (terminal, elle, smartes); eski satırda boş.
  kaynak: string | null;
  zaman: string;
  // Yalnız ret satırında.
  retKodu: string | null;
  retNedeni: string | null;
  retModulu: string | null;
  retYolu: string | null;
  // 4274: reddedilen elle girişin girilen zaman ve adetleri; öteki satırlarda boş.
  retGirilen: RetGirilen | null;
  // 4276: adım çalışıyorsa başlama anı (sürüp giden adımın her satırında Başlangıç); bitmiş ya da başlamamış adımda boş.
  adimBaslama: string | null;
  // 4276: saat girilmeden yazılmış elle sayım (zamanı giriş anı ya da günün sonu, üretim saati değil).
  saatsiz: boolean;
  // 4401 D1: sağlam ya da hurda sayımının son düzeltmesi adedi 0'a indirdiyse (nötr) o düzeltmenin nedeni; öteki satırlarda boş.
  notrNedeni: string | null;
  // 4695: bitirme sonradan geri alındı (adım yeniden açıldı).
  bitisGeriAlindi: boolean;
  // 4676: SmartES kaynaklı sayımda ve onun kalite kararı satırında onay kaydının kimliği; öteki satırlarda boş.
  kaynakKimligi: number | null;
}

// Karar bekleyen satırı kararın ya da kararla gelen taşımanın mı yazdığı. Karar anı sütunundan önceki karar, aynı andaki sağlam ya da ret
// eşinden tanınır (KARAR_SATIRI ile aynı eşleşme).
const BEKLEYEN_KARARI = `(s.karar_zamani IS NOT NULL OR s.karar_veren_kisi_id IS NOT NULL OR (s.duzeltme AND s.adet < 0 AND EXISTS (
  SELECT 1 FROM uretim_sayimi k WHERE k.emir_id = s.emir_id AND k.zaman = s.zaman AND k.tur IN ('saglam', 'red')
     AND k.duzeltme AND k.adet = -s.adet AND k.is_emri_id IS NOT DISTINCT FROM s.is_emri_id)))`;

// Her kol kendi zaman dizininden imleçten sonraki en yeni `sinir` satırı verir; birleşimin en yeni `sinir` satırı kolların ilk satırları içindedir.
// Eşit anda bitirme başlatmadan, sayım olaydan sonra sayılmaz: sıra yalnız ana göredir, eşitlikte kimlik ayırır.
export function uretimAkisiKayitlari(db: Db, p: UretimAkisiPenceresi): Promise<AkisKaynakSatiri[]> {
  return db.sorgu<AkisKaynakSatiri>(
    `SELECT b.id, b.tur, e.id AS "emirId", e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd",
            i.id AS "isEmriId", i.op_no AS "opNo", i.ad AS "isEmriAd", b.istasyon_id AS "istasyonId",
            COALESCE(b.makine_id, i.makine_id) AS "makineId", b.kisi_id AS "kisiId", b.adet, b.durus_nedeni_id AS "durusNedeniId",
            b.hurda_nedeni_id AS "hurdaNedeniId", b.kaynak, ${ISO('b.an')} AS zaman, ${AKIS_IMLEC_ANI('b.an')} AS "imlecAni", b.id AS "imlecId",
            b.ret_kodu AS "retKodu", b.ret_nedeni AS "retNedeni", b.ret_modulu AS "retModulu", b.ret_yolu AS "retYolu", b.ret_girilen AS "retGirilen",
            CASE WHEN i.durum = 'calisiyor' THEN ${NULLU_ISO('i.baslama')} END AS "adimBaslama", b.saatsiz,
            CASE WHEN n.adet = 0 THEN n.neden END AS "notrNedeni",
            b.tur = 'bitir' AND EXISTS (SELECT 1 FROM uretim_emirleri_bitis_geri_alma ga WHERE left(b.id, 1) = 'k' AND ga.bitir_kaydi_id = substr(b.id, 2)::int) AS "bitisGeriAlindi", (CASE WHEN sk.kaynak = 'smartes' THEN sk.kaynak_kimligi ELSE kk.kaynak_kimligi END)::float8 AS "kaynakKimligi"
       FROM (
         (SELECT 'k' || k.id AS id, k.olay AS tur, k.emir_id, k.is_emri_id, k.istasyon_id, NULL::int AS makine_id, k.kisi_id,
                 k.saglam_adet AS adet, NULL::int AS durus_nedeni_id, NULL::int AS hurda_nedeni_id, NULL::text AS kaynak,
                 k.zaman AS an, NULL::text AS ret_kodu, NULL::text AS ret_nedeni, NULL::text AS ret_modulu, NULL::text AS ret_yolu, NULL::jsonb AS ret_girilen,
                 false AS saatsiz
            FROM uretim_kaydi k WHERE ${AKIS_KOLU('k.zaman', "'k' || k.id", 'k.emir_id')})
         UNION ALL
         (SELECT 'o' || o.id, o.olay, o.emir_id, o.is_emri_id, o.istasyon_id, NULL, o.kisi_id, NULL, o.durus_nedeni_id, NULL, NULL,
                 o.zaman, NULL, NULL, NULL, NULL, NULL, false
            FROM uretim_olayi_gecerli o WHERE ${AKIS_KOLU('o.zaman', "'o' || o.id", 'o.emir_id')})
         UNION ALL
         (SELECT 's' || s.id,
                 CASE WHEN s.tur = 'hurda' THEN 'hurda' WHEN s.tur = 'red' THEN 'kalite_red' WHEN ${AYIRMA_SATIRI} THEN 'kalite_ayirma' WHEN ${KARAR_SATIRI} THEN 'kalite_onay'
                      WHEN s.duzeltme THEN 'duzeltme' ELSE 'saglam' END,
                 s.emir_id, s.is_emri_id, s.istasyon_id, s.makine_id, s.kisi_id, s.adet, NULL, s.hurda_nedeni_id, s.kaynak,
                 COALESCE(s.karar_zamani, s.zaman), NULL, NULL, NULL, NULL, NULL,
                 s.kaynak IN ('elle', 'telafi') AND EXISTS (SELECT 1 FROM uretim_emirleri_elle_hareket h
                   WHERE h.uretim_emri_id = s.emir_id AND h.is_emri_id = s.is_emri_id AND h.kayit_ani = s.zaman AND h.baslangic IS NULL AND h.bitis IS NULL)
            FROM uretim_sayimi s WHERE s.tur IN ('saglam', 'hurda', 'red') AND ${AKIS_KOLU('COALESCE(s.karar_zamani, s.zaman)', "'s' || s.id", 's.emir_id')})
         UNION ALL
         -- Karar bekleyen sayım ve azaltması. Kararın ve lottan lota taşımanın satırları sayım değildir, gelmez.
         (SELECT 'w' || s.id, CASE WHEN s.adet < 0 THEN 'bekleyen_azaltma' ELSE 'karar_bekliyor' END,
                 s.emir_id, s.is_emri_id, s.istasyon_id, s.makine_id, s.kisi_id, s.adet, NULL, NULL, s.kaynak,
                 s.zaman, NULL, NULL, NULL, NULL, NULL, false
            FROM uretim_sayimi s WHERE s.tur = 'karar_bekliyor' AND NOT ${BEKLEYEN_KARARI} AND ${AKIS_KOLU('s.zaman', "'w' || s.id", 's.emir_id')})
         UNION ALL
         (SELECT 'r' || r.id, 'ret', r.emir_id, r.is_emri_id, r.istasyon_id, r.makine_id, r.kisi_id, NULL, NULL, NULL, r.kaynak,
                 r.zaman, r.kod, r.neden, r.modul, r.yol, r.girilen, false
            FROM uretim_emirleri_ret_kaydi r WHERE ${AKIS_KOLU('r.zaman', "'r' || r.id", 'r.emir_id')})
       ) b
       LEFT JOIN uretim_emri e ON e.id = b.emir_id
       LEFT JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id
       -- Kimlikler tek harf ve sayıdır ('s' || sayım kimliği); dönüşüm her kolda geçerlidir, eşleşme yalnız sayım kolundadır.
       LEFT JOIN LATERAL (
         SELECT h.saglam_adet + h.hurda_adet AS adet, h.neden FROM uretim_emirleri_elle_hareket h
          WHERE b.tur IN ('saglam', 'hurda') AND left(b.id, 1) = 's' AND h.duzeltilen_sayim_id = substr(b.id, 2)::int
          ORDER BY h.id DESC LIMIT 1
       ) n ON true
       LEFT JOIN uretim_sayimi sk ON left(b.id, 1) = 's' AND sk.id = substr(b.id, 2)::int
       -- Kalite kararının satırı kaynak taşımaz; karara giren sayımla adımı, sayanı ve üretim anı aynıdır.
       LEFT JOIN LATERAL (
         SELECT k.kaynak_kimligi FROM uretim_sayimi k
          WHERE sk.karar_zamani IS NOT NULL AND k.emir_id = sk.emir_id AND k.is_emri_id = sk.is_emri_id AND k.kisi_id = sk.kisi_id AND k.zaman = sk.zaman
            AND k.tur = 'karar_bekliyor' AND k.kaynak = 'smartes'
          ORDER BY k.id LIMIT 1
       ) kk ON true
      ${AKIS_SIRASI('b.an', 'b.id')}`,
    akisParametreleri(p),
  );
}

// 5425: emirlerin karar bekleyen satırları, yazılış sırasıyla; kalan adet bunlardan hesaplanır (kurallar.ts, bekleyenDurumlari).
export function bekleyenSayimSatirlari(db: Db, emirIdleri: readonly number[]): Promise<BekleyenSayimSatiri[]> {
  return db.sorgu<BekleyenSayimSatiri>(
    `SELECT s.id, s.emir_id AS "emirId", s.is_emri_id AS "isEmriId", s.istasyon_id AS "istasyonId", s.kisi_id AS "kisiId", s.makine_id AS "makineId",
            s.refakat_partisi_id AS "refakatPartisiId", s.ayirma_id AS "ayirmaId", s.adet, ${BEKLEYEN_KARARI} AS karar
       FROM uretim_sayimi s WHERE s.emir_id = ANY($1::int[]) AND s.tur = 'karar_bekliyor' ORDER BY s.id`,
    [[...new Set(emirIdleri)]],
  );
}

// 5425: satır sürelerinin ölçüldüğü olaylar: emirlerin başlatma, bitirme, ayar, duraklama ve devamları (olay düzeltmeleriyle), zaman
// sırasıyla. Süre okunan pencereden bağımsızdır: başlangıcı pencerenin dışında kalan iş de tam ölçülür.
export interface AkisSureOlayi {
  id: string; olay: 'baslat' | 'bitir' | 'ayar' | 'duraklat' | 'durdur' | 'devam'; emirId: number; isEmriId: number | null; kisiId: number; istasyonId: number; zaman: string; geriAlindi: boolean;
}
export function akisSureOlaylari(db: Db, emirIdleri: readonly number[]): Promise<AkisSureOlayi[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<AkisSureOlayi>(
    `SELECT b.id, b.olay, b.emir_id AS "emirId", b.is_emri_id AS "isEmriId", b.kisi_id AS "kisiId", b.istasyon_id AS "istasyonId", ${ISO('b.an')} AS zaman, b.geri AS "geriAlindi"
       FROM (
         SELECT 'k' || k.id AS id, k.olay, k.emir_id, k.is_emri_id, k.kisi_id, k.istasyon_id, k.zaman AS an, k.id AS sira,
                CASE k.olay WHEN 'baslat' THEN 0 ELSE 2 END AS once,
                EXISTS (SELECT 1 FROM uretim_emirleri_bitis_geri_alma g WHERE g.bitir_kaydi_id = k.id) AS geri
           FROM uretim_kaydi k WHERE k.emir_id = ANY($1::int[])
         UNION ALL
         SELECT 'o' || o.id, o.olay, o.emir_id, o.is_emri_id, o.kisi_id, o.istasyon_id, o.zaman, o.id, 1, false
           FROM uretim_olayi_gecerli o WHERE o.emir_id = ANY($1::int[])
       ) b ORDER BY b.an, b.once, b.sira`,
    [[...new Set(emirIdleri)]],
  );
}
// 5425: emirlerin bekletme olayları (yazılış sırasıyla) ve kartla yazılmış sayımların kartı.
export function akisBekletmeOlaylari(db: Db, emirIdleri: readonly number[]): Promise<{ id: string; emirId: number; olay: 'beklet' | 'devam'; zaman: string }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT 'eb' || w.id AS id, w.uretim_emri_id AS "emirId", w.olay, ${ISO('w.zaman')} AS zaman
       FROM uretim_emirleri_bekletme w WHERE w.uretim_emri_id = ANY($1::int[]) ORDER BY w.uretim_emri_id, w.id`,
    [[...new Set(emirIdleri)]],
  );
}
export async function sayimlarinKartlari(db: Db, sayimIdleri: readonly number[]): Promise<Map<number, number>> {
  if (sayimIdleri.length === 0) return new Map();
  return new Map((await db.sorgu<{ id: number; kartId: number }>(
    `SELECT id, refakat_partisi_id AS "kartId" FROM uretim_sayimi WHERE id = ANY($1::int[]) AND refakat_partisi_id IS NOT NULL`, [[...new Set(sayimIdleri)]],
  )).map((x) => [x.id, x.kartId]));
}

// 4248 G2: başka modülün akış satırı (stok) yalnız emir kimliği taşır; emir no ve parça buradan adlandırılır. Olmayan kimlik listede yok.
// 4500 D2: kapanisTamam stok satırının düzeltme kilidi (1080 a; aynı okumada, satır başına sorgu yok).
export function uretimAkisiEmirleri(
  db: Db, idler: readonly number[],
): Promise<{ id: number; emirNo: string; parcaNo: string | null; parcaAd: string | null; kapanisTamam: boolean }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT e.id, e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd",
            EXISTS (SELECT 1 FROM uretim_emirleri_kapanis k WHERE k.uretim_emri_id = e.id AND k.durum = 'tamam') AS "kapanisTamam"
       FROM uretim_emri e WHERE e.id = ANY($1::int[])`,
    [[...new Set(idler)]],
  );
}

// 4248 G1: Emir, Hazırlık, Fason ve Kapanış aşamalarının kaynakları (emir açılışı ve iptali, hazırlık onay defteri, fason gidiş/dönüş,
// kapanış defteri). Dış işlem emrinin (parti kaynaklı, iş emrisiz) fason hareketi emre bağlanmaz, listede yok.
// 4248 G3: hatalı parça kaydı (ayrılış ve kalite kararı) Kalite aşamasıdır; karar satırı kararın anına düşer.
export type AsamaKaynakTuru =
  | 'emir_acildi' | 'emir_iptal' | 'emir_katildi' | 'emir_bekletildi' | 'emir_devam' | 'emir_adedi'
  | 'hazirlik_onay' | 'hazirlik_eksik' | 'hazirlik_kaldir'
  | 'fason_gidis' | 'fason_donus' | 'fason_gidis_duzeltme'
  | 'kapanis_kalite_onay' | 'kapanis_mudur_onay' | 'kapanis_kalite_ret' | 'kapanis_mudur_ret' | 'kapanis_muaf' | 'kapanis_tamamlandi'
  | 'kapanis_geri_acildi'
  | 'hatali_ayrildi' | 'hatali_rework' | 'hatali_hurda' | 'hatali_red' | 'hatali_kabul' | 'hatali_sartli_kabul';

export interface AsamaKaynakSatiri extends UretimAkisiImleci {
  id: string;
  tur: AsamaKaynakTuru;
  emirId: number;
  emirNo: string;
  parcaNo: string | null;
  parcaAd: string | null;
  isEmriId: number | null;
  opNo: number | null;
  isEmriAd: string | null;
  istasyonId: number | null;
  kisiId: number | null;
  adet: number | null;
  hurda: number | null;
  // Hatalı parçanın nedeni (hurda nedeni kimliği); öteki satırlarda null.
  hurdaNedeniId: number | null;
  // Hazırlık ya da kapanış maddesinin kodu.
  madde: string | null;
  gerekce: string | null;
  // Fason satırında firma: adımın fason firması (emre bağlı dış işlem emri firma taşımaz, emirde_sade kısıtı).
  firmaId: number | null;
  zaman: string;
}

export function uretimAkisiAsamaKayitlari(db: Db, p: UretimAkisiPenceresi): Promise<AsamaKaynakSatiri[]> {
  return db.sorgu<AsamaKaynakSatiri>(
    `SELECT b.id, b.tur, e.id AS "emirId", e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd",
            i.id AS "isEmriId", i.op_no AS "opNo", i.ad AS "isEmriAd", COALESCE(i.istasyon_id, b.istasyon_id) AS "istasyonId",
            b.kisi_id AS "kisiId", b.adet, b.hurda, b.hurda_nedeni_id AS "hurdaNedeniId", b.madde, b.gerekce, b.firma_id AS "firmaId", ${ISO('b.an')} AS zaman,
            ${AKIS_IMLEC_ANI('b.an')} AS "imlecAni", b.id AS "imlecId"
       FROM (
         (SELECT 'ea' || u.id AS id, 'emir_acildi' AS tur, u.id AS emir_id, NULL::int AS is_emri_id, u.istasyon_id, u.acan_id AS kisi_id,
                 u.adet, NULL::int AS hurda, NULL::int AS hurda_nedeni_id, NULL::text AS madde, NULL::text AS gerekce, NULL::int AS firma_id, u.acilma AS an
            FROM uretim_emri u WHERE ${AKIS_KOLU('u.acilma', "'ea' || u.id", 'u.id')})
         UNION ALL
         -- Başka emre katılan kol da iptal durumuna geçer; iptal değildir, katıldığı emri yazar.
         (SELECT 'ei' || u.id, CASE WHEN u.birlestigi_emir_id IS NULL THEN 'emir_iptal' ELSE 'emir_katildi' END, u.id, NULL, u.istasyon_id, NULL, NULL, NULL, NULL, NULL,
                 (SELECT h.emir_no FROM uretim_emri h WHERE h.id = u.birlestigi_emir_id), NULL, u.iptal
            FROM uretim_emri u WHERE ${AKIS_KOLU('u.iptal', "'ei' || u.id", 'u.id')})
         UNION ALL
         -- Bekletme nedeni madde, notu gerekçe sütunundadır.
         (SELECT 'eb' || w.id, CASE w.olay WHEN 'beklet' THEN 'emir_bekletildi' ELSE 'emir_devam' END, w.uretim_emri_id, NULL, NULL, w.kisi_id, NULL, NULL, NULL, w.neden, w.not_metni, NULL, w.zaman
            FROM uretim_emirleri_bekletme w WHERE ${AKIS_KOLU('w.zaman', "'eb' || w.id", 'w.uretim_emri_id')})
         UNION ALL
         -- Yeni adet adet, eski adet hurda sütununda taşınır (kurallar "eski → yeni" yazar).
         (SELECT 'ed' || d.id, 'emir_adedi', d.uretim_emri_id, NULL, NULL, d.kisi_id, d.yeni_adet, d.eski_adet, NULL, NULL, d.neden, NULL, d.zaman
            FROM uretim_emirleri_adet_degisimi d WHERE ${AKIS_KOLU('d.zaman', "'ed' || d.id", 'd.uretim_emri_id')})
         UNION ALL
         (SELECT 'h' || h.id, 'hazirlik_' || h.olay, a.uretim_emri_id, h.is_emri_id, NULL, h.kisi_id, NULL, NULL, NULL, h.madde, h.gerekce, NULL, h.zaman
            FROM uretim_emirleri_hazirlik_onayi h JOIN uretim_emirleri_is_emri a ON a.id = h.is_emri_id
           WHERE ${AKIS_KOLU('h.zaman', "'h' || h.id", 'a.uretim_emri_id')})
         UNION ALL
         (SELECT 'f' || f.id, CASE WHEN f.ters_hareket_id IS NOT NULL THEN 'fason_gidis_duzeltme' ELSE 'fason_' || f.yon END,
                 a.uretim_emri_id, a.id, NULL, f.kisi_id, f.adet, f.hurda_adet, NULL, NULL,
                 -- 4410: düzeltilen gidiş, terslerinin nedenini taşır (satır silinmez, "Düzeltildi" olarak görünür).
                 COALESCE(f.gerekce, (SELECT string_agg(t.gerekce, '; ' ORDER BY t.id) FROM uretim_emirleri_fason_hareketi t WHERE t.ters_hareket_id = f.id)),
                 a.fason_firma_id, f.zaman
            FROM uretim_emirleri_fason_hareketi f
            LEFT JOIN uretim_emirleri_dis_islem_emri d ON d.id = f.die_id
            JOIN uretim_emirleri_is_emri a ON a.id = COALESCE(f.is_emri_id, d.is_emri_id)
           WHERE ${AKIS_KOLU('f.zaman', "'f' || f.id", 'a.uretim_emri_id')})
         UNION ALL
         (SELECT 'kd' || k.id, 'kapanis_' || k.olay, k.uretim_emri_id, NULL, NULL, k.kisi_id, NULL, NULL, NULL, k.madde, k.gerekce, NULL, k.zaman
            FROM uretim_emirleri_kapanis_defteri k WHERE ${AKIS_KOLU('k.zaman', "'kd' || k.id", 'k.uretim_emri_id')})
         UNION ALL
         (SELECT 'ha' || h.id, 'hatali_ayrildi', h.uretim_emri_id, h.is_emri_id, NULL, h.kisi_id, h.adet, NULL, h.hurda_nedeni_id, NULL,
                 h.aciklama, NULL, h.zaman
            FROM uretim_emirleri_hatali_kaydi h WHERE h.iptal_zamani IS NULL AND ${AKIS_KOLU('h.zaman', "'ha' || h.id", 'h.uretim_emri_id')})
         UNION ALL
         (SELECT 'hk' || h.id, 'hatali_' || h.karar, h.uretim_emri_id, h.is_emri_id, NULL, h.karar_kisi_id, h.adet,
                 NULL, NULL, NULL, h.karar_notu, NULL, h.karar_zamani
            FROM uretim_emirleri_hatali_kaydi h WHERE h.iptal_zamani IS NULL AND ${AKIS_KOLU('h.karar_zamani', "'hk' || h.id", 'h.uretim_emri_id')})
       ) b
       JOIN uretim_emri e ON e.id = b.emir_id
       LEFT JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id
      ${AKIS_SIRASI('b.an', 'b.id')}`,
    akisParametreleri(p),
  );
}

// 5425: kişinin işe katılması ve ayrılması. Başlatma, devam, duraklatma ve bitirme de katılım yazar; o satır komutun kendi kaydıyla aynı
// andadır ve listede ikinci kez durmaz (komutunKaydi). Elle girilen üretim katılımı sayımının anında, saatsizde açıldığı anda kapatır: kişi ara vermemiştir.
export interface KatilimAkisSatiri extends UretimAkisiImleci {
  id: string; tur: 'katildi' | 'ayrildi' | 'ara_verdi'; emirId: number; isEmriId: number | null; kisiId: number; istasyonId: number; giris: string; zaman: string; komutunKaydi: boolean;
}
export function uretimAkisiKatilimlari(db: Db, p: UretimAkisiPenceresi): Promise<KatilimAkisSatiri[]> {
  return db.sorgu<KatilimAkisSatiri>(
    `SELECT b.id, b.tur, b.emir_id AS "emirId", b.is_emri_id AS "isEmriId", b.kisi_id AS "kisiId", b.istasyon_id AS "istasyonId", ${ISO('b.giris')} AS giris,
            ${ISO('b.an')} AS zaman, ${AKIS_IMLEC_ANI('b.an')} AS "imlecAni", b.id AS "imlecId",
            EXISTS (SELECT 1 FROM uretim_kaydi k WHERE k.emir_id = b.emir_id AND k.is_emri_id IS NOT DISTINCT FROM b.is_emri_id AND k.zaman = b.an)
              OR EXISTS (SELECT 1 FROM uretim_olayi o WHERE o.emir_id = b.emir_id AND o.is_emri_id IS NOT DISTINCT FROM b.is_emri_id AND o.zaman = b.an)
              OR (b.tur = 'ara_verdi' AND (b.giris = b.an OR EXISTS (SELECT 1 FROM uretim_sayimi y WHERE y.kisi_id = b.kisi_id AND y.zaman = b.an AND y.emir_id = b.emir_id AND y.is_emri_id IS NOT DISTINCT FROM b.is_emri_id))) AS "komutunKaydi"
       FROM (
         (SELECT 'kt' || k.id AS id, 'katildi' AS tur, k.emir_id, k.is_emri_id, k.kisi_id, k.istasyon_id, k.giris, k.giris AS an
            FROM uretim_emirleri_katilim k WHERE ${AKIS_KOLU('k.giris', "'kt' || k.id", 'k.emir_id')})
         UNION ALL
         (SELECT 'ka' || k.id, CASE k.kapanis WHEN 'ayril' THEN 'ayrildi' ELSE 'ara_verdi' END, k.emir_id, k.is_emri_id, k.kisi_id, k.istasyon_id, k.giris, k.cikis
            FROM uretim_emirleri_katilim k WHERE k.kapanis IN ('ayril', 'duraklat') AND ${AKIS_KOLU('k.cikis', "'ka' || k.id", 'k.emir_id')})
       ) b
      ${AKIS_SIRASI('b.an', 'b.id')}`,
    akisParametreleri(p),
  );
}

// 5425: emrin öteki defterleri (hazırlıkta duruş, öncelik ve termin, bitişin geri alınması, üretim yeri, elle statü, sıra dışı ve kartsız
// başlatma, muafiyet, fason aktarımı ve fazlası, ikame, bölünme ve katılma, geri alınan hatalı ayırma). Seyrek yazılır: ayrı kaynak
// olduğundan sık yazılan aşama defterlerinin her partisinde yeniden okunmaz.
export const EK_HAREKET_TURLERI = [
  'hazirlik_durdu', 'hazirlik_durus_bitti', 'oncelik', 'termin_uygula', 'termin_yoksay', 'bitis_geri', 'uretim_yeri', 'statu_yaz', 'statu_kaldir', 'sira_disi',
  'kartsiz_istek', 'kartsiz_izin', 'kartsiz_ret', 'kartsiz_kullanildi', 'muafiyet', 'fason_aktarim', 'fason_fazla', 'fason_fazla_kabul', 'ikame', 'bolundu', 'kol_katildi',
  'hatali_geri', 'hatali_geri_alindi', 'muayene_karari', 'muayene_karari_geri', 'muayene_randevusu', 'muayene_randevusu_iptal',
] as const;
export type EkHareketTuru = (typeof EK_HAREKET_TURLERI)[number];
export interface EkHareketSatiri extends UretimAkisiImleci {
  id: string; tur: EkHareketTuru;
  emirId: number; isEmriId: number | null; istasyonId: number | null; makineId: number | null; kisiId: number | null;
  adet: number | null; hurda: number | null;
  // Kaydın eski ve yeni değeri (öncelik, tarih, statü, OP no) ya da tek değeri (yeni); madde kodu da yeni'dedir.
  eski: string | null; yeni: string | null;
  gerekce: string | null;
  // Duruş ya da hurda nedeni.
  nedenId: number | null;
  // Yer değişimi ve fason: eski ve yeni firma; ikamede ana ve alternatif malzeme.
  eskiFirmaId: number | null; yeniFirmaId: number | null; eskiKisiId: number | null; anaMalzemeId: number | null; alternatifMalzemeId: number | null;
  // Bölünen ya da katılan öteki emir.
  bagliEmirId: number | null; bagliEmirNo: string | null;
  baslangic: string | null;
  zaman: string;
}
export function uretimAkisiEkHareketleri(db: Db, p: UretimAkisiPenceresi): Promise<EkHareketSatiri[]> {
  return db.sorgu<EkHareketSatiri>(
    `SELECT b.id, b.tur, b.emir_id AS "emirId", b.is_emri_id AS "isEmriId", COALESCE(b.istasyon_id, i.istasyon_id) AS "istasyonId", b.makine_id AS "makineId",
            b.kisi_id AS "kisiId", b.adet, b.hurda, b.eski, b.yeni, b.gerekce, b.neden_id AS "nedenId", b.eski_firma AS "eskiFirmaId", b.yeni_firma AS "yeniFirmaId",
            b.eski_kisi AS "eskiKisiId", b.ana_malzeme AS "anaMalzemeId", b.alternatif_malzeme AS "alternatifMalzemeId", b.bagli_emir AS "bagliEmirId", be.emir_no AS "bagliEmirNo",
            ${NULLU_ISO('b.bas')} AS baslangic, ${ISO('b.an')} AS zaman, ${AKIS_IMLEC_ANI('b.an')} AS "imlecAni", b.id AS "imlecId"
       FROM (
         (SELECT 'hd' || h.id AS id, 'hazirlik_durdu' AS tur, h.uretim_emri_id AS emir_id, h.is_emri_id, h.istasyon_id, h.makine_id, h.kisi_id, NULL::int AS adet, NULL::int AS hurda,
                 NULL::text AS eski, NULL::text AS yeni, NULL::text AS gerekce, h.durus_nedeni_id AS neden_id, NULL::int AS eski_firma, NULL::int AS yeni_firma, NULL::int AS eski_kisi,
                 NULL::int AS ana_malzeme, NULL::int AS alternatif_malzeme, NULL::int AS bagli_emir, NULL::timestamptz AS bas, h.baslangic AS an
            FROM uretim_emirleri_hazirlik_durusu h WHERE ${AKIS_KOLU('h.baslangic', "'hd' || h.id", 'h.uretim_emri_id')})
         UNION ALL
         -- Duruşu bitiren kişi kayıtta yoktur (emir başlayınca kendiliğinden de kapanır).
         (SELECT 'hv' || h.id, 'hazirlik_durus_bitti', h.uretim_emri_id, h.is_emri_id, h.istasyon_id, h.makine_id, NULL, NULL, NULL, NULL, NULL, NULL, h.durus_nedeni_id,
                 NULL, NULL, NULL, NULL, NULL, NULL, h.baslangic, h.bitis
            FROM uretim_emirleri_hazirlik_durusu h WHERE ${AKIS_KOLU('h.bitis', "'hv' || h.id", 'h.uretim_emri_id')})
         UNION ALL
         (SELECT 'on' || o.id, 'oncelik', o.uretim_emri_id, NULL, NULL, NULL, o.kisi_id, NULL, NULL, o.eski_oncelik::text, o.yeni_oncelik::text, NULL, NULL,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, o.zaman
            FROM uretim_emirleri_oncelik_degisimi o WHERE ${AKIS_KOLU('o.zaman', "'on' || o.id", 'o.uretim_emri_id')})
         UNION ALL
         (SELECT 'te' || t.id, 'termin_' || t.karar, t.uretim_emri_id, NULL, NULL, NULL, t.kisi_id, NULL, NULL, to_char(t.eski_teslim, 'DD.MM.YYYY'), to_char(t.termin, 'DD.MM.YYYY'), NULL, NULL,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, t.zaman
            FROM uretim_emri_termin_karari t WHERE ${AKIS_KOLU('t.zaman', "'te' || t.id", 't.uretim_emri_id')})
         UNION ALL
         (SELECT 'bg' || g.id, 'bitis_geri', a.uretim_emri_id, g.is_emri_id, NULL, NULL, g.kisi_id, g.eski_saglam_adet, NULL, NULL, NULL, NULL, NULL,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, g.zaman
            FROM uretim_emirleri_bitis_geri_alma g JOIN uretim_emirleri_is_emri a ON a.id = g.is_emri_id WHERE ${AKIS_KOLU('g.zaman', "'bg' || g.id", 'a.uretim_emri_id')})
         UNION ALL
         (SELECT 'uy' || d.id, 'uretim_yeri', a.uretim_emri_id, d.is_emri_id, d.eski_istasyon_id, d.eski_makine_id, d.kisi_id, NULL, NULL,
                 d.eski_termin_gun::text, d.yeni_termin_gun::text, NULL, NULL, d.eski_fason_firma_id, d.yeni_fason_firma_id, d.eski_kisi_id, NULL, NULL, NULL, NULL, d.zaman
            FROM uretim_emirleri_uretim_yeri_degisimi d JOIN uretim_emirleri_is_emri a ON a.id = d.is_emri_id WHERE ${AKIS_KOLU('d.zaman', "'uy' || d.id", 'a.uretim_emri_id')})
         UNION ALL
         (SELECT 'es' || d.id, 'statu_' || d.olay, a.uretim_emri_id, d.is_emri_id, NULL, NULL, d.kisi_id, NULL, NULL, d.sistem_statusu, d.statu, d.aciklama, NULL,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, d.zaman
            FROM uretim_emirleri_adim_statusu d JOIN uretim_emirleri_is_emri a ON a.id = d.is_emri_id WHERE ${AKIS_KOLU('d.zaman', "'es' || d.id", 'a.uretim_emri_id')})
         UNION ALL
         (SELECT 'sd' || d.id, 'sira_disi', d.uretim_emri_id, d.is_emri_id, d.istasyon_id, NULL, d.kisi_id, d.hazir_adet, NULL, NULL,
                 (SELECT o.op_no::text FROM uretim_emirleri_is_emri o WHERE o.id = d.oncul_is_emri_id), NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, d.zaman
            FROM uretim_emirleri_sira_disi_baslatma d WHERE ${AKIS_KOLU('d.zaman', "'sd' || d.id", 'd.uretim_emri_id')})
         UNION ALL
         (SELECT 'zi' || z.id, 'kartsiz_istek', z.uretim_emri_id, z.is_emri_id, NULL, NULL, z.isteyen_kisi_id, NULL, NULL, NULL, NULL, NULL, NULL,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, z.istek_an
            FROM uretim_emirleri_kartsiz_izin z WHERE ${AKIS_KOLU('z.istek_an', "'zi' || z.id", 'z.uretim_emri_id')})
         UNION ALL
         (SELECT 'zk' || z.id, CASE z.durum WHEN 'ret' THEN 'kartsiz_ret' ELSE 'kartsiz_izin' END, z.uretim_emri_id, z.is_emri_id, NULL, NULL, z.karar_veren_kisi_id, NULL, NULL, NULL, NULL,
                 z.karar_gerekce, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, z.karar_an
            FROM uretim_emirleri_kartsiz_izin z WHERE ${AKIS_KOLU('z.karar_an', "'zk' || z.id", 'z.uretim_emri_id')})
         UNION ALL
         (SELECT 'zs' || z.id, 'kartsiz_kullanildi', z.uretim_emri_id, z.is_emri_id, NULL, NULL, z.isteyen_kisi_id, NULL, NULL, NULL, NULL, NULL, NULL,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, z.kullanildi_an
            FROM uretim_emirleri_kartsiz_izin z WHERE ${AKIS_KOLU('z.kullanildi_an', "'zs' || z.id", 'z.uretim_emri_id')})
         UNION ALL
         (SELECT 'mu' || m.id, 'muafiyet', m.uretim_emri_id, m.is_emri_id, NULL, NULL, m.kisi_id, NULL, NULL, NULL, m.madde, m.gerekce, NULL,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, m.zaman
            FROM uretim_emirleri_hazirlik_muafiyeti m WHERE ${AKIS_KOLU('m.zaman', "'mu' || m.id", 'm.uretim_emri_id')})
         UNION ALL
         (SELECT 'fa' || f.id, 'fason_aktarim', a.uretim_emri_id, f.is_emri_id, NULL, NULL, f.kisi_id, f.saglam_adet, f.hurda_adet, NULL, NULL, NULL, NULL,
                 a.fason_firma_id, f.hedef_firma_id, NULL, NULL, NULL, NULL, NULL, f.zaman
            FROM uretim_emirleri_fason_aktarimi f JOIN uretim_emirleri_is_emri a ON a.id = f.is_emri_id WHERE ${AKIS_KOLU('f.zaman', "'fa' || f.id", 'a.uretim_emri_id')})
         UNION ALL
         (SELECT 'ff' || f.id, 'fason_fazla', a.uretim_emri_id, f.is_emri_id, NULL, NULL, f.kisi_id, f.fazla_adet, NULL, f.firmada_adet::text, f.girilen_adet::text, NULL, NULL,
                 a.fason_firma_id, NULL, NULL, NULL, NULL, NULL, NULL, f.zaman
            FROM uretim_emirleri_fason_fazla_bildirimi f JOIN uretim_emirleri_is_emri a ON a.id = f.is_emri_id WHERE ${AKIS_KOLU('f.zaman', "'ff' || f.id", 'a.uretim_emri_id')})
         UNION ALL
         (SELECT 'fk' || c.bildirim_id, 'fason_fazla_kabul', a.uretim_emri_id, f.is_emri_id, NULL, NULL, c.kisi_id, f.fazla_adet, NULL, NULL, NULL, c.aciklama, NULL,
                 a.fason_firma_id, NULL, NULL, NULL, NULL, NULL, NULL, c.zaman
            FROM uretim_emirleri_fason_fazla_kabulu c JOIN uretim_emirleri_fason_fazla_bildirimi f ON f.id = c.bildirim_id JOIN uretim_emirleri_is_emri a ON a.id = f.is_emri_id
           WHERE ${AKIS_KOLU('c.zaman', "'fk' || c.bildirim_id", 'a.uretim_emri_id')})
         UNION ALL
         (SELECT 'ik' || k.uretim_emri_id || '-' || k.ana_malzeme_no, 'ikame', k.uretim_emri_id, NULL, NULL, NULL, k.kisi_id, NULL, NULL, NULL, NULL, k.kaynak, NULL,
                 NULL, NULL, NULL, k.ana_malzeme_no, k.alternatif_malzeme_no, NULL, NULL, k.zaman
            FROM uretim_emirleri_bilesen_ikamesi k WHERE ${AKIS_KOLU('k.zaman', "'ik' || k.uretim_emri_id || '-' || k.ana_malzeme_no", 'k.uretim_emri_id')})
         UNION ALL
         -- Bölünme ve katılma iki emirde de görünür: burada ana emrin satırı, kolun satırı kendi açılışı ve katılışıdır.
         (SELECT 'bo' || u.id, 'bolundu', u.ust_emir_id, NULL, NULL, NULL, u.acan_id, u.adet, NULL, NULL, NULL, NULL, NULL,
                 NULL, NULL, NULL, NULL, NULL, u.id, NULL, u.acilma
            FROM uretim_emri u WHERE u.ust_emir_id IS NOT NULL AND ${AKIS_KOLU('u.acilma', "'bo' || u.id", 'u.ust_emir_id')})
         UNION ALL
         (SELECT 'em' || u.id, 'kol_katildi', u.birlestigi_emir_id, NULL, NULL, NULL, NULL, u.adet, NULL, NULL, NULL, NULL, NULL,
                 NULL, NULL, NULL, NULL, NULL, u.id, NULL, u.iptal
            FROM uretim_emri u WHERE u.birlestigi_emir_id IS NOT NULL AND ${AKIS_KOLU('u.iptal', "'em' || u.id", 'u.birlestigi_emir_id')})
         UNION ALL
         (SELECT 'ha' || h.id, 'hatali_geri', h.uretim_emri_id, h.is_emri_id, NULL, NULL, h.kisi_id, h.adet, NULL, NULL, NULL, h.aciklama, h.hurda_nedeni_id,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, h.zaman
            FROM uretim_emirleri_hatali_kaydi h WHERE h.iptal_zamani IS NOT NULL AND ${AKIS_KOLU('h.zaman', "'ha' || h.id", 'h.uretim_emri_id')})
         UNION ALL
         (SELECT 'hi' || h.id, 'hatali_geri_alindi', h.uretim_emri_id, h.is_emri_id, NULL, NULL, h.iptal_kisi_id, h.adet, NULL, NULL, NULL, NULL, h.hurda_nedeni_id,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, h.iptal_zamani
            FROM uretim_emirleri_hatali_kaydi h WHERE ${AKIS_KOLU('h.iptal_zamani', "'hi' || h.id", 'h.uretim_emri_id')})
         UNION ALL
         -- 5526: rotada tanımlı kaynağında muayenenin kararı ve randevusu. Kararsız eski onay satırı gelmez.
         (SELECT 'mk' || m.id, 'muayene_karari', a.uretim_emri_id, m.is_emri_id, NULL, NULL, m.kisi_id, m.saglam, m.red, concat_ws(', ', m.muayene_eden, m.kurulus),
                 to_char(m.muayene_tarihi, 'DD.MM.YYYY'), m.aciklama, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, m.zaman
            FROM uretim_emirleri_muayene_onayi m JOIN uretim_emirleri_is_emri a ON a.id = m.is_emri_id WHERE m.karar_no IS NOT NULL AND ${AKIS_KOLU('m.zaman', "'mk' || m.id", 'a.uretim_emri_id')})
         UNION ALL
         (SELECT 'mg' || g.onay_id, 'muayene_karari_geri', a.uretim_emri_id, m.is_emri_id, NULL, NULL, g.kisi_id, m.saglam, m.red, NULL, NULL, g.neden, NULL,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, g.zaman
            FROM uretim_emirleri_muayene_geri_alma g JOIN uretim_emirleri_muayene_onayi m ON m.id = g.onay_id JOIN uretim_emirleri_is_emri a ON a.id = m.is_emri_id
           WHERE ${AKIS_KOLU('g.zaman', "'mg' || g.onay_id", 'a.uretim_emri_id')})
         UNION ALL
         (SELECT 'mr' || r.is_emri_id || '-' || r.sira, CASE r.hal WHEN 'iptal' THEN 'muayene_randevusu_iptal' ELSE 'muayene_randevusu' END, a.uretim_emri_id, r.is_emri_id, NULL, NULL,
                 r.kisi_id, NULL, NULL, r.gelecek, ${NULLU_ISO('r.an')}, r.aciklama, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, r.zaman
            FROM uretim_emirleri_muayene_randevusu r JOIN uretim_emirleri_is_emri a ON a.id = r.is_emri_id
           WHERE r.hal <> 'kapandi' AND ${AKIS_KOLU('r.zaman', "'mr' || r.is_emri_id || '-' || r.sira", 'a.uretim_emri_id')})
       ) b
       LEFT JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id
       LEFT JOIN uretim_emri be ON be.id = b.bagli_emir
      ${AKIS_SIRASI('b.an', 'b.id')}`,
    akisParametreleri(p),
  );
}
