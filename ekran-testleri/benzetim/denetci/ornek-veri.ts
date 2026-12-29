// Elle hesaplanmış küçük atölye: bütün kurallar yeşildir. Sayılar koşudan alınmadı, aşağıdaki hesaptan yazıldı; sütun adı ve türü
// şemadan gelir, zorunluluklar aranmaz (yazılmayan sütun boştur). Sınav her kuralı bu verinin tek yeri bozulmuş hâliyle dener.
//
// Hammadde parça başı 2,5 kg. 24 boy x 2,5 = 60 kg geldi.
// Emir 1 (bitti, 10 adet, OP 10-20-30): OP 20'de 7 sağlam, 1 hurda, 2 rework. Rework ikinci kez hammadde harcamaz: 10 x 2,5 = 25 kg.
//   OP 30'a 7 + 2 = 9 parça gider (22,5 kg), 9 ürün çıkar, 9'u satılır.
// Emir 4 (sürüyor, 10 adet, OP 10-20-30): OP 20 fasonda 10 gitti, 8 döndü, 1 firmada hurda, 1 hâlâ firmada (2,5 kg). OP 30'u 8 parça (20 kg) bekler.
// Rafta kalan hammadde: 60 - 25 - 25 = 10 kg.
// Satış faturası sevk 1'in iki kalemidir: 9 x 100 + 6 x 10,05 = 960,30; %20 KDV 192,06; toplam 1152,36. 500 tahsil edildi, açık kalır.
//   1 STOK iadesi: 10,05 + 2,01 = 12,06. Gider faturası 100 + %10 = 110, tamamı ödendi.
// Satın alma: 24 boy x 50 + 6 adet x 5 = 1230; %20 KDV ile 1476. Mal 5 Ocak'ta geldi, vade 30 gün: 4 Şubat.
// İstasyonlar: torna 10 + 10 = 20; freze 7 + rework 2 + tekrar 2 = 11 sağlam, ayrılıp hurda olan 1; taşlama 9; fason 8 sağlam, 1 hurda. Kalite
//   istasyonunun iki satırı kararın yazdığı sayımdır, sayılmaz. Makine 1: 10 + 10 = 20 (5'i vardiya dışında). Makine 2: 9 sağlam, 1 hurda.
export type Deger = string | number | boolean | null | Record<string, unknown>;
export type OrnekSatir = Record<string, Deger>;
export type OrnekVeri = Record<string, OrnekSatir[]>;

const tablo = (basliklar: string, ...satirlar: Deger[][]): OrnekSatir[] => {
  const adlar = basliklar.split(' ');
  return satirlar.map((s) => Object.fromEntries(adlar.map((a, i) => [a, s[i] ?? null])));
};
const kart = (no: number, kod: string, birim: string, alis: string | null, katsayi: number | null): Deger[] => [no, 'x', kod, { com: { birim } }, alis, katsayi];

const HAM = 1, URUN = 2, STOK = 3, SARF = 4;
const KABUL = 1, RAF = 2, TORNA = 3, FREZE = 4, TASLAMA = 5, FIRMA = 6, SEVK = 7, KARANTINA = 8, YOLDA = 9;
const IST_T = 1, IST_F = 2, IST_S = 3, IST_D = 4, IST_K = 5;
const S = 'serbest', B = 'karar_bekliyor';
const AN = '2026-01-05T08:00:00Z', KAYIT = '2026-01-05T09:00:00Z', SAYIM = '2026-01-05T11:00:00Z', GIDIS = '2026-01-05T12:00:00Z', TASIMA = '2026-01-05T11:59:59.984Z', DONUS = '2026-01-06T08:00:00Z';
// Fasona gidiş hareket 17'dir, saati gidiş kaydından biraz öncedir (işlemin başı); öncekiler o an yazılmıştır, sonrakiler değil.
const hareketAni = (id: Deger | undefined): string => (Number(id) < 17 ? SAYIM : Number(id) === 17 ? TASIMA : DONUS);
// Hareketi yazan akış; yazılmayan elledir (depo taşıması, mal kabul, fasondan alma).
const AKIS: Record<number, string> = { 3: 'kalite', 5: 'terminal', 7: 'terminal', 8: 'terminal', 9: 'terminal', 11: 'terminal', 12: 'terminal', 14: 'sevk', 16: 'terminal', 19: 'kalite', 20: 'fason', 24: 'sevk' };
const HAREKETLER = [...Array.from({ length: 24 }, (_, i) => i + 1), 90];
const TALEP = '00000000-0000-4000-8000-000000000001', TEKLIF = '00000000-0000-4000-8000-000000000002';
const KALEM1 = '00000000-0000-4000-8000-000000000011', KALEM2 = '00000000-0000-4000-8000-000000000012';

export const ornekVeri = (): OrnekVeri => ({
  malzeme_katalog_karti: tablo('no tur stok_kodu kayit alis_birimi alis_katsayisi',
    kart(HAM, 'BNZ-HAM', 'kg', 'boy', 2.5), kart(URUN, 'BNZ-URUN', 'adet', null, null), kart(STOK, 'BNZ-STOK', 'adet', null, null), kart(SARF, 'BNZ-SARF', 'adet', null, null)),
  stok_konum: tablo('id kod tur istasyon_id', [KABUL, 'KABUL', 'kabul'], [RAF, 'RAF', 'raf_gozu'], [TORNA, 'TORNA', 'istasyon', IST_T], [FREZE, 'FREZE', 'istasyon', IST_F],
    [TASLAMA, 'TASLAMA', 'istasyon', IST_S], [FIRMA, 'FIRMA', 'fason'], [SEVK, 'SEVK', 'raf_gozu'], [KARANTINA, 'KARANTINA', 'karantina'], [YOLDA, 'YOLDA', 'yolda']),
  stok_parti: tablo('id malzeme_id lot_no', [1, HAM, 'L1'], [2, URUN, 'L2']),
  recete_rota_statu: tablo('id operasyon_id', [1, 101], [2, 102], [3, 201], [4, 202]),
  rota_adimi: tablo('id revizyon_id operasyon_id'),
  rota_adim_ciktisi: tablo('adim_id cikti_malzeme_id'),
  uretim_emri: tablo('id emir_no malzeme_no adet durum ust_emir_id birlestigi_emir_id siparis_satiri_id saglam_adet acilis_kaynagi kaynak_rota_revizyonu_id',
    [1, 'BNZ-1', URUN, 10, 'bitti', null, null, 1, 9, 'siparis_onayi'], [2, 'BNZ-1/1', URUN, 1, 'iptal', 1, 1], [3, 'BNZ-1/2', URUN, 2, 'iptal', 1, 1], [4, 'BNZ-2', URUN, 10, 'basladi']),
  istasyon: tablo('id kod', [IST_T, 'IST-TORNA'], [IST_F, 'IST-FREZE'], [IST_S, 'IST-TASLAMA'], [IST_D, 'IST-FASON'], [IST_K, 'IST-KALITE']),
  uretim_emirleri_is_emri: tablo('id uretim_emri_id sira op_no operasyon_id tur durum fason_firma_id fason_firmasiz kontrol_disi istasyon_id',
    [11, 1, 1, 10, 101, 'rota', 'tamam', null, false, false, IST_T], [12, 1, 2, 20, 102, 'rota', 'tamam', null, false, false, IST_F], [13, 1, 3, 30, 103, 'rota', 'tamam', null, false, false, IST_S],
    [21, 2, 1, 15, null, 'ek', 'tamam', null, false, false, IST_K],
    [31, 3, 1, 15, null, 'ek', 'tamam', null, false, false, IST_K], [32, 3, 2, 16, null, 'rework', 'tamam', null, false, false, IST_F], [33, 3, 3, 20, 102, 'rota', 'tamam', null, false, false, IST_F],
    [41, 4, 1, 10, 201, 'rota', 'tamam', null, false, false, IST_T], [42, 4, 2, 20, 202, 'rota', 'calisiyor', 1, false, false, IST_D], [43, 4, 3, 30, 203, 'rota', 'bekliyor', null, false, false, IST_S]),
  uretim_emirleri_is_emri_bileseni: tablo('id is_emri_id malzeme_no miktar', [1, 11, HAM, 2.5], [2, 41, HAM, 2.5]),
  uretim_sayimi: tablo('id emir_id is_emri_id tur adet duzeltme kaynak istasyon_id zaman',
    [1, 1, 11, 'saglam', 10, false, 'terminal', IST_T, SAYIM], [2, 1, 12, 'saglam', 7, false, 'terminal', IST_F, SAYIM], [3, 2, 21, 'hurda', 1, false, 'elle', IST_K, SAYIM], [4, 3, 31, 'saglam', 2, false, 'elle', IST_K, SAYIM],
    [5, 3, 32, 'saglam', 2, false, 'terminal', IST_F, SAYIM], [6, 3, 33, 'saglam', 2, false, 'terminal', IST_F, SAYIM], [7, 1, 13, 'saglam', 9, false, 'terminal', IST_S, SAYIM],
    [8, 4, 41, 'saglam', 10, false, 'terminal', IST_T, SAYIM]),
  uretim_emirleri_hatali_kaydi: tablo('id uretim_emri_id is_emri_id hedef_emir_id kalite_is_emri_id rework_is_emri_id adet karar makine_id zaman iptal_zamani',
    [1, 1, 12, 2, 21, null, 1, 'hurda', 2, SAYIM], [2, 1, 12, 3, 31, 32, 2, 'rework', 2, SAYIM]),
  uretim_emirleri_fason_hareketi: tablo('id is_emri_id yon adet hurda_adet zaman', [1, 42, 'gidis', 10, null, GIDIS], [2, 42, 'donus', 8, 1, DONUS]),
  uretim_emirleri_fason_aktarimi: tablo('id is_emri_id hedef_firma_id saglam_adet hurda_adet'),
  stok_hareketi: tablo('id tur malzeme_id parti_id kaynak_konum_id hedef_konum_id kaynak_statu_id hedef_statu_id kaynak_kalite_durumu hedef_kalite_durumu miktar onayli_eksi giris_kaynagi cikis_nedeni uretim_emri_id is_emri_id geri_alinan_id aciklama',
    [1, 'giris', HAM, 1, null, KABUL, null, null, null, B, 60, false, 'mal_kabul'],
    [2, 'transfer', HAM, 1, KABUL, RAF, null, null, B, B, 60, false],
    [3, 'transfer', HAM, 1, RAF, RAF, null, null, B, S, 60, false],
    [4, 'transfer', HAM, 1, RAF, TORNA, null, null, S, S, 25, false, null, null, 1],
    [5, 'transfer', HAM, 1, TORNA, TORNA, null, 1, S, S, 25, false, null, null, 1],
    [6, 'transfer', HAM, 1, TORNA, FREZE, 1, 1, S, S, 25, false, null, null, 1],
    [7, 'transfer', HAM, 1, FREZE, FREZE, 1, 2, S, S, 17.5, false, null, null, 1],
    [8, 'cikis', HAM, 1, FREZE, null, 1, null, S, null, 2.5, false, null, 'fire', 2, 21],
    [9, 'transfer', HAM, 1, FREZE, FREZE, 1, 2, S, S, 5, false, null, null, 3],
    [10, 'transfer', HAM, 1, FREZE, TASLAMA, 2, 2, S, S, 22.5, false, null, null, 1],
    [11, 'cikis', HAM, 1, TASLAMA, null, 2, null, S, null, 22.5, false, null, 'uretime_sarf', 1, 13],
    [12, 'giris', URUN, 2, null, TASLAMA, null, null, null, S, 9, false, 'uretim', null, 1],
    [13, 'transfer', URUN, 2, TASLAMA, SEVK, null, null, S, S, 9, false, null, null, 1],
    [14, 'cikis', URUN, 2, SEVK, null, null, null, S, null, 9, false, null, 'sevk', 1],
    [15, 'transfer', HAM, 1, RAF, TORNA, null, null, S, S, 25, false, null, null, 4],
    [16, 'transfer', HAM, 1, TORNA, TORNA, null, 3, S, S, 25, false, null, null, 4],
    [17, 'transfer', HAM, 1, TORNA, FIRMA, 3, 3, S, S, 25, false, null, null, 4, null, null, 'Fason gönderimi · emir BNZ-2 · gidis 1'],
    [18, 'transfer', HAM, 1, FIRMA, KARANTINA, 3, 4, S, B, 20, false, null, null, 4, 42],
    [19, 'transfer', HAM, 1, KARANTINA, RAF, 4, 4, B, S, 20, false, null, null, 4, 42, null, 'Fason GKK kararı · emir BNZ-2 · OP 20'],
    [20, 'cikis', HAM, 1, FIRMA, null, 3, null, S, null, 2.5, false, null, 'fire', 4, 42],
    [21, 'transfer', HAM, 1, RAF, TORNA, null, null, S, S, 5, false],
    [22, 'geri_alma', HAM, 1, TORNA, RAF, null, null, S, S, 5, false, null, null, null, null, 21],
    [23, 'giris', STOK, null, null, SEVK, null, null, null, S, 6, false, 'mal_kabul'],
    [24, 'cikis', STOK, null, SEVK, null, null, null, S, null, 6, false, null, 'sevk'],
    [90, 'giris', SARF, null, null, RAF, null, null, null, S, 6, false, 'acilis']).map((h) => ({ ...h, zaman: hareketAni(h['id']) })),
  // Her hareketin kendi fişi vardır; fişin numarası hareketinkidir. Firmaya yoldan geçmeden giden 17, akış yazılmadan önceki kayıttır: açılış fişindedir.
  stok_hareket_fisi: HAREKETLER.map((id) => ({ id, tur: 'transfer', islem_kimligi: id === 17 ? null : String(id), akis: AKIS[id] ?? null })),
  stok_hareket_fisi_satiri: HAREKETLER.map((id) => ({ hareket_id: id, fis_id: id })),
  stok_bakiye: tablo('id malzeme_id konum_id parti_id statu_id kalite_durumu miktar', [1, HAM, RAF, 1, null, S, 10], [2, HAM, RAF, 1, 4, S, 20], [3, HAM, FIRMA, 1, 3, S, 2.5], [4, SARF, RAF, null, null, S, 6]),
  finans_belge: tablo('id belge_no yon tur durum siparis_id sevkiyat_isi_id iade_belge_id para_birimi tutar kdv_orani toplam',
    [1, 'FTR-1', 'gelir', 'fatura', 'acik', 1, 1, null, 'TRY', 960.3, 20, 1152.36], [2, 'GDR-1', 'gider', 'fatura', 'kapandi', null, null, null, 'TRY', 100, 10, 110],
    [3, 'IAD-1', 'gider', 'iade', 'acik', null, null, 1, 'TRY', 10.05, 20, 12.06]),
  // Kasa 100 ile açıldı; 500 tahsilat girdi, 110 ödeme çıktı, 300 bankaya aktarıldı: 190 kaldı. Çek 1 portföyde, çek 2 ciro edildi.
  finans_odeme: tablo('id yon para_birimi tutar tutar_tl firma_id tarih yontem hesap_id cek_id olusturma', [1, 'gelir', 'TRY', 500, 500, 1, '2026-01-05', 'nakit', 1, null, KAYIT],
    [2, 'gider', 'TRY', 110, 110, 2, '2026-01-05', 'nakit', 1, null, KAYIT], [3, 'gelir', 'TRY', 400, 400, 1, '2026-01-05', 'cek', null, 1, KAYIT],
    [4, 'gelir', 'TRY', 250, 250, 1, '2026-01-05', 'cek', null, 2, KAYIT], [5, 'gider', 'TRY', 250, 250, 2, '2026-01-06', 'ciro', null, 2, KAYIT]),
  finans_hesap: tablo('id ad tur acilis_bakiyesi', [1, 'BNZ kasa', 'kasa', 100], [2, 'BNZ banka', 'banka', 0]),
  finans_virman: tablo('id kaynak_hesap_id hedef_hesap_id tarih tutar olusturma', [1, 1, 2, '2026-01-05', 300, KAYIT]),
  finans_cek: tablo('id yon tutar durum seri_no', [1, 'alinan', 400, 'portfoy', 'BNZ-C1'], [2, 'alinan', 250, 'ciro', 'BNZ-C2']),
  // Aralık kilitlidir, Ocak açıktır. 1000 ve üstü ödeme onay ister.
  finans_donem_kilidi: tablo('id donem islem zaman', [1, '2025-12', 'kilitle', '2026-01-04T08:00:00Z']),
  finans_onay_ayari: tablo('id esik_odeme guncelleme', [1, 1000, '2026-01-02T08:00:00Z']),
  finans_onay: tablo('id tur durum kullanim_zamani'),
  finans_odeme_dagilimi: tablo('id odeme_id belge_id belge_tutari odeme_tutari', [1, 1, 1, 500, 500], [2, 2, 2, 110, 110]),
  satin_alma_siparis: tablo('id talep_id teklif_id siparis_no kdv_orani vade_baslangici', [1, TALEP, TEKLIF, 'SAS-1', 20, 'teslim']),
  satin_alma_teklif: tablo('talep_id id iskonto_yuzdesi nakliye diger_masraf nakliye_dahil vade_gun firma_id', [TALEP, TEKLIF, 0, 0, 0, true, 30, 2]),
  satin_alma_talep: tablo('id durum', [TALEP, 'teslim_alindi']),
  satin_alma_teklif_satiri: tablo('talep_id teklif_id kalem_id birim_fiyat', [TALEP, TEKLIF, KALEM1, 50], [TALEP, TEKLIF, KALEM2, 5]),
  finans_siparis_odemesi: tablo('id satin_alma_talep_id satin_alma_teklif_id siparis_no sira tur vade tutar kaynak', [1, TALEP, TEKLIF, 'SAS-1', 1, 'vade', '2026-02-04', 1476, 'otomatik']),
  makine: tablo('id kod', [1, 'BNZ-MAK-1'], [2, 'BNZ-MAK-2']),
  // Kişi 7 iki makineyi aynı anda çalıştırır; makine 1'de iki kullanım art ardadır.
  uretim_emirleri_makine_kullanimi: tablo('id emir_id is_emri_id istasyon_id makine_id kisi_id baslama bitis havuz',
    [1, 1, 11, 1, 1, 7, '2026-01-05T09:00:00Z', '2026-01-05T10:00:00Z', false], [2, 4, 41, 1, 1, 7, '2026-01-05T10:00:00Z', '2026-01-05T12:00:00Z', false],
    [3, 1, 13, 2, 2, 7, '2026-01-05T10:30:00Z', '2026-01-05T11:00:00Z', false]),
  // Biten emrin eski yeri planda durur ve açık işle çakışır; ihlal değildir.
  plan_yerlesimi: tablo('id is_emri_id makine_id baslangic bitis', [1, 13, 1, '2026-01-06T06:00:00Z', '2026-01-06T10:00:00Z'], [2, 43, 1, '2026-01-06T08:00:00Z', '2026-01-06T12:00:00Z']),
  stok_mal_kabul: tablo('id no tur zaman', [1, 'MK-1', 'satin_alma', AN], [2, 'MK-2', 'satin_alma', AN]),
  stok_mal_kabul_satiri: tablo('id mal_kabul_id sira malzeme_id sayilan_miktar parti_id hareket_id siparis_satir_id', [1, 1, 1, HAM, 60, 1, 1, 1], [2, 2, 1, STOK, 6, null, 23, 2]),
  satin_alma_siparis_satiri: tablo('id miktar birim talep_id teklif_id kalem_id', [1, 24, 'boy', TALEP, TEKLIF, KALEM1], [2, 6, 'adet', TALEP, TEKLIF, KALEM2]),
  // MK-1 giriş kontrolünden eksiksiz geçti: 60 kg kabul.
  kalite_merkezi_giris_karari: tablo('id mal_kabul_satiri_id asama kabul_miktar hatali_miktar', [1, 1, 'gkk', 60, 0]),
  satin_alma_fazla_kabulu: tablo('id siparis_satiri_id siparis_miktari fazla kaynak'),
  satin_alma_teslim: tablo('id siparis_satiri_id mal_kabul_satiri_id miktar stok_miktar zaman', [1, 1, 1, 24, 60, AN], [2, 2, 2, 6, null, AN]),
  // Satır 1: 3 paket x 3 = 9 adet, emir 1'in ürünü. Satır 2: 5 adet sipariş, 6 sevk; fazla 1 adet onaylı.
  siparisler_siparis: tablo('id no durum para_birimi', [1, 'SIP-1', 'onayli', 'TRY']),
  siparisler_siparis_satiri: tablo('id siparis_id sira malzeme_no miktar birim_miktari birim_katsayisi birim_fiyat', [1, 1, 1, URUN, 9, 3, 3, 100], [2, 1, 2, STOK, 5, null, null, 10.05]),
  sevkiyat_isi: tablo('id durum iptal_edildi', [1, 'tamamlandi', null]),
  sevkiyat_bekleyen: tablo('id kaynak yon uretim_emri_id malzeme_no adet is_id depo_zamani satis_siparis_satiri_id is_emri_id',
    [1, 'urun', 'gidis', 1, URUN, 9, 1, AN], [2, 'siparis', 'gidis', null, STOK, 6, 1, AN, 2]),
  sevkiyat_fazla_onayi: tablo('id bekleyen_id satis_siparis_satiri_id siparis_adedi onceki_adet simdiki_adet fazla_adet', [1, 2, 2, 5, 0, 6, 1]),
  stok_malzeme_istegi: tablo('id no malzeme_id miktar uretim_emri_id durum karsilanan kaynak_kimligi', [1, 'MI-1', HAM, 25, 1, 'teslim', 25, 'i1'], [2, 'MI-2', HAM, 25, 4, 'teslim', 25, 'i2'],
    // Eksik alınan istek ile kalanı için açılan istek; kalanı yoldadır.
    [3, 'MI-3', SARF, 22, null, 'teslim', 20, 'i3'], [4, 'MI-4', SARF, 2, null, 'hazirlaniyor', null, 'i3~k3']),
  stok_teslim: tablo('id no malzeme_id miktar statu_id uretim_emri_id durum alinan istek_id kaynak_konum_id parti_id kalite_durumu', [1, 'TS-1', HAM, 25, 1, 1, 'teslim', 25], [2, 'TS-2', HAM, 22.5, 2, 1, 'teslim', 22.5],
    [3, 'TS-3', SARF, 20, null, null, 'teslim', 20, 3, RAF, null, S], [4, 'TS-4', SARF, 2, null, null, 'yolda', null, 4, RAF, null, S]),
  stok_rezerve: tablo('id malzeme_id statu_id uretim_emri_id miktar', [1, SARF, null, 5, 1]),
  stok_rezerve_kaydi: tablo('id malzeme_id statu_id uretim_emri_id tur miktar zaman'),
});

// Aynı atölyede sunucunun doğru cevapları; yalnız kuralın okuduğu alanlar.
export type OrnekCevaplar = Record<string, Record<string, Record<string, unknown>[]>>;
const adet = (saglam: number, hurda = 0, red = 0): Record<string, unknown> => ({ saglam, hurda, red });
export const ornekCevaplar = (): OrnekCevaplar => ({
  '/api/stok/malzemeler': { satirlar: [{ malzemeId: HAM, toplam: '32.500' }, { malzemeId: SARF, toplam: '6.000' }] },
  '/api/finans/belgeler': { satirlar: [{ id: 1, kapanan: '500.00', kalan: '652.36' }, { id: 2, kapanan: '110.00', kalan: '0.00' }, { id: 3, kapanan: '0.00', kalan: '12.06' }] },
  '/api/akis/siparis-asamalari': { asamalar: [{ siparisId: 1, kalemler: [{ satirId: 1, sevkEdilen: 9 }, { satirId: 2, sevkEdilen: 6 }] }] },
  '/api/oee': { makineler: [{ id: 1, ...adet(15), vardiyaDisi: adet(5) }, { id: 2, ...adet(9, 1), vardiyaDisi: adet(0) }] },
  '/api/oee/rapor': { istasyonlar: [{ kod: 'IST-TORNA', ...adet(20) }, { kod: 'IST-FREZE', ...adet(11, 1) }, { kod: 'IST-TASLAMA', ...adet(9) }] },
});
