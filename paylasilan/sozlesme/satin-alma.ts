import { z } from 'zod';
import { SARTNAME_METNI_EN_COK } from './belge-eposta-sabitleri.ts';
import { siparisDegerlendirmesiSemasi, type SiparisDegerlendirmesi, type SiparisDegerlendirYazimi } from './satin-alma-siparis-degerlendirmesi.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { kayitIziSemasi, kayitOnaylariSemasi } from '../kayit-izi.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { dosyaOzeti } from './dosya.ts';
import { fasonParcaHaliSemasi } from './fason-parca-hali.ts';
import { fasonGidisFazlasi, fazlaOzeti } from './fazla.ts';
import { ALIM_KALEMLERI, SIPARIS_ODEME_YONTEMLERI } from './finans.ts';
import type { KisiSecimCevabi, KisiSecimSorgusu } from './kisiler.ts';
import {
  acilabilirKategoriSemasi, type eskiKategoriKalemiGovdesi, type KategoriAyarlariCevabi, type kategoriEkleGovdesi, type kategoriKaydetGovdesi,
} from './satin-alma-kategori.ts';
import { KM_TEDARIKCI_DURUMLARI } from './kalite-merkezi.ts';
import { kmOnayliListeSatiri } from './kalite-merkezi-kategori-onayi.ts';
import { TD_DURUMLARI } from './kalite-merkezi-tedarikci-degerlendirmesi.ts';
import { KOSUL_SONUCLARI, MUADIL_TURLERI, SET_KIPLERI, SET_NITELIKLERI, ZARF_SONUCLARI, alternatifKartiSecenegi, alternatifZarfi } from './malzeme-alternatifleri.ts';
import { DIS_ISLEM_EMRI_DURUMLARI, disIslemEmriSemasi } from './uretim-emirleri.ts';
import { TALEP_STATULERI } from './talep-statu-sabitleri.ts';
import { SIPARIS_KAPANISLARI } from '../siparis-kapanisi.ts';

// Satın alma (sürüm 6): Satın Alma Merkezi'nin veri modelinin Türkçe karşılığı. Talep bütün olarak, sürümle kaydedilir;
// alt kayıt kimlikleri istemcide üretilen uuid'dir. Tutarlar ondalık metindir (float yok).

// 4416 a: görünen talep statüsü zodsuz dosyadadır (istemci değer olarak ithal eder).
export { TALEP_STATULERI, TALEP_STATU_ADLARI, type TalepStatusu } from './talep-statu-sabitleri.ts';
export const TALEP_INCELEME_DURUMLARI = ['islemde', 'isleme_alinmadi'] as const;
export type TalepIncelemeDurumu = (typeof TALEP_INCELEME_DURUMLARI)[number];
export const TALEP_DURUMLARI = ['taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda', 'siparis_verildi', 'teslim_alindi', 'iptal'] as const;
export const ONCELIKLER = ['dusuk', 'normal', 'acil'] as const;
export const TEDARIKCI_DURUMLARI = ['onayli', 'deneme', 'askida'] as const;
export const KARAR_MODLARI = ['tek', 'bolunmus'] as const;
export const KALITELER = ['sorunsuz', 'kismi_sorun', 'red_iade'] as const;
export const PARA_BIRIMLERI = ['TRY', 'USD', 'EUR', 'GBP'] as const;
export const TEKLIF_KAYNAKLARI = ['teklif', 'siparis'] as const;
// Stoktaki mal kabulden türetilir (SAT-38).
export const TESLIM_DURUMLARI = ['bekleniyor', 'kismi', 'tamam'] as const;
// Malzemeyi tedarikçi mi getirir, biz mi alırız (kart #1310); boş: belirtilmedi.
export const TESLIM_YONTEMLERI = ['firma_getirir', 'biz_alacagiz'] as const;

export type TalepDurumu = (typeof TALEP_DURUMLARI)[number];
// Başka ekranlarda yazılan durum: onayı kaldırılmış talep onay bekler gibi okunmasın.
export const GORUNEN_TALEP_DURUMLARI = [...TALEP_DURUMLARI, 'onayi_kaldirildi'] as const;
export type GorunenTalepDurumu = (typeof GORUNEN_TALEP_DURUMLARI)[number];
export type Kalite = (typeof KALITELER)[number];

const uuid = z.guid();
const tarih = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih YYYY-AA-GG biçiminde olur.');
const firmaKimligi = z.number().int().positive().max(2147483647);
const kisiKimligi = z.number().int().positive().max(2147483647);
const eksiOlmayan = ondalikMetinSemasi.refine((d) => !d.startsWith('-'), 'Değer eksi olamaz.');
const yuzde = z.string().regex(/^(100(\.0+)?|\d{1,2}(\.\d+)?)$/, 'Yüzde 0 ile 100 arasında olur.');
const metin = (azami: number) => z.string().max(azami).prefault('');
const agirlik = z.number().int().min(0).max(100);

export const agirliklarSemasi = z.object({ maliyet: agirlik, termin: agirlik, tedarikci: agirlik, garanti: agirlik });

export const kalemSemasi = z.object({
  id: uuid,
  katalogId: uuid.nullable(),
  ad: z.string().trim().min(1, 'Kalem adı zorunlu.').max(160),
  ozellik: metin(500),
  miktar: ondalikMetinSemasi.nullable(),
  birim: z.string().trim().min(1).max(20),
  kategori: metin(60),
});

// Gönderim boşsa firma tabloya eklenmiş ama henüz sorulmamıştır (form indirilmedi, e-posta gitmedi).
// 4508: kalemIdleri firmadan istenen kalemlerdir; null eski istektir (talebin bütün kalemleri). Yazmada yoksa ya da null ise var olan
// istek seçimini korur, yeni istek bütün kalemleri kapsar; seçimli istek "hepsi"ne yazmayla dönmez. Boş dizi kuralla reddedilir.
export const TALEP_DEGISIMLERI = ['fiyat', 'termin'] as const;
export type TalepDegisimi = (typeof TALEP_DEGISIMLERI)[number];
export const teklifIstegiSemasi = z.object({
  firmaId: firmaKimligi, gonderim: tarih.nullable(), sonTarih: tarih.nullable(), kalemIdleri: z.array(uuid).max(200).nullable().optional(),
  // 4508 D5 (okuma): gönderilmiş seçimli isteğe sonradan kalem eklendi; form ya da e-posta yeniden gitmeli.
  yenidenGonderilecek: z.boolean().optional(),
  // 4508 D5 (yazma): form bu kayıtla yeniden verildi; gitmemiş kalemler bugünün gönderimini alır, ilk günler kalır. Saklanmaz.
  kalemleriGonderildi: z.literal(true).optional(),
});

// 3437 a (dilim 3a): teklif satırında istenenin yerine teklif edilen nitelikler; boş alan istenenle aynıdır. Ölçü anahtarı kartın
// ölçüsüdür (d, a, b, l ...). Sonucu sunucu kalemin kabul sınırıyla hesaplar ve yazar; gelen sonuç yok sayılır.
const alternatifNiteligi = z.string().trim().min(1).max(60).nullable();
// 3593: kartId, teklifin dayandığı alternatif kartı (kalemde işaretli set); boşsa kalemin kabul sınırı. islem gelmezse ana kartın işlemi.
export const teklifAlternatifi = z.object({
  kalite: alternatifNiteligi, durum: alternatifNiteligi, yuzey: alternatifNiteligi,
  islem: z.array(z.string().trim().min(1).max(60)).max(10).refine((l) => new Set(l).size === l.length, 'Aynı işlem iki kez yazılmış.').nullable().optional(),
  kartId: z.number().int().positive().max(2147483647).nullable().optional(),
  olcu: z.record(z.string().regex(/^[a-z][a-z0-9]{0,9}$/), z.number().positive().max(100000)).refine((o) => Object.keys(o).length <= 10, 'En çok on ölçü.'),
}).strict();
export type TeklifAlternatifi = z.output<typeof teklifAlternatifi>;
// 'talep': talepte şartlı kabul işareti; 'soru': talep eden sonradan onayladı; 'ret': talep eden reddetti (kim, ne zaman, not ile).
export const ALTERNATIF_IZINLERI = ['talep', 'soru', 'ret'] as const;
export type AlternatifIzni = (typeof ALTERNATIF_IZINLERI)[number];
// 3593 (Risk S3): teklif satırına kayıt anında dondurulan alternatif kartı sınırı (setin nitelikleri ve ana kartın o anki değerleri).
// Set ya da ana kart sonra değişse de teklif ve onaydaki kart açma bununla denetlenir. setId set silinince boşalır; sınır kalır.
const sinirAnaKarti = z.object({
  form: z.string().nullable(), kalite: z.string().nullable(), durum: z.string().nullable(), yuzey: z.string().nullable(),
  standartlar: z.array(z.string()), islemler: z.array(z.string()), olcu: z.record(z.string(), z.number()),
  // 4089: tolerans niteliğinden önce dondurulan sınırda yoktur.
  tolerans: z.string().nullable().optional(),
});
export const teklifAlternatifKarti = z.object({
  setId: z.number().int().nullable(), ad: z.string(), tur: z.enum(MUADIL_TURLERI), ozet: z.string(),
  nitelikler: z.array(z.object({
    nitelik: z.enum(SET_NITELIKLERI), kip: z.enum(SET_KIPLERI).nullable(), degerler: z.array(z.string()).nullable(),
    alt: z.number().nullable(), ust: z.number().nullable(), payAlt: z.number().nullable(), payUst: z.number().nullable(),
  })).max(20),
  ana: sinirAnaKarti,
  // 4280 D5 (karar a): kalemde işaretli olmayan, satın almanın önerdiği kart; teklif şartlı gelir, talep eden onaylayınca kaleme işaretlenir.
  oneri: z.boolean().optional(),
});
export type TeklifAlternatifKarti = z.output<typeof teklifAlternatifKarti>;
export const alternatifSonucu = z.object({
  sonuc: z.enum(ZARF_SONUCLARI), nedenler: z.array(z.string()).max(20), izin: z.enum(ALTERNATIF_IZINLERI).nullable(),
  izinKisiId: z.number().int().nullable().optional(), izinZaman: z.string().nullable().optional(), izinNotu: z.string().nullable().optional(),
  // 3437 a (dilim 3b-2): karar onaylanınca açılan (ya da bulunan) alternatif kartın numarası; yalnız sunucu yazar.
  kartNo: z.number().int().nullable().optional(),
  // 3593: alternatif kartıyla gelen teklifte dondurulan sınır; yalnız sunucu yazar.
  kart: teklifAlternatifKarti.nullable().optional(),
});
export type AlternatifSonucu = z.output<typeof alternatifSonucu>;

export const teklifSemasi = z.object({
  id: uuid,
  firmaId: firmaKimligi.nullable(),
  tedarikciAdi: metin(160),
  teklifTarihi: tarih,
  gecerlilik: tarih.nullable(),
  paraBirimi: z.enum(PARA_BIRIMLERI),
  kur: ondalikMetinSemasi.nullable(),
  iskontoYuzdesi: yuzde,
  nakliye: eksiOlmayan,
  // Tedarikçiye ödenen masraf; başkasına ödenen (ör. gümrükçü) ayrı alandadır. İkincisi boşsa eski kayıttır: masrafın kime ödendiği
  // bilinmez, tutarı ilk alandadır. Gönderilmeyen ya da boş gelen değer saklananı korur.
  digerMasraf: eksiOlmayan,
  baskaMasraf: eksiOlmayan.nullable().optional(),
  teslimSekli: metin(200),
  nakliyeDahil: z.boolean(),
  terminGun: z.number().int().min(0).max(3650).nullable(),
  vadeGun: z.number().int().min(0).max(3650),
  avansYuzdesi: yuzde,
  // Ödeme yöntemi; boş belirtilmedi. Gönderilmeyen alan saklanan değeri korur.
  odemeYontemi: z.enum(SIPARIS_ODEME_YONTEMLERI).nullable().optional(),
  garantiAy: z.number().int().min(0).max(600).nullable(),
  teknikUygun: z.boolean(),
  notlar: metin(2000),
  ilkToplam: ondalikMetinSemasi.nullable(),
  revizyon: z.number().int().min(0),
  // 3574-1 (R2): 'siparis' siparişte açılan firmanın kaydıdır; teklif sayısına, karşılaştırmaya ve analize girmez. Yalnız sunucu yazar;
  // gövdede gelen değer yok sayılır.
  kaynak: z.enum(TEKLIF_KAYNAKLARI).optional(),
  // Boş fiyat yazılmaz: o kaleme teklif verilmemiştir.
  // 1099 a: satır iskontosu (genel iskontodan önce), satır termini ve en az miktar; boş olan teklifin genel değerine düşer.
  // Gönderilmeyen alan saklanan değeri korur: bu alanları bilmeyen ekran kaydedince silinmez.
  fiyatlar: z.array(z.object({
    kalemId: uuid, birimFiyat: eksiOlmayan,
    iskontoYuzdesi: yuzde.nullable().optional(),
    terminGun: z.number().int().min(0).max(3650).nullable().optional(),
    enAzMiktar: eksiOlmayan.refine((d) => !/^0*(\.0*)?$/.test(d), 'En az miktar sıfırdan büyük olur.').nullable().optional(),
    // Kalemin kendi vadesi (0 peşin) ve teslimat türü; boş olan teklifin genelidir.
    vadeGun: z.number().int().min(0).max(3650).nullable().optional(),
    teslimSekli: z.string().trim().max(200).nullable().optional(),
    // Kademeli fiyat (2975): "eşik ve üstü -> birim fiyat"; ilk basamak satırın kendisidir, burada en çok dört ek basamak.
    basamaklar: z.array(z.object({
      esik: eksiOlmayan.refine((d) => !/^0*(\.0*)?$/.test(d), 'Basamak eşiği sıfırdan büyük olur.'),
      birimFiyat: eksiOlmayan,
    })).max(4).refine((b) => new Set(b.map((x) => Number(x.esik))).size === b.length, 'Aynı eşik iki kez yazılmaz.').optional(),
    alternatif: teklifAlternatifi.nullable().optional(),
    alternatifSonucu: alternatifSonucu.nullable().optional(),
    // 5124: teklif alındıktan sonra talep değişti; 'fiyat' yenilenmeden ya da "Eski fiyat geçerli" denmeden seçilemez, 'termin' yalnız uyarıdır.
    // Yalnız sunucu yazar; gövdede gelen değer yok sayılır.
    talepDegisimi: z.enum(TALEP_DEGISIMLERI).optional(),
  })).max(500),
});

// 3401-1 a: fiyatı göremeyen okuyucuda (yalnız satin-alma.oku) teklifin iskonto, nakliye ve diğer masraf alanı sıfır değil boş gelir;
// kayıt gövdesinde (teklifSemasi) bu alanlar dolu kalır.
export const teklifCikisSemasi = teklifSemasi.extend({
  iskontoYuzdesi: yuzde.nullable(), nakliye: eksiOlmayan.nullable(), digerMasraf: eksiOlmayan.nullable(),
});

export const VADE_BASLANGICLARI = ['teslim', 'siparis'] as const;
export type VadeBaslangici = (typeof VADE_BASLANGICLARI)[number];

// İstemci yalnız satın almanın alanlarını yazar; teslim stok mal kabulünde yazılır (SAT-37, SAT-38, SH1 a); kalite GKK gelene kadar boş.
export const TEDARIKCI_ADRESI_SINIRI = 900;
export const siparisSemasi = z.object({
  teklifId: uuid,
  siparisNo: metin(40),
  siparisTarihi: tarih.nullable(),
  beklenenTeslim: tarih.nullable(),
  // Kart 2417: vadeli ödeme teslimattan (her mal kabul kendi payıyla, varsayılan) ya da sipariş tarihinden sayılır.
  vadeBaslangici: z.enum(VADE_BASLANGICLARI).default('teslim'),
  // 3574-1: firma başlığının ayrıntıları. Gönderilmeyen alan saklanan değeri korur (bu alanları bilmeyen ekran silmez).
  teslimYeri: z.string().max(200).optional(),
  // 5580: Sipariş Emri'nde yazan tedarikçi adresi (firmanın kayıtlı adresinin o günkü metni); boş: yazılmaz.
  tedarikciAdresi: z.string().max(TEDARIKCI_ADRESI_SINIRI).optional(),
  // Tedarikçiye not sipariş metnine girer; iç not tedarikçiye gitmez.
  tedarikciNotu: z.string().max(2000).optional(),
  icNot: z.string().max(2000).optional(),
});
export const siparisSatiriSemasi = z.object({
  id: z.number().int(),
  kalemId: uuid,
  miktar: ondalikMetinSemasi,
  birim: z.string(),
  // Stoktaki mal kabulde yazılan net teslim ve son teslim günü; teslim yoksa boş.
  teslimAlinan: ondalikMetinSemasi.nullable(),
  sonTeslimTarihi: z.string().nullable(),
  // 4829: kalite kararıyla tedarikçiye iade edildiği için teslimden düşen miktar; yoksa boş. iadeBekleme: bütün mal gelmişti, yalnız iade
  // edilenin yenisi bekleniyor; bekleme bu günden sayılır. Yalnız çıkışta.
  iadeEdilen: ondalikMetinSemasi.nullable().optional(),
  iadeBekleme: z.string().nullable().optional(),
  // Kalanı aşan teslim reddedilmez; sipariş miktarını aşan kısım. Aşma yoksa boş.
  fazlaTeslim: ondalikMetinSemasi.nullable(),
  // 4827: fazlanın durumu, kabulü ve fason dönüşünde bildirilen adet; fazla yoksa boş. Yalnız çıkışta.
  fazla: fazlaOzeti.nullable().optional(),
  // 2881: sipariş anında sabitlenen parça revizyonu (fasonda uygulanacak parçanın); yoksa boş. Yalnız çıkışta.
  parcaRevizyonu: z.string().nullable().optional(),
  // 3574-1: satırın kendi termini (boşsa siparişin beklenen teslimi geçer) ve notu. Yalnız çıkışta; siparişte girilir.
  beklenenTeslim: z.string().nullable().optional(),
  notlar: z.string().optional(),
  // Satır istenen kart yerine alternatif kartla sipariş edildiyse iki kartın kodu; kart adı ve onay ayrıntısı gitmez. Emirde değişim geri
  // alınsa da kalır, çünkü gelecek mal alternatiftir. Yalnız çıkışta.
  ikame: z.object({ kod: z.string(), istenenKod: z.string() }).optional(),
});
// #205 karar 1: siparişin Logo'daki durumu; Logo'ya hiç sıraya girmemiş siparişte (bağlantıdan önce verilmiş) boş. Sunucu yazar.
export const LOGO_DURUMLARI = ['bekliyor', 'gonderildi', 'hata'] as const;
export const siparisLogoSemasi = z.object({
  durum: z.enum(LOGO_DURUMLARI),
  kayitNo: z.string().nullable(),
  hata: z.string().nullable(),
  // Logo'ya gitmiş sipariş iptal edilince Logo'daki kaydın iptali; iptal yoksa boş.
  iptalDurumu: z.enum(LOGO_DURUMLARI).nullable(),
  iptalHata: z.string().nullable(),
  // S2 b: Logo'ya gitmiş siparişin değişikliği Logo'ya düzenleme olarak gider; değişiklik yoksa boş.
  guncellemeDurumu: z.enum(LOGO_DURUMLARI).nullable(),
  guncellemeHata: z.string().nullable(),
  // "Kalanı kapat": Logo'daki siparişin teslim alınmamış kalanı kapatılır; kapatılan siparişe teslim yazılmaz. Açık siparişte boş.
  kapatmaDurumu: z.enum(LOGO_DURUMLARI).nullable(),
  kapatmaHata: z.string().nullable(),
  // 2966-1 b, 2972-1 b, 2972-2 a: "Logo'da beklet" Logo'daki siparişi öneri (kesinleşmemiş) durumuna çeker, "Logo'da serbest bırak" geri alır.
  // Yalnız Logo durumu değişir; CORE'da düzenleme ve mal kabul sürer. Hiç istenmediyse boş.
  bekletmeIstegi: z.enum(['beklet', 'serbest']).nullable(),
  bekletmeDurumu: z.enum(LOGO_DURUMLARI).nullable(),
  bekletmeHata: z.string().nullable(),
  // 4419: Logo'dan alınan sipariş; CORE Logo'ya yazmaz, satır, miktar ve fiyat Logo'da değişir (Madde 1 a).
  logodanAlindi: z.boolean(),
});
// 3574-2a: sipariş değişikliği geçmişi (değişiklik öğesi ve satırı).
export const SIPARIS_DEGISIKLIGI_ALANLARI = ['miktar', 'birim', 'birimFiyat', 'termin', 'not', 'iptal', 'vadeGun', 'kdvOrani', 'teslimYeri', 'tedarikciAdresi', 'teslimYontemi', 'teslimSekli', 'tedarikciNotu', 'icNot'] as const;
export type SiparisDegisikligiAlani = (typeof SIPARIS_DEGISIKLIGI_ALANLARI)[number];
// Değişikliğin bir alanı: önce ve sonra metin olarak (tarih ISO, sayı ondalık metin); kalem alanı satırın, başlık alanı siparişin.
// `onayaDusurur`: bu alan değişikliği tek başına onay ister (S1 a, S2 a).
export const siparisDegisikligiOgesi = z.object({
  alan: z.enum(SIPARIS_DEGISIKLIGI_ALANLARI),
  kalemId: uuid.nullable(),
  kalemAdi: z.string().nullable(),
  once: z.string().nullable(),
  sonra: z.string().nullable(),
  onayaDusurur: z.boolean(),
});
export type SiparisDegisikligiOgesi = z.output<typeof siparisDegisikligiOgesi>;
export const SIPARIS_DEGISIKLIGI_SONUCLARI = ['onaysiz', 'onaylandi', 'reddedildi', 'geri-alindi'] as const;
// Sipariş değişikliği geçmişinin bir satırı (yalnız çıkışta). Numara yalnız uygulanan değişikliğindir. Tutarlar TL, KDV hariç.
export const siparisDegisikligiSemasi = z.object({
  id: uuid,
  degisiklikNo: z.number().int().nullable(),
  sonuc: z.enum(SIPARIS_DEGISIKLIGI_SONUCLARI),
  ozet: z.array(siparisDegisikligiOgesi),
  onceTutar: ondalikMetinSemasi.nullable(),
  sonraTutar: ondalikMetinSemasi.nullable(),
  gerekce: z.string(),
  teyitKisi: z.string(),
  teyitTarihi: z.string().nullable(),
  yapanKisiId: z.number().int(),
  yapanAdi: z.string().nullable(),
  onaylayanKisiId: z.number().int().nullable(),
  onaylayanAdi: z.string().nullable(),
  // 4415 a: onaylayan ya da reddeden vekilse vekaleti verenin adı.
  vekaletenAdi: z.string().nullable().optional(),
  kararNotu: z.string(),
  dortGozsuz: z.boolean(),
  zaman: z.string(),
});
export type SiparisDegisikligi = z.output<typeof siparisDegisikligiSemasi>;
// 4217-2 D2: siparişin bağlı olduğu grup (üst belge); grupsuz siparişte boş. Eski okuyucu alanı bilmeden derlenir, bu yüzden isteğe bağlıdır.
// 4247 a: grup Logo'ya kuyruğa girince üyenin kendi Logo durumu boşalır; satırda grubun durumu gösterilir. Grup Logo'ya hiç girmediyse boş.
export const siparisGrubuLogoSemasi = z.object({ durum: z.enum(LOGO_DURUMLARI), kayitNo: z.string().nullable(), hata: z.string().nullable() });
export type SiparisGrubuLogosu = z.output<typeof siparisGrubuLogoSemasi>;
export const siparisGrubuOzetiSemasi = z.object({ id: uuid, no: z.string(), logo: siparisGrubuLogoSemasi.nullable().optional() });
// 4921 (4872 madde 17 a): sipariş onaylı olmayan tedarikçiye verildiyse o günkü değerlendirme durumu (boş: değerlendirmesi yoktu), gerekçe ve
// yazan. Gerekçe fiyat taşıyabilir: fiyat görmeyen okuyucuya boş gelir. Sunucu yazar.
export const onaysizTedarikciSemasi = z.object({
  durum: z.enum(TD_DURUMLARI).nullable(), gerekce: z.string().nullable(), kisiAdi: z.string().nullable(), zaman: z.string(),
});
export type OnaysizTedarikci = z.output<typeof onaysizTedarikciSemasi>;
export const siparisCikisSemasi = siparisSemasi.extend({
  // Sipariş kaydının sayı kimliği (grup birleştirme siparişi bununla gösterir); sunucu yazar.
  id: z.number().int().optional(),
  grup: siparisGrubuOzetiSemasi.nullable().optional(),
  // TMI'nin verdiği sipariş numarası (Sistem ayarlarındaki numara kuralı; kart #544); `siparisNo` Logo / tedarikçi numarasıdır. Sunucu yazar.
  no: z.string().nullable(),
  satirlar: z.array(siparisSatiriSemasi),
  teslimDurumu: z.enum(TESLIM_DURUMLARI),
  // 5692: kalanı kapatılan sipariş nasıl kapandı; açık ya da tam gelmiş siparişte boş. teslimDurumu her zaman gerçek teslimdir.
  kapanis: z.enum(SIPARIS_KAPANISLARI).nullable().optional(),
  // GKK sonucunun satın almadaki karşılığı; GKK kalite modülüyle gelecek (SH2 b), o zamana kadar boş.
  kalite: z.enum(KALITELER).nullable(),
  // 4046: GKK'sı ya da hatalı miktar kararı bekleyen mal kabul satırı sayısı; varken kalite boştur (karar eksikken sonuç gösterilmez).
  gkkBekleyen: z.number().int().nonnegative().optional(),
  logo: siparisLogoSemasi.nullable(),
  // 3574-2a: siparişin değişiklik numarası (0: R0, ilk hâl), KDV oranı (boş: finansın genel oranı) ve değişiklik geçmişi
  // (en yeni önce). Geçmiş fiyat taşır: fiyat görmeyen okuyucuya gelmez (S5).
  degisiklikNo: z.number().int().optional(),
  kdvOrani: z.string().nullable().optional(),
  // Sipariş gününde finansta geçerli genel oran; siparişte oran seçilmediyse Sipariş Emri bunu basar. Oran tanımsızsa boş.
  genelKdvOrani: z.string().nullable().optional(),
  degisiklikler: z.array(siparisDegisikligiSemasi).optional(),
  // 4509: teslim sonrası değerlendirme (bekliyor, son kayıt, öneri). Sunucu yazar.
  degerlendirme: siparisDegerlendirmesiSemasi.optional(),
  onaysizTedarikci: onaysizTedarikciSemasi.nullable().optional(),
});

// 4217-2 D2: aynı tedarikçinin, aynı para birimi ve projedeki siparişleri tek üst belgede (grup) toplanır; üye sipariş, satırları, teslimi ve finans bağı
// değişmez. Kimlik istemcide üretilir. Siparişler `satin_alma_siparis.id` ile gösterilir; 2..20, tekil.
export const SIPARIS_GRUBU_EN_AZ = 2;
export const SIPARIS_GRUBU_EN_COK = 20;
export const SIPARIS_GRUBU_DURUMLARI = ['acik', 'iptal'] as const;
export const siparisGrubuBirlestirGovdesi = z.object({
  id: uuid,
  siparisIdleri: z.array(z.number().int().positive().max(2147483647)).min(SIPARIS_GRUBU_EN_AZ, 'En az iki sipariş seçin.').max(SIPARIS_GRUBU_EN_COK)
    .refine((l) => new Set(l).size === l.length, 'Aynı sipariş iki kez seçilemez.'),
});
export const siparisGrubuParametresi = z.object({ id: uuid });
export const siparisGrubuAyirGovdesi = z.object({ not: z.string().trim().max(500).prefault('') });
export const siparisGrubuSemasi = z.object({
  id: uuid,
  no: z.string(),
  firmaId: firmaKimligi,
  tedarikciAdi: z.string().nullable(),
  paraBirimi: z.enum(PARA_BIRIMLERI),
  projeId: z.number().int().nullable(),
  durum: z.enum(SIPARIS_GRUBU_DURUMLARI),
  // Grubun Logo'daki durumu (tek fiş, 4217 D2b); kuyruğa girmediyse boş. Gönderilmiş ya da denenmiş grup ayrılmaz.
  logoDurumu: z.enum(['bekliyor', 'gonderildi', 'hata']).nullable(),
  logoKayitNo: z.string().nullable(),
  logoHata: z.string().nullable(),
  // 4217 D2b-2: Logo'daki grubun ayrılması (fiş iptali) sürüyor ('bekliyor') ya da Logo reddetti ('hata'); tamamlanınca grup 'iptal'.
  logoIptalDurumu: z.enum(['bekliyor', 'gonderildi', 'hata']).nullable(),
  logoIptalHata: z.string().nullable(),
  olusturanKisiId: kisiKimligi,
  olusturanAdi: z.string().nullable(),
  olusturma: zamanSemasi,
  uyeler: z.array(z.object({
    siparisId: z.number().int(), talepId: uuid, talepNo: z.string(), no: z.string().nullable(), siparisNo: z.string(),
  })),
  hareketler: z.array(z.object({ id: uuid, zaman: zamanSemasi, kisiId: kisiKimligi, kisiAdi: z.string().nullable(), metin: z.string() })),
});
export type SiparisGrubu = z.output<typeof siparisGrubuSemasi>;
export type SiparisGrubuOzeti = z.output<typeof siparisGrubuOzetiSemasi>;
export type SiparisGrubuBirlestirYazimi = z.output<typeof siparisGrubuBirlestirGovdesi>;
export type SiparisGrubuAyirYazimi = z.output<typeof siparisGrubuAyirGovdesi>;

export const kararSemasi = z.object({
  mod: z.enum(KARAR_MODLARI),
  teklifId: uuid.nullable(),
  bolunme: z.array(z.object({ kalemId: uuid, teklifId: uuid })).max(500),
  gerekce: metin(2000),
  kararVerenKisiId: kisiKimligi.nullable(),
  kararTarihi: tarih,
  ogrenilenler: metin(4000),
  // 1096 a: kur ve faiz karar onaya gönderilince sunucuda sabitlenir; istemcinin gönderdiği değer yok sayılır.
  sabitKurlar: z.array(z.object({ paraBirimi: z.enum(PARA_BIRIMLERI), kur: ondalikMetinSemasi, aylikFaizYuzdesi: ondalikMetinSemasi.nullable().optional() })).max(4),
  siparisler: z.array(siparisSemasi).max(100),
  kurKilidi: z.string().nullable().optional(),
  // Onaya gönderildiği andaki öneri (kalem -> teklif); yalnız gönderirken yazılır, sonraki kayıtta gelen değer yok sayılır. Eski kararda boştur.
  oneriler: z.array(z.object({ kalemId: uuid, teklifId: uuid })).max(500).optional(),
});

// Onay ve geçmiş yalnız eklenir: kayıtta yeni kimlikler eklenir, var olanlar değişmez; kişi ve zaman sunucunundur.
// 3696: onaylayanın karşı önerisi (kalem -> teklif ve gerekçe); yalnız ret kaydında durur, kararı değiştirmez. Talep eden görmez (açılış cevabı satın alma ve onaylayana gider).
export const onayOnerisiSemasi = z.object({
  atama: z.array(z.object({ kalemId: uuid, teklifId: uuid })).min(1).max(500),
  gerekce: metin(2000),
  // Önerilen teklifin o günkü koşulu, teklifin para biriminde: sonradan pahalanan teklifte onaylayanın gerekçesi geçmez. Eski kayıtta yoktur.
  kosullar: z.array(z.object({
    kalemId: uuid, birimFiyat: ondalikMetinSemasi, paraBirimi: z.enum(PARA_BIRIMLERI), masraf: ondalikMetinSemasi, vadeGun: z.number().int().min(0).max(3650), avansYuzdesi: ondalikMetinSemasi,
  })).max(500).optional(),
});
export const onaySemasi = z.object({
  id: uuid,
  zaman: z.string(),
  kisiId: kisiKimligi.nullable(),
  kisiAdi: z.string().nullable(),
  sonuc: z.enum(['onay', 'ret']),
  dortGozsuz: z.boolean(),
  notlar: metin(2000),
  oneri: onayOnerisiSemasi.nullish(),
  // 4415 a: vekil verdiyse vekaleti verenin adı ("vekaleten X adına"); kendi adına verilende boş. Eski okuyucu için isteğe bağlı.
  vekaletenAdi: z.string().nullable().optional(),
});
// 4416 a: talep onayı defteri (gönderim, onay, ret; sıra kimlikle). Son kayıt talebin onaydaki hâlidir. Yalnız çıkışta.
export const TALEP_ONAYI_TURLERI = ['gonder', 'onay', 'ret'] as const;
export const talepOnayiSemasi = z.object({
  id: z.number().int(), tur: z.enum(TALEP_ONAYI_TURLERI), zaman: z.string(), kisiId: kisiKimligi, kisiAdi: z.string().nullable(), notlar: z.string(),
  vekaletenAdi: z.string().nullable(),
  // 4577: dört göz kapalıyken talebi açan ya da talep eden kendi talebini onayladı. Eski sunucu göndermez.
  dortGozsuz: z.boolean().optional(),
  // 5124: onayın kaldırılması ('kaldirma') ya da onaysız talepte içerik kaydı ('duzenleme'); ikisi de deftere ret satırı olarak girer.
  onayKaldirma: z.enum(['kaldirma', 'duzenleme']).optional(),
  // 1. onay (planlama): gönderim satırında bekliyor ya da verildi, ret satırında 1. onayda reddedildi. Boş: 1. onay istenmedi.
  asama: z.enum(['planlama_bekliyor', 'planlama']).optional(),
});
export type TalepOnayi = z.output<typeof talepOnayiSemasi>;
// 5124: onaylanmış talebin onayı gerekçeyle kaldırılır; talep bütün alanlarıyla düzenlenir ve yeniden onaya gider.
export const onayiKaldirGovdesi = z.object({ gerekce: z.string().trim().min(1, 'Gerekçe yazın.').max(900), ...beklenenSurum });
export type OnayiKaldirYazimi = z.output<typeof onayiKaldirGovdesi>;
// 5124: talep değiştikten sonra firmanın eski fiyatının geçerli olduğu bildirilir; seçilen kalemlerin işareti kalkar.
export const fiyatGecerliGovdesi = z.object({ kalemIdleri: z.array(uuid).min(1).max(200), ...beklenenSurum });
export type FiyatGecerliYazimi = z.output<typeof fiyatGecerliGovdesi>;
const onayKarari = { sonuc: z.enum(['onay', 'ret']), notlar: metin(1000), ...beklenenSurum };
export const kararOnayiGovdesi = z.object(onayKarari);
export type KararOnayiYazimi = z.output<typeof kararOnayiGovdesi>;
// asama: hangi onayın verildiği. Yazılmazsa 2. onaydır; talep 1. onayı bekliyorsa reddedilir (açık kalmış eski sekme).
export const talepOnayiKararGovdesi = z.object({ ...onayKarari, asama: z.enum(['planlama', 'onay']).optional() });
// 4441 a madde 7: Teklif Talep Formu "Düzenle" panelindeki kalem bilgisi; boş metin ve boş tarih alanı temizler. Gelmeyen kalem değişmez.
export const kalemFormBilgileriGovdesi = z.object({
  kalemler: z.array(z.object({ kalemId: uuid, istenenTeslim: tarih.nullable(), aciklama: z.string().trim().max(500, 'Açıklama en çok 500 karakter.') })).min(1).max(200),
  ...beklenenSurum,
});
export type KalemFormBilgileriYazimi = z.output<typeof kalemFormBilgileriGovdesi>;
export type TalepOnayiKararYazimi = z.output<typeof talepOnayiKararGovdesi>;
// 4661 a: kayıtlı olmayan tedarikçinin teklifi kayıtlı firmaya bağlanır (teklifin fiyatı, vadesi ve eki aynı kalır).
export const teklifFirmasiBaglaGovdesi = z.object({ firmaId: z.number().int().positive(), ...beklenenSurum });
export type TeklifFirmasiBaglaYazimi = z.output<typeof teklifFirmasiBaglaGovdesi>;
export const onayaGonderGovdesi = z.object({ ...beklenenSurum });
export const hareketSemasi = z.object({
  id: uuid,
  zaman: z.string(),
  kisiId: kisiKimligi.nullable(),
  kisiAdi: z.string().nullable(),
  metin: z.string().trim().min(1).max(1000),
});
export const senaryoSemasi = z.object({
  id: uuid,
  ad: z.string().trim().min(1).max(80),
  kisiId: kisiKimligi.nullable(),
  kisiAdi: z.string().nullable(),
  olusturma: z.string(),
  paylar: z.array(z.object({ kalemId: uuid, teklifId: uuid, miktar: eksiOlmayan })).max(5000),
  dengeler: z.array(z.object({ kalemId: uuid, denge: ondalikMetinSemasi.nullable() })).max(500),
});

const projeSecenegiSemasi = z.object({ id: z.number().int(), kod: z.string(), ad: z.string() });

const talepAlanlari = {
  id: uuid,
  baslik: z.string().trim().min(1, 'Başlık zorunlu.').max(160),
  birim: z.string().max(60).nullable(),
  talepEdenKisiId: kisiKimligi.nullable(),
  oncelik: z.enum(ONCELIKLER),
  ihtiyacTarihi: tarih.nullable(),
  notlar: metin(4000),
  durum: z.enum(TALEP_DURUMLARI),
  iptalNedeni: metin(500),
  // Talebin açıldığı üretim emri; yalnız açık (planlı ya da başlamış) emir seçilir. Boş: emre bağlı değil.
  uretimEmriId: z.number().int().positive().max(2147483647).nullable().prefault(null),
  // 2611 a: emre bağlı olmayan talebin projesi; alımın bedeli proje maliyetine gider. Emirli talepte boştur (proje emirden gelir).
  // Gelmeyen alan kayıttaki projeyi korur: alanı bilmeyen istemci kaydederken projeyi silmez.
  projeId: z.number().int().positive().max(2147483647).nullable().optional(),
  // 4543 a: talebin kategorisi; ayardaki listeden seçilir ya da serbest yazılır, davranış taşımaz. Boş metin boştur; gelmeyen alan
  // kayıttakini korur.
  kategori: z.string().trim().max(60).transform((x) => x || null).nullable().optional(),
  agirliklar: agirliklarSemasi.nullable(),
  kalemler: z.array(kalemSemasi).max(200),
  teklifIstekleri: z.array(teklifIstegiSemasi).max(50),
  teklifler: z.array(teklifSemasi).max(30),
  karar: kararSemasi.nullable(),
  onaylar: z.array(onaySemasi).max(200),
  hareketler: z.array(hareketSemasi).max(2000),
  senaryolar: z.array(senaryoSemasi).max(30),
};

// Komut gövdesi: istemcinin bütünü. Sunucunun verdiği alanlar (no, olusturma, ad alanları) gövdede yok sayılır.
export const talepGovdesi = z.object(talepAlanlari);
export const talepKaydetGovdesi = z.object({ ...talepAlanlari, ...beklenenSurum });
export const talepSilGovdesi = z.object(beklenenSurum);
// 2413 a: elle durum değiştirme yalnız "İptali geri al"dır. Talep iptalden önceki durumuna döner; gerekçe zorunlu, talebin hareketine yazılır.
// 2414 a: kimlik birleşik talebin, istemcide üretilir. Kaynaklar tekildir (K7).
export const talepBirlestirGovdesi = z.object({
  id: uuid,
  talepIdleri: z.array(uuid).min(2, 'En az iki talep seçin.').max(20).refine((l) => new Set(l).size === l.length, 'Aynı talep iki kez seçilemez.'),
});
// Boş liste: bütün kaynaklar ayrılır.
export const talepAyirGovdesi = z.object({ talepIdleri: z.array(uuid).min(1).max(20).optional(), ...beklenenSurum });
// 3590 (P1, S1): seçilen kalemler bu kararla onaya gider; kalanlar teklif fiyatlarıyla yeni talebe ayrılır (tek işlem). Kimlik istemcide üretilir.
export const parcaliOnayaGonderGovdesi = z.object({
  ayrilanTalepId: uuid,
  kalanKalemIdleri: z.array(uuid).min(1, 'Ayrılacak kalem seçin.').max(200).refine((l) => new Set(l).size === l.length, 'Aynı kalem iki kez seçilemez.'),
  karar: kararSemasi,
  ...beklenenSurum,
});
// Onaylayan kalemlerin bir kısmını onaylar; kalanlar notla ve seçimleriyle satın almaya döner (tek işlem).
export const kismiOnayGovdesi = z.object({
  ayrilanTalepId: uuid,
  donenKalemIdleri: z.array(uuid).min(1, 'Geri dönecek kalem seçin.').max(200).refine((l) => new Set(l).size === l.length, 'Aynı kalem iki kez seçilemez.'),
  notlar: metin(1000).refine((x) => x.trim() !== '', 'Geri dönen kalemler için neden yazın.'),
  ...beklenenSurum,
});

export const iptaliGeriAlGovdesi = z.object({ gerekce: z.string().trim().min(1, 'Gerekçe zorunlu.').max(500), ...beklenenSurum });
// Borç 36: siparişi verilmiş kalemin miktarı ya da birimi onay yetkilisince, gerekçeyle değişir; değişiklik talebin hareketine yazılır.
export const siparisKalemiDegistirGovdesi = z.object({
  kalemId: uuid,
  miktar: ondalikMetinSemasi.refine((d) => !d.startsWith('-') && Number(d) > 0, 'Miktar sıfırdan büyük olur.'),
  birim: z.string().trim().min(1).max(20),
  gerekce: z.string().trim().min(1, 'Gerekçe zorunlu.').max(500),
  ...beklenenSurum,
});
// 3574-1: sipariş verme tek komuttur. Her pay bir kalemin bir firmaya giden miktarıdır; aynı kalem birden çok firmaya bölünebilir.
// Var olan teklifin firması tekliften gelir; `yeniFirma` siparişte eklenen firmadır (sunucu 'siparis' kaynaklı kayıt açar).
// S1 a (22.11): onaylı tutarı aşan ya da onaylı kararda olmayan firmaya giden sipariş uygulanmaz, onaya düşer; gerekçe o zaman zorunlu.
const pozitifMiktar = ondalikMetinSemasi.refine((d) => !d.startsWith('-') && Number(d) > 0, 'Miktar sıfırdan büyük olur.');
export const KDV_ORANI_DESENI = /^\d{1,3}(\.\d{1,2})?$/;
export const siparisVerGovdesi = z.object({
  siparisler: z.array(z.object({
    teklifId: uuid,
    yeniFirma: z.object({
      firmaId: firmaKimligi,
      paraBirimi: z.enum(PARA_BIRIMLERI),
      vadeGun: z.number().int().min(0).max(3650).prefault(0),
      terminGun: z.number().int().min(0).max(3650).nullable().prefault(null),
    }).nullable().prefault(null),
    siparisNo: metin(40),
    siparisTarihi: tarih,
    beklenenTeslim: tarih,
    vadeBaslangici: z.enum(VADE_BASLANGICLARI).default('teslim'),
    teslimYeri: metin(200),
    tedarikciAdresi: metin(TEDARIKCI_ADRESI_SINIRI),
    tedarikciNotu: metin(2000),
    icNot: metin(2000),
    // 4467 D3: sipariş verilirken seçilen KDV oranı (sipariş günündeki geçerli oranlardan); null: o günün genel oranı (bugünkü davranış).
    kdvOrani: z.string().regex(KDV_ORANI_DESENI, 'KDV oranı geçersiz.').nullable().prefault(null),
    // 4467 D6: teklifin ticari koşulu siparişte değişir ve teklife yazılır (sipariş değişikliğiyle aynı yol, 3574-2a); null: teklifteki gibi.
    // Yalnız teklifli firmada; başka firmada koşul yeniFirma'dadır.
    kosul: z.object({
      avansYuzdesi: yuzde, vadeGun: z.number().int().min(0).max(3650), iskontoYuzdesi: yuzde, nakliye: eksiOlmayan, nakliyeDahil: z.boolean(), teslimSekli: metin(200),
    }).nullable().prefault(null),
    // 4921 (4872 madde 17 a): onaylı olmayan ya da değerlendirmesi olmayan tedarikçide zorunlu (sunucu denetler); ötekilerde yok sayılır.
    tedarikciGerekcesi: z.string().trim().max(500).prefault(''),
  })).min(1).max(30),
  paylar: z.array(z.object({
    kalemId: uuid,
    teklifId: uuid,
    miktar: pozitifMiktar,
    birimFiyat: eksiOlmayan,
    beklenenTeslim: tarih.nullable().prefault(null),
    notlar: metin(500),
  })).min(1).max(500),
  gerekce: z.string().trim().max(500).prefault(''),
  // Kartı olmayan kaleme ekranın eşlediği katalog kaydı (bugünkü "sipariş verilince kataloğa bağla"); kartlı kalemde yok sayılır.
  kartBaglari: z.array(z.object({ kalemId: uuid, katalogId: uuid })).max(200).prefault([]),
  ...beklenenSurum,
});
// Onaya düşen siparişin kararı: onay uygular (yeniden doğrulanır), ret öneriyi kaldırır. Dört göz ve onay kademesi geçerlidir (R5).
export const siparisOnerisiKararGovdesi = z.object({
  sonuc: z.enum(['onay', 'ret']),
  notlar: z.string().trim().max(500).prefault(''),
  ...beklenenSurum,
});
// 3574-2a: verilmiş siparişin değişikliği. Gövde siparişin bütün satırlarını istenen son hâliyle taşır (eksik satır kabul edilmez);
// sunucu eskiyle kıyaslar, sınıflar (onaysız / onaya düşer) ve kilitleri denetler. Gerekçe her değişiklikte zorunlu.
export const siparisDegistirGovdesi = z.object({
  teklifId: uuid,
  satirlar: z.array(z.object({
    kalemId: uuid,
    miktar: pozitifMiktar,
    birim: z.string().trim().min(1, 'Birim yazın.').max(20),
    birimFiyat: eksiOlmayan,
    beklenenTeslim: tarih.nullable().prefault(null),
    notlar: metin(500),
    // Kalemin kendi vadesi ve teslimat türü; gönderilmeyen değişmez, boş gelen teklifin geneline döner.
    vadeGun: z.number().int().min(0).max(3650).nullable().optional(),
    teslimSekli: z.string().trim().max(200).nullable().optional(),
    // Satırı iptal et: teslimi olmayan satır siparişten çıkar, teslimi olan teslim alınana iner (kalan kapanır).
    iptal: z.boolean().prefault(false),
  })).min(1).max(500),
  baslik: z.object({
    vadeGun: z.number().int().min(0).max(3650),
    kdvOrani: z.string().regex(KDV_ORANI_DESENI, 'KDV oranı geçersiz.').nullable(),
    teslimYeri: metin(200),
    // 5580: gönderilmezse değişmez (alanı bilmeyen eski ekran ve bekleyen eski öneri).
    tedarikciAdresi: z.string().trim().max(TEDARIKCI_ADRESI_SINIRI).optional(),
    // 4811: gönderilmezse şekil değişmez (alanı bilmeyen eski ekran ve bekleyen eski öneri).
    teslimSekli: z.string().trim().max(200).optional(),
    // Talebin teslim yöntemi: şekille aynı kayıtta yazılır ki onay beklerken ya da reddedilince ikisi ayrılmasın. Gönderilmezse değişmez.
    teslimYontemi: z.enum(TESLIM_YONTEMLERI).optional(),
    tedarikciNotu: metin(2000),
    icNot: metin(2000),
  }),
  gerekce: z.string().trim().min(1, 'Gerekçe zorunlu.').max(500),
  // Tedarikçi teyidi (kim, nasıl) ve tarihi isteğe bağlı.
  teyitKisi: metin(200),
  teyitTarihi: tarih.nullable().prefault(null),
  ...beklenenSurum,
});
// 4467 D3: sipariş penceresinin KDV seçimi; oranlar o günün geçerli KDV oranlarıdır (finans), genel varsayılandır.
export const kdvSecenekleriSorgusu = z.object({ tarih });
export const kdvSecenekleriCevabi = z.object({ genel: z.string().nullable(), oranlar: z.array(z.string()) });
export type KdvSecenekleriCevabi = z.output<typeof kdvSecenekleriCevabi>;
export const SIPARIS_ONERISI_TURLERI = ['siparis-ver', 'siparis-degistir'] as const;
// Onay bekleyen sipariş önerisi (yalnız çıkışta). Tutarlar TL, KDV hariç; hesaplanamayan boş.
// 3574-2a: öneri sipariş verme (`govde`) ya da sipariş değişikliğidir (`degisiklik`); ikisinden yalnız biri dolu.
export const siparisOnerisiSemasi = z.object({
  tur: z.enum(SIPARIS_ONERISI_TURLERI).prefault('siparis-ver'),
  onayliTutar: ondalikMetinSemasi.nullable(),
  yeniTutar: ondalikMetinSemasi.nullable(),
  yeniFirmalar: z.array(z.string()),
  gerekce: z.string(),
  onerenKisiId: z.number().int(),
  onerenAdi: z.string().nullable(),
  zaman: z.string(),
  govde: siparisVerGovdesi.omit({ surum: true }).nullable(),
  degisiklik: z.object({
    teklifId: uuid,
    // Bekleyen paketteki her değişiklik (onaya düşüren de, izli olan da): onaylayan bilmediği değişikliği onaylamaz (Arayüz Y3).
    ozet: z.array(siparisDegisikligiOgesi),
    onayNedenleri: z.array(z.string()),
    teyitKisi: z.string(),
    teyitTarihi: z.string().nullable(),
    // Önerinin uygulanırsa alacağı numara (gösterim; numara onayda verilir).
    degisiklikNo: z.number().int(),
  }).nullable().prefault(null),
  // 4947: sipariş ya da değişiklik bütçeyi aştığı için onaya düştüyse aşan birim ve kalem (tutarsız); onu bütçe onay yetkisi olan onaylar.
  butceAsimi: z.string().nullable().prefault(null),
});
// Bekleyen sipariş değişikliğini yalnız öneren geri çeker (S8).
export const siparisOnerisiGeriAlGovdesi = z.object({ ...beklenenSurum });
// Logo'ya gitmiş siparişin kalanı satın almacının komutuyla, gerekçeyle kapatılır; gerekçe talebin hareketine yazılır.
// "Biz alacağız" seçilen talebin siparişi sevkiyat bekleme listesine alım olarak düşer (kart #1310).
export const teslimYontemiGovdesi = z.object({ teslimYontemi: z.enum(TESLIM_YONTEMLERI).nullable(), ...beklenenSurum });
export const siparisLogoBekletGovdesi = z.object({
  teklifId: uuid,
  istek: z.enum(['beklet', 'serbest']),
  ...beklenenSurum,
});
export const siparisKapatGovdesi = z.object({
  teklifId: uuid,
  gerekce: z.string().trim().min(1, 'Gerekçe zorunlu.').max(500),
  ...beklenenSurum,
});

// Kart #1124: siparişin ödeme planı (finansın beklenen ödemesi) ve takip satırları. Plan siparişe çevrilirken tekliften dolar
// (avans sipariş tarihinde, kalan beklenen teslim + vade gününde); satın almacı tarih, tutar ve ödeme şeklini değiştirir.
export const ODEME_PLANI_TURLERI = ['avans', 'vade'] as const;
export const odemePlaniSatiri = z.object({
  tur: z.enum(ODEME_PLANI_TURLERI),
  vade: tarih,
  yontem: z.enum(SIPARIS_ODEME_YONTEMLERI),
  tutar: ondalikMetinSemasi.refine((t) => /^\d{1,16}(\.\d{1,2})?$/.test(t) && Number(t) > 0, 'Tutar sıfırdan büyük, en çok iki ondalıklı olur.'),
});
export const odemePlaniGovdesi = z.object({
  teklifId: uuid,
  satirlar: z.array(odemePlaniSatiri).min(1, 'Ödeme planında en az bir satır olur.').max(12),
  // 2132-7: siparişin KDV oranı (plan KDV dahildir). Gelmezse siparişteki seçim değişmez.
  kdvOrani: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, 'KDV oranı geçersiz.').optional(),
  ...beklenenSurum,
});
// 4708: siparişin bağlı olduğu fason adımların gidiş ve dönüşleri. Hareket siparişe değil adıma yazılır: bir adımın birden çok siparişi varsa
// sayılar adımın toplamıdır (`siparisSayisi`). firmada yalnız açık adımda sayılır; kapanan adımda dönmeyen adet `donmeyen`dir.
export const siparisFasonuSemasi = z.object({
  adimlar: z.array(z.object({
    isEmriId: z.number().int(), emirNo: z.string().nullable(), opNo: z.number().int().nullable(), ad: z.string().nullable(), acik: z.boolean(),
    siparisSayisi: z.number().int(), teslimYeri: z.string().nullable(), kaynaktaMuayene: z.boolean(),
    // 4827: gönderilebilenden fazla giden; yalnız varken gelir.
    gidisFazlasi: fasonGidisFazlasi.optional(),
  })),
  // Siparişin fasona bağlı satırlarının adedi; birimi adet olmayan satır varsa null.
  siparisAdedi: z.number().int().nullable(),
  giden: z.number().int(), donen: z.number().int(), hurda: z.number().int(), depoda: z.number().int(), firmada: z.number().int(), donmeyen: z.number().int(),
  hareketler: z.array(z.object({
    anahtar: z.string(), isEmriId: z.number().int(), tarih, yon: z.enum(['gidis', 'gidis-duzeltme', 'donus', 'aktarim']),
    // Düzeltmede eksi; gidişte dönüş alanları, dönüşte gidiş alanı null.
    giden: z.number().int().nullable(), donen: z.number().int().nullable(), hurda: z.number().int().nullable(), depoda: z.number().int(),
    firmadaKalan: z.number().int(), belgeNo: z.string().nullable(), kisiAdi: z.string().nullable(), gerekce: z.string().nullable(),
  })),
});
export type SiparisFasonu = z.output<typeof siparisFasonuSemasi>;
export const siparisTakibiCevabi = z.object({
  siparisler: z.array(z.object({
    teklifId: uuid,
    // Stok mal kabulündeki irsaliyeyi sipariş satırından okumak için (GET /stok/siparis-irsaliyeleri).
    satirIdleri: z.array(z.number().int()),
    paraBirimi: z.string(),
    // 2132-7: planın KDV oranı (elle seçilmediyse finansın genel oranı; finansta geçerli oran yoksa boş) ve seçilebilecek oranlar.
    kdvOrani: z.string().nullable(),
    kdvElle: z.boolean(),
    kdvSecenekleri: z.array(z.string()),
    odemePlani: z.array(odemePlaniSatiri),
    // Bağlı alış faturaları (finansta girilir); tutar gelmez (FNS-48).
    faturalar: z.array(z.object({ belgeNo: z.string().nullable(), belgeTarihi: tarih, vade: tarih })),
    // 4708: fason adıma bağlı olmayan siparişte null; eski ekran fikstürleri için isteğe bağlı.
    fason: siparisFasonuSemasi.nullable().optional(),
  })),
});
export type OdemePlaniSatiri = z.output<typeof odemePlaniSatiri>;
export type OdemePlaniYazimi = z.output<typeof odemePlaniGovdesi>;
export type SiparisTakibiCevabi = z.output<typeof siparisTakibiCevabi>;

// Karar verenin adı yalnız çıkışta: kişi sunucunun verdiği alandır, gövdede gelmez (B-001).
// Kur kilidinin zamanı sunucunundur (1096 a); kilitsiz kararda (eski akış) boş.
export const kararCikisSemasi = kararSemasi.extend({ siparisler: z.array(siparisCikisSemasi), kararVerenAdi: z.string().nullable() });

// 2429: hizmet kaleminin bağları (uygulanan parça, fason adımı) yalnız çıkışta; kayıt gövdesi taşımaz, bağ hızlı açılışta yazılır.
// Silinmiş kart ya da iş emri numarasıyla gelir (ad boş). Talep eden firmayı görmez (firma boş).
export const kalemBagiCikisSemasi = z.object({
  kalemId: uuid,
  // 2881: revizyon, parçanın o anki yürürlükteki revizyonu (teklif isteme metni); yoksa alan gelmez.
  uygulanan: z.object({ no: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), revizyon: z.string().nullable().optional() }).nullable(),
  fason: z.object({
    isEmriId: z.number().int(), uretimEmriId: z.number().int().nullable(), emirNo: z.string().nullable(), opNo: z.number().int().nullable(),
    adim: z.string().nullable(), firmaId: z.number().int().nullable(), firmaAdi: z.string().nullable(),
    // 5314: iş emrine sabitlenen şartnameler, tedarikçi belgesine basılacak metinle; şartnamesiz adımda ve talep edende alan gelmez.
    sartnameler: z.array(z.object({ ad: z.string(), ayrinti: z.array(z.string()) })).optional(),
    // 5455: hizmete giden parçanın statüsü ve durumu; iç bilgidir, tedarikçi belgesine basılmaz.
    parcaHali: fasonParcaHaliSemasi.optional(),
  }).nullable(),
});
export type KalemSartnamesi = NonNullable<NonNullable<z.output<typeof kalemBagiCikisSemasi>['fason']>['sartnameler']>[number];
export type KalemBagiCikisi = z.output<typeof kalemBagiCikisSemasi>;
// 2414 a: birleştirilmiş kaynak talep, birleşik talebi gösterir; birleşik talep kaynaklarını alt dal olarak taşır. Yalnız çıkışta.
export const birlesmeSemasi = z.object({ talepId: uuid, no: z.string(), durum: z.enum(TALEP_DURUMLARI) });
// 2876 (2871-1 b): güncelleme grubu: kök talep ve ona bağlı güncelleme talepleri (kök önce, açılış sırasıyla). Yalnız çıkışta, grup varsa.
// 3121: satın alma tablolarında ayrı sütun olan kart alanları; boş alan null.
// 3593: talep kaleminde işaretli alternatif kartı. Ad, tür ve özet işaretlendiği andaki hâlidir; kart sonra değişse de talep böyle kalır
// (kaldırılan kartta setId boştur).
export const kalemAlternatifKartiSemasi = z.object({
  setId: z.number().int().nullable(), ad: z.string(), tur: z.enum(MUADIL_TURLERI), ozet: z.string(),
});
export type KalemAlternatifKarti = z.output<typeof kalemAlternatifKartiSemasi>;
const alternatifKartiNolari = z.array(z.number().int().positive().max(2147483647)).max(20)
  .refine((l) => new Set(l).size === l.length, 'Aynı alternatif kartı iki kez işaretlenmiş.');
const malzemeOzelligiAlanlari = {
  kalite: z.string().nullable(), durum: z.string().nullable(), islem: z.string().nullable(), olcu: z.string().nullable(),
  // 3133: kartın açıklaması ve föydeki ayrıntılar (boş alan yazılmaz).
  aciklama: z.string().nullable(), ayrinti: z.array(z.object({ ad: z.string(), deger: z.string() })),
  // 3706-2: hizmet, sarf ve demirbaş kartının türe özel alanları (ekran föy satırlarını bundan kurar) ve satın almanın iç alanları
  // (en az sipariş, tercih edilen tedarikçi, kart notu; tedarikçiye giden forma girmez). İsteğe bağlı: yalnız çıkışta.
  kart: z.object({
    tur: z.string(), g: z.record(z.string(), z.unknown()),
    com: z.object({ ad: z.string().nullable(), kod: z.string().nullable(), birim: z.string().nullable(), sertifika: z.array(z.string()) }),
  }).optional(),
  ic: z.array(z.object({ ad: z.string(), deger: z.string() })).optional(),
  // 4550: kartın dolu Açıklama 1-3 alanları ve stok kodu (teklif formu); eski kopyada yok.
  aciklamalar: z.array(z.string()).optional(), kod: z.string().nullable().optional(),
};
// 3590 (S9): talebin ayrıldığı talep ve ondan ayrılanlar; tutar taşımaz.
export const ayrilmaSemasi = z.object({
  ayrildigi: z.object({ id: uuid, no: z.string() }).nullable(),
  ayrilanlar: z.array(z.object({ id: uuid, no: z.string(), kalemSayisi: z.number().int() })),
});
// kapanis: üyenin gelmeyen malı kapatıldıysa (5692); durum yine teslim_alindi görünür, metin kapanışı yazar.
export const guncellemeGrubuSemasi = z.array(z.object({ id: uuid, no: z.string(), durum: z.enum(TALEP_DURUMLARI), kok: z.boolean(), kapanis: z.enum(SIPARIS_KAPANISLARI).optional() }));
export const talepKaynagiSemasi = z.object({
  talepId: uuid, no: z.string(), talepEdenAdi: z.string().nullable(), kalemIdleri: z.array(uuid), ihtiyacTarihi: z.string().nullable(),
  // V4 a: kalemin harcaması bu birime yazılır; boşsa birleşik talebin birimine.
  birim: z.string().nullable(),
  // 2624 b: kaynağın üretim emri; birleşik talepte kaynaktan gelen kalem bu emre bağlı kalır (mal kabulde emre ayrılır).
  uretimEmriNo: z.string().nullable(),
});
export type TalepKaynagi = z.output<typeof talepKaynagiSemasi>;
// 4658 D2: "Düzenlemeye aç" ile kalkan siparişin izi; Logo'daki kaydın iptali bu satırdan gider. Tutar fiyat görmeyen okuyucuya gelmez (null).
export const iptalEdilenSiparisSemasi = z.object({
  no: z.string().nullable(), tedarikciAdi: z.string(), paraBirimi: z.string(), tutar: z.string().nullable(), satirSayisi: z.number().int().nonnegative(),
  logoKayitNo: z.string().nullable(), logoIptalDurumu: z.enum(['bekliyor', 'gonderildi', 'hata']).nullable(), logoIptalHata: z.string().nullable(),
  gerekce: z.string(), kisiAdi: z.string().nullable(), zaman: z.string(),
});
export type IptalEdilenSiparis = z.output<typeof iptalEdilenSiparisSemasi>;
export const TALEP_SEBEPLERI = ['elle', 'fason', 'plan', 'siparis', 'emir'] as const;
export const talepSemasi = z.object({
  ...talepAlanlari,
  // 4708: siparişin sebebi talebinin sebebidir (talebimSemasi.sebep ile aynı kural). Yalnız çıkışta.
  sebep: z.enum(TALEP_SEBEPLERI).optional(),
  // 4658 D2: yalnız çıkışta; uyarı, önceki siparişin Logo iptali beklerken ya da hatadayken dolar (yeni sipariş Logo'ya gitmez).
  iptalEdilenSiparisler: z.array(iptalEdilenSiparisSemasi).optional(),
  siparisIptalUyarisi: z.string().nullable().optional(),
  // 4898: süren talepte üretim emri iptal edilen kalemler; yoksa alan gelmez. Yalnız çıkışta.
  iptalEmirler: z.array(z.object({ kalemId: uuid, emirNo: z.string() })).optional(),
  // İptal emirli talepte emre bağlı bütün kalemler ("1/3 kalem" sayısının paydası). Yalnız çıkışta.
  emirliKalemler: z.array(uuid).optional(),
  // 5692: siparişteki talepte kalemin üretim emri; "Kalanı kapat" penceresi hangi işin malsız kalacağını buradan yazar. Yalnız çıkışta.
  kalemEmirleri: z.array(z.object({ kalemId: uuid, emirNo: z.string(), hal: z.enum(['acik', 'bitti', 'iptal']) })).optional(),
  teklifler: z.array(teklifCikisSemasi).max(30),
  talepOnaylari: z.array(talepOnayiSemasi).max(500).optional(),
  // 4420 E2: hesaplanan statü (TALEP_STATULERI). Yalnız çıkışta.
  statu: z.enum(TALEP_STATULERI).optional(),
  // Siparişler listesinin "Onaylayan" sütunu: teklif başına yürürlükteki onaylar, yeniden eskiye; tutar, not ve gerekçe taşımaz. Yalnız çıkışta.
  siparisOnaylari: z.array(z.object({ teklifId: uuid, onaylar: kayitOnaylariSemasi })).optional(),
  // 3571: talebin çizim sayısı (ilk tabloda talep numarasının yanında ataç).
  cizimSayisi: z.number().int().nonnegative().optional(),
  // 4414: ilk teklif isteğinde verilen RFQ numarası (ayar satin-alma.rfq-no); yalnız çıkışta, teklif istenmemiş ya da eski talepte null.
  rfqNo: z.string().nullable().optional(),
  // 5050: talep Logo'dan alınarak açıldı (talep fişi ya da satın alma siparişi). Yalnız çıkışta.
  logodanAlindi: z.boolean().optional(),
  birlesme: birlesmeSemasi.nullable().optional(),
  kaynaklar: z.array(talepKaynagiSemasi).optional(),
  guncellemeGrubu: guncellemeGrubuSemasi.optional(),
  ayrilma: ayrilmaSemasi.optional(),
  kalemBaglari: z.array(kalemBagiCikisSemasi).optional(),
  // 3100: kalemin yaklaşık karşılığı (kg ile stok birimi ya da kg stoklu kartta parça); hesaplanamayan kalem listede yoktur. Yalnız çıkışta.
  kalemKarsiliklari: z.array(z.object({ kalemId: uuid, miktar: z.string(), birim: z.string() })).optional(),
  // 3121: kalemin kartından kalite, durum, işlem ve ölçü (ayrı sütunlar); kartsız kalem listede yoktur. Yalnız çıkışta.
  kalemOzellikleri: z.array(z.object({ kalemId: uuid, ...malzemeOzelligiAlanlari })).optional(),
  // 3696: kalemin kendi istenen termini (yalnız talepten farklıysa dolar; 3462 a); listede olmayan kalem talebin terminini taşır. Yalnız çıkışta.
  kalemTerminleri: z.array(z.object({ kalemId: uuid, ihtiyacTarihi: z.string() })).optional(),
  // 4441 a madde 7: teklif formunda kalemin istenen teslim günü ve forma özel açıklaması; ikisi de boş kalem listede yoktur. Yalnız çıkışta.
  kalemFormBilgileri: z.array(z.object({ kalemId: uuid, istenenTeslim: z.string().nullable(), aciklama: z.string().nullable() })).optional(),
  // 3593: kalemde talep edenin işaretlediği alternatif kartları (işaretlendiği hâliyle); işaretsiz kalem listede yoktur. Yalnız çıkışta.
  kalemAlternatifleri: z.array(z.object({ kalemId: uuid, kartlar: z.array(kalemAlternatifKartiSemasi) })).optional(),
  // 3121 (1105 a): sipariş satırında değerler siparişteki kart kopyasındandır; eski kopyada işlem ve ölçü kaydedilmemişse `kayitsiz`.
  // 5637: kod ve ad sipariş anındaki karttandır (alternatifle verilen satırda alternatif kart); eski kopyada ikisi de yoktur.
  siparisOzellikleri: z.array(z.object({ kalemId: uuid, teklifId: uuid, ...malzemeOzelligiAlanlari, ad: z.string().nullable().optional(), kayitsiz: z.boolean() })).optional(),
  // Yalnız talep edenin görünümünde (SAT-53 b): kararın seçtiği tedarikçiler; karar yoksa boş. Teklif ve fiyat taşımaz.
  secilenTedarikciler: z.array(z.object({ firmaId: z.number().int().nullable(), ad: z.string() })).optional(),
  karar: kararCikisSemasi.nullable(),
  // 3574-1: onay bekleyen sipariş (S1 a); yoksa boş. Fiyat görmeyen okuyucuya gelmez.
  siparisOnerisi: siparisOnerisiSemasi.nullable().optional(),
  teslimYontemi: z.enum(TESLIM_YONTEMLERI).nullable(),
  no: z.string(),
  uretimEmriNo: z.string().nullable(),
  proje: projeSecenegiSemasi.nullable().optional(),
  // Yılın genel projesine yeni kuralla yazılmış talep: bedeli projeye değil genel gidere gider. Eski talepte alan gelmez.
  genelProje: z.boolean().optional(),
  talepEdenAdi: z.string().nullable(),
  acanKisiId: z.number().int(),
  surum: surumSemasi,
  olusturma: z.string(),
  guncelleme: z.string(),
});

export const parcaliOnayaGonderCevabi = z.object({ kaynak: talepSemasi, ayrilan: talepSemasi });

// Talep formunun üretim emri seçimi: açık emirler.
// 2611 a: talepte seçilebilen projeler (yalnız aktif); talep açan projeler.oku yetkisini taşımayabilir.
// 5441: müşteri ve siparişteki malzemeler yalnız projeleri okuyabilene gelir; yetkisi olmayanda `musteri` alanı hiç yoktur ve
// `malzemeler` yalnız açık emirlerin parçalarıdır (emir listesinde zaten görünenler).
export const projeSecenekleriCevabi = z.object({
  projeler: z.array(projeSecenegiSemasi.extend({
    musteri: z.string().nullable().optional(),
    malzemeler: z.array(z.object({ kod: z.string(), ad: z.string() })).optional(),
  })),
});
export type ProjeSecenekleriCevabi = z.output<typeof projeSecenekleriCevabi>;
// 5450: talep formunun kategorileri; yalnız kişinin açabildikleri. Liste boşsa acilamaNedeni formun yerine yazılır.
// 5124: birimler talebin bölümü için seçilebilen adlardır (satın alma ayarındaki liste).
export const talepKategorileriCevabi = z.object({
  kategoriler: z.array(acilabilirKategoriSemasi), acilamaNedeni: z.string().nullable(), birimler: z.array(z.string()).optional(),
});
export type TalepKategorileriCevabi = z.output<typeof talepKategorileriCevabi>;
export const acikEmirlerCevabi = z.object({
  // 4507 (madde 1): emrin projesi; talep formu emri seçince projeyi salt okunur gösterir. Projesiz emirde null.
  emirler: z.array(z.object({ id: z.number().int(), emirNo: z.string(), parcaNo: z.string(), parcaAd: z.string(), proje: projeSecenegiSemasi.nullable().optional(),
    // 4702: emrin müşteri termini (yalnız tarih); siparişsiz emirde null.
    musteriTermini: z.string().nullable().optional() })),
});
export type AcikEmirlerCevabi = z.output<typeof acikEmirlerCevabi>;

// İş kutusunun salt okunur "Stokta olmayan malzeme istekleri" kartı: stoğun karşılayamadığı açık istekler, en eski önce.
// Malzeme kartı ya da emir okunamıyorsa ilgili alan null gelir; miktar ondalık metindir.
export const stokYokIstegiSemasi = z.object({
  id: z.number().int(),
  no: z.string(),
  malzemeKodu: z.string().nullable(),
  malzemeAdi: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  birim: z.string().nullable(),
  emirNo: z.string().nullable(),
  acilma: zamanSemasi,
});
export const stokYokIstekleriCevabi = z.object({ istekler: z.array(stokYokIstegiSemasi) });
export type StokYokIstegi = z.output<typeof stokYokIstegiSemasi>;
export type StokYokIstekleriCevabi = z.output<typeof stokYokIstekleriCevabi>;

export const tedarikciSemasi = z.object({
  firmaId: firmaKimligi,
  // Firma alanları finans modülünden gelir (salt okunur; firma finansta açılır ve düzenlenir).
  ad: z.string(),
  vergiNo: z.string().nullable(),
  yetkili: z.string().nullable(),
  telefon: z.string().nullable(),
  eposta: z.string().nullable(),
  sehir: z.string().nullable(),
  // 4441 a madde 4: formlardaki "Cari kodu" (Logo cari kodu, yoksa firma kodu); eski kayıtta gelmeyebilir.
  cariKodu: z.string().nullable().optional(),
  firmaAktif: z.boolean(),
  // Finans özetinde firma sürümü yok; finans verene kadar boş (satın alma firmayı yazmaz).
  firmaSurum: surumSemasi.nullable(),
  // 236 a: satın almanın eski durum sütunu; artık yazılmaz ve siparişi engellemez, yalnız gösterilir.
  durum: z.enum(TEDARIKCI_DURUMLARI),
  // 236 a: tedarikçi onay durumunun sahibi Kalite Merkezi'dir; kaydı yoksa null. "Aday" ve "Askıda" tedarikçiye sipariş verilmez.
  kaliteDurumu: z.enum(KM_TEDARIKCI_DURUMLARI).nullable(),
  // 2157-1 a: elle verilen 1-5 puan; verilmemişse null (orta puan uydurulmaz).
  puan: z.number().int().min(1).max(5).nullable(),
  notlar: z.string(),
  kategoriler: z.array(z.string()),
  // 4466: firma kartında beyan edilen kategoriler, "tür|kod" (Malzemeler kategori ağacının anahtarı); not taşınmaz. Teklif iste önerisinin
  // nedenidir, engel değildir. Eski sunucu göndermez.
  kartKategorileri: z.array(z.string()).optional(),
  degerlendirmeler: z.array(z.object({
    id: uuid, tarih, puan: z.number().int().min(1).max(5), metin: z.string(), degerlendiren: z.string(),
    kisiId: z.number().int().nullable(), kisiAdi: z.string().nullable(),
  })),
  surum: surumSemasi,
  olusturma: z.string(),
});
export const tedarikciKaydetGovdesi = z.object({
  firmaId: firmaKimligi,
  puan: z.number().int().min(1).max(5).nullable(),
  notlar: metin(2000),
  kategoriler: z.array(z.string().trim().min(1).max(60)).max(50),
  // Yeni değerlendirmeler eklenir; var olanlar değişmez.
  degerlendirmeler: z.array(z.object({
    id: uuid, tarih, puan: z.number().int().min(1).max(5), metin: metin(2000), degerlendiren: metin(120),
  })).max(500),
  // Yeni tedarikçide null; var olanda okunan sürüm.
  surum: surumSemasi.nullable(),
});

// SA2 b: katalog kalemi malzeme kartına bağlıdır; kod, ad, kategori ve birim karttan okunur. Kalem yalnız "Malzemeler ve Hizmetler"de açılır.
export const katalogSemasi = z.object({
  id: uuid,
  kod: z.string(),
  ad: z.string(),
  kategori: z.string(),
  birim: z.string(),
  ozellik: z.string(),
  notlar: z.string(),
  takmaAdlari: z.array(z.string()),
  // Malzeme katalog kartının sayı kimliği.
  malzemeNo: z.number().int(),
  surum: surumSemasi,
  olusturma: z.string(),
});
export const katalogKaydetGovdesi = z.object({
  id: uuid,
  malzemeNo: z.number().int().positive().max(2147483647),
  ozellik: metin(500),
  notlar: metin(2000),
  takmaAdlari: z.array(z.string().trim().min(1).max(160)).max(50),
  surum: surumSemasi.nullable(),
});
export const katalogSilGovdesi = z.object(beklenenSurum);

// 1096 a: karar onaya gönderilince kur ve faiz sabitlenir. Sipariş, kilit 7 günü geçmişse ya da bir para biriminin güncel kuru
// sabit kurdan %3'ten fazla saptıysa verilmez. Sınırlar ekranda da gösterildiği için burada; kural sunucudadır (kurallar.ts).
export const KUR_KILIDI = { gun: 7, kaymaYuzdesi: 3 } as const;

// 4947: `yil` onaylı yıl bütçesi (personel hariç gider kalemleri), `eski` yılsız birim tutarı, `kayit` sonraki yılın bütçesi ilk onaylanırken
// saklanan eski tutar.
const butceKaynagi = z.object({ tur: z.enum(['yil', 'eski', 'kayit']), onay: zamanSemasi.nullable() });
export const ayarlarSemasi = z.object({
  // Sistem Ayarları > Firma adı (1942 a); salt okunur, kaydet gövdesinde yoktur.
  sirket: z.string(),
  agirliklar: agirliklarSemasi,
  gecerlilikGun: z.number().int(),
  enAzTeklif: z.number().int(),
  fiyatUyariYuzdesi: ondalikMetinSemasi,
  // Güncel kur ve aylık faiz finanstan (SA3 a, 937 b); finansta kaydı olmayan para biriminde boş. Kur tarihi, gelen kurların en eskisinin günü.
  kurTarihi: z.string().nullable(),
  // 2238-3 c: aylikFaizYuzdesi vadenin puanlandığı kredi faizidir; mevduat yanında gösterilir. İkisi de finansın yıllık oranının aylığı.
  kurlar: z.array(z.object({ paraBirimi: z.enum(PARA_BIRIMLERI), kur: ondalikMetinSemasi.nullable(), aylikFaizYuzdesi: ondalikMetinSemasi.nullable(), mevduatAylikFaizYuzdesi: ondalikMetinSemasi.nullable().optional() })),
  kategoriler: z.array(z.string()),
  // 4543 a: talep kategorileri listesi (talep açarken önerilir); eski sunucu göndermez.
  talepKategorileri: z.array(z.string()).optional(),
  // 4947: genel gider alımının bütçe kalemi kategorisinden okunur; boş kalem "eşlenmemiş" demektir.
  kategoriKalemleri: z.array(z.object({ ad: z.string(), kalem: z.enum(ALIM_KALEMLERI).nullable() })).optional(),
  // 3401-1 a: yıllık bütçe fiyat görmeyene boş gelir. 4947: `yillikButce` eski (yılsız) tutardır; ekranların okuduğu bütçe `gecerliButce`dir
  // (boş: girilmemiş ya da birim departmana eşlenmemiş). Eski fikstürler için isteğe bağlı.
  birimler: z.array(z.object({
    ad: z.string(), yillikButce: ondalikMetinSemasi.nullable(), departmanNo: z.number().int().nullable().optional(), gecerliButce: ondalikMetinSemasi.nullable().optional(),
  })),
  // Bu yılın bütçesinin kaynağı; kapaliYil doluysa eski tutar değişmez. sirketGeneli: yıl bütçesinin birime bölünmemiş alım tutarı;
  // birimsizDepartman: hiçbir satın alma birimine eşlenmemiş departmanların alım tutarı.
  butceDurumu: z.object({ yil: z.number().int(), kaynak: butceKaynagi, kapaliYil: z.number().int().nullable(), sirketGeneli: ondalikMetinSemasi.nullable(), birimsizDepartman: ondalikMetinSemasi.nullable() }).optional(),
  departmanlar: z.array(z.object({ no: z.number().int(), ad: z.string() })).optional(),
  // 2397 b: basamağın rolü (boş: onaylama yetkisi yeter). Sunucu her zaman yazar; eski ekran fikstürleri için isteğe bağlı.
  // rolAdi yalnız okumadır (2397-6): rolleri göremeyen satın almacı basamağın rolünü adıyla görür; kayıt gövdesi taşımaz.
  // 3442-7b a: basamağa yazılı kişiler (rolsüz de o basamağı ve alttakileri onaylar); eski fikstürler için isteğe bağlı.
  onayLimitleri: z.array(z.object({
    azamiTutar: ondalikMetinSemasi.nullable(), seviye: z.string(), rolId: z.number().int().nullable().optional(), rolAdi: z.string().nullable().optional(),
    kisiler: z.array(z.object({ id: z.number().int(), ad: z.string() })).optional(),
  })),
  // Sistem Ayarları 'satin-alma.dort-goz' (salt okunur): ekran kendi kararını onaylatmamayı söyler; ret sunucudadır.
  dortGoz: z.boolean(),
  // Sistem Ayarları 'satin-alma.onay-kademesi' (salt okunur, 2397 b): açıkken basamak rolü sunucuda denetlenir.
  onayKademesi: z.boolean().optional(),
  surum: surumSemasi,
});
// 3442-7b: onay basamağına yazılabilecek kişiler.
export const onayKisileriCevabi = z.object({ kisiler: z.array(z.object({ id: z.number().int(), ad: z.string() })) });
export type OnayKisileriCevabi = z.output<typeof onayKisileriCevabi>;
export const ayarlarKaydetGovdesi = z.object({
  agirliklar: agirliklarSemasi,
  gecerlilikGun: z.number().int().min(1).max(365),
  enAzTeklif: z.number().int().min(1).max(20),
  fiyatUyariYuzdesi: eksiOlmayan,
  // Yalnız para birimi listesi ve sırası; kur ve faiz finansın tablosuna finans uçlarıyla yazılır (937 b).
  kurlar: z.array(z.object({ paraBirimi: z.enum(PARA_BIRIMLERI) })).min(1).max(4),
  kategoriler: z.array(z.string().trim().min(1).max(60)).max(100),
  // 4543 a: gelmezse kayıttaki liste korunur (alanı bilmeyen eski ekran silmez).
  talepKategorileri: z.array(z.string().trim().min(1).max(60)).max(100).optional(),
  kategoriKalemleri: z.array(z.object({ ad: z.string().trim().min(1).max(60), kalem: z.enum(ALIM_KALEMLERI).nullable() })).max(100).optional(),
  // Departmanı göndermeyen (eski) ekranın kaydı eşlemeyi korur; null kaldırır.
  birimler: z.array(z.object({ ad: z.string().trim().min(1).max(60), yillikButce: eksiOlmayan, departmanNo: z.number().int().positive().nullable().optional() })).max(100),
  // Rolü göndermeyen (eski) ekranın kaydı aynı adlı basamağın rolünü korur; null rolü kaldırır.
  // Kişileri göndermeyen ekranın kaydı da aynı basamağın kişilerini korur; boş dizi kaldırır.
  onayLimitleri: z.array(z.object({
    azamiTutar: eksiOlmayan.nullable(), seviye: z.string().trim().min(1).max(80), rolId: z.number().int().positive().nullable().optional(),
    kisiIdleri: z.array(z.number().int().positive()).max(20).optional(),
  })).max(20),
  ...beklenenSurum,
});

// tedarikçiye giden teklif isteme formu (PDF). Şablon Sistem Ayarları > Formlar'da; pencerede basmadan önce değiştirilir,
// değişiklik saklanmaz. Antet siparişlerin teklif formundaki kurum bilgisidir (tek antet). Değeri olmayan alanın satırı basılmaz.
export const TEKLIF_ISTEK_FORMU_ALANLARI = ['{TEDARIKCI}', '{YETKILI}', '{TALEP_NO}', '{KONU}', '{IHTIYAC}', '{SON_TARIH}', '{FIRMA}'] as const;
export const TEKLIF_ISTEK_FORMU_SORU_EN_COK = 20;
const istekFormMetni = (enCok: number, ad: string) => z.string().trim().max(enCok, `${ad} en çok ${String(enCok)} karakter olabilir.`);
export const teklifIstekFormuIcerigi = z.object({
  baslik: z.string().trim().min(1, 'Form başlığı boş olamaz.').max(80, 'Form başlığı en çok 80 karakter olabilir.'),
  giris: istekFormMetni(1000, 'Giriş metni'),
  istenenler: z.array(z.string().trim().min(1, 'Soru boş olamaz.').max(300, 'Soru en çok 300 karakter olabilir.'))
    .max(TEKLIF_ISTEK_FORMU_SORU_EN_COK, `En çok ${String(TEKLIF_ISTEK_FORMU_SORU_EN_COK)} soru yazılır.`),
  kapanis: istekFormMetni(1000, 'Kapanış metni'),
  imza1: istekFormMetni(60, 'İmza başlığı'),
  imza2: istekFormMetni(60, 'İmza başlığı'),
  alt: istekFormMetni(200, 'Alt bilgi'),
  // 4418 D5: Teklif Talep Formu'nun bandı, alt bilgi uyarısı ve genel şartları (aynı şablon satırı, göç yok). Boş alan belgede boş hücredir.
  teklifTalebi: z.object({
    dokNo: istekFormMetni(40, 'Doküman no'),
    revTarihi: istekFormMetni(20, 'Revizyon tarihi'),
    revNo: istekFormMetni(10, 'Revizyon no'),
    gizlilik: istekFormMetni(40, 'Gizlilik derecesi'),
    uyari: istekFormMetni(600, 'Alt bilgi uyarısı'),
    genelSartlar: z.array(z.string().trim().min(1, 'Şart boş olamaz.').max(300, 'Şart en çok 300 karakter olabilir.')).max(10, 'En çok 10 şart yazılır.'),
  }).optional(),
  // 4418 D6: Satınalma Sipariş Emri formunun bandı ve şartları (aynı şablon satırı, göç yok). Boş alan belgede boş hücredir.
  siparisEmri: z.object({
    dokNo: istekFormMetni(40, 'Doküman no'),
    revTarihi: istekFormMetni(20, 'Revizyon tarihi'),
    revNo: istekFormMetni(10, 'Revizyon no'),
    gizlilik: istekFormMetni(40, 'Gizlilik derecesi'),
    uyari: istekFormMetni(300, 'Alt bilgi uyarısı'),
    teslimYeri: istekFormMetni(120, 'Teslim yeri'),
    // Siparişte KDV oranı girilmemişse kullanılan oran (yüzde, "20" ya da "1.5"); boşsa KDV hücreleri boş kalır.
    kdvOrani: z.string().trim().regex(/^(\d{1,2}(\.\d{1,2})?)?$/, 'KDV oranı 0 ile 99 arasında sayı olur.'),
    sartname: istekFormMetni(300, 'Şartname atfı'),
    genelSartlar: z.array(z.string().trim().min(1, 'Şart boş olamaz.').max(300, 'Şart en çok 300 karakter olabilir.')).max(10, 'En çok 10 şart yazılır.'),
  }).optional(),
  // 4581: Genel Satınalma Şartnamesi formu; metin doluysa Sipariş Emri'nin arkasına bu formla basılır (yüklü şartname PDF'i yerine).
  // Gizlilik ve alt bilgi uyarısı Sipariş Emri'ninkidir. Her satır bir paragraf; numarayla başlayan satır madde başlığıdır.
  sartnameFormu: z.object({
    baslik: istekFormMetni(80, 'Şartname başlığı'),
    dokNo: istekFormMetni(40, 'Doküman no'),
    revTarihi: istekFormMetni(20, 'Revizyon tarihi'),
    revNo: istekFormMetni(10, 'Revizyon no'),
    bolum: istekFormMetni(60, 'Bölüm'),
    // {FIRMA_KISA} yer tutucusunun değeri; boşsa kurum unvanının ilk sözcüğü.
    kisaAd: istekFormMetni(40, 'Kısa ad').optional(),
    metin: istekFormMetni(SARTNAME_METNI_EN_COK, 'Şartname metni'),
  }).optional(),
  // 4454 D3: Satınalma Onay Formu'nun kendi doküman no ve revizyonu; gizlilik ve alt bilgi uyarısı Sipariş Emri'ninkidir.
  onayFormu: z.object({
    dokNo: istekFormMetni(40, 'Doküman no'),
    revTarihi: istekFormMetni(20, 'Revizyon tarihi'),
    revNo: istekFormMetni(10, 'Revizyon no'),
  }).optional(),
});
// 4454 D3: onay formunun bandı; şablonun tamamı yalnız satın almayı yazana gider, onaylayana yalnız bu beş alan.
export const onayFormuBandi = z.object({ dokNo: z.string(), revTarihi: z.string(), revNo: z.string(), gizlilik: z.string(), uyari: z.string() });
export type OnayFormuBandi = z.output<typeof onayFormuBandi>;
// Antet siparişlerden okunur (yalnız okuma; siparisler.ts bu dosyayı ithal ettiği için şekil burada yeniden yazılır).
export const teklifIstekFormuKurumu = z.object({ unvan: z.string(), adres: z.string(), telefon: z.string(), eposta: z.string(), vergi: z.string() });
export const teklifIstekFormuCevabi = z.object({ icerik: teklifIstekFormuIcerigi, surum: surumSemasi, kurum: teklifIstekFormuKurumu });
export const teklifIstekFormuKaydetGovdesi = z.object({ ...beklenenSurum, icerik: teklifIstekFormuIcerigi });
export type TeklifIstekFormuIcerigi = z.output<typeof teklifIstekFormuIcerigi>;
export type TeklifIstekFormuCevabi = z.output<typeof teklifIstekFormuCevabi>;

export const acilisCevabi = z.object({
  // 4441 a madde 4: eposta, teklif formunun "Teklifi isteyen" kutusundaki iş adresi; yoksa null.
  kullanici: z.object({ id: z.number().int(), ad: z.string(), eposta: z.string().nullable().optional() }),
  talepler: z.array(talepSemasi),
  tedarikciler: z.array(tedarikciSemasi),
  // Teklif seçicisi için: aktif, tedarikçi olabilen ama henüz satın alma tedarikçisi olmayan firma kartları.
  firmaKartlari: z.array(z.object({ id: firmaKimligi, ad: z.string(), kartKategorileri: z.array(z.string()).optional() })),
  katalog: z.array(katalogSemasi),
  ayarlar: ayarlarSemasi,
  // teklif iste penceresi basar; eski ekran fikstürleri için isteğe bağlı.
  teklifIstekFormu: teklifIstekFormuCevabi.optional(),
  // 4454 D3: satın almayı yazana ve onaylayana; eski ekran fikstürleri için isteğe bağlı.
  onayFormuBandi: onayFormuBandi.optional(),
  // 4708: Siparişler'in Giden, Dönen sütunları ve Fasonda süzgeci; yalnız fason adıma bağlı siparişler (siparisFasonuSemasi ile aynı hesap).
  siparisFasonlari: z.array(z.object({
    talepId: uuid, teklifId: uuid, giden: z.number().int(), donen: z.number().int(), firmada: z.number().int(), ortak: z.boolean(),
  })).optional(),
  // 5047: verilmiş siparişlerin açanı ve son düzenleyeni.
  siparisIzleri: z.array(z.object({ talepId: uuid, teklifId: uuid, iz: kayitIziSemasi })).optional(),
  // 5047: tekliflerin açanı ve son düzenleyeni; fiyat taşımaz.
  teklifIzleri: z.array(z.object({ talepId: uuid, teklifId: uuid, iz: kayitIziSemasi })).optional(),
});

// Tedarikçi eklerken finanstaki firmayı seçmek için arama (kullanıcı kararı S1, 07.10.2026).
export const firmaSecenekleriSorgusu = z.object({ ara: z.string().trim().min(2).max(80) });
// D6 b (kullanıcı kararı 11.10.2026): sipariş finanstaki alış faturasına bağlanır; bağı satın alma yazar (ADR 0006).
// Liste tutar taşımaz (FNS-48).
export const siparisFaturalariSorgusu = z.object({ talepId: uuid, teklifId: uuid });
export const siparisFaturasiSemasi = z.object({
  id: z.number().int(),
  belgeNo: z.string().nullable(),
  belgeTarihi: z.string(),
  aciklama: z.string().nullable(),
  bagli: z.boolean(),
  baskaSipariste: z.boolean(),
});
// 1839: bağlama cevabındaki üç yollu eşleşme uyarıları (rakamsız); liste okumasında boş.
export const siparisFaturalariCevabi = z.object({ faturalar: z.array(siparisFaturasiSemasi), uyarilar: z.array(z.string()) });
export const siparisFaturasiGovdesi = z.object({ teklifId: uuid, belgeId: z.number().int().positive().max(2147483647), bagla: z.boolean() });
export const firmaSecenekleriCevabi = z.object({
  firmalar: z.array(z.object({ id: firmaKimligi, ad: z.string(), tedarikci: z.boolean() })),
});

// SA2 b: kataloğa bağlanacak aktif malzeme kartı aranır; kataloğa bağlı olan işaretli.
// Sertifika ve rapor sipariş satırına bağlanır (kullanıcı isteği 13.10.2026): belge Çizimler'de açılır ve yayınlanır, satır
// kayıttan görünür; stok mal kabulde satırın belgesini okur. İstemci dosyayı önce `/dosyalar/:ozet/parca` ile yükler.
export const SIPARIS_BELGE_TURLERI = ['sertifika', 'rapor'] as const;
export const siparisSatiriParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
export const siparisBelgesiParametresi = z.object({
  id: z.coerce.number<number>().int().positive().max(2147483647), belgeId: z.coerce.number<number>().int().positive().max(2147483647),
});
export const siparisBelgesiGovdesi = z.object({
  tur: z.enum(SIPARIS_BELGE_TURLERI),
  ad: z.string().trim().min(1, 'Belge adı zorunlu.').max(120),
  ozet: dosyaOzeti,
  dosyaAdi: z.string().trim().min(1, 'Dosya adı zorunlu.').max(120),
}).strict();
// 2138-2: revKodu gösterilen revizyon kodu (belgenin kodu, yoksa bağlı malzeme kartının revizyonu); harf merkezin iç sırasıdır, gösterilmez.
export const siparisBelgesiSemasi = z.object({
  id: z.number().int(), ad: z.string(), tur: z.string(), harf: z.string().nullable(), revKodu: z.string().nullable().optional(),
});
export const siparisBelgeleriCevabi = z.object({ belgeler: z.array(siparisBelgesiSemasi) });
export type SiparisBelgesi = z.output<typeof siparisBelgesiSemasi>;
export type SiparisBelgesiYazimi = z.output<typeof siparisBelgesiGovdesi>;
export type SiparisBelgeleriCevabi = z.output<typeof siparisBelgeleriCevabi>;
// 3404: tedarikçinin PDF teklifi teklifin ekidir. Dosya ortak depoda; bağ satın almanındır (kayıt "teklif:<talep>:<teklif>").
// Ek teklif fiyatını taşır: okuma kapısı teklif fiyatını okuyan uçla aynıdır. İstemci dosyayı önce `/dosyalar/:ozet/parca` ile yükler.
export const TEKLIF_EKI_AZAMI_BAYT = 25 * 1024 * 1024;
export const teklifEkiParametresi = z.object({ id: uuid, teklifId: uuid });
export const teklifEkiDosyaParametresi = z.object({ id: uuid, teklifId: uuid, ozet: dosyaOzeti });
// 5675: teklifi henüz girilmemiş tedarikçinin proforması (kayıt "teklif:<talep>:firma-<firma>"); teklif yazılınca teklifin eki olur.
export const tedarikciEkiParametresi = z.object({ id: uuid, firmaId: z.coerce.number<number>().int().positive().max(2147483647) });
export const tedarikciEkiDosyaParametresi = tedarikciEkiParametresi.extend({ ozet: dosyaOzeti });
export const teklifEkiGovdesi = z.object({ ozet: dosyaOzeti, dosyaAdi: z.string().trim().min(1, 'Dosya adı zorunlu.').max(120) }).strict();
export const teklifEkiSemasi = z.object({ ozet: dosyaOzeti, ad: z.string(), boyut: z.number().int().positive(), zaman: z.string() });
export const teklifEkleriCevabi = z.object({ ekler: z.array(teklifEkiSemasi) });
// 4441 (kullanıcı 16:09Z, referans 2b): Sipariş Emri PDF'inin arkasına eklenen şartname. Tek PDF; Sistem Ayarları > Formlar'dan yüklenir,
// bağ satın almanın "siparis-emri:sartname" kaydındadır (göç yok). Yoksa Sipariş Emri tek başına basılır.
export { SARTNAME_EKI_AZAMI_BAYT, SARTNAME_EKI_AZAMI_SAYFA, SARTNAME_METNI_EN_COK } from './belge-eposta-sabitleri.ts';
export const sartnameEkiParametresi = z.object({ ozet: dosyaOzeti });
// form (4581): Formlar'da şartname metni yazılmışsa üretilen şartname PDF'inin özeti; varken yüklü dosya yerine o basılır.
export const sartnameEkiCevabi = z.object({
  dosya: teklifEkiSemasi.extend({ sayfa: z.number().int().positive() }).nullable(),
  form: z.object({ ad: z.string(), sayfa: z.number().int().positive(), boyut: z.number().int().nonnegative() }).nullable().optional(),
});
export type SartnameEkiCevabi = z.output<typeof sartnameEkiCevabi>;
export type TeklifEki = z.output<typeof teklifEkiSemasi>;
export type TeklifEkiYazimi = z.output<typeof teklifEkiGovdesi>;
// 3442-2: talebin çizimi (PDF). Talep eden açarken ya da taslakta ekler; satın alma her adımda görür ve ekler.
export const TALEP_CIZIMI_AZAMI_BAYT = 20 * 1024 * 1024;
export const talepCizimiDosyaParametresi = z.object({ id: uuid, ozet: dosyaOzeti });
export const talepCizimiGovdesi = teklifEkiGovdesi;
// 3571: çizimin kaynağı. Çizim Merkezi'nden gelende bağlanan revizyon dondurulur; şimdi yayında başka revizyon varsa `yeniRevizyon`
// (yalnız merkezi okuyabilene). Ortak Dosyalar klasör yolu yalnız ekleyen kişiye döner (K-b); başkasına null.
const kimlik = z.number().int().positive();
export const TALEP_CIZIMI_KAYNAKLARI = ['yuklendi', 'cizim-merkezi', 'ortak-dosyalar'] as const;
export const talepCizimiKaynagiSemasi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('yuklendi') }),
  z.object({
    tur: z.literal('cizim-merkezi'), belgeId: kimlik, revizyonId: kimlik, revKodu: z.string().nullable(),
    yeniRevizyon: z.object({ revizyonId: kimlik, revKodu: z.string().nullable() }).nullable(),
  }),
  z.object({ tur: z.literal('ortak-dosyalar'), klasorYolu: z.array(z.string()).nullable() }),
]);
// `talepten`: talep edenin eklediği ya da birleşen kaynak talepten gelen çizim; `kaldirmaReddi` doluysa kaldırma kapalıdır (K-c).
export const talepCizimiSemasi = teklifEkiSemasi.extend({
  kaynak: talepCizimiKaynagiSemasi,
  talepten: z.boolean(),
  kaynakTalepNo: z.string().nullable(),
  ekleyenAd: z.string().nullable(),
  kaldirmaReddi: z.string().nullable(),
});
export const talepCizimiKaldirmasiSemasi = z.object({ ad: z.string(), kaldiranAd: z.string().nullable(), zaman: zamanSemasi });
export const talepCizimleriCevabi = z.object({ cizimler: z.array(talepCizimiSemasi), kaldirilanlar: z.array(talepCizimiKaldirmasiSemasi) });
export type TalepCizimi = z.output<typeof talepCizimiSemasi>;
export type TalepCizimleriCevabi = z.output<typeof talepCizimleriCevabi>;
// Seçim kaynağın kimliğiyle gelir; özet istemciden gelmez (gövdede fazladan alan reddedilir).
export const talepCizimiSecGovdesi = z.discriminatedUnion('kaynak', [
  z.object({ kaynak: z.literal('cizim-merkezi'), belgeId: kimlik, revizyonId: kimlik }).strict(),
  z.object({ kaynak: z.literal('ortak-dosyalar'), dosyaId: kimlik, surumSirasi: kimlik }).strict(),
]);
export type TalepCizimiSecimi = z.output<typeof talepCizimiSecGovdesi>;
const nolarMetni = z.string().regex(/^\d{1,9}(,\d{1,9}){0,49}$/, 'Malzeme numaraları virgülle ayrılır.');
export const cizimSeciciSorgusu = z.object({
  ara: z.string().trim().max(80).optional(), malzeme: nolarMetni.optional(), talep: uuid.optional(),
  emir: nolarMetni.optional(), proje: z.string().regex(/^\d{1,9}$/, 'Proje numarası sayıdır.').optional(),
});
export const seciciCizimiSemasi = z.object({
  belgeId: kimlik, revizyonId: kimlik, ad: z.string(), revKodu: z.string().nullable(), pdf: z.boolean(),
  malzemeNo: z.number().int().nullable(), kullanim: z.string().nullable(),
  // Öneri kalemin kartından değil, üretim emrinin parçasından geldiyse o emrin numarası.
  emirNo: z.string().nullable(),
});
// Projenin Ortak Dosyalar klasöründeki çizimler; kişinin gördüğü klasörler ve dosyanın son sürümü.
export const projeCizimiSemasi = z.object({
  dosyaId: kimlik, surumSirasi: kimlik, ad: z.string(), klasorYolu: z.array(z.string()), projeKodu: z.string(), dar: z.boolean(),
});
export const cizimSeciciCevabi = z.object({
  oneriler: z.array(seciciCizimiSemasi), projeCizimleri: z.array(projeCizimiSemasi), bulunan: z.array(seciciCizimiSemasi),
});
export const seciciKlasorlerCevabi = z.object({
  klasorler: z.array(z.object({ id: kimlik, ustId: kimlik.nullable(), ad: z.string(), dar: z.boolean() })),
});
export const seciciKlasorParametresi = z.object({ klasorId: z.coerce.number().int().positive() });
export const seciciDosyalariSorgusu = z.object({ ara: z.string().trim().max(80).optional() });
export const seciciDosyalariCevabi = z.object({
  dosyalar: z.array(z.object({ dosyaId: kimlik, ad: z.string(), surumSirasi: kimlik, boyut: z.number().nonnegative(), pdf: z.boolean(), dar: z.boolean() })),
});
export type SeciciCizimi = z.output<typeof seciciCizimiSemasi>;
export type ProjeCizimi = z.output<typeof projeCizimiSemasi>;
export type CizimSeciciSorgusu = z.output<typeof cizimSeciciSorgusu>;
export type CizimSeciciCevabi = z.output<typeof cizimSeciciCevabi>;
export type SeciciKlasorlerCevabi = z.output<typeof seciciKlasorlerCevabi>;
export type SeciciDosyalariCevabi = z.output<typeof seciciDosyalariCevabi>;
export type TeklifEkleriCevabi = z.output<typeof teklifEkleriCevabi>;
// Talep türü (#1192): malzeme talebi fiziksel kartları, hizmet talebi yalnız alınan hizmet kartlarını seçer. Fason talebi (2428) de
// alınan hizmet kartını (işlem) seçer; her kalemi emrin fason adımına ya da stoktaki partiye bağlanır ve dış işlem emri açar.
export const TALEP_TURLERI = ['malzeme', 'hizmet', 'fason'] as const;
export type TalepTuru = (typeof TALEP_TURLERI)[number];
// Boş arama açılır listenin ilk sayfasıdır.
export const malzemeSecenekleriSorgusu = z.object({ ara: z.string().trim().max(80).prefault(''), tur: z.enum(TALEP_TURLERI).prefault('malzeme') });
export const malzemeSecenekleriCevabi = z.object({
  malzemeler: z.array(z.object({
    no: z.number().int(), kod: z.string(), ad: z.string(), birim: z.string().nullable(), kategori: z.string().nullable(), katalogId: uuid.nullable(),
    // 2871: hammadde kartının stok birimi başına kg'ı (kart ekranının yoğunluk ve ölçüden hesapladığı); bilinmiyorsa null.
    stokBirimi: z.string().nullable().optional(), birimKg: z.number().nullable().optional(),
    // 3100: hammadde kartı mı (parça ağırlığı yalnız hammaddede olur; yoksa formda "hesaplanamaz" satırı çıkar).
    hammadde: z.boolean().optional(),
    // 3442-2: kartın föyündeki ayrıntılar (kalite, form, ölçü, standart...); seçilince talep formunda açık görünür.
    ayrinti: z.array(z.object({ ad: z.string(), deger: z.string() })).optional(),
    // 4533 a, 4701 a: onay bekleyen kart (Logo'dan alınan ya da yeni hizmet kartı); kaleme girer, talep onayı kartın onayını bekler.
    onayBekliyor: z.boolean().optional(),
    // 5441: aranan metin kartın kodlarından birinin (stok, eski / ERP, tedarikçi, önceki) aynısı; bu kartlar önde gelir.
    tamKod: z.literal(true).optional(),
    // 4540 (5): malzeme cinsi (CORE kart türü).
    tur: z.string().optional(),
  })),
});

// 3437 a (dilim 2): kalemin kabul sınırı, kartın alternatif zarfının daraltılmışıdır. Boş alan zarfın tamamıdır; boş liste yalnız istenen.
// Talep eden yalnız daraltır: zarfta olmayan kalite, durum ya da zarfınkinden geniş pay reddedilir. Şartlı muadil varsayılan kapalıdır.
export const kabulSiniriSemasi = z.object({
  yalnizAyni: z.boolean(),
  sartliKabul: z.boolean().prefault(false),
  kaliteler: z.array(z.string().trim().min(1).max(40)).max(50).nullable().prefault(null),
  durumlar: z.array(z.string().trim().min(1).max(60)).max(50).nullable().prefault(null),
  payMm: z.number().min(0).max(1000).nullable().prefault(null),
}).strict();
export type KabulSiniri = z.output<typeof kabulSiniriSemasi>;
export const kabulZarfiParametresi = z.object({ no: z.coerce.number<number>().int().positive().max(2147483647) });
// 4280 D5: kalemin bağlı olduğu üretim emri; alternatif kartının koşulu bu emre göre değerlendirilir (yoksa koşullu kart "belirsiz").
export const kabulZarfiSorgusu = z.object({ uretimEmriId: z.coerce.number<number>().int().positive().max(2147483647).optional() });
// Hammadde dışı ya da kalitesiz kartta zarf yoktur (kalem yalnız aynı malzemeyle karşılanır).
// 3593: kalemde işaretlenebilen alternatif kartları (kullanım yeri talep); hammadde dışı kartta boş.
export const kabulZarfiCevabi = z.object({ zarf: alternatifZarfi.nullable(), alternatifKartlari: z.array(alternatifKartiSecenegi).optional() });
export type KabulZarfiCevabi = z.output<typeof kabulZarfiCevabi>;
// 3437 a (dilim 3a): satın almanın teklif formu kalem başına daraltılmış zarfı okur (alternatif satırı ve sonuç rozeti için).
export const kalemZarflariCevabi = z.object({
  kalemler: z.array(z.object({
    kalemId: uuid, malzemeNo: z.number().int(), kabul: kabulSiniriSemasi.nullable(), zarf: alternatifZarfi,
    // 3593: ana kartın işlemleri ve kalemde işaretli alternatif kartlarının bugünkü sınırı (ekranın ön denetimi; sunucu yeniden denetler).
    // degisti: kart işaretlendikten sonra değişti; talep eden güncellemeden bu kartla teklif kaydedilmez.
    islem: z.array(z.string()).optional(),
    // 4280 D5 (karar a): oneri, talep edenin işaretlemediği "satın almada önerilsin" kartıdır; teklif bu kartla şartlı gelir, talep eden
    // onaylarsa geçer. kosul kalemin emrine göre sonuçtur (koşul dışı kalmış eski işaret "gecmez" ile gelir, teklif uyarıyla geçer).
    alternatifKartlari: z.array(z.object({
      setId: z.number().int(), ad: z.string(), tur: z.enum(MUADIL_TURLERI), ozet: z.string(), degisti: z.boolean(),
      oneri: z.boolean().optional(), kosul: z.object({ sonuc: z.enum(KOSUL_SONUCLARI), nedenler: z.array(z.string()) }).optional(),
      sinir: z.array(z.object({ nitelik: z.enum(SET_NITELIKLERI), birebir: z.boolean(), degerler: z.array(z.string()).nullable(), alt: z.number().nullable(), ust: z.number().nullable() })),
    })).optional(),
  })),
});
export type KalemZarflariCevabi = z.output<typeof kalemZarflariCevabi>;
// 3437 a (dilim 3b-1): talep eden şartlı alternatifi onaylar ya da reddeder. Gördüğü alternatif gönderilir: teklif o arada değiştiyse izin yazılmaz.
export const alternatifIzniGovdesi = z.object({
  teklifId: uuid, kalemId: uuid, karar: z.enum(['onay', 'ret']), notu: z.string().trim().max(500).default(''), alternatif: teklifAlternatifi,
}).strict();
export type AlternatifIzniYazimi = z.output<typeof alternatifIzniGovdesi>;

// Ana sayfadan talep (kart #375): talep eden kalemi malzeme kartından seçer ya da adıyla yazar ("kart bekliyor").
// Kişi alanı yoktur: talep oturumdaki kişi adına açılır, gövdede gelen başka alan yok sayılır.
export const hizliKalemSemasi = z.object({
  malzemeNo: z.number().int().positive().max(2147483647).nullable().prefault(null),
  ad: z.string().trim().max(160).prefault(''),
  birim: z.string().trim().max(20).prefault(''),
  miktar: ondalikMetinSemasi.refine((d) => !d.startsWith('-') && Number(d) > 0, 'Miktar sıfırdan büyük olur.'),
  aciklama: metin(500),
  // 898 a: hizmet kalemi hangi parça ya da malzeme üzerinde yapılacak; fason ön talepten gelen kalem iş emrini taşır. İkisi yalnız hizmette.
  uygulananMalzemeNo: z.number().int().positive().max(2147483647).nullable().prefault(null),
  isEmriId: z.number().int().positive().max(2147483647).nullable().prefault(null),
  // 2428: fason kalemi emrin adımına (isEmriId) ya da stoktaki partiye bağlanır; parti uygulanan parçanın partisidir, konum isteğe bağlı.
  partiId: z.number().int().positive().max(2147483647).nullable().prefault(null),
  konumId: z.number().int().positive().max(2147483647).nullable().prefault(null),
  // 3429-3 F3: satış siparişi ön talebinden gelen malzeme kalemi siparişin kalemini taşır; kart kalemin kartıdır.
  satisSiparisSatiriId: z.number().int().positive().max(2147483647).nullable().optional(),
  // 3437: yalnız kartlı kalemde; gelmezse (ya da null) zarfın tamamı. Düzenlemede gelmeyen var olan kalemin sınırı korunur.
  kabul: kabulSiniriSemasi.nullable().optional(),
  // 3593: kalemde işaretlenen alternatif kartları (kartın talepte kullanılan kartları); gelmezse var olan kalemin işaretleri korunur.
  alternatifKartlari: alternatifKartiNolari.optional(),
  // Daha önce işaretli kart işaretlendiği hâliyle kalır; burada adı geçen kart bugünkü özetiyle yeniden yazılır ("yeni sınırla güncelle").
  alternatifKartlariYenile: alternatifKartiNolari.optional(),
  // 3462 a: kalemin termini ve üretim emri; gelmezse talebin (formun varsayılanı). Talebin termini kalemlerin en erkeni, emri yalnız ortaksa doludur.
  ihtiyacTarihi: tarih.nullable().optional(),
  uretimEmriId: z.number().int().positive().max(2147483647).nullable().optional(),
  // 4680: gelen malzeme kalemin üretim emrine ayrılsın mı; gelmezse yeni kalemde evet, düzenlemede kayıttaki işaret. Emirsiz kalemde etkisizdir.
  emreRezerve: z.boolean().optional(),
});
export const hizliAcGovdesi = z.object({
  id: uuid,
  tur: z.enum(TALEP_TURLERI).prefault('malzeme'),
  ihtiyacTarihi: tarih.nullable().prefault(null),
  aciklama: metin(4000),
  uretimEmriId: z.number().int().positive().max(2147483647).nullable().prefault(null),
  // 4507 (madde 1): emirsiz talebin projesi; emirli talepte boştur (proje emirden gelir, sunucu reddeder).
  projeId: z.number().int().positive().max(2147483647).nullable().optional(),
  // 4543 a: talebin kategorisi (seçilir ya da yazılır); boş bırakılabilir.
  kategori: z.string().trim().max(60).transform((x) => x || null).nullable().optional(),
  kalemler: z.array(hizliKalemSemasi).min(1, 'En az bir kalem girin.').max(50),
});
export const KALEM_KILITLERI = ['fason', 'satis', 'birlesik'] as const;
export type KalemKilidi = (typeof KALEM_KILITLERI)[number];
// verildi: acan doğruysa 1. onay açanın gönderimiyle kendiliğinden yazılmıştır (eski kayıt). beklenmedi: 2. onay 1. onay gelmeden gerekçeyle verildi. sirada: önceki onay bekleniyor.
export const TALEP_ONAY_ADIMI_HALLERI = ['gerekmedi', 'bekliyor', 'sirada', 'verildi', 'beklenmedi', 'ret', 'kaldirildi'] as const;
export const talepOnayAdimiSemasi = z.object({
  hal: z.enum(TALEP_ONAY_ADIMI_HALLERI), kisiAdi: z.string().nullable(), zaman: z.string().nullable(), vekaletenAdi: z.string().nullable(), acan: z.boolean(),
});
export type TalepOnayAdimi = z.output<typeof talepOnayAdimiSemasi>;
export type TalepOnayAdimlari = { planlama: TalepOnayAdimi; onay: TalepOnayAdimi };
// Talep edenin gördüğü: fiyat, teklif, tedarikçi, karar, bütçe, kur yok.
export const talebimSemasi = z.object({
  id: uuid,
  no: z.string(),
  baslik: z.string(),
  durum: z.enum(TALEP_DURUMLARI),
  // 4420 E2: hesaplanan statü; talep onayı reddedildiyse ret notu (sahibinde düzeltilir).
  statu: z.enum(TALEP_STATULERI).optional(),
  // 4665: taslak talep İşlemde; onay bekleyen talep süre dolunca İşleme alınmadı (bekleyenGun iş günü, baslangic son onaya gönderim günü,
  // sure ayar). inceleyenAdi ve zaman satın almanın talebi işleme alma kaydıdır (4507 madde 6), rozeti etkilemez.
  inceleme: z.object({
    durum: z.enum(TALEP_INCELEME_DURUMLARI), bekleyenGun: z.number().int().positive().nullable(), baslangic: z.string().nullable(), sure: z.number().int().positive().nullable(),
    inceleyenAdi: z.string().nullable(), zaman: z.string().nullable(),
  }).nullable().optional(),
  talepOnayiReddi: z.string().nullable().optional(),
  // 5124: onayı kaldırılmış talep. kaydedildi: kaldırıldıktan sonra içerik kaydedildi, onaya gönderilmedi. surdur: talep onayı ayarı kapalı,
  // gönderim onay beklemeden talebi kaldığı yere döndürür.
  onayiKaldirildi: z.object({ kisiAdi: z.string().nullable(), zaman: z.string(), gerekce: z.string().nullable(), kaydedildi: z.boolean(), surdur: z.boolean() }).optional(),
  // 5124: onayı kaldırılmış talep yeniden onay beklerken kaldıran, zaman ve gerekçe; ilk onayda gelmez. Gerekçede firma ve fiyat olabilir:
  // ikisinde de talebin sahibi ve satın almayı gören dışında null gelir.
  yenidenOnay: z.object({ kisiAdi: z.string().nullable(), zaman: z.string(), gerekce: z.string().nullable() }).optional(),
  // 5124: sahibi olmadığı hâlde içeriği değiştiren kişi (dört göz açıkken) onaylayamaz; kendiOnaylayamaz ile birlikte gelir, nedeni ayırır.
  degistirenOnaylayamaz: z.boolean().optional(),
  // Dört göz açıkken 1. onayı veren 2. onayı veremez; kendiOnaylayamaz ile birlikte gelir.
  planlayanOnaylayamaz: z.boolean().optional(),
  // 5124: "Onayı kaldır" yalnız yetkilide ve onaylı talepte gelir; neden doluysa tuş kapalıdır. fiyatOnayi: fiyat onayı da yeniden alınır.
  onayKaldirma: z.object({ neden: z.string().nullable(), fiyatOnayi: z.boolean() }).optional(),
  // 5124: bütün alanların düzenlenmesi için talebin kendi değerleri; yalnız düzenleyebilen kişiye gelir.
  duzenleme: z.object({
    tur: z.enum(TALEP_TURLERI), birim: z.string().nullable(), talepEdenKisiId: z.number().int().nullable(), talepEdenDegisir: z.boolean(), uretimEmriId: z.number().int().nullable(),
    projeId: z.number().int().nullable(), teklifVar: z.boolean(), istekGitti: z.boolean(),
    // 5591: adetten başka birimle alınan fason kalemin (kimliğiyle) işinin adedi; adetli karta dönülünce miktar budur. İşi kapanan kalem gelmez.
    fasonAdetleri: z.record(z.string(), z.number().int()).optional(),
  }).optional(),
  ihtiyacTarihi: z.string().nullable(),
  olusturma: z.string(),
  // 5047: talebi açan ve son düzenleyen (Talepler'in sütunu); talep eden başka kişi olabilir.
  iz: kayitIziSemasi.optional(),
  // Talebin yürürlükteki onayı; talebi listede gören herkese gider, not taşımaz.
  onaylar: kayitOnaylariSemasi.optional(),
  // Talebin 1. ve 2. onayının hâli; talebi listede gören herkese gider, not taşımaz. Onaya hiç gönderilmemiş talepte null.
  onayAdimlari: z.object({ planlama: talepOnayAdimiSemasi, onay: talepOnayAdimiSemasi }).nullable().optional(),
  // Kategorinin satın alma sorumlusu; atanmamışsa null. Yetki vermez, listeyi süzmek ve kime sorulacağını göstermek içindir.
  satinAlmaSorumlusu: z.object({ ad: z.string(), benim: z.boolean() }).nullable().optional(),
  uretimEmriNo: z.string().nullable(),
  // 4507 (madde 1): talebin projesi; emirli talepte emrin projesi. Projesizse null; eski sunucu göndermez.
  proje: projeSecenegiSemasi.nullable().optional(),
  // 898 a: fason ön talepten açılan talep "fason", gerisi "elle". Kalemde uygulanan parça ("kod · ad") ve fason adım ("emir no · Op n").
  kaynak: z.enum(['elle', 'fason']),
  // 4898: süren talebin emirli kalemlerinden kaçının emri iptal edildi; iptal emir yoksa alan gelmez.
  emirIptali: z.object({ iptal: z.number().int().positive(), emirli: z.number().int().positive() }).optional(),
  // 4414: Talep sebebi sütunu: talebin hangi ön talepten (fason adım, plan ihtiyacı, satış siparişi) ya da üretim emrinden açıldığı; serbest talep "elle".
  sebep: z.enum(TALEP_SEBEPLERI).optional(),
  birlesme: birlesmeSemasi.nullable().optional(),
  // 2871-1 a: sahibi teklif istenmeden önce (taslak) düzenler; sürüm ve açıklama düzenleme formu içindir.
  surum: z.number().int().optional(),
  aciklama: z.string().optional(),
  duzenlenebilir: z.boolean().optional(),
  // 2876: teklif toplanırken sahibi güncelleme talebi açar; grup eski ve yeni talebi birlikte gösterir.
  guncellenebilir: z.boolean().optional(),
  guncellemeGrubu: guncellemeGrubuSemasi.optional(),
  // 4414: Talepler herkesin talebini gösterir; talep eden, öncelik, teklif sayıları ve sipariş numarası herkese, fiyat ve firma hiç gelmez.
  // `benim`: oturumdaki kişi talebi açan ya da adına açılan kişidir (düzenleme, alternatif izni ve çizim yalnız onda).
  // 4540 (6): talebin sayı kimliği; Logo rozeti (/logo-rozetleri?tur=talep) bununla sorulur.
  sayi: z.number().int().positive().optional(),
  // 5050: talep Logo'dan alınarak açıldı; eski sunucu göndermez.
  logodanAlindi: z.boolean().optional(),
  talepEdenAdi: z.string().nullable().optional(),
  // 5449: talebin teklif istenen, teklif veren ve sipariş verilen firmaları; alan yalnız süreç penceresinde firmayı görene gelir.
  tedarikciler: z.array(z.string()).optional(),
  // 5449: talebin projesinin müşterisi; alan yalnız projeleri okuyana gelir (müşterisi yoksa null).
  musteri: z.string().nullable().optional(),
  // 4543 a: talebin kategorisi; kategorisiz talepte null, eski sunucu göndermez.
  kategori: z.string().nullable().optional(),
  benim: z.boolean().optional(),
  // 4577: dört göz açık ve kişi talebi açan ya da talep eden: talep onayı tuşu gösterilmez. Eski sunucu göndermez (benim'e düşülür).
  kendiOnaylayamaz: z.boolean().optional(),
  oncelik: z.enum(ONCELIKLER).optional(),
  // Teklif istenmemişse null. Sayılar firma adı taşımaz.
  teklifOzeti: z.object({ soruldu: z.number().int(), fiyatVeren: z.number().int() }).nullable().optional(),
  // 4414: ilk teklif isteğinde verilen RFQ numarası (ayar satin-alma.rfq-no); teklif istenmemiş ya da eski talepte null.
  rfqNo: z.string().nullable().optional(),
  // 4417: durum "onayda" iken karar onaylı mı (sipariş kuralıyla aynı ölçü); "Teklifi onayla" ile "Siparişe çevir" tuşunu ayırır. Kişi, fiyat taşımaz.
  kararOnayli: z.boolean().optional(),
  siparisler: z.array(z.object({ no: z.string().nullable(), teslimDurumu: z.enum(TESLIM_DURUMLARI), kapanis: z.enum(SIPARIS_KAPANISLARI).nullable().optional() })).optional(),
  kalemler: z.array(z.object({
    id: uuid.optional(), aciklama: z.string().optional(),
    ad: z.string(), miktar: z.string().nullable(), birim: z.string(), kartBekliyor: z.boolean(), uygulanan: z.string().nullable(), fasonAdim: z.string().nullable(),
    // 3712: işlenen parçanın yürürlükteki revizyonu (Taleplerim bloğu); yoksa ya da parçasız kalemde alan gelmez.
    uygulananRevizyon: z.string().nullable().optional(),
    // Taleplerim bloğunda ad ve kod ayrı yazılır; kart silinmişse ya da kodu yoksa alanlar gelmez ("uygulanan" numarayla gelir).
    uygulananKod: z.string().nullable().optional(), uygulananAd: z.string().nullable().optional(),
    // 5455: hizmete giden parçanın statüsü ve durumu; fason adıma bağlı olmayan kalemde alan gelmez.
    parcaHali: fasonParcaHaliSemasi.optional(),
    // 5124: işlenen parçanın kart numarası (düzenleme formu); kilit: fason iş emrinden, satış siparişinden ya da birleşen talepten gelen kalem.
    uygulananMalzemeNo: z.number().int().optional(), kilit: z.enum(KALEM_KILITLERI).optional(),
    // 3462 a: kalemin geçerli termini ve üretim emri (kendi değeri yoksa talebinki).
    ihtiyacTarihi: z.string().nullable().optional(), uretimEmriId: z.number().int().nullable().optional(), uretimEmriNo: z.string().nullable().optional(),
    // 4702: bağlı emrin ya da satış kaleminin müşteri termini (yalnız tarih); bağsız kalemde ve siparişsiz emirde gelmez. siparisTermini ise
    // tedarikçiye verilen siparişin günüdür.
    musteriTermini: z.string().optional(),
    // 4680: yalnız "Emre rezerve et" kaldırılmış kalemde false gelir; gelmezse gelen malzeme emre ayrılır.
    emreRezerve: z.boolean().optional(),
    // 4898: kalemin iptal edilen emri (birleşen kaynağın ya da fason adımın emri olabilir); emri sürüyorsa gelmez.
    iptalEmirNo: z.string().optional(),
    // Emri iptal edilen kalemin siparişte gelmemiş kalanı ve beklendiği gün; kapatılan ya da iptal edilen siparişinki sayılmaz.
    iptalBekleyen: z.array(z.object({ no: z.string().nullable(), miktar: z.string(), birim: z.string(), termin: z.string().nullable() })).optional(),
    // Siparişi verilmiş kalemin geçerli teslim günü (satırın kendi tarihi, yoksa siparişin; bölünmüş kalemde en geç pay); siparişi yoksa null. Fiyat taşımaz.
    siparisTermini: z.string().nullable().optional(),
    // 4414: kalemin mal kabulde gelen net miktarı (bütün sipariş satırlarının toplamı); siparişsizde null.
    gelenMiktar: z.string().nullable().optional(),
    // 5692: kalemin gelmeyen miktarı kapatılan siparişte kaldıysa (yeni mal beklenmez); öteki kalemde alan gelmez.
    kapanis: z.enum(SIPARIS_KAPANISLARI).optional(),
    // Kalem birden çok firmaya bölünmüşse pay sayısı (siparisTermini en geç paydır); bölünmemişte 1, siparişsizde gelmez.
    siparisPayAdedi: z.number().int().optional(),
    // 2871: kg ile kartın stok birimi arasındaki karşılık (kartın birim ağırlığıyla); hesaplanamıyorsa null, uydurulmaz.
    karsilik: z.object({ miktar: z.string(), birim: z.string() }).nullable().optional(),
    // 3121: kartın kalite, durum, işlem ve ölçüsü; kartsız kalemde null.
    malzeme: z.object(malzemeOzelligiAlanlari).nullable().optional(),
    // 3437: kalemin kartı ve kabul sınırı (düzenleme formu zarfı karttan okur); kartsız kalemde gelmez, varsayılan sınırda kabul null.
    malzemeNo: z.number().int().optional(),
    kabul: kabulSiniriSemasi.nullable().optional(),
    // 3593: işaretli alternatif kartları (işaretlendiği hâliyle); kartsız kalemde gelmez.
    alternatifKartlari: z.array(kalemAlternatifKartiSemasi).optional(),
    // 3437 a (dilim 3b-1): kalem için teklif edilen şartlı alternatifler ve talep edenin izni (fiyat ve tedarikçi yok).
    sartliAlternatifler: z.array(z.object({
      teklifId: uuid, alternatif: teklifAlternatifi, nedenler: z.array(z.string()), izin: z.enum(ALTERNATIF_IZINLERI).nullable(),
      izinZaman: z.string().nullable(), izinNotu: z.string().nullable(),
    })).optional(),
  })),
});
// 2871-1 a: talep edenin kendi taslağını düzenlemesi. Var olan kalem kimliğiyle gelir (yalnız miktar ve açıklama değişir); kimliksiz kalem
// yeni kalemdir (karttan ya da adıyla); gelmeyen kalem çıkar. Kişi, durum, teklif ve fiyat alanı yoktur.
export const talebimiDuzenleGovdesi = z.object({
  ihtiyacTarihi: tarih.nullable().prefault(null),
  aciklama: metin(4000),
  // 4543 a: gelmezse talebin kategorisi korunur.
  kategori: z.string().trim().max(60).transform((x) => x || null).nullable().optional(),
  kalemler: z.array(hizliKalemSemasi.pick({ malzemeNo: true, ad: true, birim: true, miktar: true, aciklama: true, kabul: true, alternatifKartlari: true, alternatifKartlariYenile: true, ihtiyacTarihi: true, emreRezerve: true,
    uygulananMalzemeNo: true, uretimEmriId: true })
    .extend({ id: uuid.nullable().prefault(null) })).min(1, 'En az bir kalem girin.').max(50),
  // 5124: bütün alanlar. İşaretliyken var olan kalemin kartı, adı, birimi, uygulanan malzemesi ve emri de gövdeden alınır; aşağıdaki talep
  // alanlarından gelmeyen korunur.
  tam: z.literal(true).optional(),
  baslik: z.string().trim().min(1, 'Başlık yazın.').max(160).optional(),
  birim: z.string().trim().max(60).nullable().optional(),
  talepEdenKisiId: kisiKimligi.nullable().optional(),
  oncelik: z.enum(ONCELIKLER).optional(),
  uretimEmriId: z.number().int().positive().max(2147483647).nullable().optional(),
  projeId: z.number().int().positive().max(2147483647).nullable().optional(),
  // 5124: kayıtla aynı işlemde yeniden onaya gönderir.
  gonder: z.literal(true).optional(),
  ...beklenenSurum,
});
// 2876 (2871-1 b): teklif toplanırken güncelleme talebi. Gövde düzenlemeyle aynıdır, yeni talebin kimliğiyle; kimlikli kalem eski talebin
// kalemidir (kartı, adı, birimi kopyalanır; miktar ve açıklama yeni), gelmeyen kalem yeni talebe girmez. Sürüm eski talebindir.
export const talebimGuncellemeGovdesi = talebimiDuzenleGovdesi.extend({ id: uuid });
// 4414: kapsam "benim" kişinin kendi talepleri (ana sayfa ve sayaç), "hepsi" bütün talepler (Talepler tablosu).
export const TALEPLERIM_KAPSAMLARI = ['benim', 'hepsi'] as const;
// 5449: `sonra` önceki cevabın `sonraki` değeridir ("açılış zamanı|talep no"); o talepten eskileri getirir. Kimlik değil sıranın kendisi
// gelir: sınırdaki talep arada silinse de gerisi eksiksiz okunur.
const listeYeri = z.string().max(200).refine((x) => { const i = x.indexOf('|'); return i > 0 && i < x.length - 1 && z.iso.datetime({ offset: true }).safeParse(x.slice(0, i)).success; }, 'Liste yeri okunamadı.');
export const taleplerimSorgusu = z.object({
  sinir: z.coerce.number<number>().int().min(1).max(500).prefault(10), kapsam: z.enum(TALEPLERIM_KAPSAMLARI).prefault('benim'), sonra: listeYeri.optional(),
});
// 4414: talebin süreci (Talepler'de talep açılınca). Firma, fiyat, tutar ve onay notu yalnız satin-alma.oku (firma, not) ve
// fiyat görende (fiyat, tutar) dolar; öteki okuyucuda alan null gelir. Geçmiş olaylar kayıttan türetilir; serbest hareket metni yalnız satın almaya.
export const TALEP_OLAYLARI = ['acildi', 'onaya_gitti', 'onaylandi', 'reddedildi', 'teklif_istendi', 'fiyat_geldi', 'siparis_verildi', 'mal_kabul', 'iptal', 'iptal_geri', 'onay_kaldirildi', 'not'] as const;
export const talepSureciSemasi = z.object({
  talepId: uuid,
  satinAlmaGorur: z.boolean(),
  fiyatGorur: z.boolean(),
  teklifler: z.object({
    rfqNo: z.string().nullable(), soruldu: z.number().int(), fiyatVeren: z.number().int(), sonTarih: z.string().nullable(),
    // Satır satır sorulan firma; ad ve seçim yalnız satın almada (öteki okuyucuda null, satır "Firma n" yazar).
    firmalar: z.array(z.object({ sira: z.number().int(), ad: z.string().nullable(), gonderim: z.string().nullable(), fiyatVerdi: z.boolean(), teklifTarihi: z.string().nullable(),
      secildi: z.boolean().nullable(), toplam: z.string().nullable(), paraBirimi: z.string().nullable() })),
  }).nullable(),
  siparisler: z.array(z.object({
    no: z.string().nullable(), teslimDurumu: z.enum(TESLIM_DURUMLARI), kapanis: z.enum(SIPARIS_KAPANISLARI).nullable().optional(), siparisTarihi: z.string().nullable(), termin: z.string().nullable(),
    tedarikci: z.string().nullable(), tutar: z.string().nullable(), paraBirimi: z.string().nullable(),
    // Satırın kendi kapanışı: birleştirilmiş talep siparişin yalnız kendi satırını görür, iadeyi yalnız sunucu bilir.
    satirlar: z.array(z.object({ kalem: z.string(), miktar: z.string(), gelen: z.string().nullable(), birim: z.string(), termin: z.string().nullable(), kapanis: z.enum(SIPARIS_KAPANISLARI).nullable().optional() })),
  })),
  gecmis: z.array(z.object({ zaman: z.string(), olay: z.enum(TALEP_OLAYLARI), kisiAdi: z.string().nullable(), ayrinti: z.string().nullable() })),
});
export type TalepSureci = z.output<typeof talepSureciSemasi>;
export type TalepSebebi = (typeof TALEP_SEBEPLERI)[number];
// `sonraki`: daha eski talep varsa onların okunacağı yer; yoksa alan gelmez.
export const taleplerimCevabi = z.object({ talepler: z.array(talebimSemasi), toplam: z.number().int(), sonraki: z.string().optional() });

// 898 a: ön talep. Fason: açık emrin, siparişe ve açık talebe bağlanmamış, yoksayılmamış fason iş emri. Gereken tarih adımın
// canlı plandaki bitişidir (4702); planda değilse null, müşteri termini yalnız bilgidir. Firma rotadaki fason firmadır. Miktar emrin adedi, birim adet.
const fasonOnTalepSemasi = z.object({
  kaynak: z.literal('fason'),
  isEmriId: z.number().int(),
  uretimEmriId: z.number().int(),
  emirNo: z.string(),
  opNo: z.number().int(),
  adim: z.string().nullable(),
  parca: z.object({ no: z.number().int(), kod: z.string(), ad: z.string() }).nullable(),
  // 5455: parçanın hangi operasyondan çıktığı ve durumu.
  parcaHali: fasonParcaHaliSemasi.optional(),
  urun: z.string().nullable(),
  miktar: z.number().int(),
  birim: z.string(),
  gerekenTarih: z.string().nullable(),
  terminGun: z.number().int().nullable(),
  firmaAdi: z.string().nullable(),
  // 2874: fason adımın firması seçilmedi; satın alma siparişle seçer. İsteğe bağlı: sunucu her zaman yazar.
  firmaBekleniyor: z.boolean().optional(),
  // 3709: gidiş canlı planın başlangıcıdır; saklanmaz, planda değilse null.
  gidis: tarih.nullable().optional(),
  // 4702: emrin müşteri termini; siparişsiz emirde gelmez.
  musteriTermini: z.string().optional(),
  // 3979: siparişsiz fasona gönderilmiş adım da listede kalır (3918 b); firmadaki adet (gönderilen - dönen - hurda) gidiş tarihinin yerine yazılır.
  // Stok mal kabulünün fason işi kolu siparişsiz dönüş yazabildiği için gönderilen toplamı değil kalan yazılır.
  firmada: z.number().int().nullable().optional(),
});
// Plan ihtiyacı (898 a, Dal 2): canlı planın stokla karşılanamayan malzemesinden açık sipariş, açık talep ve yoksayılan düşülmüş kalan.
// Hesap satırı ekranda gösterilir; miktarlar kartın stok birimindedir.
const planOnTalepSemasi = z.object({
  kaynak: z.literal('plan'),
  malzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string() }),
  miktar: z.number(),
  birim: z.string(),
  // Plan ihtiyacında her zaman doludur; emirden açılan taslakta emir planda değilse null (4702).
  gerekenTarih: z.string().nullable(),
  emirler: z.array(z.string()),
  // 4216 A: kalanın üretim emri kırılımı (emir ya da parti başına pay, gereken tarih); toplamı miktardır. Yoksa ya da boşsa (eski satır) talep tek kalem açılır.
  dagilim: z.array(z.object({ emirId: z.number().int(), emirNo: z.string(), miktar: z.number(), gerekenTarih: z.string() })).optional(),
  stokBilinmiyor: z.boolean(),
  hesap: z.object({ eksik: z.number(), siparis: z.number(), talep: z.number(), yoksayilan: z.number() }),
  // 5151: eksik bulunmadan düşülen, bitmiş işten kalan hazır parça adedi (işe verilmesi Planlama onayı bekler); düşen yoksa gelmez.
  hazirParca: z.number().optional(),
});
// 3429-3 F3: onaylı satış siparişinin "Satın al" kalemi, talebe bağlanmamışsa (iptal edilen talepteki bağ sayılmaz). Miktar kalemin, birim
// kartın stok birimi; gereken tarih boştur (kalem plana girmez), müşteri termini
// kalemin, yoksa siparişin terminidir (4702). Yoksayma yoktur: kalem siparişte değişir.
const siparisOnTalepSemasi = z.object({
  kaynak: z.literal('siparis'),
  siparisSatiriId: z.number().int(),
  siparisId: z.number().int(),
  siparisNo: z.string(),
  musteriAdi: z.string().nullable(),
  malzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string() }),
  miktar: z.string(),
  birim: z.string(),
  gerekenTarih: z.string().nullable(),
  musteriTermini: z.string().optional(),
});
export const onTalepSemasi = z.discriminatedUnion('kaynak', [fasonOnTalepSemasi, planOnTalepSemasi, siparisOnTalepSemasi]);
export const yoksayilanOnTalepSemasi = z.object({
  id: z.number().int(), kaynak: z.enum(['fason', 'plan']), baslik: z.string(), neden: z.string(), kisiAdi: z.string().nullable(), zaman: z.string(),
});
// Müşterinin göndereceği malzeme: satın alınmaz, eksik burada durur. Plan satırında emirler, "Satın al" sipariş kaleminde sipariş numarası yazar.
const musteridenBeklenenSemasi = z.object({
  malzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string() }),
  musteriAdi: z.string().nullable(), miktar: z.number(), birim: z.string(), gerekenTarih: z.string().nullable(), isler: z.array(z.string()),
});
export type MusteridenBeklenen = z.output<typeof musteridenBeklenenSemasi>;
export const onTalepleriCevabi = z.object({
  onTalepler: z.array(onTalepSemasi), yoksayilanlar: z.array(yoksayilanOnTalepSemasi), musteridenBeklenenler: z.array(musteridenBeklenenSemasi).optional(),
});
const yoksayNedeni = z.string().trim().min(1, 'Nedeni yazın.').max(200);
// Plan ihtiyacında yoksayılan miktar sunucunun o anki hesabıdır; ihtiyaç bunu aşarsa artan kısım yeniden düşer.
export const onTalepYoksayGovdesi = z.discriminatedUnion('kaynak', [
  z.object({ kaynak: z.literal('fason'), isEmriId: z.number().int().positive().max(2147483647), neden: yoksayNedeni }),
  z.object({ kaynak: z.literal('plan'), malzemeNo: z.number().int().positive().max(2147483647), neden: yoksayNedeni }),
]);
export const onTalepGeriAlGovdesi = z.object({ id: z.number().int().positive().max(2147483647) });
// 5442: yeni talepte seçilen emrin kalan ihtiyacı. Fiyat, tedarikçi ve müşteri yoktur.
export const emirOnerileriSorgusu = z.object({ emir: z.string().regex(/^\d{1,9}$/, 'Emir numarası sayıdır.') });
const emirMalzemeOnerisiSemasi = z.object({
  malzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string() }),
  miktar: z.number(),
  birim: z.string(),
  // Yalnız stok okuyabilene gelir: gereken ile önerilenin farkı stoktaki miktarı verir.
  hesap: z.object({ gereken: z.number(), verilen: z.number(), stoktan: z.number() }).optional(),
  // Bu emre bağlı açık alım; kalite: gelmiş, girişte karar bekliyor.
  acik: z.array(z.object({ tur: z.enum(['talep', 'siparis', 'kalite']), no: z.string(), miktar: z.number() })),
  baskaEmir: z.number(),
  // Öneriyi sınırlayan başka emir alımları tek tek (toplamı `baskaEmir`). Emrin hâli: 'iptal' ihtiyacı biten, 'suruyor' ihtiyacı başka emirde
  // süren iptaldir. `dusulen` öneriden gerçekten düşülen miktar. Tedarikçi ve fiyat taşımaz; sınırlayan alım yoksa alan gelmez.
  baskaAlimlar: z.object({
    dusulen: z.number(),
    satirlar: z.array(z.object({
      tur: z.enum(['talep', 'siparis', 'kalite']), no: z.string(), emirNo: z.string(), emirHali: z.enum(['acik', 'bitti', 'iptal', 'suruyor']),
      miktar: z.number(), termin: z.string().nullable(),
    })),
  }).optional(),
  anaIs: z.number(),
  bagsiz: z.number(),
  baskaBirim: z.array(z.object({ miktar: z.number(), birim: z.string() })),
});
export const emirOnerileriCevabi = z.object({
  emirId: z.number().int(),
  emirNo: z.string(),
  malzeme: z.discriminatedUnion('durum', [
    z.object({
      durum: z.literal('hesaplandi'), gerekenTarih: z.string().nullable(), satirlar: z.array(emirMalzemeOnerisiSemasi), uyarilar: z.array(z.string()),
      listeDisi: z.array(z.object({ kod: z.string(), miktar: z.number(), birim: z.string(), no: z.string() })), kartsiz: z.number().int(),
    }),
    z.object({ durum: z.literal('yetki-yok') }),
    z.object({ durum: z.literal('hesaplanamadi') }),
  ]),
  // Ön talep yetkisi yoksa null.
  hizmet: z.array(fasonOnTalepSemasi).nullable(),
  // Emre sabitlenen parça çizimi; çizim okuyamayana ve sabitlenmemişse null.
  sabitCizim: z.object({ belgeId: z.number().int(), revizyonId: z.number().int(), revKodu: z.string().nullable() }).nullable(),
});
export type EmirOnerileriCevabi = z.output<typeof emirOnerileriCevabi>;
export type EmirMalzemeOnerisi = z.output<typeof emirMalzemeOnerisiSemasi>;
export type OnTalep = z.output<typeof onTalepSemasi>;
export type FasonOnTalep = z.output<typeof fasonOnTalepSemasi>;
export type PlanOnTalep = z.output<typeof planOnTalepSemasi>;
export type SiparisOnTalep = z.output<typeof siparisOnTalepSemasi>;
export type YoksayilanOnTalep = z.output<typeof yoksayilanOnTalepSemasi>;
export type OnTalepleriCevabi = z.output<typeof onTalepleriCevabi>;
export type OnTalepYoksayYazimi = z.output<typeof onTalepYoksayGovdesi>;

export const talepParametresi = z.object({ id: uuid });
export const firmaParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
export const tamamCevabi = z.object({ tamam: z.literal(true) });

export type Talep = z.output<typeof talepSemasi>;
// Sunucuda saklanan talep: teklifin para alanları dolu. `Talep` (çıkış) fiyatsız görünümde boş gelebilir (3401-1 a).
export type TalepKaydi = Omit<Talep, 'teklifler'> & { teklifler: z.output<typeof talepGovdesi>['teklifler'] };
export type TalepGovdesi = z.input<typeof talepGovdesi>;
export type TalepYazimi = z.output<typeof talepGovdesi>;
export type TalepKaydetYazimi = z.output<typeof talepKaydetGovdesi>;
export type SiparisKalemiDegistirYazimi = z.output<typeof siparisKalemiDegistirGovdesi>;
export type SiparisKapatYazimi = z.output<typeof siparisKapatGovdesi>;
export type SiparisVerYazimi = z.output<typeof siparisVerGovdesi>;
export type SiparisVerGovdesi = z.input<typeof siparisVerGovdesi>;
export type SiparisOnerisiKararYazimi = z.output<typeof siparisOnerisiKararGovdesi>;
export type SiparisOnerisi = z.output<typeof siparisOnerisiSemasi>;
export type SiparisDegistirYazimi = z.output<typeof siparisDegistirGovdesi>;
export type SiparisDegistirGovdesi = z.input<typeof siparisDegistirGovdesi>;
export type SiparisOnerisiGeriAlYazimi = z.output<typeof siparisOnerisiGeriAlGovdesi>;
export type SiparisLogoBekletYazimi = z.output<typeof siparisLogoBekletGovdesi>;
export type TeslimYontemiYazimi = z.output<typeof teslimYontemiGovdesi>;
export type TeslimYontemi = (typeof TESLIM_YONTEMLERI)[number];
export type SiparisFaturasiYazimi = z.output<typeof siparisFaturasiGovdesi>;
export type SiparisFaturalariCevabi = z.output<typeof siparisFaturalariCevabi>;
export type Kalem = z.output<typeof kalemSemasi>;
export type Teklif = z.output<typeof teklifSemasi>;
export type Karar = z.output<typeof kararSemasi>;
export type KararCikisi = z.output<typeof kararCikisSemasi>;
export type SiparisCikisi = z.output<typeof siparisCikisSemasi>;
export type SiparisLogo = z.output<typeof siparisLogoSemasi>;
export type TeslimDurumu = (typeof TESLIM_DURUMLARI)[number];
export type Onay = z.output<typeof onaySemasi>;
export type Hareket = z.output<typeof hareketSemasi>;
export type Senaryo = z.output<typeof senaryoSemasi>;
export type Tedarikci = z.output<typeof tedarikciSemasi>;
export type TedarikciKaydetYazimi = z.output<typeof tedarikciKaydetGovdesi>;
export type KatalogKaydi = z.output<typeof katalogSemasi>;
export type KatalogKaydetYazimi = z.output<typeof katalogKaydetGovdesi>;
export type Ayarlar = z.output<typeof ayarlarSemasi>;
// Sunucuda saklanan ayar: bütçe dolu. `Ayarlar` (çıkış) fiyat görmeyene boş bütçe ve limit ile gelir (3401-1 a).
export type AyarlarKaydi = Omit<Ayarlar, 'birimler'> & { birimler: { ad: string; yillikButce: string; departmanNo: number | null }[] };
export type AyarlarKaydetYazimi = z.output<typeof ayarlarKaydetGovdesi>;
export type AcilisCevabi = z.output<typeof acilisCevabi>;
export type FirmaSecenekleriCevabi = z.output<typeof firmaSecenekleriCevabi>;
export type MalzemeSecenekleriCevabi = z.output<typeof malzemeSecenekleriCevabi>;
export type HizliAcYazimi = z.output<typeof hizliAcGovdesi>;
// İstemcinin gönderdiği gövde: varsayılanı olan alan (ör. 2428 parti ve konum) yazılmayabilir.
export type HizliAcGovdesi = z.input<typeof hizliAcGovdesi>;
export type HizliKalem = z.output<typeof hizliKalemSemasi>;
export type Talebim = z.output<typeof talebimSemasi>;
export type TalebimiDuzenleYazimi = z.output<typeof talebimiDuzenleGovdesi>;
export type TalebimiDuzenleGovdesi = z.input<typeof talebimiDuzenleGovdesi>;
export type TalebimGuncellemeYazimi = z.output<typeof talebimGuncellemeGovdesi>;
export type TaleplerimCevabi = z.output<typeof taleplerimCevabi>;

// Ekranın tipli çağrısı (istemci/src/ortak/veri/uc-cagrisi.ts).
export interface SatinAlmaUclari {
  'GET /satin-alma-menu-sayaclari': { cevap: Record<string, number | null> };
  'GET /satin-alma/ozet': { cevap: SatinAlmaOzetiCevabi };
  'GET /satin-alma-dis-operasyonlar': { cevap: DisOperasyonlarCevabi };
  'GET /satin-alma-fason-sureleri': { sorgu: z.input<typeof fasonSureleriSorgusu>; cevap: FasonSureleriCevabi };
  'GET /satin-alma-acilis': { cevap: AcilisCevabi };
  'GET /satin-alma-onayli-liste': { cevap: OnayliListeCevabi };
  'GET /satin-alma-onay-butcesi': { cevap: OnayButcesiCevabi };
  'GET /satin-alma-acik-emirler': { cevap: AcikEmirlerCevabi };
  'GET /satin-alma-talepleri/proje-secenekleri': { cevap: ProjeSecenekleriCevabi };
  'GET /satin-alma-talepleri/kategori-secenekleri': { cevap: TalepKategorileriCevabi };
  'GET /satin-alma-kategorileri': { cevap: KategoriAyarlariCevabi };
  'POST /satin-alma-kategorileri/ekle': { govde: z.input<typeof kategoriEkleGovdesi>; cevap: KategoriAyarlariCevabi };
  'POST /satin-alma-kategorileri/eski-ad': { govde: z.input<typeof eskiKategoriKalemiGovdesi>; cevap: KategoriAyarlariCevabi };
  'POST /satin-alma-kategorileri/:onKod/kaydet': { govde: z.input<typeof kategoriKaydetGovdesi>; cevap: KategoriAyarlariCevabi };
  'GET /satin-alma-talepleri/emir-onerileri': { sorgu: z.input<typeof emirOnerileriSorgusu>; cevap: EmirOnerileriCevabi };
  'GET /satin-alma-talepleri/talep-eden-ara': { sorgu: KisiSecimSorgusu; cevap: KisiSecimCevabi };
  'POST /satin-alma-talepleri/ac': { govde: z.input<typeof talepGovdesi>; cevap: Talep };
  'GET /satin-alma-taleplerim': { sorgu: z.input<typeof taleplerimSorgusu>; cevap: TaleplerimCevabi };
  'GET /satin-alma-taleplerim/:id/surec': { cevap: TalepSureci };
  'GET /satin-alma-kabul-zarfi/:no': { sorgu: z.input<typeof kabulZarfiSorgusu>; cevap: KabulZarfiCevabi };
  'GET /satin-alma-talepleri/:id/kalem-zarflari': { cevap: KalemZarflariCevabi };
  'POST /satin-alma-talepleri/:id/alternatif-izni': { govde: z.input<typeof alternatifIzniGovdesi>; cevap: Talebim };
  'POST /satin-alma-talepleri/hizli-ac': { govde: z.input<typeof hizliAcGovdesi>; cevap: Talebim };
  'GET /satin-alma-on-talepleri': { cevap: OnTalepleriCevabi };
  'POST /satin-alma-on-talepleri/yoksay': { govde: z.input<typeof onTalepYoksayGovdesi>; cevap: { tamam: true } };
  'POST /satin-alma-on-talepleri/geri-al': { govde: z.input<typeof onTalepGeriAlGovdesi>; cevap: { tamam: true } };
  'POST /satin-alma-talepleri/:id/incele': { cevap: { islendi: boolean } };
  'GET /satin-alma-siparisleri/:id/degerlendirme': { cevap: SiparisDegerlendirmesi };
  'POST /satin-alma-siparisleri/:id/degerlendir': { govde: SiparisDegerlendirYazimi; cevap: { puan: number; surum: number } };
  'POST /satin-alma-talepleri/:id/kaydet': { govde: z.input<typeof talepKaydetGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/talebimi-duzenle': { govde: z.input<typeof talebimiDuzenleGovdesi>; cevap: Talebim };
  'POST /satin-alma-talepleri/:id/guncelleme-ac': { govde: z.input<typeof talebimGuncellemeGovdesi>; cevap: Talebim };
  'POST /satin-alma-talepleri/:id/iptali-geri-al': { govde: z.input<typeof iptaliGeriAlGovdesi>; cevap: IptaliGeriAlCevabi };
  'GET /satin-alma-talepleri/:id/siparis-duzenlemesi': { cevap: SiparisDuzenlemesiCevabi };
  'POST /satin-alma-talepleri/:id/duzenlemeye-ac': { govde: z.input<typeof duzenlemeyeAcGovdesi>; cevap: DuzenlemeyeAcCevabi };
  'POST /satin-alma-siparis-gruplari': { govde: z.input<typeof siparisGrubuBirlestirGovdesi>; cevap: SiparisGrubu };
  'POST /satin-alma-siparis-gruplari/:id/ayir': { govde: z.input<typeof siparisGrubuAyirGovdesi>; cevap: SiparisGrubu };
  'POST /satin-alma-siparis-gruplari/:id/ayirma-geri-al': { govde: Record<string, never>; cevap: SiparisGrubu };
  'GET /satin-alma-siparis-gruplari/:id': { cevap: SiparisGrubu };
  'POST /satin-alma-talepleri/birlestir': { govde: z.input<typeof talepBirlestirGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/ayir': { govde: z.input<typeof talepAyirGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/sil': { govde: z.input<typeof talepSilGovdesi>; cevap: { tamam: true } };
  'POST /satin-alma-talepleri/:id/siparis-kalemi-degistir': { govde: z.input<typeof siparisKalemiDegistirGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/siparis-ver': { govde: z.input<typeof siparisVerGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/teklifler/:teklifId/firma-bagla': { govde: z.input<typeof teklifFirmasiBaglaGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/parcali-onaya-gonder': { govde: z.input<typeof parcaliOnayaGonderGovdesi>; cevap: ParcaliOnayaGonderCevabi };
  'POST /satin-alma-talepleri/:id/kismi-onay': { govde: z.input<typeof kismiOnayGovdesi>; cevap: ParcaliOnayaGonderCevabi };
  'POST /satin-alma-talepleri/:id/siparis-onerisi-karari': { govde: z.input<typeof siparisOnerisiKararGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/talep-onayi': { govde: z.input<typeof talepOnayiKararGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/onayi-kaldir': { govde: z.input<typeof onayiKaldirGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/teklifler/:teklifId/fiyat-gecerli': { govde: z.input<typeof fiyatGecerliGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/karar-onayi': { govde: z.input<typeof kararOnayiGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/form-kalemleri': { govde: z.input<typeof kalemFormBilgileriGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/onaya-gonder': { govde: z.input<typeof onayaGonderGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/siparis-degistir': { govde: z.input<typeof siparisDegistirGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/siparis-onerisi-geri-al': { govde: z.input<typeof siparisOnerisiGeriAlGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/siparis-kapat': { govde: z.input<typeof siparisKapatGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/siparis-logo-beklet': { govde: z.input<typeof siparisLogoBekletGovdesi>; cevap: Talep };
  'POST /satin-alma-talepleri/:id/teslim-yontemi': { govde: z.input<typeof teslimYontemiGovdesi>; cevap: Talep };
  'GET /satin-alma-talepleri/:id/siparis-takibi': { cevap: SiparisTakibiCevabi };
  'GET /satin-alma-talepleri/:id/degerlendirme': { cevap: DegerlendirmeCevabi };
  'GET /satin-alma-butce-kullanimi': { sorgu: z.input<typeof butceKullanimiSorgusu>; cevap: ButceKullanimiCevabi };
  'GET /satin-alma-kdv-secenekleri': { sorgu: z.input<typeof kdvSecenekleriSorgusu>; cevap: KdvSecenekleriCevabi };
  'GET /satin-alma-talepleri/:id/kart-ayrintilari': { cevap: KartAyrintilariCevabi };
  'POST /satin-alma-talepleri/:id/odeme-plani': { govde: z.input<typeof odemePlaniGovdesi>; cevap: SiparisTakibiCevabi };
  'GET /satin-alma-siparis-satirlari/:id/belgeler': { cevap: SiparisBelgeleriCevabi };
  'POST /satin-alma-siparis-satirlari/:id/belge-ekle': { govde: z.input<typeof siparisBelgesiGovdesi>; cevap: SiparisBelgeleriCevabi };
  'POST /satin-alma-siparis-satirlari/:id/belgeler/:belgeId/kaldir': { cevap: SiparisBelgeleriCevabi };
  'GET /satin-alma-talepleri/:id/teklifler/:teklifId/ekler': { cevap: TeklifEkleriCevabi };
  'POST /satin-alma-talepleri/:id/teklifler/:teklifId/ek-bagla': { govde: z.input<typeof teklifEkiGovdesi>; cevap: TeklifEkleriCevabi };
  'GET /satin-alma-talepleri/:id/tedarikciler/:firmaId/ekler': { cevap: TeklifEkleriCevabi };
  'POST /satin-alma-talepleri/:id/tedarikciler/:firmaId/ek-bagla': { govde: z.input<typeof teklifEkiGovdesi>; cevap: TeklifEkleriCevabi };
  'GET /satin-alma-siparis-emri-sartnamesi': { cevap: SartnameEkiCevabi };
  'POST /satin-alma-siparis-emri-sartnamesi/bagla': { govde: z.input<typeof teklifEkiGovdesi>; cevap: SartnameEkiCevabi };
  'POST /satin-alma-siparis-emri-sartnamesi/:ozet/kaldir': { cevap: SartnameEkiCevabi };
  'POST /satin-alma-talepleri/:id/teklifler/:teklifId/ekler/:ozet/kaldir': { cevap: TeklifEkleriCevabi };
  'GET /satin-alma-talepleri/:id/cizimler': { cevap: TalepCizimleriCevabi };
  'POST /satin-alma-talepleri/:id/cizim-bagla': { govde: z.input<typeof talepCizimiGovdesi>; cevap: TalepCizimleriCevabi };
  'POST /satin-alma-talepleri/:id/cizimler/:ozet/kaldir': { cevap: TalepCizimleriCevabi };
  'POST /satin-alma-talepleri/:id/cizim-sec': { govde: z.input<typeof talepCizimiSecGovdesi>; cevap: TalepCizimleriCevabi };
  'POST /satin-alma-talepleri/:id/cizimler/:ozet/guncelle': { cevap: TalepCizimleriCevabi };
  'GET /satin-alma-cizim-secici/cizimler': { sorgu: z.input<typeof cizimSeciciSorgusu>; cevap: CizimSeciciCevabi };
  'GET /satin-alma-cizim-secici/klasorler': { cevap: SeciciKlasorlerCevabi };
  'GET /satin-alma-cizim-secici/klasorler/:klasorId/dosyalar': { sorgu: z.input<typeof seciciDosyalariSorgusu>; cevap: SeciciDosyalariCevabi };
  'GET /satin-alma-teklif-istek-formu': { cevap: TeklifIstekFormuCevabi };
  'POST /satin-alma-teklif-istek-formu/kaydet': { govde: z.input<typeof teklifIstekFormuKaydetGovdesi>; cevap: TeklifIstekFormuCevabi };
  'GET /satin-alma-siparis-faturalari': { sorgu: z.input<typeof siparisFaturalariSorgusu>; cevap: SiparisFaturalariCevabi };
  'POST /satin-alma-talepleri/:id/siparis-faturasi': { govde: z.input<typeof siparisFaturasiGovdesi>; cevap: SiparisFaturalariCevabi };
  'GET /satin-alma-firma-secenekleri': { sorgu: z.input<typeof firmaSecenekleriSorgusu>; cevap: FirmaSecenekleriCevabi };
  'POST /satin-alma-tedarikcileri/kaydet': { govde: z.input<typeof tedarikciKaydetGovdesi>; cevap: Tedarikci };
  'POST /satin-alma-tedarikcileri/:id/sil': { cevap: { tamam: true } };
  'GET /satin-alma-malzeme-secenekleri': { sorgu: z.input<typeof malzemeSecenekleriSorgusu>; cevap: MalzemeSecenekleriCevabi };
  'POST /satin-alma-katalogu/kaydet': { govde: z.input<typeof katalogKaydetGovdesi>; cevap: KatalogKaydi };
  'POST /satin-alma-katalogu/:id/sil': { govde: z.input<typeof katalogSilGovdesi>; cevap: { tamam: true } };
  'POST /satin-alma-ayarlari/kaydet': { govde: z.input<typeof ayarlarKaydetGovdesi>; cevap: Ayarlar };
  'GET /satin-alma-kg-fiyatlari': { cevap: KgFiyatlariCevabi };
  'GET /satin-alma-kg-fiyatlari/gecmis': { sorgu: z.input<typeof kgFiyatiGecmisiSorgusu>; cevap: KgFiyatiGecmisiCevabi };
  'POST /satin-alma-kg-fiyatlari/ekle': { govde: KgFiyatiEkleGovdesi; cevap: KgFiyatlariCevabi };
  'POST /satin-alma-kg-fiyatlari/:id/iptal': { govde: z.input<typeof kgFiyatiIptalGovdesi>; cevap: KgFiyatlariCevabi };
  'GET /satin-alma-kg-fiyatlari/malzemeler': { sorgu: z.input<typeof malzemeKgFiyatlariSorgusu>; cevap: MalzemeKgFiyatlariCevabi };
  'GET /satin-alma-tedarik-terminleri': { cevap: TedarikTerminleriCevabi };
  'POST /satin-alma-tedarik-terminleri/kaydet': { govde: z.input<typeof tedarikTerminiKaydetGovdesi>; cevap: TedarikTerminiKaydetCevabi };
  'POST /satin-alma-tedarik-terminleri/erteleme-notu': { govde: z.input<typeof ertelemeNotuGovdesi>; cevap: z.output<typeof ertelemeNotuCevabi> };
  'GET /satin-alma-fatura-eslemeleri/:belgeId': { cevap: FaturaEslemesiCevabi };
  'POST /satin-alma-fatura-eslemeleri/:belgeId/kaydet': { govde: z.input<typeof faturaEslemesiKaydetGovdesi>; cevap: FaturaEslemesiCevabi };
}

// 1094 b: teklif karşılaştırmasının sunucudaki hesabı. Tutarlar TL ve ondalık metindir (2 basamak); puanlar 0-100.
// Karar onaydaysa ya da sipariş verildiyse sabit kur ve faizle, değilse finansın bugünkü kuru ve faiziyle hesaplanır (1096 a).
// Tedarikçi başarımı bilinmiyorsa (puan, teslim ve kalite verisi yok) ya da termin girilmemişse null; o teklifte ağırlığı bilinen ölçütlere dağılır (2157).
const kriterSayilari = z.object({ maliyet: z.number(), termin: z.number().nullable(), tedarikci: z.number().nullable(), garanti: z.number() });
// 2454: birim başına bütçe kullanımı (TL, nominal). Birim kalemin kaynak birimi, yoksa talebin birimi; boş birim null. butce null: tanımsız.
// kullanilan: yılın siparişi verilmiş taleplerinin kalem tutarları; kalanı kapatılmış siparişte gerçekleşen teslim değeri (2462 a).
// hesaplanamayanKalem: kuru olmadığı için toplama girmeyen kalem sayısı.
const butceBirimSatiri = z.object({ birim: z.string().nullable(), butce: ondalikMetinSemasi.nullable(), kullanilan: ondalikMetinSemasi, hesaplanamayanKalem: z.number().int() });
export const butceKullanimiSorgusu = z.object({ yil: z.coerce.number<number>().int().min(2000).max(2100) });
export const butceKullanimiCevabi = z.object({ yil: z.number().int(), kaynak: butceKaynagi, sirketGeneli: ondalikMetinSemasi.nullable(), birimsizDepartman: ondalikMetinSemasi.nullable(), birimler: z.array(butceBirimSatiri) });
export type ButceKullanimiCevabi = z.output<typeof butceKullanimiCevabi>;
// Onay kırılımı: talebin kalemlerinin düştüğü her birim için bütçe, bu talep hariç yılın kullanımı ve bu alımın tutarı.
const talepButceSatiri = z.object({ birim: z.string().nullable(), butce: ondalikMetinSemasi.nullable(), yil: z.number().int(), kullanilan: ondalikMetinSemasi, buAlim: ondalikMetinSemasi });
// 4947: onay bekleyen kararların onaylı yıl bütçesindeki yeri. kalan bu alımdan öncedir; bütçe ya da kur yoksa tutar boş.
export const onayButcesiCevabi = z.object({
  asimiOnaylar: z.boolean(),
  talepler: z.array(z.object({
    talepId: uuid,
    satirlar: z.array(z.object({
      yil: z.number().int(), birim: z.string(), birimYazili: z.boolean(), kalem: z.string(), durum: z.enum(['sigiyor', 'asiyor', 'butcesiz', 'hesaplanamadi']),
      butce: ondalikMetinSemasi.nullable(), kalan: ondalikMetinSemasi.nullable(), buAlim: ondalikMetinSemasi.nullable(), kursuz: z.number().int(),
    })),
  })),
});
export type OnayButcesiCevabi = z.output<typeof onayButcesiCevabi>;
export const degerlendirmeCevabi = z.object({
  butce: z.array(talepButceSatiri),
  kurKaynagi: z.enum(['sabit', 'guncel']),
  kurKilidi: z.string().nullable(),
  // Sabit kur 7 günü geçtiyse ya da kur %3'ten fazla saptıysa siparişi durduracak ileti; yoksa boş.
  kilitUyarisi: z.string().nullable(),
  agirliklar: agirliklarSemasi,
  teklifler: z.array(z.object({
    teklifId: uuid,
    firmaId: firmaKimligi.nullable(),
    disarida: z.enum(['teknik', 'kursuz', 'fiyatsiz']).nullable(),
    kur: ondalikMetinSemasi.nullable(),
    toplam: ondalikMetinSemasi,
    tlToplam: ondalikMetinSemasi.nullable(),
    bugunkuDeger: ondalikMetinSemasi.nullable(),
    vadeKazanci: ondalikMetinSemasi.nullable(),
    vadeHesabaKatilmadi: z.boolean(),
    kapsanan: z.number().int(),
    tumKalemler: z.boolean(),
    termin: z.number().int().nullable(),
    gecikmeGun: z.number().int().nullable(),
    puan: z.number(),
    kriterPuani: kriterSayilari,
    satirlar: z.array(z.object({ kalemId: uuid, alinanMiktar: ondalikMetinSemasi, tutar: ondalikMetinSemasi, bugunkuDegerTl: ondalikMetinSemasi.nullable(), termin: z.number().int().nullable() })),
  })),
  sira: z.array(uuid),
  oneri: uuid.nullable(),
  bolme: z.object({
    atama: z.array(z.object({ kalemId: uuid, teklifId: uuid })),
    bugunkuDeger: ondalikMetinSemasi,
    tekTedarikci: ondalikMetinSemasi.nullable(),
    kazanc: ondalikMetinSemasi.nullable(),
    onerilir: z.boolean(),
  }).nullable(),
  // Verilmiş kararın tutarı ve onay limitindeki basamağı (1095 b: bilgi); karar yoksa ya da tutar hesaplanamıyorsa boş.
  // 4557: kararın seçtiği tedarikçilerin adı (bölünmüş kararda birden çok); Talepler tablosundaki fiyat onayı penceresi gösterir. Eski sunucu göndermez.
  karar: z.object({ tlToplam: ondalikMetinSemasi, bugunkuDeger: ondalikMetinSemasi, basamak: z.string().nullable(), firmalar: z.array(z.string()).optional() }).nullable(),
});
export type DegerlendirmeCevabi = z.output<typeof degerlendirmeCevabi>;

// 1104 a, 1105 a: kalemin kart ayrıntısı (malzemeler kartından). Sipariş verilmiş satırda siparişteki kopya, kart sonra değiştiyse
// `kartDegisti`. `tedarikciye` teklif isteğinde ve siparişte tedarikçiye giden alanlardır: fiyat, en az sipariş, tercih edilen tedarikçi ve kart notu gitmez.
export const kartAyrintisiSemasi = z.object({
  tur: z.string(), surum: z.number().int(), kaliteAdi: z.string().nullable(), formAdi: z.string().nullable(), aciklamalar: z.array(z.string()),
  standartlar: z.array(z.string()), tolerans: z.string().nullable(), durum: z.string().nullable(), yuzey: z.string().nullable(),
  sertifikalar: z.array(z.string()), ureticiUrunKodu: z.string().nullable(), mensei: z.string().nullable(), gtip: z.string().nullable(),
  enAzSiparis: ondalikMetinSemasi.nullable(), tercihTedarikci: z.string().nullable(), not: z.string().nullable(),
  // 3121: 12.11.2026'dan önce alınan sipariş kopyasında yoktur (geriye doldurulmaz).
  islem: z.string().nullable().optional(), olcu: z.string().nullable().optional(),
});
export const kartAyrintilariCevabi = z.object({
  kalemler: z.array(z.object({
    kalemId: uuid,
    malzemeNo: z.number().int().nullable(),
    // Kartın bugünkü hâli; kartsız kalemde ya da kart iptalse boş.
    guncel: kartAyrintisiSemasi.nullable(),
    siparisler: z.array(z.object({ teklifId: uuid, kopya: kartAyrintisiSemasi, zaman: z.string(), kartDegisti: z.boolean() })),
    tedarikciye: z.array(z.object({ ad: z.string(), deger: z.string() })),
  })),
});
export type KartAyrintisi = z.output<typeof kartAyrintisiSemasi>;
export type KartAyrintilariCevabi = z.output<typeof kartAyrintilariCevabi>;

// Ana sayfa pano kartları (kart #489): yetkisi olmayan sayı null gelir, sıfır uydurulmaz.
export const satinAlmaOzetiCevabi = z.object({
  onayBekleyen: z.number().int().nullable(),
  // 1. onayı (planlama) bekleyen talepler; yalnız 1. onayı verebilene. Eski sunucu göndermez.
  planlamaBekleyen: z.number().int().nullable().optional(),
  acikTalep: z.number().int().nullable(),
  teslimBekleyenSatir: z.number().int().nullable(),
  acikSiparis: z.number().int().nullable(),
  // TL, ondalık metin; kuru bilinmeyen açık sipariş varsa boş.
  acikSiparisTutari: z.string().nullable(),
  // 2425: ortak pano (iş kutusuyla aynı tanımlar). Sipariş sayıları tedarikçi siparişi, diğerleri talep sayar; en eski gün,
  // en çok geciken siparişin ya da ihtiyacı en çok geçen talebin bugüne kadarki günü (yoksa boş). Yalnız tam gören dolu görür.
  gecikenTeslim: z.number().int().nullable(),
  buHaftaGelecekTeslim: z.number().int().nullable(),
  siparisVerilecek: z.number().int().nullable(),
  kararVerilecek: z.number().int().nullable(),
  ihtiyaciGecen: z.number().int().nullable(),
  gecikenEnEskiGun: z.number().int().nullable(),
  ihtiyaciGecenEnEskiGun: z.number().int().nullable(),
  // 5699 D3: gecikenTeslim ve buHaftaGelecekTeslim'in saydığı siparişler, termini en eski önce, en çok 20. Masaüstünde duran pencere okur:
  // firma, kalem ve tutar bu listeye eklenmez. Yalnız tam görene gelir; eski sunucu göndermez.
  teslimler: z.array(z.object({ id: z.number().int(), no: z.string(), termin: tarih })).optional(),
});
export type SatinAlmaOzetiCevabi = z.output<typeof satinAlmaOzetiCevabi>;
// Dış operasyonlar (fason, kart #542): tarihler iş emrindedir, satın alma üretim emirlerinden okur. Adetler ve tarihler
// veri yoksa null; gecikme sunucuda hesaplanır (termin geçti ve dönüş yok: bugüne kadar, dönüş geç geldi: dönüşe kadar gün).
export const disOperasyonSemasi = z.object({
  isEmriId: z.number().int(),
  // Gidiş, dönüş ve tamamlama üretim emirlerinin uçlarına emir kimliğiyle gider (/adimli-emirler/:id/is-emirleri/:isEmriId/...).
  uretimEmriId: z.number().int(),
  emirNo: z.string(),
  urun: z.string().nullable(),
  opNo: z.number().int(),
  adim: z.string().nullable(),
  // 5455: giden parçanın hangi operasyondan çıktığı.
  parcaHali: fasonParcaHaliSemasi.optional(),
  firmaId: z.number().int().nullable(),
  firmaAdi: z.string().nullable(),
  // 2874: fason adımın firması seçilmedi; satın alma siparişle seçer. İsteğe bağlı: sunucu her zaman yazar.
  firmaBekleniyor: z.boolean().optional(),
  // 3708: fason siparişinde parçanın teslim yeri ("TMI" ya da ikinci firmanın adı) ve firmada kaynağında muayene yapılacağı notu; sunucu her zaman yazar.
  teslimYeri: z.string().optional(),
  kaynaktaMuayene: z.boolean().optional(),
  planlananGidis: tarih.nullable(),
  gerceklesenGidis: z.string().nullable(),
  termin: tarih.nullable(),
  ilkDonus: z.string().nullable(),
  sonDonus: z.string().nullable(),
  gonderilen: z.number().int().nullable(),
  donen: z.number().int().nullable(),
  hurda: z.number().int().nullable(),
  // İlk dönüşe göre (D3 b; eski ekranlar için korunur): dönüş yoksa bugüne kadar.
  gecikmeGun: z.number().int().nullable(),
  // 2424-a c: iki ölçü yan yana. Son dönüş: kalan adet varsa bugüne, yoksa son dönüşe göre termin aşımı (karneyle aynı).
  // Adet ağırlıklı: her dönüşün (hurda dahil) termin aşımı adediyle; dönmeyen adet bugüne göre. Termin yoksa ikisi de boş.
  gecikmeSonDonus: z.number().int().nullable(),
  gecikmeAgirlikli: z.number().nullable(),
  // 2426: mal kabul formu iş emriyle dolsun. Hizmet sipariş satırı ve firmanın stoktaki fason kutusu; bilinmiyorsa boş.
  siparisSatirId: z.number().int().nullable(),
  fasonKonumId: z.number().int().nullable(),
  // 4708: takip tablosundaki bağlantı; adımın verilmiş siparişi yoksa boş. İsteğe bağlı: sunucu her zaman yazar.
  siparis: z.object({ id: z.number().int(), no: z.string() }).nullable().optional(),
  // 1849: önceki iş emirleri bitti mi (fasona gönderilebilir mi); gidiş kaydıyla aynı kural.
  sirada: z.boolean(),
  // 2428: satırın dış işlem emri; canlıya geçiş göçünden önce açılmış ve göçe girmemiş iş için boş olabilir.
  dieId: z.number().int().nullable(),
  dieNo: z.string().nullable(),
  durum: z.enum(DIS_ISLEM_EMRI_DURUMLARI).nullable(),
});
// 2428: stoktaki partinin dış işlem emri (emirsiz fason): belge olduğu gibi, firma adı, sipariş satırı (kalem üzerinden) ve termin gecikmesi.
// Gidiş, dönüş ve tamamlama stoktan girer.
export const partiOperasyonuSemasi = disIslemEmriSemasi.extend({
  firmaAdi: z.string().nullable(),
  siparisSatirId: z.number().int().nullable(),
  gecikmeGun: z.number().int().nullable(),
});
// hazir: üretim emirlerinin fason listesi bağlı mı (bağlanana kadar liste boş, ekran bunu söyler).
export const disOperasyonlarCevabi = z.object({
  hazir: z.boolean(), operasyonlar: z.array(disOperasyonSemasi), partiOperasyonlari: z.array(partiOperasyonuSemasi),
});
// 2428: dış işlem emri ayrıntısı ve satın alma bağı (bağlı talep kalemleri ve sipariş satırları).
export const disOperasyonParametresi = z.object({ dieId: z.coerce.number<number>().int().positive().max(2147483647) });
export const disOperasyonAyrintisiCevabi = z.object({
  disIslemEmri: disIslemEmriSemasi,
  firmaAdi: z.string().nullable(),
  talepKalemleri: z.array(z.object({ talepId: uuid, talepNo: z.string(), kalemId: uuid, ad: z.string(), miktar: z.string().nullable(), birim: z.string(), durum: z.enum(TALEP_DURUMLARI) })),
  siparisSatirlari: z.array(z.object({ id: z.number().int(), talepId: uuid, siparisNo: z.string().nullable(), miktar: z.string(), birim: z.string(), tedarikciAdi: z.string().nullable() })),
});
export type PartiOperasyonu = z.output<typeof partiOperasyonuSemasi>;
export type DisOperasyonAyrintisiCevabi = z.output<typeof disOperasyonAyrintisiCevabi>;
export type DisOperasyon = z.output<typeof disOperasyonSemasi>;
export type DisOperasyonlarCevabi = z.output<typeof disOperasyonlarCevabi>;

// Fason süre ve termin grafikleri: gidişi ve dönüşü olan fason iş emirlerinin gerçekleşen geçmişi. Veri yoksa listeler boş gelir.
export const fasonSureleriSorgusu = z.object({ sonGun: z.coerce.number<number>().int().min(1).max(3650).prefault(365) });
// Kırılım: malzeme, operasyon, firma ve gönderilen adet. Süre ilk gidişten son dönüşe takvim günüdür (ondalık); aynı kırılımdaki
// iş emirlerinin ortalamasıdır. Malzemesi olmayan emirde malzeme alanları boş gelir.
export const fasonSureSatiri = z.object({
  malzemeNo: z.number().int().nullable(),
  malzemeAdi: z.string().nullable(),
  operasyonTipiId: z.number().int(),
  operasyonAdi: z.string().nullable(),
  firmaId: z.number().int(),
  firmaAdi: z.string().nullable(),
  adet: z.number().int(),
  ornekSayisi: z.number().int(),
  ortalamaSureGun: z.number(),
});
// Termin uyumu firma başına: fark = gerçek teslim (son dönüş) - termin (ilk gidiş + termin günü); artı geç, eksi erken. Termin günü
// olmayan iş emri dışarıda kalır.
export const fasonTerminUyumuSatiri = z.object({
  firmaId: z.number().int(),
  firmaAdi: z.string().nullable(),
  ornekSayisi: z.number().int(),
  gecKalanSayisi: z.number().int(),
  ortalamaFarkGun: z.number(),
});
export const fasonSureleriCevabi = z.object({ sureler: z.array(fasonSureSatiri), terminUyumu: z.array(fasonTerminUyumuSatiri) });
export type FasonSureSatiri = z.output<typeof fasonSureSatiri>;
export type FasonTerminUyumuSatiri = z.output<typeof fasonTerminUyumuSatiri>;
export type FasonSureleriCevabi = z.output<typeof fasonSureleriCevabi>;

// Malzeme kg fiyatı (kalite + form başına; form boş: kalitenin bütün formları). Geçmiş silinmez; güncel fiyat geçerlilik günü bugünü
// geçmemiş en son giriştir. TL karşılığı finansın güncel kurundan; kur yoksa boş.
const kaliteKodu = z.string().trim().min(1, 'Kalite boş olamaz.').max(60);
// 2455-A: kaynak (boş: belirtilmedi) ve iptal. İptal yeni satırdır; iptal edilen giriş güncelden düşer, geçmişte iptalEdildi ile görünür.
export const KG_FIYATI_KAYNAKLARI = ['tedarikci_teklifi', 'piyasa', 'son_alis'] as const;
const kgFiyatiSatiri = z.object({
  id: z.number().int(),
  kaynak: z.enum(KG_FIYATI_KAYNAKLARI).nullable(),
  iptalEdildi: z.boolean(),
  // Güvenlik E2: iptal edildiyse iptal kaydı (gerekçe, iptal eden, zaman); değilse null.
  iptal: z.object({ gerekce: z.string(), kisiAdi: z.string().nullable(), zaman: zamanSemasi }).nullable(),
  kaliteKodu: z.string(),
  form: z.string().nullable(),
  kgFiyati: ondalikMetinSemasi,
  paraBirimi: z.enum(PARA_BIRIMLERI),
  tryKgFiyati: ondalikMetinSemasi.nullable(),
  // 214 a: talaşın satış fiyatı (kg fiyatıyla aynı para biriminde); boşsa bilinmiyor.
  talasKgFiyati: ondalikMetinSemasi.nullable(),
  tryTalasKgFiyati: ondalikMetinSemasi.nullable(),
  gecerlilik: z.string(),
  aciklama: z.string(),
  kisiAdi: z.string().nullable(),
  zaman: zamanSemasi,
  // 1352 a: endüstriyel işlem ve aracı maliyeti katsayısı (çarpan); boşsa bilinmiyor. Etkin kg fiyatı ikisi de yazılıysa
  // kg fiyatı x işlem x aracı, aynı para biriminde; maliyet ve stok değeri hesaplarına girmez.
  islemKatsayisi: ondalikMetinSemasi.nullable(),
  araciKatsayisi: ondalikMetinSemasi.nullable(),
  etkinKgFiyati: ondalikMetinSemasi.nullable(),
});
// Katalogda kullanılan (aktif hammadde kartı olan) ama uygulanan fiyatı olmayan kalite + form, kart sayısıyla.
const fiyatsizKalite = z.object({ kaliteKodu: z.string(), aile: z.string().nullable(), form: z.string().nullable(), kartSayisi: z.number().int() });
// Hammadde stok değeri (TL): güncel kg fiyatıyla ve ortalama alış fiyatıyla; satır uygulanan kg fiyatı başına. Yalnız finans.oku
// olana döner (Stok ekranıyla aynı), değilse null. Stok bağlı değilse ya da fiyatlı stok yoksa tutarlar boş.
// 228 a: tutarlar yalnız kullanılabilir stoktandır; geri kalanı Stok'un değer gruplarıyla ayrı döner, değere girmez: kalite (karantina,
// kalite bekleyen ya da red), hurda, fason, yolda (sevkiyat dahil), diğer (istasyon, üretim çıkışı, ara alan).
export const STOK_AYRI_GRUPLARI = ['kalite', 'hurda', 'fason', 'yolda', 'diger'] as const;
export type StokAyriGrubu = (typeof STOK_AYRI_GRUPLARI)[number];
const ayriStokDegeri = z.object({ kgFiyatiyla: ondalikMetinSemasi.nullable(), alisFiyatiyla: ondalikMetinSemasi.nullable() });
const kgStokDegeri = z.object({
  kgFiyatiyla: ondalikMetinSemasi.nullable(),
  alisFiyatiyla: ondalikMetinSemasi.nullable(),
  kgFiyatsizKalem: z.number().int(),
  alisFiyatsizKalem: z.number().int(),
  ayriToplam: ayriStokDegeri,
  ayriGruplar: z.array(ayriStokDegeri.extend({ grup: z.enum(STOK_AYRI_GRUPLARI) })),
  satirlar: z.array(z.object({ kaliteKodu: z.string(), form: z.string().nullable(), tutar: ondalikMetinSemasi.nullable() })),
});
// 2455-A güncel satırın izleme alanları. kartta: kalite + form aktif hammadde kartlarında var. yasGun: geçerlilik gününden bugüne takvim günü;
// eskiMi: yasGun eskime ayarına ulaştı (ayar boşsa false). Son alış (F-4): uygulanan kartların en son alışının kg fiyatı siparişin para
// biriminde ve bugünkü kurla TL; çevrilemezse boş. sapmaYuzde (G1): son alış / kg fiyatı - 1, yüzde; aynı para biriminde doğrudan, farklıysa
// ikisi de bugünkü kurla TL. sapanMi: |sapma| sapma eşiğine ulaştı (biri boşsa false).
const guncelKgFiyatiSatiri = kgFiyatiSatiri.extend({
  kartta: z.boolean(),
  yasGun: z.number().int(),
  eskiMi: z.boolean(),
  sonAlisKgFiyatiDoviz: ondalikMetinSemasi.nullable(),
  sonAlisParaBirimi: z.enum(PARA_BIRIMLERI).nullable(),
  sonAlisKgFiyati: ondalikMetinSemasi.nullable(),
  sapmaYuzde: z.string().regex(/^-?\d+(\.\d{1,2})?$/).nullable(),
  sapanMi: z.boolean(),
});
export const kgFiyatlariCevabi = z.object({ fiyatlar: z.array(guncelKgFiyatiSatiri), fiyatsizKaliteler: z.array(fiyatsizKalite), stokDegeri: kgStokDegeri.nullable() });
export type KgStokDegeri = z.output<typeof kgStokDegeri>;
export type FiyatsizKalite = z.output<typeof fiyatsizKalite>;
export const kgFiyatiGecmisiSorgusu = z.object({ kalite: kaliteKodu, form: z.string().trim().min(1).max(40).optional() });
export const kgFiyatiGecmisiCevabi = z.object({ girisler: z.array(kgFiyatiSatiri) });
// Katsayı: sıfırdan büyük, en çok 100, en çok 4 ondalık (sütun numeric(10,4)).
const katsayi = z.string().trim().regex(/^\d{1,3}(\.\d{1,4})?$/, 'Katsayı en çok 4 ondalıklı sayı olur (ör. 1.15).')
  .refine((d) => Number(d) > 0 && Number(d) <= 100, 'Katsayı sıfırdan büyük ve en çok 100 olur.');
export const kgFiyatiEkleGovdesi = z.object({
  satirlar: z.array(z.object({
    kaliteKodu,
    form: z.string().trim().min(1).max(40).nullable(),
    kgFiyati: eksiOlmayan.refine((d) => !/^0*(\.0*)?$/.test(d), 'Kg fiyatı sıfırdan büyük olur.'),
    talasKgFiyati: eksiOlmayan.refine((d) => !/^0*(\.0*)?$/.test(d), 'Talaş fiyatı sıfırdan büyük olur.').nullable().prefault(null),
    islemKatsayisi: katsayi.nullable().prefault(null),
    araciKatsayisi: katsayi.nullable().prefault(null),
    paraBirimi: z.enum(PARA_BIRIMLERI),
    gecerlilik: tarih,
    aciklama: z.string().trim().max(500).prefault(''),
    kaynak: z.enum(KG_FIYATI_KAYNAKLARI).nullable().prefault(null),
  })).min(1, 'En az bir fiyat girin.').max(500),
});
export const kgFiyatiParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
export const kgFiyatiIptalGovdesi = z.object({ gerekce: z.string().trim().min(1, 'İptal gerekçesi yazın.').max(500) });
export type KgFiyatiIptalYazimi = z.output<typeof kgFiyatiIptalGovdesi>;
// Malzeme ekranı (köprü) malzemenin birim fiyatını buradan okur: en çok 200 malzeme no, virgülle. Fiyatı olmayan malzeme listede yoktur.
export const malzemeKgFiyatlariSorgusu = z.object({ nolar: z.string().regex(/^\d+(,\d+){0,199}$/).transform((m) => [...new Set(m.split(',').map(Number))]) });
const malzemeKgFiyati = z.object({
  malzemeNo: z.number().int(),
  kaliteKodu: z.string(),
  form: z.string().nullable(),
  kgFiyati: ondalikMetinSemasi,
  paraBirimi: z.enum(PARA_BIRIMLERI),
  tryKgFiyati: ondalikMetinSemasi.nullable(),
  gecerlilik: z.string(),
  birimFiyati: ondalikMetinSemasi.nullable(),
  tryBirimFiyati: ondalikMetinSemasi.nullable(),
  talasKgFiyati: ondalikMetinSemasi.nullable(),
  tryTalasKgFiyati: ondalikMetinSemasi.nullable(),
});
export const malzemeKgFiyatlariCevabi = z.object({ malzemeler: z.array(malzemeKgFiyati) });
export type MalzemeKgFiyatlariCevabi = z.output<typeof malzemeKgFiyatlariCevabi>;
export type KgFiyatiSatiri = z.output<typeof kgFiyatiSatiri>;
export type GuncelKgFiyatiSatiri = z.output<typeof guncelKgFiyatiSatiri>;
export type KgFiyatlariCevabi = z.output<typeof kgFiyatlariCevabi>;
export type KgFiyatiGecmisiCevabi = z.output<typeof kgFiyatiGecmisiCevabi>;
export type KgFiyatiEkleGovdesi = z.input<typeof kgFiyatiEkleGovdesi>;

// 533 a: malzemenin tedarik termini (malzeme başına tek satır, sahibi satın alma). termin boşsa malzeme termin bekler; gerekenTarih
// planın hesapladığı "olması gereken" tarihtir. Planlama ekranı da aynı kaydetme ucuna yazar.
export const tedarikTerminiSemasi = z.object({
  malzemeNo: z.number().int().positive(),
  termin: tarihSemasi.nullable(),
  gerekenTarih: tarihSemasi.nullable(),
  aciklama: z.string(),
  surum: surumSemasi,
  guncelleme: zamanSemasi,
});
// Açık sipariş satırı: plan bunu ayrıca okur (525 1 a); ekran yalnız gösterir, termin tablosuna yazılmaz.
export const terminSiparisiSemasi = z.object({ siparisNo: z.string(), tarih: tarihSemasi.nullable(), miktar: z.string(), birim: z.string() });
// 2433: termin takibi. Satır ihtiyaç kalemidir: malzemede malzeme başına (canlı plan ihtiyacı, açık talep, açık sipariş ve elle termin
// birleşir; 2433-2 a), hizmet ve fasonda talep kalemi başına. Durumu sunucu verir; ekran kodu rozete eşler.
export const TERMIN_TAKIP_TURLERI = ['malzeme', 'hizmet', 'fason'] as const;
export const TERMIN_DURUMLARI = ['gecikti', 'gec_kaliyor', 'teslim_tarihi_yok', 'eksik', 'termin_bekleniyor', 'talep_yolda', 'erken_geliyor', 'zamaninda', 'plan_istemiyor'] as const;
export type TerminDurumu = (typeof TERMIN_DURUMLARI)[number];
// Karşılayan: açık siparişin kalanı (tarih beklenen teslim; eski tarihsiz siparişte boş) ya da siparişi verilmemiş açık talep (tarih ihtiyaç tarihi).
export const terminKarsilayaniSemasi = z.object({
  tur: z.enum(['siparis', 'talep']),
  talepId: uuid, talepNo: z.string(), talepDurumu: z.enum(TALEP_DURUMLARI), teklifId: uuid.nullable(), siparisNo: z.string().nullable(),
  tarih: tarihSemasi.nullable(), miktar: z.string().nullable(), birim: z.string(),
});
export const terminTakipSatiri = z.object({
  anahtar: z.string(),
  tur: z.enum(TERMIN_TAKIP_TURLERI),
  malzemeNo: z.number().int().nullable(), kod: z.string().nullable(), ad: z.string(), birim: z.string().nullable(),
  // Malzemede canlı plan ihtiyacı; plan istemiyorsa ya da hizmet/fasonda miktar talep kaleminden, tarih talebin ihtiyaç tarihinden.
  ihtiyacMiktari: z.string().nullable(), gerekenTarih: tarihSemasi.nullable(),
  emirler: z.array(z.string()),
  karsilayanlar: z.array(terminKarsilayaniSemasi),
  // İhtiyaçla aynı birimdeki sipariş kalanı ve talep miktarı; ihtiyaç miktarı yoksa ikisi de boş.
  karsilanan: z.string().nullable(), eksik: z.string().nullable(),
  // Karşılayanlardan en geç gelecek olanın tarihi; sipariş yoksa elle termin.
  karsilayanTarih: tarihSemasi.nullable(),
  // Elle termin (2433-3 a): yalnız malzemede ve sipariş yokken; sipariş gelince boş döner (kayıt silinmez).
  elleTermin: tedarikTerminiSemasi.nullable(),
  durum: z.enum(TERMIN_DURUMLARI),
  // 4321: yalnız "Erken geliyor"da dolu; karşılayan tarihin gereken tarihten kaç gün önce olduğu.
  erkenGun: z.number().int().positive().nullable(),
  // 4321 (D2): son canlıya almada gereken tarih kaydıysa gün farkı (artı ileri, eksi öne) ve kaymanın anı; eşik altında ya da ilk görülmede null.
  kayma: z.object({ gun: z.number().int(), onceki: tarihSemasi, zaman: zamanSemasi }).nullable(),
});
export const tedarikTerminleriCevabi = z.object({
  terminler: z.array(tedarikTerminiSemasi.extend({
    malzemeKodu: z.string(), malzemeAdi: z.string(), kisiAdi: z.string().nullable(), siparisler: z.array(terminSiparisiSemasi),
  })),
  // Sunucu her zaman yazar; eski ekran fikstürleri için isteğe bağlı.
  takip: z.array(terminTakipSatiri).optional(),
  bugun: tarihSemasi,
});
export type TerminTakipSatiri = z.output<typeof terminTakipSatiri>;
export type TerminKarsilayani = z.output<typeof terminKarsilayaniSemasi>;
// surum null: malzemenin ilk termini (satır varsa 409). termin null: termin kaldırılır, malzeme yeniden termin bekler.
export const tedarikTerminiKaydetGovdesi = z.object({
  malzemeNo: z.number().int().positive().max(2147483647),
  termin: tarihSemasi.nullable(),
  aciklama: z.string().trim().max(200).prefault(''),
  surum: surumSemasi.nullable(),
});
export const tedarikTerminiKaydetCevabi = z.object({ termin: tedarikTerminiSemasi });
// 4321 D2b: erken gelen siparişin firmasına erteleme soruldu notu; talebin geçmişine yazılır, siparişin teslim tarihi değişmez (tarih bugünkü
// sipariş değişikliği akışıyla). Önerilen tarih isteğe bağlı.
export const ertelemeNotuGovdesi = z.object({
  talepId: uuid, teklifId: uuid,
  onerilenTarih: tarihSemasi.nullable(),
  not: z.string().trim().min(1, 'Not yazın.').max(500, 'En çok 500 karakter.'),
});
export const ertelemeNotuCevabi = z.object({ tamam: z.literal(true) });
export type ErtelemeNotuYazimi = z.output<typeof ertelemeNotuGovdesi>;
export type TedarikTermini = z.output<typeof tedarikTerminiSemasi>;
export type TedarikTerminleriCevabi = z.output<typeof tedarikTerminleriCevabi>;
export type TedarikTerminiKaydetYazimi = z.output<typeof tedarikTerminiKaydetGovdesi>;
export type TedarikTerminiKaydetCevabi = z.output<typeof tedarikTerminiKaydetCevabi>;

// 2413 a: iptalden önceki durum kayıtlı değilse (2413'ten önceki iptal) veriden türetilir; ekran bunu kullanıcıya söyler.
export const iptaliGeriAlCevabi = z.object({ talep: talepSemasi, durum: z.enum(TALEP_DURUMLARI), turetildi: z.boolean() });
// 4658 D2: "Düzenlemeye aç" ön bakışı (pencere) ve komutu. Engel varsa komut aynı iletiyle reddedilir; uyarılar harekete de yazılır.
export const siparisDuzenlemesiCevabi = z.object({ engel: z.string().nullable(), uyarilar: z.array(z.string()) });
export type SiparisDuzenlemesiCevabi = z.infer<typeof siparisDuzenlemesiCevabi>;
export const duzenlemeyeAcGovdesi = z.object({ gerekce: z.string().trim().min(1, 'Gerekçe zorunlu.').max(500), ...beklenenSurum });
export type DuzenlemeyeAcYazimi = z.infer<typeof duzenlemeyeAcGovdesi>;
export const duzenlemeyeAcCevabi = z.object({ talep: talepSemasi, uyarilar: z.array(z.string()) });
export type DuzenlemeyeAcCevabi = z.infer<typeof duzenlemeyeAcCevabi>;
export type IptaliGeriAlCevabi = z.infer<typeof iptaliGeriAlCevabi>;
export type IptaliGeriAlYazimi = z.infer<typeof iptaliGeriAlGovdesi>;
export type TalepBirlestirYazimi = z.output<typeof talepBirlestirGovdesi>;
export type TalepAyirYazimi = z.output<typeof talepAyirGovdesi>;
export type ParcaliOnayaGonderYazimi = z.output<typeof parcaliOnayaGonderGovdesi>;
export type KismiOnayYazimi = z.output<typeof kismiOnayGovdesi>;
export type ParcaliOnayaGonderGirdisi = z.input<typeof parcaliOnayaGonderGovdesi>;
export type ParcaliOnayaGonderCevabi = z.output<typeof parcaliOnayaGonderCevabi>;

// 2642 b: fatura (Finans belgesi) tutarının sipariş satırlarına eşlemesi. Tutar belgenin para biriminde, KDV hariç. surum belgenin eşleme
// sürümüdür (kayıt sayısı + kaldırılmış sayısı; 0'dan başlar), belge sürümü değil.
export const SATIR_YOLLARI = ['fason', 'bilinmiyor', 'stok', 'emir', 'proje', 'genel_gider'] as const;
export const ESLEME_DURUMLARI = ['yok', 'kismi', 'tam'] as const;
export const faturaEslemesiParametresi = z.object({ belgeId: z.coerce.number<number>().int().positive().max(2147483647) });
export const faturaEslemesiCevabi = z.object({
  belgeId: z.number().int(), belgeNo: z.string().nullable(), firmaAdi: z.string().nullable(), belgeTutari: ondalikMetinSemasi, paraBirimi: z.string(), siparisParaBirimi: z.string().nullable(), surum: z.number().int().min(0),
  // 4217 D4: belgenin siparişi açık bir gruptaysa grup (no, sipariş sayısı); değilse null.
  grup: z.object({ no: z.string(), siparisSayisi: z.number().int().min(1) }).nullable(),
  satirlar: z.array(z.object({
    siparisSatiriId: z.number().int(), kalemAdi: z.string(), miktar: ondalikMetinSemasi, birim: z.string(), siparisTutari: ondalikMetinSemasi,
    yol: z.enum(SATIR_YOLLARI), tutar: ondalikMetinSemasi.nullable(), baskaBelgelerden: ondalikMetinSemasi.nullable(),
    // 4217 D4: belgenin siparişi bir gruptaysa satırın siparişi (grup faturası bütün üyeleri gösterir); grupta değilse null.
    siparisNo: z.string().nullable(),
  })),
  bayat: z.array(z.object({ siparisSatiriId: z.number().int(), tutar: ondalikMetinSemasi })),
  eslenmemisKalan: ondalikMetinSemasi, oran: z.number().min(0).max(1).nullable(), esleme: z.enum(ESLEME_DURUMLARI),
});
export type FaturaEslemesiCevabi = z.output<typeof faturaEslemesiCevabi>;
export const faturaEslemesiKaydetGovdesi = z.object({
  surum: z.number().int().min(0).max(2147483647),
  satirlar: z.array(z.object({ siparisSatiriId: z.number().int().positive().max(2147483647), tutar: ondalikMetinSemasi })).max(500),
}).strict();
export type FaturaEslemesiKaydetGovdesi = z.output<typeof faturaEslemesiKaydetGovdesi>;

// 3279 a: Satın Alma > Tedarikçiler > Onaylı liste ve teklif rehberi. Kaynak Kalite Merkezi'dir; satın alma yazmaz. `kaliteBagli` false ise
// Kalite okunamadı (ekran "Kalite bilgisi alınamadı" der, kimseyi onaylı saymaz). Firma: satın alma tedarikçisi ya da Kalite kaydı ya da
// kararı olan; `kalite` null ise Kalite kaydı yok. Kategoriler Malzemeler ağacının düğümleri; kalem eşlemesi katalog kartının (tür, kod) anahtarıyla.
export const onayliListeCevabi = z.object({
  kaliteBagli: z.boolean(),
  firmalar: z.array(z.object({
    firmaId: firmaKimligi,
    ad: z.string(),
    satinAlmaTedarikcisi: z.boolean(),
    kalite: kmOnayliListeSatiri.nullable(),
    // Son 12 ay: satın alma siparişi sayısı ve firma karnesinin zamanında teslim oranı (yüzde; teslim yoksa null). Karnenin en az teslim
    // sayısının altında `yetersizVeri` (ekranda "veri az").
    sonYil: z.object({ siparis: z.number().int().nonnegative(), teslim: z.number().int().nonnegative(), zamanindaYuzde: z.number().nullable(), yetersizVeri: z.boolean() }),
  })),
  kategoriler: z.array(z.object({ tur: z.string(), kod: z.string(), ad: z.string(), ustAd: z.string(), aktif: z.boolean() })),
  malzemeKategorileri: z.array(z.object({ malzemeNo: z.number().int().positive(), tur: z.string(), kod: z.string() })),
  // 3279-2 a: talebin projesinin müşterisi (teklifte o müşterinin onayı olan firmalar önde); müşterisi olmayan proje yoktur.
  projeMusterileri: z.array(z.object({ projeId: z.number().int().positive(), musteriFirmaId: firmaKimligi, musteriAd: z.string() })),
});
export type OnayliListeCevabi = z.output<typeof onayliListeCevabi>;
export const inceleCevabi = z.object({ islendi: z.boolean() });
