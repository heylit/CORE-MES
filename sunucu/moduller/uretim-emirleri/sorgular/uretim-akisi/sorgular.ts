import type { Db } from '#cekirdek/db.ts';
import type { RetGirilen } from '../../ret-kaydi-kurallar.ts';
import type { UretimAkisiImleci, UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { AKIS_IMLEC_ANI, AKIS_KOLU, AKIS_SIRASI, akisParametreleri, AYIRMA_SATIRI, ISO, KARAR_SATIRI, NULLU_ISO } from '../ortak/sorgular.ts';

// 4218 dilim 1: üretim akışı listesinin bu modüldeki kaynakları (başlat/bitir, duraklat/durdur/devam, sayımlar, reddedilen komutlar).
// Adlar (kişi, istasyon, makine, neden) sahibi modülden okunur; burada yalnız kimlikler.
export type AkisKaynakTuru =
  | 'baslat' | 'bitir' | 'duraklat' | 'durdur' | 'devam' | 'ayar'
  | 'saglam' | 'hurda' | 'duzeltme' | 'kalite_onay' | 'kalite_red' | 'kalite_ayirma' | 'ret';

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
  // Yalnız bitirmede: aynı adımda aynı kişinin bu bitişten önceki son başlatması.
  baslangic: string | null;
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

// Her kol kendi zaman dizininden imleçten sonraki en yeni `sinir` satırı verir; birleşimin en yeni `sinir` satırı kolların ilk satırları içindedir.
// Eşit anda bitirme başlatmadan, sayım olaydan sonra sayılmaz: sıra yalnız ana göredir, eşitlikte kimlik ayırır.
export function uretimAkisiKayitlari(db: Db, p: UretimAkisiPenceresi): Promise<AkisKaynakSatiri[]> {
  return db.sorgu<AkisKaynakSatiri>(
    `SELECT b.id, b.tur, e.id AS "emirId", e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd",
            i.id AS "isEmriId", i.op_no AS "opNo", i.ad AS "isEmriAd", b.istasyon_id AS "istasyonId",
            COALESCE(b.makine_id, i.makine_id) AS "makineId", b.kisi_id AS "kisiId", b.adet, b.durus_nedeni_id AS "durusNedeniId",
            b.hurda_nedeni_id AS "hurdaNedeniId", b.kaynak, ${NULLU_ISO('b.baslangic')} AS baslangic, ${ISO('b.an')} AS zaman, ${AKIS_IMLEC_ANI('b.an')} AS "imlecAni", b.id AS "imlecId",
            b.ret_kodu AS "retKodu", b.ret_nedeni AS "retNedeni", b.ret_modulu AS "retModulu", b.ret_yolu AS "retYolu", b.ret_girilen AS "retGirilen",
            CASE WHEN i.durum = 'calisiyor' THEN ${NULLU_ISO('i.baslama')} END AS "adimBaslama", b.saatsiz,
            CASE WHEN n.adet = 0 THEN n.neden END AS "notrNedeni",
            b.tur = 'bitir' AND EXISTS (SELECT 1 FROM uretim_emirleri_bitis_geri_alma ga WHERE left(b.id, 1) = 'k' AND ga.bitir_kaydi_id = substr(b.id, 2)::int) AS "bitisGeriAlindi", (CASE WHEN sk.kaynak = 'smartes' THEN sk.kaynak_kimligi ELSE kk.kaynak_kimligi END)::float8 AS "kaynakKimligi"
       FROM (
         (SELECT 'k' || k.id AS id, k.olay AS tur, k.emir_id, k.is_emri_id, k.istasyon_id, NULL::int AS makine_id, k.kisi_id,
                 k.saglam_adet AS adet, NULL::int AS durus_nedeni_id, NULL::int AS hurda_nedeni_id, NULL::text AS kaynak,
                 CASE WHEN k.olay = 'bitir' THEN (SELECT max(b.zaman) FROM uretim_kaydi b
                   WHERE b.olay = 'baslat' AND b.emir_id = k.emir_id AND b.is_emri_id IS NOT DISTINCT FROM k.is_emri_id
                     AND b.kisi_id = k.kisi_id AND b.zaman <= k.zaman) END AS baslangic,
                 k.zaman AS an, NULL::text AS ret_kodu, NULL::text AS ret_nedeni, NULL::text AS ret_modulu, NULL::text AS ret_yolu, NULL::jsonb AS ret_girilen,
                 false AS saatsiz
            FROM uretim_kaydi k WHERE ${AKIS_KOLU('k.zaman', "'k' || k.id")})
         UNION ALL
         (SELECT 'o' || o.id, o.olay, o.emir_id, o.is_emri_id, o.istasyon_id, NULL, o.kisi_id, NULL, o.durus_nedeni_id, NULL, NULL, NULL,
                 o.zaman, NULL, NULL, NULL, NULL, NULL, false
            FROM uretim_olayi_gecerli o WHERE ${AKIS_KOLU('o.zaman', "'o' || o.id")})
         UNION ALL
         (SELECT 's' || s.id,
                 CASE WHEN s.tur = 'hurda' THEN 'hurda' WHEN s.tur = 'red' THEN 'kalite_red' WHEN ${AYIRMA_SATIRI} THEN 'kalite_ayirma' WHEN ${KARAR_SATIRI} THEN 'kalite_onay'
                      WHEN s.duzeltme THEN 'duzeltme' ELSE 'saglam' END,
                 s.emir_id, s.is_emri_id, s.istasyon_id, s.makine_id, s.kisi_id, s.adet, NULL, s.hurda_nedeni_id, s.kaynak, NULL,
                 COALESCE(s.karar_zamani, s.zaman), NULL, NULL, NULL, NULL, NULL,
                 s.kaynak IN ('elle', 'telafi') AND EXISTS (SELECT 1 FROM uretim_emirleri_elle_hareket h
                   WHERE h.uretim_emri_id = s.emir_id AND h.is_emri_id = s.is_emri_id AND h.kayit_ani = s.zaman AND h.baslangic IS NULL AND h.bitis IS NULL)
            FROM uretim_sayimi s WHERE s.tur IN ('saglam', 'hurda', 'red') AND ${AKIS_KOLU('COALESCE(s.karar_zamani, s.zaman)', "'s' || s.id")})
         UNION ALL
         (SELECT 'r' || r.id, 'ret', r.emir_id, r.is_emri_id, r.istasyon_id, r.makine_id, r.kisi_id, NULL, NULL, NULL, r.kaynak, NULL,
                 r.zaman, r.kod, r.neden, r.modul, r.yol, r.girilen, false
            FROM uretim_emirleri_ret_kaydi r WHERE ${AKIS_KOLU('r.zaman', "'r' || r.id")})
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
  | 'emir_acildi' | 'emir_iptal'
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
            FROM uretim_emri u WHERE ${AKIS_KOLU('u.acilma', "'ea' || u.id")})
         UNION ALL
         (SELECT 'ei' || u.id, 'emir_iptal', u.id, NULL, u.istasyon_id, NULL, NULL, NULL, NULL, NULL, NULL, NULL, u.iptal
            FROM uretim_emri u WHERE ${AKIS_KOLU('u.iptal', "'ei' || u.id")})
         UNION ALL
         (SELECT 'h' || h.id, 'hazirlik_' || h.olay, a.uretim_emri_id, h.is_emri_id, NULL, h.kisi_id, NULL, NULL, NULL, h.madde, h.gerekce, NULL, h.zaman
            FROM uretim_emirleri_hazirlik_onayi h JOIN uretim_emirleri_is_emri a ON a.id = h.is_emri_id
           WHERE ${AKIS_KOLU('h.zaman', "'h' || h.id")})
         UNION ALL
         (SELECT 'f' || f.id, CASE WHEN f.ters_hareket_id IS NOT NULL THEN 'fason_gidis_duzeltme' ELSE 'fason_' || f.yon END,
                 a.uretim_emri_id, a.id, NULL, f.kisi_id, f.adet, f.hurda_adet, NULL, NULL,
                 -- 4410: düzeltilen gidiş, terslerinin nedenini taşır (satır silinmez, "Düzeltildi" olarak görünür).
                 COALESCE(f.gerekce, (SELECT string_agg(t.gerekce, '; ' ORDER BY t.id) FROM uretim_emirleri_fason_hareketi t WHERE t.ters_hareket_id = f.id)),
                 a.fason_firma_id, f.zaman
            FROM uretim_emirleri_fason_hareketi f
            LEFT JOIN uretim_emirleri_dis_islem_emri d ON d.id = f.die_id
            JOIN uretim_emirleri_is_emri a ON a.id = COALESCE(f.is_emri_id, d.is_emri_id)
           WHERE ${AKIS_KOLU('f.zaman', "'f' || f.id")})
         UNION ALL
         (SELECT 'kd' || k.id, 'kapanis_' || k.olay, k.uretim_emri_id, NULL, NULL, k.kisi_id, NULL, NULL, NULL, k.madde, k.gerekce, NULL, k.zaman
            FROM uretim_emirleri_kapanis_defteri k WHERE ${AKIS_KOLU('k.zaman', "'kd' || k.id")})
         UNION ALL
         (SELECT 'ha' || h.id, 'hatali_ayrildi', h.uretim_emri_id, h.is_emri_id, NULL, h.kisi_id, h.adet, NULL, h.hurda_nedeni_id, NULL,
                 h.aciklama, NULL, h.zaman
            FROM uretim_emirleri_hatali_kaydi h WHERE h.iptal_zamani IS NULL AND ${AKIS_KOLU('h.zaman', "'ha' || h.id")})
         UNION ALL
         (SELECT 'hk' || h.id, 'hatali_' || h.karar, h.uretim_emri_id, h.is_emri_id, NULL, h.karar_kisi_id, h.adet,
                 NULL, NULL, NULL, h.karar_notu, NULL, h.karar_zamani
            FROM uretim_emirleri_hatali_kaydi h WHERE h.iptal_zamani IS NULL AND ${AKIS_KOLU('h.karar_zamani', "'hk' || h.id")})
       ) b
       JOIN uretim_emri e ON e.id = b.emir_id
       LEFT JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id
      ${AKIS_SIRASI('b.an', 'b.id')}`,
    akisParametreleri(p),
  );
}
