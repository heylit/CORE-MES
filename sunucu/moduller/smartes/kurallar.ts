// SmartES bağlantısının saf kuralları (kart #778): satır eşleme, okuma penceresi, işaretleme ve iş emri gönderimi.
// Kural kodları SME-n; testleri KURAL-TEST.md'de.
import { beklemedeNedeni, type BekletmeHali, bekletmeRozeti } from './bekletme/kurallar.ts';
import { farkMetni, type GonderimFarki } from './elle-gonderim/kurallar.ts';
import { createHash } from 'node:crypto';
import { SMARTES_LISTE_TURLERI, SMARTES_OKUMA_KAYNAKLARI } from '#paylasilan/sozlesme/smartes.ts';
import type { SMARTES_KOD_NEDENLERI, SmartesEslemeTuru, SmartesMakineDurumu } from '#paylasilan/sozlesme/smartes.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { AdimYonetimi, AyirmaSonucu } from '../uretim-emirleri/disari.ts';
import { devirSiniri } from './devralma-kurallar.ts';
import { BOS_DEGER, mantiksal, metinAlani, tamSayi, tarihAlani } from './soap.ts';
import type { ParametreDegeri, Parametreler, TabloSatiri } from './soap.ts';

export type EslemeTuru = SmartesEslemeTuru;
export const OKUMA_KAYNAKLARI = SMARTES_OKUMA_KAYNAKLARI;
export type OkumaKaynagi = (typeof OKUMA_KAYNAKLARI)[number];

// Zamanlama (VARSAYIM, brief 8): üretim çekimi ve iş emri gönderimi 5 dk, duruş ve alarm 15 dk.
export const IS_ARALIKLARI_MS = {
  'is-emri-durumu': 5 * 60_000,
  durus: 15 * 60_000,
  alarm: 15 * 60_000,
  gonderim: 5 * 60_000,
  // Kalite, hurda, ambar okuması ve tanım gönderimi (VARSAYIM): on beş dakikada bir; tanımda niyet bir tur, gönderim sonraki turda gider.
  'kalite-ambar': 15 * 60_000,
  tanim: 15 * 60_000,
} as const;

// 4623 B: SmartES'te açık iş kayıtları dakikada bir okunur (adet okumasının sıklığı değişmez). Pencere dardır; aktifler
// (IncludeActives) başlangıcı eski olsa da gelir (VARSAYIM, canlıda doğrulanmadı). Hatada aralık geriCekilmeMs ile uzar.
export const ACIK_IS_ARALIGI_MS = 60_000;
export const ACIK_IS_GERI_MS = 2 * 60_000;
export const ACIK_IS_AKISI = 'acik-is';
// Son başarılı açık iş okuması bu süreden eskiyse "SmartES bilgisi eski".
export const ACIK_IS_ESKI_MS = 5 * 60_000;
export const acikIsPenceresi = (simdi: Date): { bas: Date; son: Date } => ({ bas: new Date(simdi.getTime() - ACIK_IS_GERI_MS), son: simdi });
export const acikIsMi = (k: { bitis: Date | null; bitti: boolean | null }): boolean => k.bitis === null && k.bitti !== true;
// 4623 B (Risk k2): satırlar başlangıcı en yeni önce işlenir; aynı makinedeki eski açık satır yenisini görür ve hareket üretmez.
export function yeniBaslayanOnce(satirlar: readonly TabloSatiri[]): TabloSatiri[] {
  const an = (s: TabloSatiri): number => isEmriDurumuOku(s)?.baslangic?.getTime() ?? -Infinity;
  return [...satirlar].sort((a, b) => an(b) - an(a));
}
export const acikIsBeklemeli = (ardisikHata: number, sonDeneme: Date | null, simdi: Date): boolean =>
  ardisikHata > 0 && sonDeneme !== null && simdi.getTime() - sonDeneme.getTime() < geriCekilmeMs(ardisikHata);

// 4531: iş emri gönderimi kısa tikle döner; tur ancak CORE'da adım değiştiyse (olaydan sonra commit payı kadar beklenir) ya da
// yedek aralık (IS_ARALIKLARI_MS.gonderim) dolduysa çalışır. İlk tik her zaman çalışır.
export const GONDERIM_TIKI_MS = 15_000;
export const GONDERIM_TETIK_BEKLEMESI_MS = 5_000;
export function gonderimZamaniMi(simdi: number, sonTur: number | null, tetik: number | null): boolean {
  if (sonTur === null || simdi - sonTur >= IS_ARALIKLARI_MS.gonderim) return true;
  return tetik !== null && simdi - tetik >= GONDERIM_TETIK_BEKLEMESI_MS;
}

// Pencere (SME-11): ilk okuma son 24 saatten başlar; her okuma en çok 24 saatlik pencere ister (uzun aralık zaman aşımına düşer,
// brief tuzak 7); sonraki pencere öncekinin sonundan 15 dk geriden başlar ki geç yazılan kayıt kaçmasın. Yinelenen kayıt SmartES
// kimliğiyle tekildir.
export const ILK_GERI_MS = 24 * 3_600_000;
export const AZAMI_PENCERE_MS = 24 * 3_600_000;
export const ORTUSME_MS = 15 * 60_000;

// Hatadan sonra aynı pencere yinelenmez (KD-044): her ardışık hatada pencere yarıya iner, en az 5 dk; büyük pencere zaman
// aşımına ya da boyut sınırına takılıp kaynağı kalıcı durdurmasın. Uzunluk son okunan andan sayılır: örtüşme pencereyi geri
// götürmez, her başarılı okuma en az asgari pencere kadar ilerler. Atlanmış pencerenin sonundan geriye örtüşülmez (yine bozuk gelirdi).
export const ASGARI_PENCERE_MS = 5 * 60_000;

export function okumaPenceresi(
  sonBitis: Date | null, simdi: Date, ardisikHata = 0, atlananSon: Date | null = null,
): { bas: Date; son: Date } {
  const uzunluk = Math.max(ASGARI_PENCERE_MS, AZAMI_PENCERE_MS / 2 ** Math.min(Math.max(ardisikHata, 0), 30));
  const t = simdi.getTime();
  if (sonBitis === null) {
    const bas = t - ILK_GERI_MS;
    return { bas: new Date(bas), son: new Date(Math.min(bas + uzunluk, t)) };
  }
  const bas = Math.min(Math.max(sonBitis.getTime() - ORTUSME_MS, atlananSon?.getTime() ?? -Infinity), t);
  return { bas: new Date(bas), son: new Date(Math.max(bas, Math.min(sonBitis.getTime() + uzunluk, t))) };
}

// Asgari pencerede art arda gelen bozuk cevap (okunamayan XML) o pencereyi atlatır; atlama hata metninde yazılır.
// Ağ hatası, zaman aşımı ve SmartES hatası pencereyi hiç atlatmaz: servis kapalıyken veri kaybolmasın.
export const ATLAMA_ESIGI = 3;
const ASGARIYE_INIS = Math.ceil(Math.log2(AZAMI_PENCERE_MS / ASGARI_PENCERE_MS));
export const pencereAtlanmaliMi = (bozuk: boolean, ardisikHata: number): boolean => bozuk && ardisikHata >= ASGARIYE_INIS + ATLAMA_ESIGI;

// Tur başına üst sınırlar: her SmartES çağrısı saniyeler sürebilir; tur bir sonraki turu geciktirmesin.
export const GONDERIM_TUR_SINIRI = 10;

// Başarısız denemeden sonra bekleme: 1, 2, 4 ... dk, en çok 1 saat.
export function geriCekilmeMs(ardisikHata: number): number {
  return Math.min(60 * 60_000, 60_000 * 2 ** Math.max(0, ardisikHata - 1));
}

const AZAMI_METIN = 2000;
export const kirp = (s: string): string => (s.length > AZAMI_METIN ? `${s.slice(0, AZAMI_METIN - 1)}…` : s);

// --- Satır eşleme ------------------------------------------------------------
// Alan adları SmartFactory servis belgesinden (10.6.2.17; madde numaraları yanlarında); canlı WSDL'de doğrulanmadı. Aday adlar sırayla
// denenir: ilk dolu olan alınır. Değişirse yalnız bu listeler değişir; ham satır her kayıtta saklandığından eski kayıtlar yeniden yorumlanabilir.
export const ALANLAR = {
  isEmriDurumu: {
    id: ['WORKORDER_STATUS_ID', 'WORKORDERSTATUS_ID'],
    isEmriNo: ['WORKORDER_NO', 'WORKORDERNO'],
    erpId: ['ERP_ID', 'ERPID'],
    istasyon: ['WORKSTATION_CODE'],
    operasyon: ['OPERATION_CODE'],
    makine: ['MACHINE_CODE'],
    stok: ['STOCK_NO'],
    saglam: ['OK'],
    red: ['RED'],
    makineSaglam: ['MACHINE_OK'],
    makineRed: ['MACHINE_RED'],
    baslangic: ['START_DATETIME'],
    bitis: ['END_DATETIME'],
    bitti: ['IS_DONE', 'ISDONE'],
    erpSaglam: ['ISERP_OK', 'IS_ERP_OK'],
    erpRed: ['ISERP_RED', 'IS_ERP_RED'],
    // 3760: aktif hareket (md. 40, "1, 2, 3"), adı ve kullanıcısı. Ad ve değer anlamları canlı satırda doğrulanmadı (AKTIVITE_DURUMLARI).
    aktivite: ['ACTIVITY', 'ACTIVITY_ID'],
    aktiviteAdi: ['ACTIVITY_NAME'],
    aktiviteBaslangic: ['ACTIVITY_START_DATETIME', 'ACTIVITY_DATETIME'],
    // 4676 (canlı satır, 22.12): kullanıcı kodu gelmez; açan LOG_USER, tamamlayan LOG_COMPLETED_USER. Değer SmartES kullanıcı listesinin
    // (UsersList) ID'sidir, koda oradan çevrilir (kullaniciKodu).
    acan: ['LOG_USER'],
    acanAdi: ['LOG_USER_NAME'],
    tamamlayan: ['LOG_COMPLETED_USER'],
    tamamlayanAdi: ['LOG_COMPLETED_USER_NAME'],
  },
  // DownTimeStatusListWithoutWorkOrder (md. 91): iş emrine bağlı olmadan başlatılan duruş; satırda iş emri yok, neden adla gelir.
  durus: {
    id: ['ID'],
    makine: ['MACHINE_CODE'],
    neden: ['DOWNTIME_NAME'],
    isEmriNo: [],
    baslangic: ['START_DATETIME'],
    bitis: ['END_DATETIME'],
  },
  // AlarmsList (md. 5): makine başına çağrılır, satırda kimlik ve makine yok; makine alanlarını çağıran ekler (ALARM_MAKINE_ALANLARI).
  alarm: {
    makineId: ['MACHINE_ID'],
    makine: ['MACHINE_CODE'],
    tip: ['ALARMTYPE'],
    kod: ['ALARMNO'],
    aciklama: ['ALARMTEXT'],
    baslangic: ['START_DATETIME'],
    bitis: ['END_DATETIME'],
  },
} as const;

const ilkAlan = (satir: TabloSatiri, adlar: readonly string[]): string | null => adlar.find((a) => metinAlani(satir, a) !== null) ?? null;
const metin = (s: TabloSatiri, adlar: readonly string[]): string | null => {
  const a = ilkAlan(s, adlar);
  return a === null ? null : kirpKod(metinAlani(s, a));
};
const sayi = (s: TabloSatiri, adlar: readonly string[]): number | null => {
  const a = ilkAlan(s, adlar);
  return a === null ? null : tamSayi(s, a);
};
const tarih = (s: TabloSatiri, adlar: readonly string[]): Date | null => {
  const a = ilkAlan(s, adlar);
  return a === null ? null : tarihAlani(s, a);
};
const bayrak = (s: TabloSatiri, adlar: readonly string[]): boolean | null => {
  const a = ilkAlan(s, adlar);
  return a === null ? null : mantiksal(s, a);
};
const kirpKod = (d: string | null): string | null => (d === null ? null : d.slice(0, 200));
// Kimlik pozitif tam sayıdır; yoksa satır tekil yazılamaz ve sayılarak atlanır (SME-12).
// Adet sütunları int: aralık dışı değer satırı reddettirmez, "veri yok" olur.
const adet = (s: TabloSatiri, adlar: readonly string[]): number | null => {
  const n = sayi(s, adlar);
  return n !== null && n >= -2_147_483_648 && n <= 2_147_483_647 ? n : null;
};
const kimlik = (s: TabloSatiri, adlar: readonly string[]): number | null => {
  const n = sayi(s, adlar);
  return n !== null && n > 0 ? n : null;
};

export interface IsEmriDurumuKaydi {
  smartesId: number;
  isEmriNo: string | null;
  erpId: string | null;
  istasyonKodu: string | null;
  operasyonKodu: string | null;
  makineKodu: string | null;
  stokNo: string | null;
  saglam: number | null;
  red: number | null;
  makineSaglam: number | null;
  makineRed: number | null;
  baslangic: Date | null;
  bitis: Date | null;
  bitti: boolean | null;
  erpSaglam: boolean | null;
  erpRed: boolean | null;
  aktivite: number | null;
  aktiviteAdi: string | null;
  aktiviteBaslangic: Date | null;
  kullanici: SatirKullanicisi;
  ham: TabloSatiri;
}

export interface DurusKaydi {
  smartesId: number;
  makineKodu: string | null;
  nedenKodu: string | null;
  isEmriNo: string | null;
  baslangic: Date | null;
  bitis: Date | null;
  ham: TabloSatiri;
}

export interface AlarmKaydi {
  smartesId: number;
  makineKodu: string | null;
  alarmKodu: string | null;
  aciklama: string | null;
  baslangic: Date | null;
  bitis: Date | null;
  ham: TabloSatiri;
}

// Satırdaki SmartES kullanıcısı: UsersList ID'si ve satırda gelen adı.
export interface SatirKullanicisi { id: number | null; ad: string | null }

// İşi tamamlayan, yoksa açan. Ad seçilen kullanıcınındır: tamamlayanın adı gelmediyse açanın adı onun yerine yazılmaz.
function satirKullanicisi(s: TabloSatiri): SatirKullanicisi {
  const a = ALANLAR.isEmriDurumu;
  const tamamlayan = kimlik(s, a.tamamlayan);
  const [id, ad] = tamamlayan !== null ? [tamamlayan, metin(s, a.tamamlayanAdi)] : [kimlik(s, a.acan), metin(s, a.acanAdi)];
  return { id, ad };
}

export function isEmriDurumuOku(s: TabloSatiri): IsEmriDurumuKaydi | null {
  const a = ALANLAR.isEmriDurumu;
  const id = kimlik(s, a.id);
  if (id === null) return null;
  return {
    smartesId: id, isEmriNo: metin(s, a.isEmriNo), erpId: metin(s, a.erpId), istasyonKodu: metin(s, a.istasyon), operasyonKodu: metin(s, a.operasyon),
    makineKodu: metin(s, a.makine), stokNo: metin(s, a.stok), saglam: adet(s, a.saglam), red: adet(s, a.red), makineSaglam: adet(s, a.makineSaglam),
    makineRed: adet(s, a.makineRed), baslangic: tarih(s, a.baslangic), bitis: tarih(s, a.bitis), bitti: bayrak(s, a.bitti),
    erpSaglam: bayrak(s, a.erpSaglam), erpRed: bayrak(s, a.erpRed), aktivite: sayi(s, a.aktivite), aktiviteAdi: metin(s, a.aktiviteAdi),
    aktiviteBaslangic: tarih(s, a.aktiviteBaslangic), kullanici: satirKullanicisi(s), ham: s,
  };
}

export function durusOku(s: TabloSatiri): DurusKaydi | null {
  const a = ALANLAR.durus;
  const id = kimlik(s, a.id);
  if (id === null) return null;
  return { smartesId: id, makineKodu: metin(s, a.makine), nedenKodu: metin(s, a.neden), isEmriNo: metin(s, a.isEmriNo), baslangic: tarih(s, a.baslangic), bitis: tarih(s, a.bitis), ham: s };
}

// AlarmsList satırında kimlik yok: kayıt makine, alarm tipi, alarm no ve başlangıç zamanıyla tekildir. Bunlardan türetilen pozitif kimlik
// (SHA-256'nın ilk 52 biti) smartes_id olur; aynı alarm sonraki okumada aynı kimlikle gelir, bitişi güncellenir. Makine, alarm no ya da
// başlangıç yoksa satır kimliksizdir; tip yoksa boş sayılır.
export function alarmKimligi(makineId: number, alarmTipi: string | null, alarmNo: string, baslangic: Date): number {
  const ozet = createHash('sha256').update(JSON.stringify([makineId, alarmTipi ?? '', alarmNo, baslangic.toISOString()])).digest('hex');
  return Number.parseInt(ozet.slice(0, 13), 16) + 1;
}

export function alarmOku(s: TabloSatiri): AlarmKaydi | null {
  const a = ALANLAR.alarm;
  const makineId = kimlik(s, a.makineId);
  const alarmNo = metin(s, a.kod);
  const baslangic = tarih(s, a.baslangic);
  if (makineId === null || alarmNo === null || baslangic === null) return null;
  return {
    smartesId: alarmKimligi(makineId, metin(s, a.tip), alarmNo, baslangic), makineKodu: metin(s, a.makine), alarmKodu: alarmNo, aciklama: metin(s, a.aciklama),
    baslangic, bitis: tarih(s, a.bitis), ham: s,
  };
}

// Alarm okuması önce makineleri alır (ActiveMachinesList, md. 1: ID, KOD); her makine için AlarmsList çağrılır ve satıra makine alanları eklenir.
export const MAKINE_LISTESI_METODU = 'ActiveMachinesList';
export const ALARM_MAKINE_ALANLARI = { id: 'MACHINE_ID', kod: 'MACHINE_CODE' } as const;
export const AKTIF_MAKINE_ALANLARI = { id: ['ID'], kod: ['KOD'] } as const;

export interface AktifMakine {
  id: number;
  kod: string | null;
}

// Kimliği pozitif tam sayı olmayan makine satırı atlanır: AlarmsList'e MachineID olmadan gidilmez.
export function smartesMakineleri(satirlar: readonly TabloSatiri[]): AktifMakine[] {
  const sonuc: AktifMakine[] = [];
  for (const s of satirlar) {
    const id = kimlik(s, AKTIF_MAKINE_ALANLARI.id);
    if (id !== null) sonuc.push({ id, kod: metin(s, AKTIF_MAKINE_ALANLARI.kod) });
  }
  return sonuc;
}

// 4566: adlar canlı WSDL'den (belgede StartDatetime yazılıydı; canlı servis StartDateTime bekler).
export const alarmParametreleri = (makineId: number, p: { bas: Date; son: Date }): Parametreler => [
  ['MachineID', makineId], ['StartDateTime', p.bas], ['EndDateTime', p.son],
];

export const alarmSatiri = (s: TabloSatiri, m: AktifMakine): TabloSatiri => ({
  ...s, [ALARM_MAKINE_ALANLARI.id]: String(m.id), ...(m.kod === null ? {} : { [ALARM_MAKINE_ALANLARI.kod]: m.kod }),
});

// --- Okuma çağrıları (brief 7.2, 7.4) -----------------------------------------

// DownTimeList ve RejectsList parametre almaz, tanım (ad, renk, grup) döner; hareket değildir (md. 37, 38). Alarm makine başına okunur.
export const OKUMA_METOTLARI: Readonly<Record<OkumaKaynagi, string>> = {
  'is-emri-durumu': 'WorkOrdersStatusList',
  durus: 'DownTimeStatusListWithoutWorkOrder',
  alarm: 'AlarmsList',
};

// Filtre "All": işaret durumuna güvenilmez, tekillik TMI'dedir (brief tuzak 14: yanlış yazılan filtre sessizce All olur).
// Duruş metodunun adları canlı WSDL'den (4566; belgedeki büyük harfli adlar ve istasyon/makine süzgeci serviste yok). Süren duruş da
// gelir, bitişi sonraki okumada güncellenir.
export function okumaParametreleri(kaynak: Exclude<OkumaKaynagi, 'alarm'>, p: { bas: Date; son: Date }): Parametreler {
  if (kaynak === 'durus') return [['StartDatetime', p.bas], ['EndDatetime', p.son], ['IncludeActives', true]];
  return [
    ['StartDatetime', p.bas], ['EndDatetime', p.son], ['IncludeActives', true], ['WorkorderNo', ''], ['TrackingNo', ''], ['ErpID', ''],
    ['WorkstationCode', ''], ['OperationCode', ''], ['MachineCode', ''], ['StockNo', ''], ['WorkorderStatusFilter', 'All'],
  ];
}

// 4619: SmartES'ten alınan emrin geçmiş okuması aynı metodu aynı parametrelerle ister; yalnız iş emri numarasıyla süzülür.
export function gecmisSayimParametreleri(no: string, p: { bas: Date; son: Date }): Parametreler {
  return okumaParametreleri('is-emri-durumu', p).map(([ad, deger]) => [ad, ad === 'WorkorderNo' ? no : deger]);
}
// Tur başına en çok 6 pencere, emir başına 2; emirler en az ilerlemiş olandan sırayla (geride kalan tek emir öteki emirleri bekletmesin).
export const GECMIS_SAYIM_TUR_SINIRI = 6;
export const GECMIS_SAYIM_EMIR_SINIRI = 2;
export interface GecmisSayimAdayi { no: string; imlec: Date | null }
export function gecmisSayimSirasi(adaylar: readonly GecmisSayimAdayi[], acilis: Date): { no: string; bas: Date }[] {
  return adaylar.map((a) => ({ no: a.no, bas: a.imlec ?? acilis })).sort((x, y) => x.bas.getTime() - y.bas.getTime() || x.no.localeCompare(y.no));
}
// Pencere imleçten başlar, en çok 24 saat; şimdiyi geçmez. Bitiş şimdiye ulaşınca okuma biter.
export function gecmisSayimPenceresi(bas: Date, simdi: Date): { bas: Date; son: Date; bitti: boolean } {
  const son = Math.min(bas.getTime() + AZAMI_PENCERE_MS, simdi.getTime());
  return { bas, son: new Date(son), bitti: son >= simdi.getTime() };
}

// --- İş emri gönderimi (SME-14) -------------------------------------------------

export interface GidecekIsEmri {
  isEmriId: number;
  emirNo: string;
  opNo: number;
  ad: string;
  durum: 'planli' | 'basladi';
  adet: number;
  oncelik: number;
  teslim: string | null;
  baslangic: string | null;
  ayarSuresiDk: string | null;
  birimSureDk: string | null;
  istasyonKodu: string;
  makineKodu: string | null;
  stokNo: string;
  stokAdi: string | null;
  // SmartES OperationCode: operasyon tipinden kurulur (`smartesOperasyonKodu`); tip yoksa boş (gönderilmez).
  operasyonKodu: string;
  // 4584: CORE emrinin proje kodu; yalnız proje gönderimi açıkken ve emrin projesi varken dolu. Doluyken ProjectCode gider ve çağrı
  // proje metoduna döner (IS_EMRI_PROJE_METODU); yoksa parametre listesi ve özet eskisi gibidir (projesiz emir yeniden gitmez).
  projeKodu?: string | null;
}

export const IS_EMRI_METODU = 'WorkOrdersCreateUpdate';
// 4651: canlı WSDL'deki ad. Servis bunu WorkOrdersCreateUpdate'in aşırı yüklemesi olarak verir (portType'ta operation adı aynı, gerçek ad
// input öğesinin name niteliğinde); belgenin "WorkOrdersCreateUpdate1" adı .NET istemci üretecinin adıdır, SOAP adı değildir.
export const IS_EMRI_PROJE_METODU = 'WorkOrdersCreateUpdateWithExtraDescriptionAndProjectCode';
// Parametrelerde ProjectCode varsa (özetten kurulan kapanış dahil) çağrı proje metoduna gider.
export const isEmriMetodu = (p: Parametreler): string => (p.some(([a]) => a === 'ProjectCode') ? IS_EMRI_PROJE_METODU : IS_EMRI_METODU);
export const OPERASYON_LISTE_METODU = 'OperationList';

// Aynı SmartES koduna birden çok CORE kaydı bağlıysa (atölyenin tek iş istasyonu) koddan kayıt çıkarılamaz: null.
export function koddanTekKayit(eslemeler: readonly { tmiId: number; smartesKod: string }[], kod: string): number | null {
  const uyan = eslemeler.filter((e) => e.smartesKod === kod);
  return uyan.length === 1 ? (uyan[0]?.tmiId ?? null) : null;
}

// 4676: SmartES kullanıcı ID'sinden eşleme kodu ve görünen ad, SmartES kullanıcı listesinin aynasından. Kod kişiye eşlemede kullanılır,
// ad yalnız gösterilir. Aynı ID listede yeniden kullanılmışsa şimdiki satır geçerlidir; iki farklı koda çıkan ID çevrilmez.
export interface KullaniciListeSatiri { smartesId: number | null; kod: string | null; ad: string | null; var: boolean }
export interface CozulenKullanici { kod: string | null; ad: string | null }
export function kullaniciCoz(k: SatirKullanicisi, liste: readonly KullaniciListeSatiri[]): CozulenKullanici {
  if (k.id === null) return { kod: null, ad: k.ad };
  const uyan = liste.filter((l) => l.smartesId === k.id);
  const gecerli = uyan.some((l) => l.var) ? uyan.filter((l) => l.var) : uyan;
  const tek = new Set(gecerli.map((l) => l.kod)).size === 1 ? gecerli[0] : undefined;
  return { kod: tek?.kod ?? null, ad: k.ad ?? tek?.ad ?? tek?.kod ?? `Kullanıcı no ${String(k.id)}` };
}

// Yedek kişiyle yazılan kaydın notu (Üretim akışında Neden, hatalı parçada açıklama): üreten yedek kişidir, not SmartES'teki kullanıcıyı
// söyler. Satırda kullanıcı hiç yoksa adsız.
export const smartesYedekKisiNotu = (kullaniciAdi: string | null): string =>
  (kullaniciAdi === null ? 'SmartES kullanıcısı yok' : `SmartES kullanıcısı: ${kullaniciAdi} (kişi bulunamadı)`);

// 4676 (kullanıcı kararı 22.12: "varsa alsın, yoksa sayıyı alsın"): eşli etkin kişi yoksa ayardaki yedek kişi; o da yoksa ya da pasifse
// kayıt bekler (null). pasifEslenen: yedek yokken eşli pasif kişiyle yazılır (hareket; sayım pasif kişiyle hiç yazılmaz).
export function yazimKisisi(
  eslenen: number | null, etkinler: ReadonlySet<number>, yedek: number | null, pasifEslenen = false,
): { kisiId: number; yedek: boolean } | null {
  if (eslenen !== null && etkinler.has(eslenen)) return { kisiId: eslenen, yedek: false };
  if (yedek !== null && etkinler.has(yedek)) return { kisiId: yedek, yedek: true };
  return pasifEslenen && eslenen !== null ? { kisiId: eslenen, yedek: false } : null;
}

// 4549 D5: iş emrinin bütün makineleri tek MachineCode alanında gider (WorkOrdersCreateUpdate, Varchar(Max), "makine kodu bilgileri"):
// ana makine başta, adaylar sırayla, virgülle. Ayıracı servis belgesi bu alan için yazmaz; belgenin öteki çoklu makine alanları
// (MachineIDs, MachineCodes) virgül kullanır (VARSAYIM, canlıda doğrulanacak). Eşlemesi olmayan makine atlanır; hiçbiri yoksa boş.
export function makineKoduAlani(birincil: string | null, adaylar: readonly (string | null | undefined)[]): string | null {
  const kodlar = [...new Set([birincil, ...adaylar].flatMap((k) => (k == null || k.trim() === '' ? [] : [k.trim()])))];
  return kodlar.length === 0 ? null : kodlar.join(',');
}

// SmartES iş emri no: üretim emri no ve adım no (her adım ayrı iş emridir, brief tuzak 12).
export const smartesIsEmriNo = (emirNo: string, opNo: number): string => `${emirNo}-${opNo}`;
// SmartES operasyon kodu = önek + numara (TRN20); numara tür içi sıradır (`turIciNumaralar`, 4528 b). Önek tipin SmartES eşlemesi, yoksa
// CORE tip kodudur. Tip kodu SmartES operasyon listesinde aynen varsa (geçici tipler: FRZ20) kod aynen gider, numara eklenmez (VARSAYIM,
// FARK.md). Tipi olmayan adımın kodu null.
export interface OperasyonTipiKodu { kod: string; smartesOnek: string | null }
export function smartesOperasyonKodu(numara: number, tip: OperasyonTipiKodu | null | undefined, listedekiler: ReadonlySet<string> | null = null): string | null {
  if (tip == null) return null;
  if (tip.smartesOnek === null && listedekiler?.has(tip.kod.toLowerCase())) return tip.kod;
  return `${tip.smartesOnek ?? tip.kod}${numara}`;
}

// 4528 b: kodun numarası adımın tür içindeki sırasıdır (3377 a: TRN10, FRZ10, TRN20); OP numarası rotadaki sıradır. Üretim emrinin kendi
// adımları sayılır (her adım SmartES'te ayrı iş emridir, emre eklenen adım da): iptal edilmemiş, aynı operasyon tipindeki adımlar OP sırasıyla.
// Çok katmanlı emirde her parça (düğüm) kendi rotasıdır: numara parçanın içinde baştan başlar (5766); düğümsüz adım emrin kendi ürünündür.
// Sonuç iş emri kimliğinden numaraya; listede olmayan adımın numarası yoktur.
export const KOK_DUGUM = '0';
export function turIciNumaralar(
  adimlar: readonly { isEmriId: number; uretimEmriId: number; opNo: number; operasyonTipiId: number; durum: string; dugum?: string }[],
): Map<number, number> {
  const sonuc = new Map<number, number>();
  const sayac = new Map<string, number>();
  for (const a of [...adimlar].filter((x) => x.durum !== 'iptal').sort((x, y) => x.uretimEmriId - y.uretimEmriId || x.opNo - y.opNo)) {
    const anahtar = `${String(a.uretimEmriId)}|${a.dugum ?? KOK_DUGUM}|${String(a.operasyonTipiId)}`;
    const n = (sayac.get(anahtar) ?? 0) + 1;
    sayac.set(anahtar, n);
    sonuc.set(a.isEmriId, n * 10);
  }
  return sonuc;
}

// 4608: "CORE'a al" penceresi rota adımının SmartES kodunu gönderimdeki kuralla gösterir (ayrı hesap yok): rota tek emir sayılır,
// numara `turIciNumaralar`, kod `smartesOperasyonKodu`. Fason ve sayımsız adım da tür içi sırada sayılır (gönderimde de sayılır).
// Tipi bulunmayan adımın kodu null. Liste (OperationList) burada aranmaz: pencere kuralın kodunu gösterir.
export function rotaSmartesKodlari(
  rota: readonly { opNo: number; operasyonTipiId: number }[], tip: (operasyonTipiId: number) => OperasyonTipiKodu | null,
): Map<number, string | null> {
  const numaralar = turIciNumaralar(rota.map((a) => ({ isEmriId: a.opNo, uretimEmriId: 0, opNo: a.opNo, operasyonTipiId: a.operasyonTipiId, durum: 'planli' })));
  return new Map(rota.map((a) => [a.opNo, smartesOperasyonKodu(numaralar.get(a.opNo) ?? a.opNo, tip(a.operasyonTipiId))]));
}

// 4528 b: SmartES'e gönderilmiş iş emri gönderdiği kodla kalır (eski kuralla giden TRN30 dahil): sayımı süren işin operasyonu SmartES'te
// değişmez. Adımın tipi değiştiyse (kod artık tipin önekiyle başlamıyorsa) korunmaz, bugünkü kuralla yeniden kurulur. Gönderilmemişte null.
export function korunanKod(gonderilen: string | null | undefined, tip: OperasyonTipiKodu | null | undefined): string | null {
  if (tip == null || gonderilen == null || gonderilen === '') return null;
  const onek = (tip.smartesOnek ?? tip.kod).toLowerCase();
  const k = gonderilen.toLowerCase();
  return k === tip.kod.toLowerCase() || (k.startsWith(onek) && /^\d+$/.test(k.slice(onek.length))) ? gonderilen : null;
}

// 5766: çok katmanlı emirde adımın işlediği alt parça; emrin kendi ürününün adımı haritada yoktur. Emre elle eklenen adımın rotada
// numarası yoktur; düğümü yazılmamışsa önündeki adımın (başta ise ilk adımın) parçasını işler. `adimlar` emir içinde iş sırasındadır.
export interface AdimParcasi { dugum: string; malzemeNo: number; rotaOpNo: number | null }
export function adimParcalari(
  adimlar: readonly { isEmriId: number; uretimEmriId: number }[],
  dugumler: ReadonlyMap<number, { dugum: string; dugumMalzemeNo: number; kaynakOpNo: number | null }>,
): Map<number, AdimParcasi> {
  const sonuc = new Map<number, AdimParcasi>();
  const sonDugum = new Map<number, { dugum: string; dugumMalzemeNo: number }>();
  for (const a of [...adimlar].reverse()) { const d = dugumler.get(a.isEmriId); if (d !== undefined) sonDugum.set(a.uretimEmriId, d); }
  for (const a of adimlar) {
    const kendi = dugumler.get(a.isEmriId);
    const d = kendi ?? sonDugum.get(a.uretimEmriId);
    if (d === undefined) continue;
    sonDugum.set(a.uretimEmriId, d);
    if (d.dugum !== KOK_DUGUM) sonuc.set(a.isEmriId, { dugum: d.dugum, malzemeNo: d.dugumMalzemeNo, rotaOpNo: kendi?.kaynakOpNo ?? null });
  }
  return sonuc;
}

// 5766: alt parçanın adımı kendi stok koduyla gider. Daha önce başka stokla (mamulün koduyla) gönderilmiş adım o stokla kalır: iş SmartES'te
// sürerken stoğu değişmez, otomatik kipte kendiliğinden yeniden gitmez. `parcaKodlari` alt parçanın kendi kodlarıdır (kart, SmartES); emrin kendi
// ürününde null. Stok yalnız kodla birlikte korunur: tek başına kalsa mamulün aynı kodlu işiyle çakışırdı.
export interface GidenStok { no: string; ad: string | null }
export function korunanStok(gonderilen: GidenStok | null, parcaKodlari: readonly string[] | null, korunanKod_: string | null): GidenStok | null {
  return gonderilen !== null && parcaKodlari !== null && korunanKod_ !== null && !parcaKodlari.includes(gonderilen.no) ? gonderilen : null;
}

// Bugünkü gönderim kuralı, nedenli: kod kurulamıyorsa nedenKodu ekranın bağlantısını seçer. Tip kodu numara içeriyor ve önek eşlemesi yoksa
// (eski kayıtlı tip, TRN20) ikinci numara eklenmez: "TRN2020" gibi bozuk kod gönderilmez, adım önek verilene dek bekler. Liste verilmişse
// (null: okunmadı) kurulan kod listede aranır; numaralı tip kodunun birleşik hali listedeyse o gider.
export type KodNedeni = Exclude<(typeof SMARTES_KOD_NEDENLERI)[number], 'liste-disi'>;
export type OperasyonKoduSonucu = { kod: string; nedenKodu: null; neden: null } | { kod: null; nedenKodu: KodNedeni; neden: string };
export function operasyonKoduKur(numara: number, tip: OperasyonTipiKodu | null | undefined, listedekiler: ReadonlySet<string> | null): OperasyonKoduSonucu {
  if (tip == null) return { kod: null, nedenKodu: 'tip-yok', neden: 'Adımın operasyon tipi yok' };
  const tipKoduListede = tip.smartesOnek === null && listedekiler?.has(tip.kod.toLowerCase()) === true;
  // Birleşik kod (OP2 + 20 = OP220) SmartES listesinde varsa bozuk sayılmaz; liste okunmadıysa (null) doğrulanamaz, önek istenir.
  const birlesikListede = listedekiler?.has(`${tip.kod}${numara}`.toLowerCase()) === true;
  if (tip.smartesOnek === null && !tipKoduListede && !birlesikListede && /\d$/.test(tip.kod)) {
    return { kod: null, nedenKodu: 'onek-yok', neden: `Operasyon tipi ${tip.kod}’nin SmartES öneki yok; Eşlemeler > Operasyon tipi’nden önek verin` };
  }
  const kod = smartesOperasyonKodu(numara, tip, listedekiler);
  if (kod === null) return { kod: null, nedenKodu: 'tip-yok', neden: 'Adımın operasyon tipi yok' };
  if (listedekiler !== null && !listedekiler.has(kod.toLowerCase())) return { kod: null, nedenKodu: 'smartes-kodu-yok', neden: `SmartES'te ${kod} operasyonu yok` };
  return { kod, nedenKodu: null, neden: null };
}

// OperationList satırlarındaki kodlar (küçük harfle). Satır var ama hiçbirinde kod alanı yoksa null: alan adı yanlış varsayılmıştır, "yok" sayılıp iş emri bekletilmez ya da gönderilmez.
export function operasyonListesiKodlari(satirlar: readonly TabloSatiri[]): Set<string> | null {
  const kodlar = new Set<string>();
  for (const s of satirlar) {
    const k = listeKaydiOku('operasyon', s)?.kod;
    if (k != null) kodlar.add(k.toLowerCase());
  }
  return satirlar.length > 0 && kodlar.size === 0 ? null : kodlar;
}

// Eşleme ekranı: operasyon tipinin SmartES karşılığı bir önektir; SmartES kodlarından sondaki rakamlar atılarak öneriler çıkar (TRN10, TRN20 -> TRN).
export function operasyonOnekleri(kodlar: readonly string[]): string[] {
  return [...new Set(kodlar.map((k) => k.replace(/\d+$/, '')).filter((k) => k !== ''))].sort();
}

// Tarih metni (yyyy-mm-dd; zaman metninin ilk on karakteri) SmartES saat diliminde günün başı olarak gider; zamana çeviren istemcinin saat dilimidir.
const gunBasi = (t: string): Date => tarihAlani({ T: `${t.slice(0, 10)}T00:00:00` }, 'T') ?? new Date(Number.NaN);

// 4529: iş emrinin SmartES süreleri saniye, parça başı (SmartES iş emri süresini adet x (üretim + yenileme) / çarpan hesaplar).
// 4664 (kullanıcı kararı 21.12): null boş süredir, 0 sayılmaz; xsi:nil gider ve SmartES kendi süresini kullanır. Üç alan bağımsızdır.
export interface SmartesSureleri { hazirlik: number | null; uretim: number | null; yenileme: number | null }
export const BOS_SURELER: SmartesSureleri = { hazirlik: null, uretim: null, yenileme: null };
// Yalnız 16.12 numara düzeltmesi: o gün dakika x adet giden yanlış süreler 0 ile ezilir.
export const SIFIR_SURELER: SmartesSureleri = { hazirlik: 0, uretim: 0, yenileme: 0 };
const sureDegeri = (s: number | null): ParametreDegeri => s ?? BOS_DEGER;

const saniye = (dk: string | number | null): number | null => {
  if (dk === null) return null;
  const n = Number(dk);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 60) : null;
};

// Süre gönderimi açıkken: hazırlık = iş emrinin ayar süresi (rotada hazırlık + ayar); yenileme = değişim; üretim = birim - değişim
// (CORE'da birim süre işlem + değişimdir; birim üretime gitseydi değişim SmartES toplamında iki kez sayılırdı). Bilinmeyen süre 0 gider.
export function acikSureler(ayarSuresiDk: string | null, birimSureDk: string | null, degisimSuresiDk: string | number | null): SmartesSureleri {
  const birim = saniye(birimSureDk);
  const degisim = Math.min(saniye(degisimSuresiDk) ?? 0, birim ?? 0);
  return { hazirlik: saniye(ayarSuresiDk) ?? 0, uretim: birim === null ? 0 : birim - degisim, yenileme: degisim };
}

// Parametre adları servisin (WSDL) adlarıdır: belgenin yazımı (WorkOrderNo, WorkOrderDate, Multipler, QuantityUpdate) canlı serviste
// yoktu, ASMX bilmediği adı yok sayar ve numarasız iş emrine kendi SMRT numarasını verir (4529, 16.12 hazırlık kontrolü).
export function isEmriParametreleri(i: GidecekIsEmri, kapanis: 'yok' | 'bitti' | 'pasif', bugun: string, sureler: SmartesSureleri = BOS_SURELER): Parametreler {
  return [
    ['WorkOrdersNo', smartesIsEmriNo(i.emirNo, i.opNo)],
    ['WorkstationCode', i.istasyonKodu],
    ['OperationCode', i.operasyonKodu],
    ['MachineCode', i.makineKodu ?? ''],
    ['WorkOrdersDate', gunBasi(i.baslangic ?? bugun)],
    ['StockNo', i.stokNo],
    ['Quantity', i.adet],
    ['Multiplier', 1],
    ['EstimatedPreparationTime', sureDegeri(sureler.hazirlik)],
    ['EstimatedRunTime', sureDegeri(sureler.uretim)],
    ['EstimatedResetTime', sureDegeri(sureler.yenileme)],
    ['Description', `${i.emirNo} / ${i.opNo} ${i.ad}`.slice(0, 200)],
    ['Priority', i.oncelik],
    ['IsPassive', kapanis === 'pasif'],
    ['IsDone', kapanis === 'bitti'],
    ['IsQualityControl', false],
    ['StockDescription', (i.stokAdi ?? '').slice(0, 150)],
    ['ErpID', String(i.isEmriId)],
    ['DeliveryDatetime', i.teslim === null ? null : gunBasi(i.teslim)],
    ['Priority2', 0],
    ['TrackingNo', i.emirNo],
    ['RouteCode', ''],
    ...(i.projeKodu == null ? [] : [['ProjectCode', i.projeKodu] as const]),
  ];
}

export const SURE_AYARI = 'smartes.sure-gonderimi';
export const SURE_PARAMETRELERI = ['EstimatedPreparationTime', 'EstimatedRunTime', 'EstimatedResetTime'] as const;

// Gönderilen alanların özeti: değişmeyen iş emri yeniden gönderilmez, değişen (adet, istasyon, makine, termin...) gönderilir.
// Süre gönderimi kapalıyken süreler özete girmez: rotada süre değişmesi gönderim tetiklemez; ayar değişince özet değişir, açık adımlar bir
// kez yeniden gider.
export function gonderimOzeti(p: Parametreler, sureOzette = false): string {
  const disarida = new Set<string>(sureOzette ? [] : SURE_PARAMETRELERI);
  return JSON.stringify(p.filter(([a]) => !disarida.has(a)).map(([a, d]) => [a, d instanceof Date ? d.toISOString() : d === BOS_DEGER ? null : d]));
}

// 16.12'de belgenin adlarıyla gönderilmiş iş emri: SmartES'te numarası CORE'unki değil (SMRT…). Bir kerelik numara düzeltmesi eşleyene
// dek güncellemesi ve kapanışı gönderilmez; gönderilseydi SmartES'te ikinci bir iş emri açılırdı.
export const ESKI_BICIM_IMI = '["WorkOrderNo",';
export const eskiBicimOzetMi = (ozet: string | null): boolean => ozet !== null && ozet.includes(ESKI_BICIM_IMI);
export const ESLESMEMIS_ILETISI = 'SmartES numarası CORE numarasıyla eşleşmedi (16.12 gönderimi, SMRT…); bir kerelik numara düzeltmesi bekleniyor';

// Gönderim öncesi ad denetimi: kodun gönderdiği her ad serviste olmalı; yoksa o tur iş emri gönderilmez (ad farkı sessizce yanlış
// kayıt açmasın). Servis tanımı okunamazsa ya da metodun şeması yoksa da gönderilmez. Adlar servis sırasına dizilir.
// 4651: tanım hiç okunamadıysa, okundu ama metot yoksa ve metot var ama şeması yoksa iletiler ayrıdır (nerede bakılacağı farklı).
export type AdDenetimi = { tur: 'tamam'; sira: readonly string[] } | { tur: 'fark'; ileti: string };
export type ServisTanimi = readonly { ad: string }[] | 'okunamadi' | 'metot-yok' | 'sema-yok';
export function gonderimAdDenetimi(kodAdlari: readonly string[], servis: ServisTanimi | null, metot: string = IS_EMRI_METODU): AdDenetimi {
  if (servis === null || servis === 'okunamadi') return { tur: 'fark', ileti: `${metot} için servis tanımı (WSDL) okunamadı; adlar doğrulanana kadar iş emri gönderilmez` };
  if (servis === 'metot-yok') return { tur: 'fark', ileti: `Serviste ${metot} metodu yok; iş emri gönderilmez (Hazırlık kontrolü > Servis tanımı)` };
  if (servis === 'sema-yok') return { tur: 'fark', ileti: `Serviste ${metot} metodunun parametre tanımı yok; iş emri gönderilmez (Hazırlık kontrolü > Parametre adları)` };
  const servisAdlari = servis.map((x) => x.ad);
  const yok = kodAdlari.filter((a) => !servisAdlari.includes(a));
  if (yok.length > 0) return { tur: 'fark', ileti: `${metot}: serviste olmayan ad ${yok.join(', ')}; iş emri gönderilmez (Hazırlık kontrolü > Parametre adları)` };
  return { tur: 'tamam', sira: servisAdlari };
}

// Parametreler servisin sırasına dizilir (XmlSerializer sıra dışı öğeyi okumayabilir); serviste olmayan ad zaten denetimde durur.
export function servisSirasinaDiz(p: Parametreler, sira: readonly string[]): Parametreler {
  const yer = (a: string): number => { const i = sira.indexOf(a); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
  return [...p].sort((x, y) => yer(x[0]) - yer(y[0]));
}

// Süre gönderimi kapalıyken var olan iş emrinin süreleri SmartES'teki değeriyle geri gider (elle girilen süre ezilmez). Alan adları
// WorkordersList için belgede yok (BİLMİYORUM): adaylar aranır; "ss:dd:sn" ya da düz saniye okunur.
// 4664: DataSet boş sütunu satırda hiç yazmaz. Alan cevabın en az bir satırında varsa bilinir; o alanı taşımayan satırda süre boştur (null,
// boş gider); cevabın şemasındaki sütun da bilinir. Hiçbir satırda ve şemada yoksa (servisin alan adı değişmiş olabilir) ya da değer tanınmazsa süre korunamaz: ileti döner, gönderim bekler.
export const MEVCUT_SURE_ALANLARI = {
  hazirlik: ['ESTIMATED_PREPARATION_TIME', 'ESTIMATEDPREPARATIONTIME', 'IDEAL_PREPARATION_TIME'],
  uretim: ['ESTIMATED_RUN_TIME', 'ESTIMATEDRUNTIME', 'IDEAL_RUN_TIME'],
  yenileme: ['ESTIMATED_RESET_TIME', 'ESTIMATEDRESETTIME', 'IDEAL_RESET_TIME'],
} as const;
const SURE_ADLARI = { hazirlik: 'hazırlık', uretim: 'üretim', yenileme: 'yenileme' } as const;

function sureSaniyesi(m: string): number | null {
  const t = m.trim();
  if (/^\d+$/.test(t)) return Number(t);
  const s = cevrimSaniyesi(t);
  return s === null ? null : Math.round(s);
}

export function mevcutSureleriOku(satirlar: readonly TabloSatiri[], semaSutunlari: readonly string[] = []): Map<string, SmartesSureleri | string> {
  const turler = ['hazirlik', 'uretim', 'yenileme'] as const;
  const bilinen = (adlar: readonly string[]): boolean => adlar.some((a) => semaSutunlari.includes(a)) || satirlar.some((s) => adlar.some((a) => s[a] !== undefined));
  const bilinmeyen = turler.filter((tur) => !bilinen(MEVCUT_SURE_ALANLARI[tur]));
  const sonuc = new Map<string, SmartesSureleri | string>();
  for (const s of satirlar) {
    const no = metin(s, ['WORKORDER_NO'])?.trim();
    if (no === undefined || no === '') continue;
    if (bilinmeyen.length > 0) {
      sonuc.set(no, `SmartES'te ${no} iş emrinin ${bilinmeyen.map((x) => SURE_ADLARI[x]).join(', ')} süre alanı WorkordersList cevabında yok; süresi korunamadığı için gönderilmedi`);
      continue;
    }
    const sureler: { -readonly [K in keyof SmartesSureleri]: number | null } = { ...BOS_SURELER };
    let okunamayan: string | null = null;
    for (const tur of turler) {
      const d = metin(s, MEVCUT_SURE_ALANLARI[tur]);
      if (d === null) continue;
      const sn = sureSaniyesi(d);
      if (sn === null) {
        okunamayan = `SmartES'te ${no} iş emrinin ${SURE_ADLARI[tur]} süresi okunamadı ("${d.slice(0, 20)}"); süresi ezilmesin diye gönderilmedi`;
        break;
      }
      sureler[tur] = sn;
    }
    sonuc.set(no, okunamayan ?? sureler);
  }
  return sonuc;
}

export type GonderimEylemi = 'gonder' | 'bekle' | 'atla';

// Kesin ret: SmartES isteği aldı ve kabul etmedi (cevapta hata iletisi ya da HTTP 4xx, 408 ve 429 hariç); yinelemek aynı cevabı getirir.
// SOAP Fault bir sunucu istisnası da olabilir (SmartES'in veritabanı kısa süre kapalı): art arda FAULT_SINIRI kez gelince durur.
// Bağlantı, zaman aşımı, HTTP 5xx ve okunamayan cevap kesin değildir; artan beklemeyle yinelenir.
export const FAULT_SINIRI = 3;
export type GonderimHatasi = 'ret' | 'zaman-asimi' | 'ag' | 'http' | 'fault' | 'bozuk';
export function kesinRetMi(tur: GonderimHatasi, ardisikHata: number, durum?: number): boolean {
  if (tur === 'ret') return true;
  // 408 (istek zaman aşımı) ve 429 (çok istek) geçici cevaptır.
  if (tur === 'http') return durum !== undefined && durum >= 400 && durum < 500 && durum !== 408 && durum !== 429;
  if (tur === 'fault') return ardisikHata >= FAULT_SINIRI;
  return false;
}

// Durdu: hatalı ve sonraki denemesi yok. Yeniden gönderme ya da iş emrinin değişmesi durmayı kaldırır.
export const gonderimDurduMu = (g: { durum: 'gonderildi' | 'hata' | 'kapandi'; sonrakiDeneme: Date | null }): boolean =>
  g.durum === 'hata' && g.sonrakiDeneme === null;

// Gönderilmiş ve özeti aynı iş emri atlanır; hatalı olan bekleme süresi dolunca yeniden denenir. Duran iş emri, reddedilen
// alanlarından biri değişince (denenen özet farklı) yeniden gider; aynıysa bekler.
export function gonderimEylemi(
  g: { ozet: string | null; denenenOzet?: string | null; durum: 'gonderildi' | 'hata' | 'kapandi'; sonrakiDeneme: Date | null } | null,
  ozet: string,
  simdi: Date,
): GonderimEylemi {
  if (g === null) return 'gonder';
  if (gonderimDurduMu(g)) return g.denenenOzet != null && g.denenenOzet !== ozet ? 'gonder' : 'bekle';
  // 4651: ayar ya da kayıt değişince (denenen özet farklı) bekleme süresi beklenmez.
  if (g.durum === 'hata') return (g.denenenOzet != null && g.denenenOzet !== ozet) || g.sonrakiDeneme === null || g.sonrakiDeneme <= simdi ? 'gonder' : 'bekle';
  // Kapatılmış iş emri listeye geri döndüyse (iptal geri alındı) SmartES'te yeniden açılır.
  if (g.durum === 'kapandi') return 'gonder';
  return g.ozet === ozet ? 'atla' : 'gonder';
}

// 3346: üretim emrinde SmartES gönderim rozeti. Adım SmartES'e gidiyorsa izi (smartes_giden) durumunu verir; izi yoksa gidecek mi bakılır.
// "—" (durum null) nedenini taşır: istasyonun SmartES eşlemesi yok, adım gönderilecek durumda değil (taslak, bitmiş, fason) ya da bağlantı kapalı.
export type SmartesRozetDurumu = 'gonderildi' | 'gonderilmedi' | 'degisti' | 'pasif' | 'sirada' | 'yeniden-denenecek' | 'guncelleme-bekliyor' | 'proje-bekliyor' | 'durdu' | 'kopuk' | 'acik-kaldi';
// 5099: sorun: elle eşlemenin sayımı durduran nedeni; acik: eşlenen kayıt SmartES'te açık; kopanNo: bağı koparılmış kaydın numarası;
// kapatma: süren pasife alma ya da silmenin metni; pasif: kişi pasife aldı ve yeniden göndermedi.
export interface BagHali { sorun: string | null; acik: boolean; kopanNo: string | null; kapatma: string | null; pasif: boolean }
// 4664: daha önce kabul edilmiş (özeti olan) iş emri SmartES'te vardır; gidemeyen yalnız son değişikliktir. Kendiliğinden yinelenen adım
// "Güncelleme bekliyor" olur; duran adım "Durdu" kalır (eylem ister), ikisinde de açıklama bu önekle başlar.
export const GUNCELLEME_ONEKI = 'İş emri SmartES\'te var, son değişiklik gitmedi: ';
// Gönderilmiş işi SmartES göstermiyorsa "SmartES'te var" denmez.
export const BULUNAMADI_ONEKI = 'SmartES\'te bulunamadı: ';
// 4651: SmartES'te projesi açılmamış iş emrinin beklemesi hata değildir: deneme sayılmaz, rozet "Proje açılıyor". Ayrı durum değeri göç
// isteyeceği için bekleme hata satırında bu önekle yazılır.
export const PROJE_BEKLEME_IMI = 'Proje açılıyor: ';
export type GonderilmezNedeni = 'esleme-yok' | 'adim-disi' | 'baglanti-kapali' | 'beklemede';
export interface AdimRozeti { durum: SmartesRozetDurumu | null; gonderilmez: GonderilmezNedeni | null; smartesNo: string | null; neden: string | null }
export function adimRozeti(a: {
  eslemeli: boolean; gidecek: boolean; baglantiAcik: boolean;
  giden: { durum: 'gonderildi' | 'hata' | 'kapandi'; sonrakiDeneme: Date | null; sonHata: string | null; smartesIsEmriNo: string; ozet?: string | null; fark?: GonderimFarki[] | null; denemeSayisi?: number } | null;
  // 5099: gönderim elleyken adımın açık isteği var mı; otomatikte null.
  elle?: { istek: boolean } | null;
  bag?: BagHali | null;
  bekletme?: BekletmeHali | null;
  // Kapanışı kişiyi bekleyen eski iş (5424).
  eskiAcik?: boolean;
}): AdimRozeti {
  const g = a.giden;
  const bag = a.bag ?? null;
  if (bag?.kapatma != null) return { durum: 'sirada', gonderilmez: null, smartesNo: g?.smartesIsEmriNo ?? bag.kopanNo, neden: bag.kapatma };
  if (g !== null && bag?.pasif === true && a.elle?.istek !== true) return { durum: 'pasif', gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden: null };
  if (g !== null && a.gidecek && bag?.sorun != null) return { durum: 'durdu', gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden: rozetNedeni(bag.sorun) };
  // Elle eşlenen kaydı CORE kapatmaz: adım bitince ya da iptal edilince kişi pasife alır.
  if (g !== null && !a.gidecek && bag?.acik === true) return { durum: 'acik-kaldi', gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden: 'Elle eşlendiği için kendiliğinden kapanmaz; SmartES\'te pasife alın' };
  if (g !== null && !a.gidecek && a.eskiAcik === true) return { durum: 'acik-kaldi', gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden: 'SmartES\'te açık kalan eski iş; SmartES > İş emri gönderimi\'nden kapatın' };
  if (a.gidecek && a.eslemeli && bag?.kopanNo != null && a.elle?.istek !== true) return { durum: 'kopuk', gonderilmez: null, smartesNo: bag.kopanNo, neden: null };
  if (g !== null && g.durum !== 'kapandi' && eskiBicimOzetMi(g.ozet ?? null)) {
    return { durum: 'durdu', gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden: ESLESMEMIS_ILETISI };
  }
  if (a.bekletme != null && a.gidecek && a.eslemeli) {
    const istek = a.elle?.istek === true;
    const b = bekletmeRozeti(a.bekletme, g, { baglantiAcik: a.baglantiAcik, istek: istek || a.elle == null, anaFark: farkMetni((g?.fark ?? []).filter((x) => x.ana)) || null });
    if (b === 'gitmez') return { durum: null, gonderilmez: 'beklemede', smartesNo: null, neden: beklemedeNedeni(istek || a.elle == null) };
    if (b !== null) return { durum: b.durum, gonderilmez: null, smartesNo: g!.smartesIsEmriNo, neden: rozetNedeni(b.neden) };
  }
  const elle = a.elle ?? null;
  // Elle kipinde istek açıkken adım sıradadır; açık istek yoksa gitmemiş olan kendiliğinden gitmez, kişiyi bekler. Duran adım nedeniyle durur.
  if (elle !== null && a.gidecek && g !== null && !gonderimDurduMu(g)) {
    if (elle.istek && g.durum !== 'hata') return { durum: 'sirada', gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden: null };
    if (!elle.istek) {
      if (g.durum === 'kapandi') return { durum: 'pasif', gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden: null };
      if (g.durum === 'hata' && g.ozet == null) return { durum: 'gonderilmedi', gonderilmez: null, smartesNo: null, neden: null };
      const ana = (g.fark ?? []).filter((x) => x.ana);
      return { durum: ana.length > 0 ? 'degisti' : 'gonderildi', gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden: ana.length > 0 ? rozetNedeni(farkMetni(ana)) : null };
    }
  }
  if (g !== null) {
    if (g.durum !== 'hata') return { durum: 'gonderildi', gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden: null };
    if (!gonderimDurduMu(g) && g.sonHata?.startsWith(PROJE_BEKLEME_IMI) === true) {
      return { durum: 'proje-bekliyor', gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden: rozetNedeni(g.sonHata.slice(PROJE_BEKLEME_IMI.length)) };
    }
    const kabulEdilmis = g.ozet != null;
    const neden = rozetNedeni(kabulEdilmis && g.sonHata?.startsWith(BULUNAMADI_ONEKI) !== true ? `${GUNCELLEME_ONEKI}${g.sonHata ?? ''}` : g.sonHata);
    const durum = gonderimDurduMu(g) ? 'durdu' : kabulEdilmis ? 'guncelleme-bekliyor' : 'yeniden-denenecek';
    return { durum, gonderilmez: null, smartesNo: g.smartesIsEmriNo, neden };
  }
  // Gönderilecek durumda olmayan adım (taslak, bitmiş, fason) eşlemesinden bağımsız gitmez; fason adımın istasyonu da yoktur.
  // Elle kipinde bağlantı kapalıyken de gidecek adım kişiyi bekler: gitmemiş emir listeden düşmez, kapalılığı gönderme penceresi yazar.
  const gonderilmez: GonderilmezNedeni | null = !a.gidecek ? 'adim-disi' : !a.eslemeli ? 'esleme-yok' : !a.baglantiAcik && elle === null ? 'baglanti-kapali' : null;
  return { durum: gonderilmez !== null ? null : elle !== null && !elle.istek ? 'gonderilmedi' : 'sirada', gonderilmez, smartesNo: null, neden: null };
}

// SmartES'in ham hata metni emri okuyan herkese gider (Bağlantı izlemeden geniş kitle): tek satır ve en çok 200 karakter.
export const ROZET_NEDENI_AZAMI = 200;
export function rozetNedeni(m: string | null): string | null {
  if (m === null) return null;
  const tek = m.replace(/\s+/g, ' ').trim();
  return tek.length > ROZET_NEDENI_AZAMI ? `${tek.slice(0, ROZET_NEDENI_AZAMI - 1)}…` : tek;
}

// Emrin rozeti adımlarının toplamıdır; öncelik ROZET_ONCELIGI sırasıdır (önce kişinin bir şey yapması gerekenler). Neden ve OP ilk öne çıkan adımdandır.
// Hiç adımı SmartES'e gitmeyen emirde durum null; neden bağlantı kapalı > eşleme yok (hepsi eşlemesiz) > adım dışı.
const ROZET_ONCELIGI: readonly SmartesRozetDurumu[] = ['durdu', 'yeniden-denenecek', 'guncelleme-bekliyor', 'acik-kaldi', 'degisti', 'gonderilmedi', 'proje-bekliyor', 'sirada', 'kopuk', 'pasif', 'gonderildi'];
export function emirRozeti(adimlar: readonly (AdimRozeti & { opNo: number })[]): {
  durum: SmartesRozetDurumu | null; gonderilmez: GonderilmezNedeni | null; gonderilen: number; toplam: number; opNo: number | null; neden: string | null;
} {
  const gidenler = adimlar.filter((a) => a.durum !== null);
  const gonderilen = gidenler.filter((a) => a.durum === 'gonderildi').length;
  for (const d of ROZET_ONCELIGI) {
    const ilk = gidenler.find((a) => a.durum === d);
    if (ilk !== undefined) {
      const one = d !== 'gonderildi';
      return { durum: d, gonderilmez: null, gonderilen, toplam: gidenler.length, opNo: one ? ilk.opNo : null, neden: one ? ilk.neden : null };
    }
  }
  const bekleyen = adimlar.find((a) => a.gonderilmez === 'beklemede');
  if (bekleyen !== undefined) return { durum: null, gonderilmez: 'beklemede', gonderilen: 0, toplam: 0, opNo: null, neden: bekleyen.neden };
  const gonderilmez: GonderilmezNedeni = adimlar.some((a) => a.gonderilmez === 'baglanti-kapali') ? 'baglanti-kapali'
    : adimlar.length > 0 && adimlar.every((a) => a.gonderilmez === 'esleme-yok') ? 'esleme-yok' : 'adim-disi';
  return { durum: null, gonderilmez, gonderilen: 0, toplam: 0, opNo: null, neden: null };
}

const ISO_ZAMAN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// Kapanış (SME-15): listeden çıkan iş emri son gönderilen alanlarıyla IsDone (bitti) ya da IsPassive (iptal, bulunamadı) olarak
// yeniden gönderilir; silinmez (brief tuzak 10). Alanlar özetten kurulur: özet gönderilen parametrelerin kendisidir. Belgenin eski adları
// servisin adına çevrilir; özette olmayan süreler (süre gönderimi kapalı) verilen değerle eklenir, verilmezse kapanış kurulamaz (null).
const ESKI_ADLAR: Readonly<Record<string, string>> = { WorkOrderNo: 'WorkOrdersNo', WorkOrderDate: 'WorkOrdersDate', Multipler: 'Multiplier' };
export function kapanisParametreleri(ozet: string, kapanis: 'bitti' | 'pasif' | null, sureler: SmartesSureleri | null = null): Parametreler | null {
  let dizi: unknown;
  try {
    dizi = JSON.parse(ozet);
  } catch {
    return null;
  }
  if (!Array.isArray(dizi)) return null;
  const sonuc: (readonly [string, ParametreDegeri])[] = [];
  for (const oge of dizi) {
    if (!Array.isArray(oge) || oge.length !== 2 || typeof oge[0] !== 'string') return null;
    const [eskiAd, d] = oge as [string, unknown];
    const ad = ESKI_ADLAR[eskiAd] ?? eskiAd;
    if (ad === 'QuantityUpdate') continue;
    if (ad === 'IsPassive' && kapanis !== null) sonuc.push([ad, kapanis === 'pasif']);
    else if (ad === 'IsDone' && kapanis !== null) sonuc.push([ad, kapanis === 'bitti']);
    else if (typeof d === 'string' && ISO_ZAMAN.test(d)) sonuc.push([ad, new Date(d)]);
    else if (d === null || typeof d === 'string' || typeof d === 'number' || typeof d === 'boolean') sonuc.push([ad, d]);
    else return null;
  }
  if (!sonuc.some(([a]) => a === 'EstimatedRunTime')) {
    if (sureler === null) return null;
    const yer = sonuc.findIndex(([a]) => a === 'Multiplier');
    sonuc.splice(yer < 0 ? sonuc.length : yer + 1, 0,
      ['EstimatedPreparationTime', sureDegeri(sureler.hazirlik)], ['EstimatedRunTime', sureDegeri(sureler.uretim)], ['EstimatedResetTime', sureDegeri(sureler.yenileme)]);
  }
  return sonuc;
}

/* ---------------- 4529 D2: bir kerelik numara düzeltmesi ---------------- */
// 16.12'de numara alanı adı yanlış gittiği için SmartES iş emrine kendi numarasını (SMRT…) verdi. Eski özetteki WorkOrderNo değeri CORE
// numarasıdır (<emir>-<op>): hedef budur. SmartES kaydı WorkOrdersNumberErpIDUpdate (belge md. 73) ile CORE numarasına çevrilir.
export const NUMARA_METODU = 'WorkOrdersNumberErpIDUpdate';

// 4584: WorkordersList satırında stok kodu alanı yoktur; STOCK_INFORMATION "kod - açıklama"dır ve kodun kendisi " - " içerebilir,
// bölünemez. Kod STOCK_ID ile StocksList'ten (belge md. 57: ID, STOCK_NO, STOCK_DESCRIPTION) çözülür. Satır kendi STOCK_NO'sunu
// taşıyorsa o kullanılır. Çözülemeyen stok null'dır (alımda stok-yok); bilgi metni kod yerine yazılmaz.
export const STOK_LISTESI_METODU = 'StocksList';
export type SmartesStoklari = ReadonlyMap<number, string>;
// Boş StockNo süzgeçsizdir (WorkordersList'in boş süzgeçleri gibi).
export const STOK_LISTESI_PARAMETRELERI: Parametreler = [['StockNo', '']];
// 4599: canlıda boş StockNo ile liste boş geldi (VARSAYIM: servis boş değeri süzgeç sayıyor). Boş gelirse parametresiz bir kez daha okunur.
export const STOK_LISTESI_YEDEK_PARAMETRELERI: Parametreler = [];

export function stokListesiOku(satirlar: readonly TabloSatiri[]): Map<number, string> | null {
  const m = new Map<number, string>();
  for (const s of satirlar) {
    const id = sayi(s, ['ID', 'STOCK_ID']);
    const no = metin(s, ['STOCK_NO'])?.trim();
    if (id !== null && id > 0 && no !== undefined && no !== '') m.set(id, no);
  }
  return satirlar.length > 0 && m.size === 0 ? null : m;
}

// 4599: STOCK_ID listede yoksa tek parçalı STOCK_INFORMATION (" - " yok) kodun kendisidir; "kod - açıklama" yine çözülmez.
export function satirStokKodu(s: TabloSatiri, stoklar: SmartesStoklari): string | null {
  const kendi = metin(s, ['STOCK_NO'])?.trim();
  if (kendi !== undefined && kendi !== '') return kendi;
  const id = sayi(s, ['STOCK_ID']);
  const listede = id === null ? undefined : stoklar.get(id);
  if (listede !== undefined) return listede;
  const bilgi = metin(s, ['STOCK_INFORMATION'])?.trim();
  return bilgi !== undefined && bilgi !== '' && !bilgi.includes(' - ') ? bilgi : null;
}

// 4599: stok listesi boş geldiği hâlde satırlar STOCK_ID taşıyorsa bu "çözülemedi" değil okuma hatasıdır: ayna yazılırsa bütün satırlar
// stoksuz kalırdı. Tur durur, aynadaki önceki değer korunur.
export function stokListesiEksigi(stoklar: SmartesStoklari, satirlar: readonly TabloSatiri[]): string | null {
  if (stoklar.size > 0) return null;
  const n = satirlar.filter((x) => (sayi(x, ['STOCK_ID']) ?? 0) > 0).length;
  return n === 0 ? null
    : `${STOK_LISTESI_METODU} boş geldi, ama ${String(n)} iş emri STOCK_ID taşıyor; stok kodu çözülemez, ayna yazılmadı (önceki değerler korunur). Hazırlık kontrolündeki stok listesi adımına bakın.`;
}

// 4599: Hazırlık'ta stok listesi adımı. Gönderilen parametre, dönen satır sayısı ve ilk satırın alan adları gösterilir; liste boşsa
// ya da kod alanları bulunamazsa sonuç hatadır (ayna stok kodunu çözemez).
export const STOK_LISTESI_ADIMI_ADI = 'Stok listesi (StocksList)';
export type StokListesiDenemesi = { ad: string } & ({ satir: number; alanlar: readonly string[]; cozulen: number } | { hata: string });
export function stokListesiAdimi(servisAdlari: readonly string[] | null, denemeler: readonly StokListesiDenemesi[]): { sonuc: 'tamam' | 'hata'; ileti: string } {
  const satirlar = [`Servisteki parametreler: ${servisAdlari === null ? 'bilinmiyor' : servisAdlari.length === 0 ? 'yok' : servisAdlari.join(', ')}.`];
  for (const d of denemeler) {
    satirlar.push('hata' in d ? `${d.ad}: okunamadı (${d.hata}).`
      : `${d.ad}: ${String(d.satir)} satır, ${String(d.cozulen)} stok kodu çözüldü${d.alanlar.length === 0 ? '' : `; ilk satırın alanları: ${d.alanlar.join(', ')}`}.`);
  }
  const iyi = denemeler.some((d) => !('hata' in d) && d.cozulen > 0);
  if (!iyi) satirlar.push('Stok kodu çözülemiyor: SmartES iş emirleri stoksuz kalır, ayna turu durur.');
  return { sonuc: iyi ? 'tamam' : 'hata', ileti: satirlar.join('\n') };
}
export const stokListesiDenemeAdi = (p: Parametreler): string =>
  (p.length === 0 ? 'Parametresiz' : p.map(([a, d]) => `${a}=${d === '' ? '(boş)' : d}`).join(', '));

// 4584 md4: satırın projesi PROJECT_ID ile ProjectList'ten (belge md. 79: ID, CODE) çözülür; PROJECT_INFORMATION metni kod sayılmaz.
// Liste yalnız projeli satır görülünce okunur. Okunamazsa proje "bilinmiyor"dur: aynadaki önceki değer korunur, ayna durmaz.
export const PROJE_LISTESI_METODU = 'ProjectList';
export type SmartesProjeleri = ReadonlyMap<number, string>;
// Boş Code süzgeçsizdir; IsPassive gönderilmez (pasif proje de kodla çözülsün; WorkStationList gibi).
export const PROJE_LISTESI_PARAMETRELERI: Parametreler = [['Code', '']];

export function projeListesiOku(satirlar: readonly TabloSatiri[]): Map<number, string> | null {
  const m = new Map<number, string>();
  for (const s of satirlar) {
    const id = sayi(s, ['ID', 'PROJECT_ID']);
    const kod = metin(s, ['CODE', 'PROJECT_CODE'])?.trim();
    if (id !== null && id > 0 && kod !== undefined && kod !== '' && kod.length <= 50) m.set(id, kod);
  }
  return satirlar.length > 0 && m.size === 0 ? null : m;
}

export const satirProjeIdsi = (s: TabloSatiri): number | null => {
  const id = sayi(s, ['PROJECT_ID']);
  return id !== null && id > 0 ? id : null;
};

// projeler null: liste okunamadı. Projesiz satır her zaman bilinir (proje null).
export function satirProjeKodu(s: TabloSatiri, projeler: SmartesProjeleri | null): { proje: string | null; projeBilinmiyor: boolean } {
  const id = satirProjeIdsi(s);
  if (id === null) return { proje: null, projeBilinmiyor: false };
  if (projeler === null) return { proje: null, projeBilinmiyor: true };
  return { proje: projeler.get(id) ?? null, projeBilinmiyor: false };
}

// Grubun SmartES projesi: satırlardaki tek proje kodu; farklı kodlar varsa null (projesiz açılır, bilgi döner).
// Karşılaştırma CORE'un proje kodu kuralıyla (projeKoduIleBul: tr büyük harf, İ -> I): "orn.pi" ile "ORN.PI" aynı projedir.
export function grupProjeKodu(satirlar: readonly { proje: string | null; silindi?: boolean }[]): { kod: string | null; farkli: boolean } {
  const kodlar = new Set(satirlar.flatMap((x) => (x.silindi === true || x.proje === null || x.proje.trim() === '' ? [] : [x.proje.trim().toLocaleUpperCase('tr').replaceAll('İ', 'I')])));
  if (kodlar.size > 1) return { kod: null, farkli: true };
  const ilk = satirlar.find((x) => x.silindi !== true && x.proje !== null && x.proje.trim() !== '');
  return { kod: ilk?.proje?.trim() ?? null, farkli: false };
}

export interface SmartesIsEmriSatiri { id: string | null; no: string; takipNo: string | null; stok: string | null; istasyon: string | null; operasyon: string | null; erpId: string | null }

// WorkordersList satırı (belge md. 59). ERP kimliği alanı belgede yok (BİLMİYORUM): adaylar aranır; hiçbir satırda yoksa eşleşme Takip No,
// istasyon, stok ve operasyon kodundandır.
export const IS_EMRI_SATIRI_ALANLARI = {
  id: ['ID', 'WORKORDER_ID'], no: ['WORKORDER_NO', 'WORKORDERS_NO'], takipNo: ['TRACKING_NO'], stok: ['STOCK_NO'],
  istasyon: ['WORKSTATION_INFORMATION', 'WORKSTATION_CODE'], operasyon: ['OPERATION_INFORMATION', 'OPERATION_CODE'], erpId: ['ERP_ID', 'ERPID', 'ERP_ID_NO'],
} as const;

export function smartesIsEmriSatiriOku(s: TabloSatiri, stoklar: SmartesStoklari): SmartesIsEmriSatiri | null {
  const a = IS_EMRI_SATIRI_ALANLARI;
  const no = metin(s, a.no)?.trim();
  if (no === undefined || no === '') return null;
  return {
    id: metin(s, a.id), no, takipNo: metin(s, a.takipNo), stok: satirStokKodu(s, stoklar), istasyon: metin(s, a.istasyon), operasyon: metin(s, a.operasyon),
    erpId: metin(s, a.erpId),
  };
}

// SmartES bilgi alanları "KOD - Ad" biçimindedir ("TMI-MM-00020 - 124021"); karşılaştırma kodla, kırpılmış metinle.
export const bilgiKodu = (m: string | null): string => (m ?? '').split(' - ')[0]?.trim() ?? '';

export interface EskiGonderim { isEmriId: number; hedefNo: string; takipNo: string | null; stok: string | null; istasyon: string | null; operasyon: string | null }
export function eskiGonderimOku(isEmriId: number, ozet: string): EskiGonderim | null {
  let dizi: unknown;
  try { dizi = JSON.parse(ozet); } catch { return null; }
  if (!Array.isArray(dizi)) return null;
  const al = (ad: string): string | null => {
    const o: unknown = dizi.find((x) => Array.isArray(x) && x[0] === ad);
    return Array.isArray(o) && (typeof o[1] === 'string' || typeof o[1] === 'number') ? String(o[1]) : null;
  };
  const hedefNo = al('WorkOrderNo');
  if (hedefNo === null || hedefNo.trim() === '') return null;
  return { isEmriId, hedefNo, takipNo: al('TrackingNo'), stok: al('StockNo'), istasyon: al('WorkstationCode'), operasyon: al('OperationCode') };
}

export type NumaraDurumu = 'cevrilecek' | 'smartes-cevrilmis' | 'eslesmedi' | 'coklu';
export interface NumaraEslesmesi { durum: NumaraDurumu; satir: SmartesIsEmriSatiri | null; neden: string | null }

// Uydurma yok: tek kayıt çevrilir. Hedef numara SmartES'te zaten varsa önceki çalıştırma SmartES'i çevirmiştir (yalnız CORE yazılır).
// ERP kimliği okunabiliyorsa eşleşme ERP kimliği + Takip No; okunamıyorsa Takip No + istasyon + stok + operasyon kodu.
export function numaraEslesmesi(e: EskiGonderim, satirlar: readonly SmartesIsEmriSatiri[]): NumaraEslesmesi {
  const hedefte = satirlar.filter((x) => x.no === e.hedefNo);
  if (hedefte.length === 1) return { durum: 'smartes-cevrilmis', satir: hedefte[0] ?? null, neden: null };
  if (hedefte.length > 1) return { durum: 'coklu', satir: null, neden: `SmartES'te ${e.hedefNo} numarasıyla ${hedefte.length} iş emri var` };
  const erpOkunur = satirlar.some((x) => x.erpId !== null);
  const takipUyar = (x: SmartesIsEmriSatiri): boolean => (x.takipNo ?? '').trim() === (e.takipNo ?? '').trim();
  const adaylar = erpOkunur
    ? satirlar.filter((x) => x.erpId?.trim() === String(e.isEmriId) && takipUyar(x))
    : satirlar.filter((x) => takipUyar(x) && bilgiKodu(x.istasyon) === (e.istasyon ?? '').trim() && (x.stok ?? '').trim() === (e.stok ?? '').trim()
      && bilgiKodu(x.operasyon) === (e.operasyon ?? '').trim());
  if (adaylar.length === 1) return { durum: 'cevrilecek', satir: adaylar[0] ?? null, neden: null };
  const olcut = erpOkunur ? 'ERP kimliği ve Takip No' : 'Takip No, istasyon, stok ve operasyon kodu';
  return adaylar.length === 0
    ? { durum: 'eslesmedi', satir: null, neden: `SmartES'te ${olcut} tutan iş emri yok` }
    : { durum: 'coklu', satir: null, neden: `SmartES'te ${olcut} tutan ${adaylar.length} iş emri var; hangisi olduğu bilinmez` };
}

// 4536: adlar ve anlamları SmartFactory servis belgesinden (10.6.2.17, md. 73); canlı WSDL adları aynı. WorkOrderNo bulunacak kayıttır
// (SmartES'teki numara), NewWorkOrderNo CORE numarası, ErpID normal gönderimdeki gibi iş emri kimliği; istasyon, stok ve operasyon kodu
// eşleşmenin denetlediği eski gönderimden. WSDL'deki ad kümesi bu altısıyla birebir değilse çağrı yapılmaz. Sıra WSDL sırasıdır.
export const NUMARA_PARAMETRELERI = ['WorkOrderNo', 'WorkstationCode', 'StockNo', 'OperationCode', 'NewWorkOrderNo', 'ErpID'] as const;
type NumaraParametresi = (typeof NUMARA_PARAMETRELERI)[number];

export function numaraParametreleri(servis: readonly { ad: string }[] | null, satir: Pick<SmartesIsEmriSatiri, 'no'>, e: EskiGonderim):
  { tur: 'tamam'; p: Parametreler } | { tur: 'fark'; ileti: string } {
  if (servis === null || servis.length === 0) return { tur: 'fark', ileti: `${NUMARA_METODU} servis tanımında (WSDL) yok ya da okunamadı` };
  const adlar = servis.map((x) => x.ad);
  const bilinen = new Set<string>(NUMARA_PARAMETRELERI);
  const yok = NUMARA_PARAMETRELERI.filter((a) => !adlar.includes(a));
  const fazla = adlar.filter((a) => !bilinen.has(a));
  if (yok.length > 0 || fazla.length > 0 || new Set(adlar).size !== adlar.length) {
    const fark = [yok.length > 0 ? `eksik ${yok.join(', ')}` : null, fazla.length > 0 ? `bilinmeyen ${fazla.join(', ')}` : null].filter((x) => x !== null).join('; ');
    return { tur: 'fark', ileti: `${NUMARA_METODU} parametreleri beklenenden farklı (WSDL: ${adlar.join(', ')}${fark === '' ? '' : `; ${fark}`}); çevrilmedi` };
  }
  const deger: Readonly<Record<NumaraParametresi, string>> = {
    WorkOrderNo: satir.no, WorkstationCode: e.istasyon ?? '', StockNo: e.stok ?? '', OperationCode: e.operasyon ?? '',
    NewWorkOrderNo: e.hedefNo, ErpID: String(e.isEmriId),
  };
  return { tur: 'tamam', p: adlar.map((a) => [a, deger[a as NumaraParametresi]] as const) };
}

// Kapanışın süreleri özette mi (süre gönderimi açıkken gönderilmiş)? Değilse SmartES'teki değer okunur.
export const ozetteSureVarMi = (ozet: string): boolean => ozet.includes('["EstimatedRunTime",');

// Skaler cevap: hata metni doluysa red; AffectedRows=0 ve boş hata "değişiklik yok"tur, başarıdır (brief tuzak 6).
export const skalerBasariliMi = (r: { hata: string | null }): boolean => r.hata === null;

// --- Kalite, hurda ve ambar okuması (SME-20) ------------------------------------
// Metot, parametre ve alan adları SmartFactory servis belgesinden (md. 46, 53, 64); canlı WSDL'de doğrulanmadı. Ham satır her kayıtta
// saklanır; ilk gerçek bağlantıda ham satır okunur, yalnız bu listeler düzeltilir (UYUM-BORCU 11).
export const KALITE_AMBAR_KAYNAKLARI = ['red', 'ambar', 'kalite'] as const;
export type KaliteAmbarKaynagi = (typeof KALITE_AMBAR_KAYNAKLARI)[number];

export const KALITE_AMBAR_METOTLARI: Readonly<Record<KaliteAmbarKaynagi, string>> = {
  // RejectsList fire tanımlarını döner (md. 38); fire hareketi iş emri bilgisiyle bu metottadır (md. 46).
  red: 'WsWorkordersRejectStatusList',
  ambar: 'WarehouseStatusList',
  kalite: 'QualityControlStatusList',
};

// Bu akışlar kaydı SmartES'te "aktarıldı" işaretlemez ve hiçbir MES kaydını silmez ya da değiştirmez (kullanıcı kararı).
// İstek atılmadan önce metot adı bu kurala bakar; kural bozulursa tur istek atmadan düşer.
export const YASAK_METOT_KALIBI = /(SetIsErp|SetErpOkRed|Delete)$/;
export const yasakMetotMu = (metot: string): boolean => YASAK_METOT_KALIBI.test(metot);

export const KALITE_AMBAR_ALANLARI = {
  // Fire satırında neden kodu yoktur; REJECT_NAME ("fire numarası") neden kodudur, ad ayrıca gelmez.
  red: {
    id: ['ID'],
    isEmriNo: ['WORKORDER_NO'],
    istasyon: ['WORKSTATION_CODE'],
    makine: ['MACHINE_CODE'],
    stok: ['STOCK_NO'],
    adet: ['REJECT_QUANTITY'],
    nedenKodu: ['REJECT_NAME'],
    neden: [],
    zaman: ['LOG_DATETIME'],
  },
  // Ambar hareketinde iş emri no yoktur (belge no DOCUMENT_NUMBER ham satırda kalır); zaman belge tarihidir, yoksa kayıt zamanı.
  ambar: {
    id: ['ID'],
    isEmriNo: [],
    stok: ['STOCK_NO'],
    ambar: ['WAREHOUSE_CODE'],
    tur: ['TYPE'],
    miktar: ['QUANTITY'],
    zaman: ['DATE', 'LOG_DATETIME'],
  },
  kalite: {
    id: ['ID'],
    isEmriNo: ['WORKORDER_NO'],
    stok: ['STOCK_NO'],
    istasyon: ['WORKSTATION_CODE'],
    makine: ['MACHINE_CODE'],
    olcumAdi: ['MEASURE_NAME'],
    olcumDegeri: ['MEASURE_VALUE'],
    sonuc: ['MEASURE_STATUS', 'STATUS'],
    zaman: ['MEASURE_DATETIME', 'END_DATETIME', 'START_DATETIME', 'CREATED_DATETIME'],
  },
} as const;

// Ondalık miktar: virgül ya da nokta ayracı; sonlu sayı değilse "veri yok" (sıfır uydurulmaz).
const ondalik = (s: TabloSatiri, adlar: readonly string[]): number | null => {
  const a = ilkAlan(s, adlar);
  if (a === null) return null;
  const d = metinAlani(s, a)?.replace(',', '.');
  if (d === undefined || !/^-?\d+(\.\d+)?$/.test(d)) return null;
  const n = Number(d);
  return Number.isFinite(n) && Math.abs(n) < 1e15 ? n : null;
};

export interface RedKaydi {
  smartesId: number;
  isEmriNo: string | null;
  istasyonKodu: string | null;
  makineKodu: string | null;
  stokNo: string | null;
  adet: number | null;
  nedenKodu: string | null;
  neden: string | null;
  zaman: Date | null;
  ham: TabloSatiri;
}

export interface AmbarKaydi {
  smartesId: number;
  isEmriNo: string | null;
  stokNo: string | null;
  ambarKodu: string | null;
  hareketTuru: string | null;
  miktar: number | null;
  zaman: Date | null;
  ham: TabloSatiri;
}

export interface KaliteKaydi {
  smartesId: number;
  isEmriNo: string | null;
  stokNo: string | null;
  istasyonKodu: string | null;
  makineKodu: string | null;
  olcumAdi: string | null;
  olcumDegeri: string | null;
  sonuc: string | null;
  zaman: Date | null;
  ham: TabloSatiri;
}

export function redOku(s: TabloSatiri): RedKaydi | null {
  const a = KALITE_AMBAR_ALANLARI.red;
  const id = kimlik(s, a.id);
  if (id === null) return null;
  return {
    smartesId: id, isEmriNo: metin(s, a.isEmriNo), istasyonKodu: metin(s, a.istasyon), makineKodu: metin(s, a.makine), stokNo: metin(s, a.stok),
    adet: adet(s, a.adet), nedenKodu: metin(s, a.nedenKodu), neden: metin(s, a.neden), zaman: tarih(s, a.zaman), ham: s,
  };
}

export function ambarOku(s: TabloSatiri): AmbarKaydi | null {
  const a = KALITE_AMBAR_ALANLARI.ambar;
  const id = kimlik(s, a.id);
  if (id === null) return null;
  return {
    smartesId: id, isEmriNo: metin(s, a.isEmriNo), stokNo: metin(s, a.stok), ambarKodu: metin(s, a.ambar), hareketTuru: metin(s, a.tur),
    miktar: ondalik(s, a.miktar), zaman: tarih(s, a.zaman), ham: s,
  };
}

export function kaliteOku(s: TabloSatiri): KaliteKaydi | null {
  const a = KALITE_AMBAR_ALANLARI.kalite;
  const id = kimlik(s, a.id);
  if (id === null) return null;
  return {
    smartesId: id, isEmriNo: metin(s, a.isEmriNo), stokNo: metin(s, a.stok), istasyonKodu: metin(s, a.istasyon), makineKodu: metin(s, a.makine),
    olcumAdi: metin(s, a.olcumAdi), olcumDegeri: metin(s, a.olcumDegeri), sonuc: metin(s, a.sonuc), zaman: tarih(s, a.zaman), ham: s,
  };
}

// Filtre "All": işaret durumuna güvenilmez, kayıt tekilliği TMI'dedir (SmartES kimliği). Parametre adları metottan metoda değişir (md. 46, 53, 64):
// ambarda StartDate/EndDate, kalitede büyük T'li StartDateTime/EndDateTime. Fire ve kalite filtresinin değerleri belgede sayılmaz; "All"
// WorkorderStatusFilter ile ambar filtresindeki addır (VARSAYIM).
export function kaliteAmbarParametreleri(kaynak: KaliteAmbarKaynagi, p: { bas: Date; son: Date }): Parametreler {
  switch (kaynak) {
    case 'red':
      return [['WorkordersRejectStatusFilter', 'All'], ['StartDatetime', p.bas], ['EndDatetime', p.son]];
    case 'ambar':
      return [['StartDate', p.bas], ['EndDate', p.son], ['WarehouseCodes', ''], ['WarehouseStatusFilter', 'All']];
    case 'kalite':
      return [['StartDateTime', p.bas], ['EndDateTime', p.son], ['QualityControlStatusFilter', 'All']];
  }
}

// --- Tanım gönderimi (SME-21) ----------------------------------------------------
// WorkStationCreateUpdate (md. 74) ve StockCreateUpdate (md. 29, temel varyant) parametre adları belgeden; canlı WSDL'de doğrulanmadı.
// Yalnız SmartES'te karşılığı olmayan kayıt gider; var olan kodun adı SmartES'te ezilmesin diye önce liste okunur.
// 4584: proje tanımı (ProjectCreateUpdate md. 78, ProjectList md. 79) kendi anahtarıyla (PROJE_AYARI) gider; istasyon ve stok TANIM_AYARI'yla.
export const TANIM_TURLERI = ['istasyon', 'stok', 'proje'] as const;
export type TanimTuru = (typeof TANIM_TURLERI)[number];

export const TANIM_METOTLARI: Readonly<Record<TanimTuru, string>> = { istasyon: 'WorkStationCreateUpdate', stok: 'StockCreateUpdate', proje: 'ProjectCreateUpdate' };
export const TANIM_LISTE_METOTLARI: Readonly<Record<TanimTuru, string>> = { istasyon: 'WorkStationList', stok: 'StocksList', proje: PROJE_LISTESI_METODU };
export const TANIM_LISTE_PARAMETRELERI: Readonly<Record<TanimTuru, Parametreler>> = { istasyon: [], stok: [], proje: PROJE_LISTESI_PARAMETRELERI };
export const TANIM_KOD_ALANLARI: Readonly<Record<TanimTuru, readonly string[]>> = {
  istasyon: ['CODE'],
  stok: ['STOCK_NO'],
  proje: ['CODE', 'PROJECT_CODE'],
};

// Tur başına gönderim üst sınırı: tur tek transaction'dır ve her istek saniyeler sürebilir.
export const TANIM_TUR_SINIRI = 20;
// Tur başına yeni niyet üst sınırı (gönderim sonraki turda gider).
export const TANIM_NIYET_SINIRI = 50;
export const TANIM_KOD_EN_UZUN = 50;

export interface TanimKaydi {
  tur: TanimTuru;
  tmiId: number;
  kod: string;
  ad: string;
}

// Kod eşleme kuralıyla aynı: boşluksuz uç, en çok 50 karakter. Uygun olmayan kod SmartES kodu olamaz, kayıt atlanır.
export const tanimKoduUygunMu = (kod: string): boolean => kod.length >= 1 && kod.length <= TANIM_KOD_EN_UZUN && kod === kod.trim();

export function tanimParametreleri(k: TanimKaydi): Parametreler {
  // ID 0 yeni kayıttır (VARSAYIM: belge "Bkz. ID*" der, tanımı vermez). Günlük kapasite 1 = elle giriş, değer verilmez (0).
  if (k.tur === 'proje') return [['ID', 0], ['Code', k.kod], ['Name', k.ad.slice(0, 50)], ['IsPassive', false]];
  return k.tur === 'istasyon'
    ? [['ID', 0], ['Code', k.kod], ['Name', k.ad.slice(0, 50)], ['DailyCapacityCalculateType', 1], ['DailyCapacityCalculateValue', 0], ['IsPassive', false]]
    : [['StockNo', k.kod], ['StockDescription', k.ad.slice(0, 150)]];
}

// Liste cevabındaki kodlar (büyük/küçük harf duyarsız). Satır var ama hiçbirinde kod alanı yoksa null: alan adı yanlış varsayılmıştır,
// "yok" sayılıp kayıt gönderilmez.
export function listedekiKodlar(tur: TanimTuru, satirlar: readonly TabloSatiri[]): Set<string> | null {
  const kodlar = new Set<string>();
  for (const s of satirlar) {
    const alan = TANIM_KOD_ALANLARI[tur].find((a) => metinAlani(s, a) !== null);
    const d = alan === undefined ? null : metinAlani(s, alan);
    if (d !== null) kodlar.add(d.toLowerCase());
  }
  return satirlar.length > 0 && kodlar.size === 0 ? null : kodlar;
}

export type TanimDurumu = 'niyet' | 'gonderildi' | 'zaten-var' | 'hata' | 'belirsiz';
export interface TanimIzi {
  durum: TanimDurumu;
  ardisikHata: number;
  sonrakiDeneme: Date | null;
}
export type TanimEylemi = 'niyet-yaz' | 'gonder' | 'belirsiz-yap' | 'atla';

// Çift gönderim kalkanı (niyet): istek atılmadan önce niyet ayrı bir turda kalıcı yazılır; niyet yalnız onu yazan süreçte "taze" sayılır
// ve gönderilir. Taze olmayan niyet (süreç yeniden başladı, istek çıkmış olabilir) 'belirsiz' olur ve kendiliğinden yinelenmez.
// Sonucu bilinmeyen istek de (ağ, zaman aşımı, bozuk cevap) 'belirsiz' olur. SmartES'in açıkça reddettiği (hata) bekleme süresiyle yeniden niyet yazar.
export function tanimEylemi(iz: TanimIzi | null, taze: boolean, simdi: Date): TanimEylemi {
  if (iz === null) return 'niyet-yaz';
  switch (iz.durum) {
    case 'gonderildi':
    case 'zaten-var':
    case 'belirsiz':
      return 'atla';
    case 'hata':
      return iz.sonrakiDeneme !== null && iz.sonrakiDeneme > simdi ? 'atla' : 'niyet-yaz';
    case 'niyet':
      return taze ? 'gonder' : 'belirsiz-yap';
  }
}

export const BELIRSIZ_ILETISI = 'Gönderimin sonucu bilinmiyor; SmartES\'te kodu kontrol edin. Kendiliğinden yinelenmez.';

// Sonucu bilinmeyen istek: cevap hiç gelmedi ya da okunamadı. İstek SmartES'e ulaşmış olabilir.
export const sonucBilinmiyorMu = (tur: 'zaman-asimi' | 'ag' | 'http' | 'fault' | 'bozuk', durum?: number): boolean =>
  tur === 'zaman-asimi' || tur === 'ag' || tur === 'bozuk' || (tur === 'http' && (durum ?? 500) >= 500);

// --- Bağlantı hazırlığı ve canlı kontrol (SME-H) -----------------------------

export type AkisKaynagi = 'bagli' | 'baglanmadi' | 'kodda-yok';
export type SmartesAkisDurumu = 'hazir' | 'kapali' | 'ayar-eksik' | 'baglanmadi' | 'kodda-yok';

export const KALITE_AMBAR_AYARI = 'smartes.kalite-ambar-okumasi';
export const TANIM_AYARI = 'smartes.tanim-gonderimi';
// 4584 md. 4: iş emriyle proje kodu gönderimi ve SmartES'te olmayan projenin açılması (varsayılan kapalı).
export const PROJE_AYARI = 'smartes.proje-gonderimi';
export const TANIM_TUR_AYARLARI: Readonly<Record<TanimTuru, typeof TANIM_AYARI | typeof PROJE_AYARI>> = { istasyon: TANIM_AYARI, stok: TANIM_AYARI, proje: PROJE_AYARI };
export const MAKINE_AYARI = 'smartes.makine-okumasi';
export const SAYIM_AKTARIMI_AYARI = 'smartes.sayim-aktarimi';
export const SAYIM_YAZIMI_AYARI = 'smartes.sayim-yazimi';
export const ESLENMEMIS_KISI_AYARI = 'smartes.eslenmemis-kisi';
export type AkisAyari = typeof KALITE_AMBAR_AYARI | typeof TANIM_AYARI | typeof PROJE_AYARI | typeof MAKINE_AYARI | typeof AYNA_AYARI | typeof SAYIM_AKTARIMI_AYARI | 'smartes.devralinan-guncelleme';

export interface SmartesAkisTanimi {
  anahtar: string;
  yon: 'tmi-smartes' | 'smartes-tmi';
  baslik: string;
  aciklama: string;
  // SmartES servisindeki komut adları: kurulumda desteğe söylenir, açıklamada geçmez.
  teknik?: string;
  kaynak: AkisKaynagi;
  // Akışın kendi anahtarı (varsayılan kapalı); yoksa yalnız ana bağlantı anahtarına bağlıdır.
  ayar?: AkisAyari;
}

export const SMARTES_AKISLARI: readonly SmartesAkisTanimi[] = [
  { anahtar: 'is-emri', yon: 'tmi-smartes', baslik: 'İş emri gönderimi', kaynak: 'bagli',
    aciklama: 'SmartES karşılığı olan istasyonun planlı iş emri gider. Operasyon SmartES\'te aranır, yoksa açılmaz.',
    teknik: 'WorkOrdersCreateUpdate, OperationList' },
  { anahtar: 'tanimlar', yon: 'tmi-smartes', baslik: 'İstasyon ve stok tanımları', kaynak: 'bagli', ayar: TANIM_AYARI,
    aciklama: 'Ayrı anahtar: "SmartES tanım gönderimi". SmartES\'te kodu olmayan aktif istasyon ve stok kartı tanım olarak gider; '
      + 'var olan kod gönderilmez, sonucu bilinmeyen gönderim yinelenmez. Kod eşlemesi kendiliğinden yazılmaz; rota tanımı yok.',
    teknik: 'WorkStationCreateUpdate, StockCreateUpdate' },
  { anahtar: 'proje', yon: 'tmi-smartes', baslik: 'Proje kodu ve proje tanımı', kaynak: 'bagli', ayar: PROJE_AYARI,
    aciklama: 'Ayrı anahtar: "SmartES: proje gönderimi". Projesi olan emrin iş emri proje koduyla gider; '
      + 'SmartES\'te olmayan proje önce açılır. Projesiz emir eskisi gibi gider.',
    teknik: 'WorkOrdersCreateUpdateWithExtraDescriptionAndProjectCode, ProjectList, ProjectCreateUpdate' },
  { anahtar: 'is-emri-durumu', yon: 'smartes-tmi', baslik: 'Üretim sayıları (sağlam, red)', kaynak: 'bagli',
    aciklama: 'Beş dakikada bir okunur. CORE, SmartES\'teki "aktarıldı" işaretini koymaz.',
    teknik: 'WorkOrdersStatusList' },
  { anahtar: 'durus', yon: 'smartes-tmi', baslik: 'Duruşlar', kaynak: 'bagli',
    aciklama: 'İş emrine bağlı olmadan başlatılan duruşlar on beş dakikada bir okunur.',
    teknik: 'DownTimeStatusListWithoutWorkOrder' },
  { anahtar: 'alarm', yon: 'smartes-tmi', baslik: 'Alarmlar', kaynak: 'bagli',
    aciklama: 'Her makinenin alarmları on beş dakikada bir okunur.',
    teknik: 'ActiveMachinesList, AlarmsList' },
  { anahtar: 'uretim-kaydi', yon: 'smartes-tmi', baslik: 'Üretim kaydına aktarım', kaynak: 'bagli', ayar: SAYIM_AKTARIMI_AYARI,
    aciklama: 'Ayrı anahtar: "SmartES: sayım aktarımı". Açıkken sayım kaynağı SmartES olan istasyonun adedi üretim emrine yazılır; onaysız mı onayla mı yazılacağını "SmartES: sayım yazımı" seçer.' },
  { anahtar: 'kalite-ambar', yon: 'smartes-tmi', baslik: 'Kalite, hurda ve ambar hareketi', kaynak: 'bagli', ayar: KALITE_AMBAR_AYARI,
    aciklama: 'Ayrı anahtar: "SmartES kalite, hurda ve ambar okuması". On beş dakikada bir okunur. Hurda, sayım aktarımı açıksa üretim emrine yazılır; '
      + 'kalite ve ambar kayıtları yalnız saklanır.',
    teknik: 'WsWorkordersRejectStatusList, WarehouseStatusList, QualityControlStatusList' },
];

// SME-H1: akış ancak kodu bağlı, TMIV2_SMARTES_ADRESI tanımlı, "SmartES bağlantısı" açık ve (varsa) akışın kendi anahtarı açıkken hazırdır.
export function smartesAkisDurumu(
  t: Pick<SmartesAkisTanimi, 'kaynak'>, d: { ortamVar: boolean; acik: boolean; akisAcik?: boolean },
): SmartesAkisDurumu {
  if (t.kaynak !== 'bagli') return t.kaynak;
  if (!d.ortamVar) return 'ayar-eksik';
  return d.acik && d.akisAcik !== false ? 'hazir' : 'kapali';
}

// Okuma ve gönderim metotları olmadan bağlantı çalışmaz; WSDL'de yoksa adlar yanlış varsayılmıştır (UYUM-BORCU 4).
export const GEREKLI_METOTLAR: readonly string[] = [
  ...Object.values(OKUMA_METOTLARI), MAKINE_LISTESI_METODU, IS_EMRI_METODU, OPERASYON_LISTE_METODU,
];

export const eksikMetotlar = (wsdldekiler: readonly string[]): string[] => GEREKLI_METOTLAR.filter((m) => !wsdldekiler.includes(m));

// Sonradan eklenen akışların metotları: eksikliği kontrolü kırmızı yapmaz (var olan kurulumlar bozulmasın), yalnız bildirilir.
export const ISTEGE_BAGLI_METOTLAR: readonly string[] = [
  'WsWorkordersRejectStatusList', 'WarehouseStatusList', 'QualityControlStatusList', 'WorkStationList', 'WorkStationCreateUpdate', 'StocksList', 'StockCreateUpdate',
  'AllMachineInformationList', 'WorkordersList', 'ProjectList', 'ProjectCreateUpdate', IS_EMRI_PROJE_METODU,
  'RejectsList', 'DownTimeList', 'OEEReport', 'PartsCycleTimesList',
];

export const eksikIstegeBagliMetotlar = (wsdldekiler: readonly string[]): string[] => ISTEGE_BAGLI_METOTLAR.filter((m) => !wsdldekiler.includes(m));

// SME-H2: kontrolün okuma penceresi kısa tutulur (son bir saat): SmartES'e büyük liste yükü bindirilmez.
export const KONTROL_PENCERESI_MS = 3_600_000;

/* ---------------- Canlı makine panosu (SME-34, kart 3176) ---------------- */
// AllMachineInformationList (md. 28) makine başına çağrılır (MachineID zorunlu); WorkordersList (md. 59) iş emrinin ilerlemesini verir.
// Parametre ve alan adları servis belgesinden; canlı WSDL'de doğrulanmadı. İkisi de yalnız okur.

export const MAKINE_BILGI_METODU = 'AllMachineInformationList';
export const ILERLEME_METODU = 'WorkordersList';
export const MAKINE_OKUMA_ARALIGI_MS = 60_000;
// Makine listesi (ActiveMachinesList) her turda yeniden istenmez.
export const MAKINE_LISTESI_YENILEME_MS = 3_600_000;
// Tur süre tavanı: aşılırsa tur kesilir, sonraki tur kaldığı makineden sürer (SmartES'e ve sıradaki tura yük binmesin).
export const MAKINE_TUR_TAVANI_MS = 40_000;
export const ILERLEME_ARALIGI_MS = 5 * 60_000;
export const ILERLEME_PENCERESI_GUN = 30;

export type MakineDurumu = SmartesMakineDurumu;

// CNCSTATE değerlerinin karşılığı (küçük harfe çevrilmiş kodla). Belgede değerler yazmıyor: ilk gerçek okumada doldurulur; karşılığı
// olmayan kod "bilinmiyor" kalır ve ekranda ham haliyle görünür.
export const DURUM_KODLARI: Readonly<Record<string, MakineDurumu>> = {};

// Alarm numarası ya da metni varsa makine alarmdadır (belgedeki alanlardan); yoksa durum kodunun karşılığına bakılır.
export function makineDurumu(durumKodu: string | null, alarmVar: boolean): MakineDurumu {
  if (alarmVar) return 'alarm';
  return (durumKodu === null ? undefined : DURUM_KODLARI[durumKodu.trim().toLowerCase()]) ?? 'bilinmiyor';
}

// SmartES alarm yokken de alarm alanlarına yer tutucu koyar (ALARMTEXT boşluk, "0", "-"; ALARMNO 0 ya da eksi); bunlar alarm sayılmaz,
// yoksa çalışan tezgâh "alarm" görünür.
const ALARM_YOK_METINLERI: ReadonlySet<string> = new Set(['yok', 'alarm yok', 'no alarm', 'none', 'null', 'n/a', 'na', 'ok']);
export function anlamliAlarmMetni(d: string | null): string | null {
  if (d === null) return null;
  const t = d.trim();
  if (/^[\s0.\-_]*$/.test(t) || ALARM_YOK_METINLERI.has(t.toLocaleLowerCase('tr-TR'))) return null;
  return t;
}

export interface MakineOkumasi {
  makineKodu: string;
  smartesMakineId: number;
  makineAdi: string | null;
  durum: MakineDurumu;
  durumKodu: string | null;
  mod: string | null;
  alarm: string | null;
  uyari: string | null;
  programNo: string | null;
  programAdi: string | null;
  sayac: number | null;
  sayacToplam: number | null;
  eksenHizi: number | null;
  eksenOrani: number | null;
  spindleYuku: number | null;
  spindleOrani: number | null;
  spindleHizi: number | null;
  takimCebi: number | null;
}

export const makineBilgiParametreleri = (makineId: number): Parametreler => [['MachineID', makineId]];

// Kodu olmayan satır yazılamaz (anahtar makine kodudur): cevapta yoksa makine listesindeki kod kullanılır.
export function makineBilgisiOku(s: TabloSatiri, m: AktifMakine): MakineOkumasi | null {
  const makineKodu = metin(s, ['KOD']) ?? m.kod;
  if (makineKodu === null || makineKodu.trim() === '') return null;
  const no = adet(s, ['ALARMNO']);
  const alarmNo = no !== null && no > 0 ? no : null;
  const alarmMetni = anlamliAlarmMetni(metin(s, ['ALARMTEXT']));
  const alarmVar = alarmNo !== null || alarmMetni !== null;
  const durumKodu = metin(s, ['CNCSTATE']);
  return {
    makineKodu, smartesMakineId: m.id, makineAdi: metin(s, ['AD']), durum: makineDurumu(durumKodu, alarmVar), durumKodu,
    mod: metin(s, ['ACTMOD']),
    alarm: alarmVar ? [alarmNo === null ? null : String(alarmNo), alarmMetni].filter((x) => x !== null).join(' ') : null,
    uyari: metin(s, ['CNCWARNING']), programNo: metin(s, ['PROGNO']), programAdi: metin(s, ['PROGCOMMENT', 'PROGDESCRIPTION']),
    sayac: adet(s, ['PARTS1']), sayacToplam: adet(s, ['PARTS2']), eksenHizi: adet(s, ['FSPD']), eksenOrani: adet(s, ['FOVR']),
    spindleYuku: adet(s, ['SLD']), spindleOrani: adet(s, ['SOVR']), spindleHizi: adet(s, ['SSPD']), takimCebi: adet(s, ['TOOLNUM']),
  };
}

// Tanı için ham alanlar (4128): SmartES'in verdiği metin, yorumsuz. "Alarm yok" ve durum kodu karşılıkları bu değerlerden belirlenir.
export interface HamMakineOrnegi { zaman: string; alarmNo: string | null; alarmMetni: string | null; durumKodu: string | null; sayac: string | null }
export const HAM_ORNEK_SINIRI = 20;
// Boşluk da korunur (yer tutucu "   " olabilir); alan cevapta yoksa null.
const hamAlan = (s: TabloSatiri, ad: string): string | null => s[ad]?.slice(0, 200) ?? null;
export const hamMakineOrnegi = (s: TabloSatiri, zaman: Date): HamMakineOrnegi => ({
  zaman: zaman.toISOString(), alarmNo: hamAlan(s, 'ALARMNO'), alarmMetni: hamAlan(s, 'ALARMTEXT'), durumKodu: hamAlan(s, 'CNCSTATE'), sayac: hamAlan(s, 'PARTS1'),
});
// Yeni örnek başa eklenir; liste sınırda kesilir.
export const hamOrnekEkle = (liste: readonly HamMakineOrnegi[], yeni: HamMakineOrnegi, sinir = HAM_ORNEK_SINIRI): HamMakineOrnegi[] => [yeni, ...liste].slice(0, sinir);

// Kesilen tur kaldığı makineden sürer: liste, verilen makine kimliğinden başlayacak biçimde döndürülür. Kimlik listede yoksa baştan başlanır.
export function turSirasi<T extends { id: number }>(makineler: readonly T[], baslangicId: number | null): T[] {
  const i = baslangicId === null ? -1 : makineler.findIndex((m) => m.id === baslangicId);
  return i <= 0 ? [...makineler] : [...makineler.slice(i), ...makineler.slice(0, i)];
}

export interface DurumDilimi { durum: MakineDurumu; baslangic: string; bitis: string | null }

// Bugünkü durum şeridi: gün başından önceki son durum gün başından itibaren sürer; sonuncu dilim açıktır. Gün başında durumu bilinmeyen
// makinenin şeridi ilk değişimden başlar.
export function bugunDilimleri(
  gunBasi: string, onceki: MakineDurumu | null, degisimler: readonly { zaman: string; yeni: MakineDurumu }[],
): DurumDilimi[] {
  const noktalar = [...(onceki === null ? [] : [{ zaman: gunBasi, yeni: onceki }]), ...degisimler];
  const sonuc: DurumDilimi[] = [];
  for (const [i, n] of noktalar.entries()) {
    const son = sonuc.at(-1);
    const sonraki = noktalar[i + 1];
    // Aynı durumun art arda değişimi (bilinmeyen kodlar arası) şeritte tek dilimdir.
    if (son !== undefined && son.durum === n.yeni) son.bitis = sonraki?.zaman ?? null;
    else sonuc.push({ durum: n.yeni, baslangic: n.zaman, bitis: sonraki?.zaman ?? null });
  }
  return sonuc;
}

export function ilerlemeParametreleri(simdi: Date): Parametreler {
  return [
    ['StartDate', new Date(simdi.getTime() - ILERLEME_PENCERESI_GUN * 86_400_000)], ['EndDate', simdi],
    ['IncludeRejectInProducedQuantity', false], ['IncludeEstimatedEndDateTime', true],
    ['TrackingNo', ''], ['WorkOrderNo', ''], ['StockInformation', ''], ['WorkStationInformation', ''], ['OperationInformation', ''], ['MachineInformation', ''],
  ];
}

export interface IlerlemeKaydi { isEmriNo: string; tamamlananYuzde: number | null; tahminiBitis: Date | null }

export const ILERLEME_ALANLARI = {
  isEmriNo: ['WORKORDER_NO'], tamamlananYuzde: ['COMPLETED_PERCENTAGE_BY_PIECE'], tahminiBitis: ['ESTIMATED_END_DATETIME'],
} as const;

export function ilerlemeOku(s: TabloSatiri): IlerlemeKaydi | null {
  const isEmriNo = metin(s, ILERLEME_ALANLARI.isEmriNo);
  if (isEmriNo === null || isEmriNo.trim() === '') return null;
  const y = ondalik(s, ILERLEME_ALANLARI.tamamlananYuzde);
  return { isEmriNo, tamamlananYuzde: y !== null && y >= 0 && y <= 1000 ? y : null, tahminiBitis: tarih(s, ILERLEME_ALANLARI.tahminiBitis) };
}

/* ---------------- Makine bulguları (kart 3192): saf hesaplar; eşikler tek yerde ---------------- */

export const BULGU_ESIKLERI = {
  // Bu süreden kısa bekleme çalışma sayılır (parça değiştirme, kapı açma).
  kisaBeklemeMs: 3 * 60_000,
  // Bekleme aralığının bu payı SmartES duruş kaydıyla örtüşüyorsa duruş nedenli sayılır.
  nedenOrtusmePayi: 0.5,
  sayimToleransAdet: 2,
  sayimToleransOrani: 0.02,
  alarmGun: 7,
  alarmUyari: 3,
  alarmHata: 5,
} as const;

export type CizelgeTuru = 'calisiyor' | 'nedenli' | 'nedensiz' | 'alarm' | 'kapali';
export interface CizelgeParcasi { baslangic: string; bitis: string; tur: CizelgeTuru; not: string | null }
export interface SmartesDurusAraligi { nedenKodu: string | null; baslangic: string; bitis: string | null }

const ms = (iso: string): number => Date.parse(iso);
const ortusme = (a1: number, a2: number, b1: number, b2: number): number => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));

// Durum dilimleri zaman çizelgesine çevrilir. Bağlantı yok ve bilinmeyen durum boş kalır (veri uydurulmaz); açık dilim şimdiye kadar
// çizilir. Bekleme: kısa ise çalışma, SmartES duruş kaydı nedenliyse "nedenli" (not: neden kodu), değilse "nedensiz".
export function cizelgeParcalari(dilimler: readonly DurumDilimi[], duruslar: readonly SmartesDurusAraligi[], simdi: string): CizelgeParcasi[] {
  const sonAn = ms(simdi);
  const parcalar: CizelgeParcasi[] = [];
  for (const d of dilimler) {
    const bas = ms(d.baslangic);
    const bit = d.bitis === null ? sonAn : Math.min(ms(d.bitis), sonAn);
    if (bit <= bas) continue;
    let tur: CizelgeTuru | null;
    let not: string | null = null;
    if (d.durum === 'calisiyor' || d.durum === 'alarm' || d.durum === 'kapali') tur = d.durum;
    else if (d.durum === 'bekliyor') {
      if (bit - bas < BULGU_ESIKLERI.kisaBeklemeMs) tur = 'calisiyor';
      else {
        const nedenli = duruslar.filter((x) => x.nedenKodu !== null);
        const pay = nedenli.reduce((t, x) => t + ortusme(bas, bit, ms(x.baslangic), x.bitis === null ? sonAn : ms(x.bitis)), 0);
        tur = pay >= (bit - bas) * BULGU_ESIKLERI.nedenOrtusmePayi ? 'nedenli' : 'nedensiz';
        if (tur === 'nedenli') {
          const enCok = [...nedenli].sort((a, b) =>
            ortusme(bas, bit, ms(b.baslangic), b.bitis === null ? sonAn : ms(b.bitis)) - ortusme(bas, bit, ms(a.baslangic), a.bitis === null ? sonAn : ms(a.bitis)))[0];
          not = enCok?.nedenKodu ?? null;
        }
      }
    } else tur = null;
    if (tur === null) continue;
    const onceki = parcalar.at(-1);
    // Kısa bekleme çalışmaya katıldığında art arda aynı tür tek parçadır.
    if (onceki !== undefined && onceki.tur === tur && onceki.not === not && ms(onceki.bitis) === bas) onceki.bitis = new Date(bit).toISOString();
    else parcalar.push({ baslangic: new Date(bas).toISOString(), bitis: new Date(bit).toISOString(), tur, not });
  }
  return parcalar;
}

export interface NedensizDurus { baslangic: string; bitis: string; sureDk: number; suruyor: boolean }

// Nedeni girilmemiş duruşlar (zaman çizelgesindeki "nedensiz" parçalar); süren duruş en sonda olabilir.
export function nedensizDuruslar(parcalar: readonly CizelgeParcasi[], simdi: string): NedensizDurus[] {
  return parcalar.filter((p) => p.tur === 'nedensiz').map((p) => ({
    baslangic: p.baslangic, bitis: p.bitis, sureDk: Math.round((ms(p.bitis) - ms(p.baslangic)) / 60_000), suruyor: p.bitis === new Date(ms(simdi)).toISOString(),
  }));
}

export interface SayimKarsilastirmasi { operator: number; makine: number; fark: number; tolerans: number; asti: boolean }

// Operatörün SmartES'e girdiği (sağlam + red) ile makinenin saydığı karşılaştırılır. Biri gelmediyse karşılaştırma yoktur (null).
export function sayimKarsilastir(s: { saglam: number | null; red: number | null; makineSaglam: number | null; makineRed: number | null }): SayimKarsilastirmasi | null {
  if (s.saglam === null || s.makineSaglam === null) return null;
  const operator = s.saglam + (s.red ?? 0);
  const makine = s.makineSaglam + (s.makineRed ?? 0);
  const fark = makine - operator;
  const tolerans = Math.max(BULGU_ESIKLERI.sayimToleransAdet, Math.ceil(makine * BULGU_ESIKLERI.sayimToleransOrani));
  return { operator, makine, fark, tolerans, asti: Math.abs(fark) > tolerans };
}

// SmartES'in tahmini bitişi emrin teslim gününün sonunu geçiyorsa termin riski; kaç gün geçtiği tesis gününe göre.
export function terminAsimi(tahminiBitis: string, teslim: string): number | null {
  const gecikmeGun = Math.round((tesisGunBasi(tesisGunu(ms(tahminiBitis))) - tesisGunBasi(teslim)) / 86_400_000);
  return gecikmeGun > 0 ? gecikmeGun : null;
}

// Aynı alarmın son 7 gündeki tekrarı; eşiğin altında null.
export function alarmTekrarTonu(gunler: readonly string[], simdi: string): { sayi: number; ton: 'uyari' | 'hata' } | null {
  const sinir = ms(simdi) - BULGU_ESIKLERI.alarmGun * 86_400_000;
  const sayi = gunler.filter((g) => ms(g) >= sinir).length;
  if (sayi >= BULGU_ESIKLERI.alarmHata) return { sayi, ton: 'hata' };
  return sayi >= BULGU_ESIKLERI.alarmUyari ? { sayi, ton: 'uyari' } : null;
}

// Makine sayacından saat başına birikimli üretim: yalnız artışlar toplanır (sayaç sıfırlanırsa o adım sayılmaz). Toplam sayaç varsa o
// kullanılır. Örneği olmayan saat null kalır.
export function birikimliSayac(
  ornekler: readonly { zaman: string; sayac: number | null; sayacToplam: number | null }[], saatBaslari: readonly number[],
): (number | null)[] {
  let onceki: number | null = null;
  let toplam = 0;
  const saatSonu = new Map<number, number>();
  for (const o of ornekler) {
    const deger = o.sayacToplam ?? o.sayac;
    if (deger === null) continue;
    if (onceki !== null && deger > onceki) toplam += deger - onceki;
    onceki = deger;
    const t = ms(o.zaman);
    const saat = saatBaslari.findLastIndex((b) => b <= t);
    if (saat >= 0) saatSonu.set(saat, toplam);
  }
  return saatBaslari.map((_, i) => saatSonu.get(i) ?? null);
}

// --- SmartES tanım listeleri ve eşleme önerisi (SME-30, kart 3174) -----------------
// Eşlemede kod elle yazılmaz: SmartES'in kendi listeleri okunur, karşılık oradan seçilir. Metot, parametre ve alan adları servis
// belgesinden (md. 1, 37, 38, 44, 58); canlı WSDL'de doğrulanmadı. Hepsi yalnız okur.
export const LISTE_TURLERI = SMARTES_LISTE_TURLERI;
export type ListeTuru = (typeof LISTE_TURLERI)[number];

export const LISTE_METOTLARI: Readonly<Record<ListeTuru, string>> = {
  istasyon: 'WorkStationList', makine: MAKINE_LISTESI_METODU, operasyon: OPERASYON_LISTE_METODU, fire: 'RejectsList', durus: 'DownTimeList', kullanici: 'UsersList',
};

// Süzgeç parametreleri boş gider: boş süzgeç bütün listeyi döner (VARSAYIM; belge süzgeçleri zorunlu saymaz).
export function listeParametreleri(tur: ListeTuru): Parametreler {
  if (tur === 'istasyon') return [['WorkstationCode', ''], ['WorkstationName', '']];
  if (tur === 'operasyon') return [['WorkstationCode', ''], ['WorkstationName', ''], ['OperationCode', ''], ['OperationName', '']];
  return [];
}

const LISTE_ALANLARI = {
  istasyon: { id: ['ID'], kod: ['CODE'], ad: ['NAME'], grup: [], operator: [], pasif: ['ISPASSIVE'] },
  makine: { id: ['ID'], kod: ['KOD'], ad: ['AD'], grup: [], operator: [], pasif: [] },
  operasyon: { id: ['ID'], kod: ['CODE'], ad: ['NAME'], grup: ['WORKSTATION_INFORMATION'], operator: [], pasif: ['ISPASSIVE'] },
  fire: { id: ['ID'], kod: [], ad: ['NAME'], grup: ['GROUP_INFORMATION'], operator: ['ISOPERATOR_WELDED'], pasif: ['ISPASSIVE'] },
  durus: { id: ['ID'], kod: [], ad: ['NAME'], grup: ['GROUP_INFORMATION'], operator: ['ISOPERATOR_WELDED'], pasif: ['ISPASSIVE'] },
  // 3760: UsersList alan adları belgede yok; adaylar sırayla denenir, ilk canlı okumada doğrulanır.
  kullanici: { id: ['ID', 'USER_ID'], kod: ['USER_CODE', 'CODE', 'USERNAME'], ad: ['NAME', 'FULL_NAME', 'USER_NAME'], grup: [], operator: [], pasif: ['ISPASSIVE'] },
} as const satisfies Record<ListeTuru, Record<'id' | 'kod' | 'ad' | 'grup' | 'operator' | 'pasif', readonly string[]>>;

// İstasyon, makine ve operasyon SmartES koduyla eşlenir; fire ve duruşun kodu yoktur, adla gelir.
export const kodluListeMi = (tur: ListeTuru): tur is 'istasyon' | 'makine' | 'operasyon' => tur !== 'fire' && tur !== 'durus';

export interface ListeKaydi {
  tur: ListeTuru;
  // Kodlu türde 'kod:<kod>'; fire ve duruşta SmartES kimliği 'id:<n>', kimlik gelmezse 'ad:<ad>'.
  anahtar: string;
  smartesId: number | null;
  kod: string | null;
  ad: string | null;
  grup: string | null;
  operatorKaynakli: boolean | null;
  pasif: boolean | null;
  ham: TabloSatiri;
}

export const adAnahtari = (ad: string): string => `ad:${ad}`;

// Kodlu türde kodu, fire ve duruşta adı olmayan satır eşlemede kullanılamaz: atlanır ve sayılır.
export function listeKaydiOku(tur: ListeTuru, s: TabloSatiri): ListeKaydi | null {
  const a = LISTE_ALANLARI[tur];
  const id = kimlik(s, a.id);
  const kod = metin(s, a.kod);
  const ad = metin(s, a.ad);
  let anahtar: string;
  if (kodluListeMi(tur)) {
    if (kod === null) return null;
    anahtar = `kod:${kod}`;
  } else {
    if (ad === null) return null;
    anahtar = id === null ? adAnahtari(ad) : `id:${id}`;
  }
  return { tur, anahtar, smartesId: id, kod, ad, grup: metin(s, a.grup), operatorKaynakli: bayrak(s, a.operator), pasif: bayrak(s, a.pasif), ham: s };
}

// Aynı anahtar bir okumada iki kez gelirse (aynı operasyon kodu iki istasyonda) ilki alınır.
export function listeKayitlari(tur: ListeTuru, satirlar: readonly TabloSatiri[]): { kayitlar: ListeKaydi[]; atlanan: number } {
  const gorulen = new Map<string, ListeKaydi>();
  let atlanan = 0;
  for (const s of satirlar) {
    const k = listeKaydiOku(tur, s);
    if (k === null) atlanan++;
    else if (!gorulen.has(k.anahtar)) gorulen.set(k.anahtar, k);
  }
  return { kayitlar: [...gorulen.values()], atlanan };
}

export const LISTE_OKUMA_ARALIGI_MS = 24 * 3_600_000;
export const LISTE_ISI_ARALIGI_MS = 15 * 60_000;
export const LISTE_HATA_BEKLEMESI_MS = 3_600_000;
// "Şimdi oku" art arda basılsa da canlı SmartES'e aynı liste için dakikada birden çok istek çıkmaz.
export const LISTE_ZORLA_BEKLEMESI_MS = 60_000;
export const zorlaOkunabilirMi = (iz: { sonDeneme: Date } | null, simdi: Date): boolean =>
  iz === null || simdi.getTime() - iz.sonDeneme.getTime() >= LISTE_ZORLA_BEKLEMESI_MS;

// Liste günde bir kez okunur; iş on beş dakikada bir bakar ki açılıştan sonra ilk liste çabuk gelsin. Okunamayan liste bir saat sonra yeniden denenir.
export function listeOkunmaliMi(iz: { sonBasarili: Date | null; sonDeneme: Date; sonSonuc: 'tamam' | 'hata' } | null, simdi: Date): boolean {
  if (iz === null) return true;
  if (iz.sonSonuc === 'hata') return simdi.getTime() - iz.sonDeneme.getTime() >= LISTE_HATA_BEKLEMESI_MS;
  return iz.sonBasarili === null || simdi.getTime() - iz.sonBasarili.getTime() >= LISTE_OKUMA_ARALIGI_MS;
}

// Ad karşılaştırması: büyük/küçük harf, Türkçe harf, noktalama ve boşluk farkı sayılmaz.
export const adNormali = (s: string): string =>
  s.toLocaleLowerCase('tr').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();

function duzenlemeUzakligi(a: string, b: string): number {
  let onceki = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const satir = [i];
    for (let j = 1; j <= b.length; j++) {
      satir[j] = Math.min((onceki[j] ?? 0) + 1, (satir[j - 1] ?? 0) + 1, (onceki[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    onceki = satir;
  }
  return onceki[b.length] ?? 0;
}

// 0..1; 1 aynı. Normalleştirilmiş adlar üzerinden; kelime sırası farkı da aynı sayılır.
export function adBenzerligi(a: string, b: string): number {
  const x = adNormali(a);
  const y = adNormali(b);
  if (x === '' || y === '') return 0;
  if (x === y || x.split(' ').sort().join(' ') === y.split(' ').sort().join(' ')) return 1;
  return 1 - duzenlemeUzakligi(x, y) / Math.max(x.length, y.length);
}

// Benzer ad önerisi ancak adlar çok yakınsa çıkar: kısa adda tek harf başka şey demektir, öneri verilmez.
export const BENZERLIK_ESIGI = 0.8;
export const BENZERLIK_EN_KISA = 5;
const benzerMi = (a: string, b: string): boolean =>
  Math.min(adNormali(a).length, adNormali(b).length) >= BENZERLIK_EN_KISA && adBenzerligi(a, b) >= BENZERLIK_ESIGI;

// Adaylar içinde tek başına en iyi olan; eşitlik varsa öneri yoktur (kişi seçer).
function tekEnIyi<T>(adaylar: readonly T[], puan: (a: T) => number): T | null {
  let iyi: T | null = null;
  let iyiPuan = -1;
  let esit = false;
  for (const a of adaylar) {
    const p = puan(a);
    if (p > iyiPuan) {
      iyi = a;
      iyiPuan = p;
      esit = false;
    } else if (p === iyiPuan) esit = true;
  }
  return esit ? null : iyi;
}

export type OneriGerekcesi = 'ayni-kod' | 'ayni-ad' | 'benzer-ad';
export interface KodOnerisi { kod: string; ad: string | null; gerekce: OneriGerekcesi }

// Eşlenmemiş CORE kayıtlarına boştaki SmartES kodlarından öneri. Sıra güçlüden zayıfa: aynı kod, aynı ad, benzer ad. Bir SmartES kodu
// tek kayda önerilir; iki kayıt aynı kodu isterse ikisine de önerilmez. Öneri eşleme yazmaz.
export function kodOnerileri(
  kayitlar: readonly { id: number; kod: string; ad: string }[], bostakiler: readonly { kod: string; ad: string | null }[],
): Map<number, KodOnerisi> {
  const sonuc = new Map<number, KodOnerisi>();
  let kalanKayit = [...kayitlar];
  let kalanKod = [...bostakiler];
  const uygula = (gerekce: OneriGerekcesi, bul: (k: { id: number; kod: string; ad: string }) => { kod: string; ad: string | null } | null): void => {
    const istekler = new Map<string, { id: number; aday: { kod: string; ad: string | null } }[]>();
    for (const k of kalanKayit) {
      const aday = bul(k);
      if (aday === null) continue;
      const l = istekler.get(aday.kod) ?? [];
      l.push({ id: k.id, aday });
      istekler.set(aday.kod, l);
    }
    for (const l of istekler.values()) {
      const tek = l.length === 1 ? l[0] : undefined;
      if (tek !== undefined) sonuc.set(tek.id, { ...tek.aday, gerekce });
    }
    kalanKayit = kalanKayit.filter((k) => !sonuc.has(k.id));
    const verilen = new Set([...sonuc.values()].map((o) => o.kod));
    kalanKod = kalanKod.filter((x) => !verilen.has(x.kod));
  };
  uygula('ayni-kod', (k) => kalanKod.find((x) => x.kod.toLocaleLowerCase('tr') === k.kod.trim().toLocaleLowerCase('tr')) ?? null);
  uygula('ayni-ad', (k) => {
    const ayni = kalanKod.filter((x) => x.ad !== null && adNormali(x.ad) !== '' && adNormali(x.ad) === adNormali(k.ad));
    return ayni.length === 1 ? (ayni[0] ?? null) : null;
  });
  uygula('benzer-ad', (k) => tekEnIyi(kalanKod.filter((x) => x.ad !== null && benzerMi(x.ad, k.ad)), (x) => adBenzerligi(x.ad ?? '', k.ad)));
  return sonuc;
}

// SmartES fire ya da duruş adına CORE nedeni önerisi: adı aynı olan tek neden, yoksa tek başına en benzeyen. Bir nedene birden çok ad bağlanabilir.
export function nedenOnerisi<N extends { id: number; ad: string }>(ad: string, nedenler: readonly N[]): N | null {
  const ayni = nedenler.filter((n) => adNormali(n.ad) !== '' && adNormali(n.ad) === adNormali(ad));
  if (ayni.length > 0) return ayni.length === 1 ? (ayni[0] ?? null) : null;
  return tekEnIyi(nedenler.filter((n) => benzerMi(n.ad, ad)), (n) => adBenzerligi(n.ad, ad));
}

export type AdDurumu = 'eslendi' | 'eslenmedi' | 'yok' | 'yeni';

// Eşlenmiş ad listeden çıktıysa "yok" (silinmiş ya da adı değişmiş); eşlenmemiş ad ilk listeden sonra geldiyse "yeni".
export function adDurumu(k: { var: boolean; eslendi: boolean; ilkGorulme: Date | null; ilkBasarili: Date | null }): AdDurumu {
  if (k.eslendi) return k.var ? 'eslendi' : 'yok';
  return k.ilkGorulme !== null && k.ilkBasarili !== null && k.ilkGorulme > k.ilkBasarili ? 'yeni' : 'eslenmedi';
}

/* ---------------- SmartES'ten gelen bilgilerin özeti (SME-32) ---------------- */

// SmartES adedinin CORE'a yazılışı: aktarım ayarı kapalıysa hiç, açıksa "SmartES: sayım yazımı" kipine göre. Bunu anlatan bütün ekranlar
// bu cümleyi gösterir; ayar değişince hepsi birlikte değişir.
export type SayimIslenisi = 'kapali' | 'dogrudan' | 'onayla';
export const SAYIM_ISLENIS_METNI: Readonly<Record<SayimIslenisi, string>> = {
  kapali: '“SmartES: sayım aktarımı” ayarı kapalı: adetler yalnız gösterilir, üretim emrine yazılmaz.',
  dogrudan: 'Sayım kaynağı SmartES olan istasyonun adedi okunduğu turda, onay beklemeden üretim emrine ve stoğa yazılır.',
  onayla: 'Sayım kaynağı SmartES olan istasyonun adedi “Onay bekliyor” sayfasına düşer; onaylanınca üretim emrine ve stoğa yazılır.',
};

export type GelenDurumu = 'okunuyor' | 'kapali' | 'okunmuyor';
// baglanti: yalnız ana anahtar ve adres. kalite-ambar: ayrıca kendi anahtarı. yok: CORE bu bilgiyi okumuyor.
type GelenKosulu = 'baglanti' | 'kalite-ambar' | 'yok';

interface GelenTanimi {
  anahtar: string;
  baslik: string;
  kosul: GelenKosulu;
  // Okuma izinin anahtarları; birden çoksa en eskisi gösterilir (hepsi o andan beri okunmuş demektir).
  izler: readonly string[];
  // Sayım ve firenin CORE'a yazılışı ayara göredir.
  kullanim: string | ((islenis: SayimIslenisi) => string);
  yol: string | null;
}

export const GELEN_TANIMLARI: readonly GelenTanimi[] = [
  { anahtar: 'makine', baslik: 'Makinelerin canlı durumu', kosul: 'yok', izler: [], kullanim: 'Henüz okunmuyor', yol: null },
  { anahtar: 'uretim', baslik: 'Üretim sayıları', kosul: 'baglanti', izler: ['is-emri-durumu'], kullanim: (i) => SAYIM_ISLENIS_METNI[i], yol: '/smartes/is-emri-durumlari' },
  { anahtar: 'durus', baslik: 'Duruşlar', kosul: 'baglanti', izler: ['durus'], kullanim: 'Yalnız gösterilir; duruş adının karşılığı Kod eşlemeleri > Duruş’tan verilir', yol: '/smartes/duruslar' },
  { anahtar: 'alarm', baslik: 'Alarmlar', kosul: 'baglanti', izler: ['alarm'], kullanim: 'Yalnız gösterilir', yol: '/smartes/alarmlar' },
  { anahtar: 'fire', baslik: 'Fire kayıtları', kosul: 'kalite-ambar', izler: ['red'], kullanim: (i) => `${i === 'kapali' ? 'Yalnız gösterilir' : i === 'dogrudan' ? 'Sayım gibi onay beklemeden yazılır' : 'Sayım gibi onaylanınca yazılır'}; fire adının karşılığı Kod eşlemeleri > Fire’den verilir`, yol: '/smartes/fire' },
  { anahtar: 'adlar', baslik: 'Fire ve duruş adları', kosul: 'baglanti', izler: ['liste:fire', 'liste:durus'], kullanim: 'Kod eşlemeleri', yol: '/smartes/eslemeler' },
  { anahtar: 'tanimlar', baslik: 'İstasyon, makine ve operasyon listesi', kosul: 'baglanti', izler: ['liste:istasyon', 'liste:makine', 'liste:operasyon'], kullanim: 'Kod eşlemelerinde öneri ve seçim listesi', yol: '/smartes/eslemeler' },
  { anahtar: 'ambar', baslik: 'Ambar hareketleri', kosul: 'kalite-ambar', izler: ['ambar'], kullanim: 'Yalnız gösterilir; stoğa yazılmaz', yol: '/smartes/ambar' },
  { anahtar: 'kalite', baslik: 'Kalite ölçümleri', kosul: 'kalite-ambar', izler: ['kalite'], kullanim: 'Yalnız gösterilir', yol: '/smartes/kalite' },
  { anahtar: 'oee', baslik: 'OEE raporu (SmartES’in hesabı)', kosul: 'baglanti', izler: ['hesap:oee'], kullanim: 'Yalnız karşılaştırma; raporlarda CORE’un hesabı kullanılır', yol: '/smartes/hesaplar' },
  { anahtar: 'cevrim', baslik: 'Parça çevrim süreleri', kosul: 'baglanti', izler: ['hesap:cevrim'], kullanim: 'Tanımlı birim süreyle karşılaştırma', yol: '/smartes/hesaplar' },
  { anahtar: 'ilerleme', baslik: 'İş emri tamamlanma yüzdesi ve tahmini bitiş', kosul: 'yok', izler: [], kullanim: 'Henüz okunmuyor', yol: null },
];

export interface GelenKalemi {
  anahtar: string;
  baslik: string;
  durum: GelenDurumu;
  sonOkuma: string | null;
  sayi: number | null;
  kullanim: string;
  yol: string | null;
}

export function gelenKalemleri(g: {
  baglantiAcik: boolean;
  kaliteAmbarAcik: boolean;
  izler: ReadonlyMap<string, string | null>;
  sayilar: ReadonlyMap<string, number>;
  islenis: SayimIslenisi;
}): GelenKalemi[] {
  return GELEN_TANIMLARI.map((t) => {
    const kullanim = typeof t.kullanim === 'string' ? t.kullanim : t.kullanim(g.islenis);
    if (t.kosul === 'yok') return { anahtar: t.anahtar, baslik: t.baslik, durum: 'okunmuyor', sonOkuma: null, sayi: null, kullanim, yol: t.yol };
    const acik = g.baglantiAcik && (t.kosul === 'baglanti' || g.kaliteAmbarAcik);
    const zamanlar = t.izler.map((i) => g.izler.get(i) ?? null);
    // Biri hiç okunmadıysa "son okuma" yoktur: eksik listeyi okunmuş göstermez.
    const sonOkuma = zamanlar.some((z) => z === null) ? null : (zamanlar as string[]).reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b));
    return {
      anahtar: t.anahtar, baslik: t.baslik, durum: acik ? 'okunuyor' : 'kapali', sonOkuma, sayi: g.sayilar.get(t.anahtar) ?? 0, kullanim, yol: t.yol,
    };
  });
}

// Ham kayıt alanları: ad sırasıyla; boş değer null, metin olduğu gibi, diğerleri JSON yazımıyla.
export function hamAlanlari(ham: Record<string, unknown>): { ad: string; deger: string | null }[] {
  return Object.keys(ham).sort((a, b) => a.localeCompare(b, 'tr')).map((ad) => {
    const d = ham[ad];
    if (d === null || d === undefined || d === '') return { ad, deger: null };
    return { ad, deger: typeof d === 'string' ? d : JSON.stringify(d) };
  });
}

/* ---------------- SmartES'in kendi hesapları (SME-33): OEE raporu ve parça çevrim süresi ---------------- */
// OEEReport (md. 61) ve PartsCycleTimesList (md. 50): parametre adları canlı WSDL'den (4566: StartDate, EndDate); cevap alan adları
// belgeden, canlıda doğrulanmadı. İkisi de yalnız okur.

export const HESAP_TURLERI = ['oee', 'cevrim'] as const;
export type HesapTuru = (typeof HESAP_TURLERI)[number];
export const HESAP_METOTLARI: Record<HesapTuru, string> = { oee: 'OEEReport', cevrim: 'PartsCycleTimesList' };
// Vardiya OEE'si vardiya sürerken değişir: saatte bir okunur. Okunamazsa da bir saat beklenir.
export const HESAP_OKUMA_ARALIGI_MS = 3_600_000;
export const HESAP_ISI_ARALIGI_MS = 15 * 60_000;
// OEE son yedi günün vardiyaları için istenir ve gösterilir; çevrim süresi son otuz günün üretiminden.
export const OEE_PENCERESI_GUN = 7;
export const CEVRIM_PENCERESI_GUN = 30;

export function hesapParametreleri(tur: HesapTuru, simdi: Date): Parametreler {
  const gun = tur === 'oee' ? OEE_PENCERESI_GUN : CEVRIM_PENCERESI_GUN;
  const bas = new Date(simdi.getTime() - gun * 86_400_000);
  return tur === 'oee'
    ? [['StartDate', bas], ['EndDate', simdi], ['MachineIDs', '']]
    : [['StockNo', ''], ['OperationCode', ''], ['MachineCode', ''], ['StartDate', bas], ['EndDate', simdi], ['WorkStationCode', '']];
}

export const hesapOkunmaliMi = (iz: { sonDeneme: Date } | null, simdi: Date): boolean =>
  iz === null || simdi.getTime() - iz.sonDeneme.getTime() >= HESAP_OKUMA_ARALIGI_MS;

export interface OeeKaydi {
  vardiyaTarihi: string;
  vardiya: number;
  makineKodu: string;
  kullanilabilirlik: number | null;
  performans: number | null;
  kalite: number | null;
  oee: number | null;
  ham: TabloSatiri;
}

// Vardiya tarihi, vardiya ve makine kodu satırın kimliğidir; biri yoksa satır tekil yazılamaz ve atlanır.
export function oeeOku(s: TabloSatiri): OeeKaydi | null {
  // Tarih saatli de gelebilir ("2026-11-12T00:00:00+03:00"): vardiya günü yazılan gündür, saat dilimine çevrilmez.
  const gunMetni = metinAlani(s, 'SHIFT_DATE')?.trim() ?? '';
  const vardiya = sayi(s, ['SHIFT']);
  const makineKodu = metin(s, ['MACHINE_CODE']);
  if (!/^\d{4}-\d{2}-\d{2}(T|$)/.test(gunMetni) || vardiya === null || vardiya < 1 || vardiya > 9 || makineKodu === null) return null;
  return {
    vardiyaTarihi: gunMetni.slice(0, 10), vardiya, makineKodu,
    kullanilabilirlik: ondalik(s, ['AVAILABILITY']), performans: ondalik(s, ['PERFORMANCE']), kalite: ondalik(s, ['QUALITY']), oee: ondalik(s, ['OEE']),
    ham: s,
  };
}

export interface CevrimKaydi {
  anahtar: string;
  stokNo: string | null;
  operasyonKodu: string | null;
  makineKodu: string | null;
  istasyonKodu: string | null;
  cevrimMetni: string | null;
  yuklemeMetni: string | null;
  parcaSayisi: number | null;
  gunSayisi: number | null;
  ham: TabloSatiri;
}

export function cevrimOku(s: TabloSatiri): CevrimKaydi | null {
  const stokNo = metin(s, ['STOCK_INFORMATION']);
  const operasyonKodu = metin(s, ['OPERATION_INFORMATION']);
  const makineKodu = metin(s, ['MACHINE_INFORMATION']);
  const istasyonKodu = metin(s, ['WORKSTATION_INFORMATION']);
  if (stokNo === null && operasyonKodu === null && makineKodu === null) return null;
  return {
    anahtar: [stokNo, operasyonKodu, makineKodu, istasyonKodu].map((d) => d ?? '').join('\u001f'),
    stokNo, operasyonKodu, makineKodu, istasyonKodu,
    cevrimMetni: metin(s, ['ESTIMATED_START_TIME']), yuklemeMetni: metin(s, ['ESTIMATED_RESET_STOP_TIME']),
    parcaSayisi: adet(s, ['TOTAL_PART_COUNT']), gunSayisi: adet(s, ['DAYS_AGO']), ham: s,
  };
}

// SmartES oranı Decimal(18,2) verir; kesir mi (0,85) yüzde mi (85,00) olduğu belgede yok. Satırdaki bütün oranlar 1'i geçmiyorsa kesir
// sayılır: yüzde olsaydı kullanılabilirlik, performans ve kalitenin üçü de %1'in altında olurdu. Sonuç her zaman yüzdedir (0-100).
export function oeeYuzdeleri(k: Pick<OeeKaydi, 'kullanilabilirlik' | 'performans' | 'kalite' | 'oee'>): Pick<OeeKaydi, 'kullanilabilirlik' | 'performans' | 'kalite' | 'oee'> {
  const degerler = [k.kullanilabilirlik, k.performans, k.kalite, k.oee].filter((d): d is number => d !== null);
  const kesir = degerler.length > 0 && degerler.some((d) => d > 0) && degerler.every((d) => d <= 1);
  const c = (d: number | null): number | null => (d === null ? null : Math.round((kesir ? d * 100 : d) * 100) / 100);
  return { kullanilabilirlik: c(k.kullanilabilirlik), performans: c(k.performans), kalite: c(k.kalite), oee: c(k.oee) };
}

// Süre metni yalnız birimi belli biçimdeyse saniyeye çevrilir: "ss:dd:sn" (kesirli saniye olabilir). Düz sayının birimi (saniye mi, dakika mı)
// bilinmez; çevrilmez, ekranda geldiği haliyle gösterilir.
export function cevrimSaniyesi(metni: string | null): number | null {
  const e = metni === null ? null : /^(\d{1,4}):([0-5]\d):([0-5]\d)(?:[.,](\d{1,3}))?$/.exec(metni.trim());
  if (!e) return null;
  return Number(e[1]) * 3600 + Number(e[2]) * 60 + Number(e[3]) + (e[4] === undefined ? 0 : Number(`0.${e[4]}`));
}

// CORE'da tanımlı birim süre: plandaki iş emirlerinden (SmartES'e giden stok no ve operasyon kodu ile). Aynı stok ve operasyon için
// farklı süreler varsa hangisinin geçerli olduğu bilinmez: null.
export function tanimliSaniyeler(isler: readonly { stokNo: string; operasyonKodu: string | null; birimSureDk: string | null }[]): Map<string, number | null> {
  const sonuc = new Map<string, number | null>();
  for (const i of isler) {
    const dk = i.birimSureDk === null ? NaN : Number(i.birimSureDk);
    if (!Number.isFinite(dk) || dk <= 0) continue;
    if (i.operasyonKodu === null) continue;
    const anahtar = tanimliAnahtari(i.stokNo, i.operasyonKodu);
    const sn = Math.round(dk * 60 * 10) / 10;
    sonuc.set(anahtar, sonuc.has(anahtar) && sonuc.get(anahtar) !== sn ? null : sn);
  }
  return sonuc;
}
export const tanimliAnahtari = (stokNo: string | null, operasyonKodu: string | null): string => `${stokNo ?? ''}\u001f${operasyonKodu ?? ''}`;
/* ---------------- Adet onayı (3173 b, 3193 a; ADR 0013 eki) ---------------- */

export type AdetOnayTuru = 'saglam' | 'red';
export interface AdetOnayFarki { tur: AdetOnayTuru; adet: number; duzeltme: boolean }

// SmartES satırındaki güncel adet ile o satır için kuyruğa girmiş toplam (reddedilen dahil) arasındaki fark onaya gelir: aynı adet
// iki kez gelmez, reddedilen yeniden gelmez, SmartES'te sonradan değişen adet farkı kadar "düzeltme" satırıdır. Gelmeyen (null) adet
// fark üretmez: sıfır uydurulmaz.
export function adetOnayFarklari(
  guncel: { saglam: number | null; red: number | null },
  onceki: readonly { tur: AdetOnayTuru; toplam: number; satir: number }[],
): AdetOnayFarki[] {
  const farklar: AdetOnayFarki[] = [];
  for (const tur of ['saglam', 'red'] as const) {
    const deger = guncel[tur];
    if (deger === null) continue;
    const o = onceki.find((x) => x.tur === tur);
    const fark = deger - (o?.toplam ?? 0);
    if (fark !== 0) farklar.push({ tur, adet: fark, duzeltme: (o?.satir ?? 0) > 0 });
  }
  return farklar;
}

// İstasyon SmartES'e geçtiği andan önce başlamış satır kuyruğa girmez (o üretim terminalden sayılmıştır); başlangıcı gelmeyen satır da girmez.
export function onayaGirerMi(baslangic: Date | null, gecerlilik: Date): boolean {
  return baslangic !== null && baslangic.getTime() >= gecerlilik.getTime();
}

// Satırın sayımının alt sınırı; ondan önce başlamış satırın adedi girmez, null: hiçbir satırınki girmez. Sayım ve "Aktarım açılırken süren
// işler" listesi (4894) aynı karardan beslenir. izli: aktarımı daha önce başlamış satırda anahtarın açılışı sınır değildir (4874).
// yonetim: devralınan emirde sınır devralma anıdır, "Durdur"da hiçbir satır girmez (4850). makineBelirsiz: makinesi eşlenmemiş ve istasyonun makineleri farklı kaynaktan üretiyor.
export function sayimSiniri(g: {
  aktarim: Date; izli: boolean; smartesEmri: { senkron: Date | null; tabanAcilista: boolean; yonetim: AdimYonetimi | null } | null; makineBelirsiz: boolean;
  etkin: { kaynak: string; gecerlilik: Date | null };
}): Date | null {
  let sinir = g.izli ? new Date(0) : g.aktarim;
  if (g.smartesEmri !== null) {
    const { senkron, tabanAcilista, yonetim } = g.smartesEmri;
    if (senkron === null) return null;
    if (tabanAcilista || senkron.getTime() > sinir.getTime()) sinir = senkron;
    const devir = yonetim === null ? sinir : devirSiniri(yonetim, sinir);
    if (devir === null) return null;
    sinir = devir;
  }
  if (g.makineBelirsiz) return null;
  // 4248 K2: Terminal + SmartES'te satır da aktarılır; çalışmayı terminal başlattıysa komut sahip kuralıyla reddedilir.
  if (g.etkin.kaynak !== 'smartes' && g.etkin.kaynak !== 'ikisi') return null;
  return g.etkin.gecerlilik !== null && g.etkin.gecerlilik.getTime() > sinir.getTime() ? g.etkin.gecerlilik : sinir;
}

// Makineleri istasyondan farklı kaynaktan üreten istasyonlar.
export function karisikIstasyonlar(g: {
  istasyonlar: readonly { id: number; kaynak: string }[]; makineler: readonly { istasyonId: number | null; kaynak: string | null }[];
}): Set<number> {
  const kaynak = new Map(g.istasyonlar.map((i) => [i.id, i.kaynak]));
  return new Set(g.makineler.flatMap((m) => (m.istasyonId !== null && m.kaynak !== null && m.kaynak !== (kaynak.get(m.istasyonId) ?? 'terminal') ? [m.istasyonId] : [])));
}

// 4894: sınırdan önce başlamış, sınırdan sonra da çalıştığı bilinen satır. Bitmemiş satırda bilinen son an son okumadır; sınırdan beri
// okunmamış satırın sürüp sürmediği bilinmez. Adetsiz bitmiş satırın girilecek parçası yoktur.
export const SUREN_IS_PENCERESI_MS = 30 * 86_400_000;
export const surenIsBitis = (k: { bitti: boolean; bitis: Date | null; sonOkuma: Date }): Date | null => k.bitis ?? (k.bitti ? k.sonOkuma : null);
export function surenIsMi(
  k: { baslangic: Date; bitti: boolean; bitis: Date | null; sonOkuma: Date; saglam: number | null; red: number | null }, sinir: Date, simdi: Date,
): boolean {
  const bitis = surenIsBitis(k);
  if (bitis !== null && k.saglam === 0 && (k.red ?? 0) === 0) return false;
  const sonAn = (bitis ?? k.sonOkuma).getTime();
  return !onayaGirerMi(k.baslangic, sinir) && sonAn >= sinir.getTime() && sonAn >= simdi.getTime() - SUREN_IS_PENCERESI_MS;
}

// 3760: fire adının eşlemesindeki sonuç onay türüdür; eşlenmemiş ad hurda sayılır (onayı eşleme ister).
export const hurdaOnayTuru = (sonuc: 'hurda' | 'hatali' | 'sayim-duzeltme' | null): 'hurda' | 'hatali' | 'sayim-duzeltme' => sonuc ?? 'hurda';

export const ONAY_ILETILERI = {
  karardaDegil: 'Kayıt artık onay beklemiyor.',
  redIslenmez: 'Red adedi fire eşlemesi gelince işlenir.',
  isEmriYok: 'SmartES iş emri CORE iş emriyle eşleşmedi.',
  baskaKanal: "Emir CORE'a devralındı; bu adet yazılmaz, kayıt kapandı.",
  kaynakDegisti: 'Bu makinede üretim artık SmartES’ten gelmiyor; kayıt onaylanamaz, reddedin.',
  fireEslenmemis: 'Fire adı eşlenmemiş; önce Eşlemeler > Fire’de hurda, hatalı parça ya da sayım düzeltmesi olarak eşleyin.',
  eksiFire: 'SmartES’te azalan hurda ya da hatalı parça CORE’da kendiliğinden geri alınmaz; kaydı reddedin, sayım düzeltme yetkisi olan kişi üretim emrinde eksi sayımla düzeltir.',
  fireTuruDegisti: 'Bu firenin eşlemesi siz listeyi açtıktan sonra değişti; listeyi yenileyip türü kontrol edin.',
  sayimYazilmadi: 'CORE sayımı yazmadı.',
  // 4677: kapanmış SmartES emrine sonradan gelen adet kaybolmaz; bu nedenle listede kalır.
  emirKapandi: 'Emir CORE’da kapandı; adet yazılmadı.',
} as const;

/* ---------------- Doğrudan sayım (4277) ---------------- */

export type SayimYazimiKipi = 'dogrudan' | 'onayla';
export const sayimYazimiKipi = (deger: string): SayimYazimiKipi => (deger === 'onayla' ? 'onayla' : 'dogrudan');

// Risk k1: SmartES'te sayaç sıfırlanırsa ya da emir yeniden başlarsa büyük eksi fark insan onayı olmadan stoktan düşmesin. Değer sıfıra
// iner ya da düşüş kuyruğa girmiş toplamın yarısını aşarsa fark yazılmaz, onaya düşer; küçük düzeltme (12 -> 11) doğrudan yazılır.
export function eksiFarkBekler(yeniDeger: number | null, fark: number, oncekiToplam: number): boolean {
  if (fark >= 0) return false;
  return yeniDeger === null || yeniDeger <= 0 || -fark * 2 > oncekiToplam;
}

// SmartES iş emri durumu satırında sayımın anı yoktur: fark en geç okunduğu anda vardı; satır daha önce bittiyse bitişte vardı
// (hareket aktarımının "bitir" anı). Okuma gecikmesi en çok okuma sıklığı kadardır.
export function dogrudanKayitAni(okunma: Date, bitis: Date | null): Date {
  return bitis !== null && bitis.getTime() < okunma.getTime() ? bitis : okunma;
}

// CORE kaydı emrin son olayından önceye yazılmaz (çevrimdışı kuyruk kuralı); SmartES anı daha eskiyse son olay anına yaslanır,
// gerçek an onay satırında kalır (Risk k5).
export function yaslanmisAn(an: Date, sonAn: string | null): Date {
  const son = sonAn === null ? Number.NaN : Date.parse(sonAn);
  return Number.isNaN(son) || son <= an.getTime() ? an : new Date(son);
}

// 4851: tezgâhı tutan SmartES işinin (kendi) ve aynı tezgâhtaki öteki işlerin okunan satırları; sonHareket: satırın SmartES'teki son başlat ya da devam
// anı (CORE'a yazılmamış da olsa).
export interface TezgahSatiri { kendi: boolean; baslangic: Date; bitis: Date | null; bitti: boolean; sonOkuma: Date; sonHareket: Date | null }

// İşin tezgâhı bıraktığı an; bırakmadıysa null. İş SmartES'te bittiyse bitişi (arada başka iş başladıysa onun başlangıcı), bitmediyse ondan sonra
// başlamış ve süren başka işin başlangıcı. Aynı işin yeni satırı ve devamı iş değişimi değildir. Kendi satırı okunmamış iş bırakılmaz.
export function tezgahBirakmaAni(satirlar: readonly TezgahSatiri[], simdi: Date): Date | null {
  const kendi = satirlar.filter((x) => x.kendi).sort((a, b) => b.baslangic.getTime() - a.baslangic.getTime());
  const son = kendi[0];
  if (son === undefined) return null;
  const kendiAn = Math.max(...kendi.flatMap((x) => [x.baslangic.getTime(), x.sonHareket?.getTime() ?? 0]));
  const sonraki = satirlar.filter((x) => !x.kendi && x.baslangic.getTime() > kendiAn && x.baslangic.getTime() <= simdi.getTime());
  const bitis = son.bitis ?? (son.bitti ? son.sonOkuma : null);
  if (bitis === null && !sonraki.some((x) => x.bitis === null && !x.bitti)) return null;
  return new Date(Math.min(simdi.getTime(), ...sonraki.map((x) => x.baslangic.getTime()), ...(bitis === null ? [] : [bitis.getTime()])));
}

// Tur başına deneme sınırları (Risk k4): hiç denenmemiş satırlar önce; kalıcı hatalar yeni farkları aç bırakmasın.
// 4277 D4: yazılamayan doğrudan sayımın nedeni türüyle akışa çıkar; CORE'un ham iletisi (kısıt, tablo adı taşıyabilir) çıkmaz.
export type SayimYazilamamaTuru = 'kisi-eslenmedi' | 'fire-eslenmedi' | 'adim-calismiyor' | 'emir-kapali' | 'is-emri-yok' | 'kaynak-degisti' | 'eksi-fire' | 'diger';
export function sayimYazilamamaTuru(
  bekleme: string | null, hata: string | null, bilinen: Readonly<Partial<Record<SayimYazilamamaTuru, readonly string[]>>>,
): SayimYazilamamaTuru {
  if (bekleme === 'kisi-eslenmedi' || bekleme === 'fire-eslenmedi') return bekleme;
  if (hata === null) return 'diger';
  for (const [tur, iletiler] of Object.entries(bilinen) as [SayimYazilamamaTuru, readonly string[]][]) {
    if (iletiler.some((x) => hata.startsWith(x))) return tur;
  }
  return 'diger';
}

// 4761: ekrandaki kısa neden iletinin ilk yargısıdır (kod ve adet ayrıntısı düşer); tam metin yanında durur.
export const kisaNeden = (metin: string): string =>
  (metin.split(/;|\.(?=\s|$)/u)[0] ?? metin).replace(/\s*\([^)]*\)/gu, '').trim() || metin;

interface YazilamayanGirdisi { isEmriId: number; tur: string; adet: number; bekleme: string | null; hata: string | null; kullaniciKodu: string | null }
export interface YazilamayanOzeti { saglam: number; hatali: number; duzeltme: number; satir: number; nedenler: { kisa: string; metin: string }[] }

function yazilamayanNedeni(s: YazilamayanGirdisi): { kisa: string; metin: string } {
  if (s.hata !== null) return { kisa: kisaNeden(s.hata), metin: s.hata };
  const kisa = `SmartES kullanıcısı eşlenmemiş${s.kullaniciKodu === null ? '' : `: ${s.kullaniciKodu}`}`;
  return { kisa, metin: `${kisa}. SmartES > Eşlemeler > Kullanıcı’da CORE kişisine eşleyin.` };
}

// Adım başına yazılamayan adetler. Sağlam ve hatalı (hurda, hatalı parça) ayrı; sayım düzeltmesi sağlamdan düşeceği için kendi alanındadır.
// Aynı kısa neden tek satırdır, metni en yeni kaydınkidir (eksik adedi her satırda değişir). Satırlar eskiden yeniye gelir.
export function yazilamayanOzetleri(satirlar: readonly YazilamayanGirdisi[]): Map<number, YazilamayanOzeti> {
  const sonuc = new Map<number, YazilamayanOzeti>();
  for (const s of satirlar) {
    const o = sonuc.get(s.isEmriId) ?? { saglam: 0, hatali: 0, duzeltme: 0, satir: 0, nedenler: [] };
    sonuc.set(s.isEmriId, o);
    o[s.tur === 'saglam' ? 'saglam' : s.tur === 'sayim-duzeltme' ? 'duzeltme' : 'hatali'] += s.adet;
    o.satir += 1;
    const neden = yazilamayanNedeni(s);
    const ayni = o.nedenler.find((x) => x.kisa === neden.kisa);
    if (ayni === undefined) o.nedenler.push(neden);
    else ayni.metin = neden.metin;
  }
  return sonuc;
}

// Bildirim için emir toplamı: adetler, adıyla nedenler ("OP 40 …") ve en eski kaydın anı. Emri bilinmeyen adım atlanır.
export interface EmirYazilamayani { emirNo: string; saglam: number; hatali: number; duzeltme: number; nedenler: string[]; enEski: number }
export function emirYazilamayanlari(
  satirlar: readonly (YazilamayanGirdisi & { olusma: string })[], adimlar: ReadonlyMap<number, { uretimEmriId: number; emirNo: string; opNo: number }>,
): Map<number, EmirYazilamayani> {
  const sonuc = new Map<number, EmirYazilamayani>();
  for (const [isEmriId, o] of yazilamayanOzetleri(satirlar)) {
    const a = adimlar.get(isEmriId);
    if (a === undefined) continue;
    const e = sonuc.get(a.uretimEmriId) ?? { emirNo: a.emirNo, saglam: 0, hatali: 0, duzeltme: 0, nedenler: [], enEski: Infinity };
    sonuc.set(a.uretimEmriId, e);
    e.saglam += o.saglam;
    e.hatali += o.hatali;
    e.duzeltme += o.duzeltme;
    e.nedenler.push(`OP ${String(a.opNo)}: ${o.nedenler.map((n) => n.kisa).join(', ')}`);
    e.enEski = Math.min(e.enEski, ...satirlar.filter((x) => x.isEmriId === isEmriId).map((x) => Date.parse(x.olusma)));
  }
  return sonuc;
}

export const DOGRUDAN_SINIRI = { yeni: 500, tekrar: 100 } as const;

// 4676: okunduğu turda yazılan satır beklemiş sayılmaz; bekleyenin arkasından elle giriş yapılmış olabilir.
const BEKLEMIS_SAYIM_MS = 60_000;
export const beklemisSayimMi = (olusma: Date, zaman: Date): boolean => zaman.getTime() - olusma.getTime() > BEKLEMIS_SAYIM_MS;
// "Elle girişle çakışabilir" listesinin penceresi.
export const CAKISAN_GORUNUR_MS = 30 * 86_400_000;

/* ---------------- Parametre adı denetimi (kart 3368) ---------------- */
// ASMX tanımadığı parametreyi hata vermeden yok sayabilir (VARSAYIM): yanlış harfli ad "başarılı" cevapla gizlenir. Bağlantı denemesi
// kodun gönderdiği adları WSDL'dekilerle harfi harfine karşılaştırır. Adlar kurucuların kendisinden okunur; ikinci bir ad listesi tutulmaz.

const ORNEK_PENCERE = { bas: new Date(0), son: new Date(0) };
const ORNEK_IS_EMRI: GidecekIsEmri = {
  isEmriId: 1, emirNo: 'ORN', opNo: 10, ad: 'ORN', durum: 'planli', adet: 1, oncelik: 0, teslim: null, baslangic: null, ayarSuresiDk: null,
  birimSureDk: null, istasyonKodu: 'ORN', makineKodu: null, stokNo: 'ORN', stokAdi: null, operasyonKodu: 'ORN10',
};

export function kodParametreleri(): Map<string, string[]> {
  const sonuc = new Map<string, string[]>();
  const ekle = (metot: string, p: Parametreler): void => {
    const adlar = sonuc.get(metot) ?? [];
    for (const [ad] of p) if (!adlar.includes(ad)) adlar.push(ad);
    sonuc.set(metot, adlar);
  };
  ekle(OKUMA_METOTLARI['is-emri-durumu'], okumaParametreleri('is-emri-durumu', ORNEK_PENCERE));
  ekle(OKUMA_METOTLARI.durus, okumaParametreleri('durus', ORNEK_PENCERE));
  ekle(OKUMA_METOTLARI.alarm, alarmParametreleri(1, ORNEK_PENCERE));
  ekle(MAKINE_LISTESI_METODU, []);
  ekle(IS_EMRI_METODU, isEmriParametreleri(ORNEK_IS_EMRI, 'yok', '2026-01-01'));
  ekle(IS_EMRI_PROJE_METODU, isEmriParametreleri({ ...ORNEK_IS_EMRI, projeKodu: 'ORN' }, 'yok', '2026-01-01'));
  for (const k of KALITE_AMBAR_KAYNAKLARI) ekle(KALITE_AMBAR_METOTLARI[k], kaliteAmbarParametreleri(k, ORNEK_PENCERE));
  for (const tur of TANIM_TURLERI) {
    ekle(TANIM_METOTLARI[tur], tanimParametreleri({ tur, tmiId: 1, kod: 'ORN', ad: 'ORN' }));
    ekle(TANIM_LISTE_METOTLARI[tur], TANIM_LISTE_PARAMETRELERI[tur]);
  }
  ekle(STOK_LISTESI_METODU, STOK_LISTESI_PARAMETRELERI);
  ekle(PROJE_LISTESI_METODU, PROJE_LISTESI_PARAMETRELERI);
  ekle(MAKINE_BILGI_METODU, makineBilgiParametreleri(1));
  ekle(ILERLEME_METODU, ilerlemeParametreleri(ORNEK_PENCERE.son));
  for (const tur of LISTE_TURLERI) ekle(LISTE_METOTLARI[tur], listeParametreleri(tur));
  for (const tur of HESAP_TURLERI) ekle(HESAP_METOTLARI[tur], hesapParametreleri(tur, ORNEK_PENCERE.son));
  return sonuc;
}

export interface ParametreFarki {
  metot: string;
  istegeBagli: boolean;
  metin: string;
}

type WsdlParametreleri = ReadonlyMap<string, readonly { ad: string; zorunlu: boolean }[]>;

export interface ParametreKarsilastirmasi {
  karsilastirilan: number;
  farklar: ParametreFarki[];
  // Çalışırken parametreAdlariniUydur ile servisin adına çevrilen ad: fark değil, bilgi.
  bilgiler: ParametreFarki[];
  // İsteğe bağlı akışta kodun göndermediği servis alanları: satır yazılmaz, metot başına sayı.
  gonderilmeyen: Map<string, number>;
}

// 4566: çalışırken gidecek adlar karşılaştırılır (okumaCagrisi'ndaki uydurmadan sonra kalan). Fark: serviste karşılığı olmayan ad, gerekli
// metotta gönderilmeyen zorunlu ad. Harf ya da alt çizgi farkıyla çevrilen ad bilgidir. İsteğe bağlı akışta gönderilmeyen servis alanı
// fark sayılmaz (ASMX değer tipleri minOccurs 1 görünür; gönderilmeyen alan servisin varsayılanını alır), yalnız sayısı yazılır.
export function parametreFarklari(wsdl: WsdlParametreleri): ParametreKarsilastirmasi {
  const farklar: ParametreFarki[] = [];
  const bilgiler: ParametreFarki[] = [];
  const gonderilmeyen = new Map<string, number>();
  let karsilastirilan = 0;
  for (const [metot, kodAdlari] of kodParametreleri()) {
    const servis = wsdl.get(metot);
    if (servis === undefined) continue;
    karsilastirilan++;
    const istegeBagli = !GEREKLI_METOTLAR.includes(metot);
    const u = parametreAdlariniUydur(kodAdlari.map((ad) => [ad, null] as const), servis);
    for (const [ad, hedef] of u.cevrilen) bilgiler.push({ metot, istegeBagli, metin: `${metot}: kodda ${ad}, serviste ${hedef}; çalışırken çevriliyor` });
    for (const ad of u.eslesmeyen) farklar.push({ metot, istegeBagli, metin: `${metot}: kodda ${ad} → serviste yok` });
    if (istegeBagli) {
      const gonderilmeyenSayisi = servis.filter((x) => !u.parametreler.some(([ad]) => ad === x.ad)).length;
      if (gonderilmeyenSayisi > 0) gonderilmeyen.set(metot, gonderilmeyenSayisi);
    } else {
      for (const ad of u.eksik) farklar.push({ metot, istegeBagli, metin: `${metot}: servis ${ad} bekliyor → kod göndermiyor` });
    }
  }
  return { karsilastirilan, farklar, bilgiler, gonderilmeyen };
}

// ASMX parametreyi adıyla bağlar: gönderilen ad serviste yoksa tarih parametresi sessizce DateTime.MinValue (0001-01-01) kalır ve SQL tarafı
// "SqlDateTime overflow" verir. Gönderilen adın serviste yalnız büyük-küçük harf ya da alt çizgi farkıyla tek karşılığı varsa servisin adı kullanılır;
// karşılığı olmayan ad ve gönderilmeyen zorunlu parametre ayrıca döner (hata iletisinde görünür). Değer uydurulmaz.
export interface UyarlananParametreler {
  parametreler: Parametreler;
  // Servisin adına çevrilenler: [gönderilen, servis].
  cevrilen: (readonly [string, string])[];
  // Serviste karşılığı bulunamayan, olduğu gibi giden adlar.
  eslesmeyen: string[];
  // Serviste zorunlu görünen ama gönderilmeyen adlar.
  eksik: string[];
}

const adAnahtariParametre = (ad: string): string => ad.toLowerCase().replaceAll('_', '');

export function parametreAdlariniUydur(parametreler: Parametreler, servis: readonly { ad: string; zorunlu: boolean }[]): UyarlananParametreler {
  const servisAdlari = servis.map((x) => x.ad);
  const kullanilan = new Set(parametreler.map(([ad]) => ad).filter((ad) => servisAdlari.includes(ad)));
  const cevrilen: (readonly [string, string])[] = [];
  const eslesmeyen: string[] = [];
  const yeni: [string, Parametreler[number][1]][] = [];
  for (const [ad, deger] of parametreler) {
    if (servisAdlari.includes(ad)) { yeni.push([ad, deger]); continue; }
    const adaylar = servisAdlari.filter((x) => adAnahtariParametre(x) === adAnahtariParametre(ad) && !kullanilan.has(x));
    const hedef = adaylar.length === 1 ? adaylar[0] : undefined;
    if (hedef === undefined) { eslesmeyen.push(ad); yeni.push([ad, deger]); continue; }
    kullanilan.add(hedef);
    cevrilen.push([ad, hedef]);
    yeni.push([hedef, deger]);
  }
  const eksik = servis.filter((x) => x.zorunlu && !kullanilan.has(x.ad)).map((x) => x.ad);
  return { parametreler: yeni, cevrilen, eslesmeyen, eksik };
}

export const PARAMETRE_ADIMI_ADI = 'Parametre adları (WSDL)';

// İlk satır özet, sonra fark başına bir satır (gerekli metotlar önce), sonra çevrilen adlar bilgi olarak. İsteğe bağlı akışların farkı
// adımı kırmızı yapmaz; gönderilmeyen isteğe bağlı alanlar yalnız sayıyla özette.
export function parametreAdimi(wsdl: WsdlParametreleri): { sonuc: 'tamam' | 'hata' | 'atlandi'; ileti: string } {
  const { karsilastirilan, farklar, bilgiler, gonderilmeyen } = parametreFarklari(wsdl);
  if (karsilastirilan === 0) return { sonuc: 'atlandi', ileti: 'Servis tanımında parametre şeması bulunamadı; adlar karşılaştırılamadı.' };
  const gerekli = farklar.filter((f) => !f.istegeBagli);
  const istegeBagli = farklar.filter((f) => f.istegeBagli);
  const ekler = [
    ...(istegeBagli.length === 0 ? [] : [`isteğe bağlı akışlarda ${istegeBagli.length} fark`]),
    ...[...gonderilmeyen].map(([metot, n]) => `${metot}: ${n} isteğe bağlı alan gönderilmiyor`),
  ];
  const ek = ekler.length === 0 ? '' : `; ${ekler.join('; ')}`;
  const ozet = farklar.length === 0
    ? `${karsilastirilan} metodun parametre adları servisle aynı${ek}.`
    : gerekli.length === 0
      ? `Gerekli metotların parametre adları servisle aynı${ek}.`
      : `${new Set(gerekli.map((f) => f.metot)).size} metotta ${gerekli.length} fark var${ek}.`;
  return {
    sonuc: gerekli.length === 0 ? 'tamam' : 'hata',
    ileti: [ozet, ...gerekli.map((f) => f.metin), ...istegeBagli.map((f) => `İsteğe bağlı · ${f.metin}`), ...bilgiler.map((f) => `Bilgi · ${f.metin}`)].join('\n'),
  };
}

/* ---------------- 4578: Hazırlık cevap alan adları, kapanış ve adet denetimi (salt okuma) ---------------- */

export const CEVAP_ALAN_ADIMI_ADI = 'Cevap alan adları';
export const KAPANIS_ADIMI_ADI = 'Kapanış ve adet (WorkordersList)';

// Belgedeki bitti/pasif ve adet sütunları (md. 40, 59); WorkordersList cevabında doğrulanmadı: kontrol adımı varlığını gösterir.
export const KAPANIS_ALANLARI = {
  bitti: ['IS_DONE', 'ISDONE'], pasif: ['IS_PASSIVE', 'ISPASSIVE'], adet: ['QUANTITY', 'WORKORDER_QUANTITY', 'PLANNED_QUANTITY'],
} as const;

// Belgede kapanış ve adet için ayrı metotlar var (md. 48, 49); gönderim bugün WorkOrdersCreateUpdate yeniden gönderimidir.
export const BELGE_KAPANIS_METOTLARI = ['WorkOrdersDonePassiveUpdate', 'WorkOrdersQuantityUpdate'] as const;

export interface CevapDenetimi {
  metot: string;
  gerekli: boolean;
  // Kodun okuduğu alan başına aday sütun adları; boş liste denetlenmez (alan o cevapta gelmez).
  alanlar: Readonly<Record<string, readonly string[]>>;
  // Her satırda dolu beklenen alanlar: hiçbir satırda yoksa ad yanlıştır (boş sütunu ASMX yazmaz; anahtar sütun boş gelmez).
  anahtar: readonly string[];
}

export const CEVAP_DENETIMLERI: readonly CevapDenetimi[] = [
  { metot: OKUMA_METOTLARI['is-emri-durumu'], gerekli: true, alanlar: ALANLAR.isEmriDurumu, anahtar: ['id', 'isEmriNo', 'baslangic'] },
  { metot: MAKINE_LISTESI_METODU, gerekli: true, alanlar: AKTIF_MAKINE_ALANLARI, anahtar: ['id'] },
  { metot: OKUMA_METOTLARI.durus, gerekli: true, alanlar: ALANLAR.durus, anahtar: ['id', 'baslangic'] },
  {
    metot: ILERLEME_METODU, gerekli: false,
    alanlar: { ...IS_EMRI_SATIRI_ALANLARI, ...ILERLEME_ALANLARI, ...MEVCUT_SURE_ALANLARI, ...KAPANIS_ALANLARI }, anahtar: ['no'],
  },
  ...KALITE_AMBAR_KAYNAKLARI.map((k) => ({ metot: KALITE_AMBAR_METOTLARI[k], gerekli: false, alanlar: KALITE_AMBAR_ALANLARI[k], anahtar: ['id'] })),
];

export interface CevapAlanSonucu {
  metot: string;
  gerekli: boolean;
  satir: number;
  // Aday adlar "A | B" biçiminde.
  eksikAnahtar: string[];
  eksik: string[];
  // Cevapta olup hiçbir adayda geçmeyen sütunlar (sıralı, en çok OKUNMAYAN_SINIRI).
  okunmayan: string[];
}

const OKUNMAYAN_SINIRI = 20;

// Sütun varlığı bütün satırların birleşiminden: boş değerli sütunu ASMX yazmaz, tek satır yanıltır.
export function cevapAlanlari(satirlar: readonly TabloSatiri[], d: CevapDenetimi): CevapAlanSonucu {
  const var_ = new Set(satirlar.flatMap((x) => Object.keys(x)));
  const eksikAnahtar: string[] = [];
  const eksik: string[] = [];
  for (const [alan, adaylar] of Object.entries(d.alanlar)) {
    if (adaylar.length === 0 || adaylar.some((a) => var_.has(a))) continue;
    (d.anahtar.includes(alan) ? eksikAnahtar : eksik).push(adaylar.join(' | '));
  }
  const bilinen = new Set(Object.values(d.alanlar).flat());
  const okunmayan = [...var_].filter((a) => !bilinen.has(a)).sort().slice(0, OKUNMAYAN_SINIRI);
  return { metot: d.metot, gerekli: d.gerekli, satir: satirlar.length, eksikAnahtar, eksik, okunmayan };
}

export type CevapOkumasi = CevapAlanSonucu | { metot: string; gerekli: boolean; hata: string } | { metot: string; gerekli: boolean; wsdldeYok: true };

export function cevapAlanAdimi(okumalar: readonly CevapOkumasi[]): { sonuc: 'tamam' | 'hata' | 'atlandi'; ileti: string } {
  if (okumalar.length === 0) return { sonuc: 'atlandi', ileti: 'Okunacak metot yok.' };
  const satirlar: string[] = [];
  let hata = 0;
  let denetlenen = 0;
  for (const o of okumalar) {
    const on = o.gerekli ? '' : 'İsteğe bağlı · ';
    if ('wsdldeYok' in o) continue;
    if ('hata' in o) {
      if (o.gerekli) hata++;
      satirlar.push(`${on}${o.metot}: okunamadı (${o.hata})`);
      continue;
    }
    if (o.satir === 0) { satirlar.push(`${on}${o.metot}: satır yok, denetlenemedi`); continue; }
    denetlenen++;
    if (o.eksikAnahtar.length > 0) {
      if (o.gerekli) hata++;
      satirlar.push(`${on}${o.metot}: anahtar sütun cevapta yok (${o.satir} satır): ${o.eksikAnahtar.join(', ')}`);
    }
    if (o.eksik.length > 0) satirlar.push(`Bilgi · ${o.metot}: ${o.satir} satırın hiçbirinde yok: ${o.eksik.join(', ')}`);
    if ((o.eksikAnahtar.length > 0 || o.eksik.length > 0) && o.okunmayan.length > 0) {
      satirlar.push(`Bilgi · ${o.metot}: cevapta olup okunmayan sütunlar: ${o.okunmayan.join(', ')}`);
    }
  }
  const sorunsuz = okumalar.every((o) => !('hata' in o) && ('wsdldeYok' in o || o.satir === 0 || (o.eksikAnahtar.length === 0 && o.eksik.length === 0)));
  const ozet = hata > 0
    ? `${hata} gerekli okumada sütun adı ya da okuma sorunu var.`
    : sorunsuz
      ? `${denetlenen} metodun cevabında kodun okuduğu sütunların hepsi var.`
      : `Gerekli okumaların anahtar sütunları var; ${denetlenen} metot denetlendi.`;
  return { sonuc: hata > 0 ? 'hata' : 'tamam', ileti: [ozet, ...satirlar].join('\n') };
}

// Son gönderilen özetteki adet (Quantity); özet okunamazsa null.
export function ozettekiAdet(ozet: string | null): number | null {
  if (ozet === null) return null;
  let dizi: unknown;
  try { dizi = JSON.parse(ozet); } catch { return null; }
  if (!Array.isArray(dizi)) return null;
  const o: unknown = dizi.find((x) => Array.isArray(x) && x[0] === 'Quantity');
  return Array.isArray(o) && typeof o[1] === 'number' ? o[1] : null;
}

export interface KapanisDenetimGirdisi { no: string; kapandi: boolean; adet: number | null }

const ORNEK_NO_SINIRI = 5;

// CORE'un kapattığı iş emri SmartES'te bitti ya da pasif görünmeli; açık iş emrinde son gönderilen adet SmartES adedine eşit olmalı.
// Sütun yoksa doğrulanamaz (hata değil); listede bulunmayan iş emri sayılır.
export function kapanisDenetimi(core: readonly KapanisDenetimGirdisi[], smartes: readonly TabloSatiri[]): { sonuc: 'tamam' | 'hata'; ileti: string } {
  const satir = new Map<string, TabloSatiri>();
  for (const x of smartes) {
    const no = metin(x, IS_EMRI_SATIRI_ALANLARI.no)?.trim();
    if (no !== undefined && no !== '' && !satir.has(no)) satir.set(no, x);
  }
  const sutunlar = new Set(smartes.flatMap((x) => Object.keys(x)));
  const varMi = (adaylar: readonly string[]): boolean => adaylar.some((a) => sutunlar.has(a));
  const satirlar: string[] = [];
  let hata = false;

  const kapananlar = core.filter((c) => c.kapandi);
  if (kapananlar.length === 0) satirlar.push('Kapanış: CORE son 30 günde SmartES iş emri kapatmadı; denetlenemedi.');
  else if (!varMi(KAPANIS_ALANLARI.bitti) && !varMi(KAPANIS_ALANLARI.pasif)) {
    satirlar.push(`Kapanış: cevapta bitti/pasif sütunu yok (${[...KAPANIS_ALANLARI.bitti, ...KAPANIS_ALANLARI.pasif].join(' | ')}); doğrulanamadı.`);
  } else {
    const acik: string[] = [];
    let bulunmayan = 0;
    for (const c of kapananlar) {
      const x = satir.get(c.no);
      if (x === undefined) { bulunmayan++; continue; }
      if (bayrak(x, KAPANIS_ALANLARI.bitti) !== true && bayrak(x, KAPANIS_ALANLARI.pasif) !== true) acik.push(c.no);
    }
    if (acik.length > 0) hata = true;
    satirlar.push(`Kapanış: CORE'un kapattığı ${kapananlar.length} iş emrinden ${kapananlar.length - bulunmayan - acik.length} SmartES'te kapalı, `
      + `${acik.length} açık görünüyor, ${bulunmayan} listede yok.`);
    if (acik.length > 0) satirlar.push(`Açık görünen: ${acik.slice(0, ORNEK_NO_SINIRI).join(', ')}${acik.length > ORNEK_NO_SINIRI ? ' …' : ''}`);
  }

  const acikOlanlar = core.filter((c) => !c.kapandi && c.adet !== null);
  if (acikOlanlar.length === 0) satirlar.push('Adet: gönderilmiş açık iş emri yok; denetlenemedi.');
  else if (!varMi(KAPANIS_ALANLARI.adet)) satirlar.push(`Adet: cevapta adet sütunu yok (${KAPANIS_ALANLARI.adet.join(' | ')}); doğrulanamadı.`);
  else {
    const farkli: string[] = [];
    let bulunmayan = 0;
    for (const c of acikOlanlar) {
      const x = satir.get(c.no);
      if (x === undefined) { bulunmayan++; continue; }
      const n = ondalik(x, KAPANIS_ALANLARI.adet);
      if (n !== c.adet) farkli.push(`${c.no} (CORE ${c.adet}, SmartES ${n ?? 'boş'})`);
    }
    if (farkli.length > 0) hata = true;
    satirlar.push(`Adet: ${acikOlanlar.length} açık iş emrinden ${acikOlanlar.length - bulunmayan - farkli.length} aynı, ${farkli.length} farklı, ${bulunmayan} listede yok.`);
    if (farkli.length > 0) satirlar.push(`Farklı: ${farkli.slice(0, ORNEK_NO_SINIRI).join(', ')}${farkli.length > ORNEK_NO_SINIRI ? ' …' : ''}`);
  }
  return { sonuc: hata ? 'hata' : 'tamam', ileti: satirlar.join('\n') };
}

export const belgeKapanisNotu = (wsdldekiler: readonly string[]): string | null => {
  const var_ = BELGE_KAPANIS_METOTLARI.filter((m) => wsdldekiler.includes(m));
  return var_.length === 0 ? null
    : `Bilgi · Serviste ayrı metot var (${var_.join(', ')}); kapanış ve adet bugün WorkOrdersCreateUpdate yeniden gönderimiyle gider.`;
};

/* ---------------- 3445: yönetim sayfası (akış kataloğu, günlük satırı) ---------------- */

export interface YonetimAkisi {
  anahtar: string;
  ad: string;
  ne: string;
  yon: 'okuma' | 'yazma';
  // null: yalnız "SmartES bağlantısı" ile açılır.
  acikAyari: string | null;
  siklikAyari?: string;
  // Sıklık kapısının anahtarları: işin adı (kalite, hurda ve ambar üç ayrı işte aynı ayarla okunur).
  isler: readonly string[];
}

export const YONETIM_AKISLARI: readonly YonetimAkisi[] = [
  { anahtar: 'is-emri-durumu', ad: 'Üretim sayıları', ne: 'İş emri durumu ve adetler', yon: 'okuma', acikAyari: null, siklikAyari: 'smartes.is-emri-durumu-sikligi', isler: ['smartes-okuma-is-emri-durumu'] },
  { anahtar: 'durus', ad: 'Duruşlar', ne: 'Makine duruşları', yon: 'okuma', acikAyari: null, siklikAyari: 'smartes.durus-sikligi', isler: ['smartes-okuma-durus'] },
  { anahtar: 'alarm', ad: 'Alarmlar', ne: 'Makine alarmları', yon: 'okuma', acikAyari: null, siklikAyari: 'smartes.alarm-sikligi', isler: ['smartes-okuma-alarm'] },
  {
    anahtar: 'kalite-ambar', ad: 'Kalite, fire, ambar', ne: 'Ölçüm, hurda, ambar hareketi', yon: 'okuma', acikAyari: 'smartes.kalite-ambar-okumasi',
    siklikAyari: 'smartes.kalite-ambar-sikligi', isler: KALITE_AMBAR_KAYNAKLARI.map((k) => `smartes-okuma-${k}`),
  },
  { anahtar: 'makine', ad: 'Makineler canlı', ne: 'Anlık makine durumu', yon: 'okuma', acikAyari: 'smartes.makine-okumasi', siklikAyari: 'smartes.makine-sikligi', isler: ['smartes-makine-okumasi'] },
  { anahtar: 'ilerleme', ad: 'İş emri ilerlemesi', ne: 'Tamamlanma ve tahmini bitiş', yon: 'okuma', acikAyari: 'smartes.makine-okumasi', siklikAyari: 'smartes.ilerleme-sikligi', isler: ['smartes-ilerleme-okumasi'] },
  { anahtar: 'is-emri-aynasi', ad: 'İş emri aynası', ne: 'SmartES\'teki bütün iş emirleri', yon: 'okuma', acikAyari: 'smartes.is-emri-senkronu', isler: ['smartes-is-emri-aynasi', 'smartes-is-emri-alimi'] },
  { anahtar: 'hesap', ad: 'SmartES hesapları', ne: 'OEE, çevrim süresi', yon: 'okuma', acikAyari: null, siklikAyari: 'smartes.hesap-sikligi', isler: ['smartes-hesap-okumasi'] },
  { anahtar: 'liste', ad: 'Tanım listeleri', ne: 'Makine, operatör, neden listeleri', yon: 'okuma', acikAyari: null, siklikAyari: 'smartes.liste-sikligi', isler: ['smartes-liste-okumasi'] },
  { anahtar: 'is-emri-gonderimi', ad: 'İş emri gönderimi', ne: 'SmartES karşılığı olan istasyonların iş emirleri', yon: 'yazma', acikAyari: null, isler: ['smartes-is-emri-gonderimi'] },
  { anahtar: 'tanim-gonderimi', ad: 'Tanım gönderimi', ne: 'İstasyon ve stok kartı tanımları', yon: 'yazma', acikAyari: 'smartes.tanim-gonderimi', isler: ['smartes-tanim-gonderimi'] },
];

export const yonetimAkisi = (anahtar: string): YonetimAkisi | undefined => YONETIM_AKISLARI.find((a) => a.anahtar === anahtar);
export const isinAkisi = (isAdi: string): YonetimAkisi | undefined => YONETIM_AKISLARI.find((a) => a.isler.includes(isAdi));

// Sık okunan akışta (makine, ilerleme) başarılı satır en sık bu aralıkla yazılır; hata her zaman yazılır.
export const SIK_TAMAM_ARALIGI_MS = 15 * 60_000;

type TurCevabi =
  | { tur: 'kapali' | 'ortam-degiskeni-yok' | 'akis-kapali' | 'erken' }
  | { tur: 'okundu'; okunan: number }
  | { tur: 'hata' | 'atlandi'; ileti: string }
  | { tur: 'islendi'; okunan?: number | readonly unknown[]; hatali?: number | readonly unknown[]; gonderilen?: number; kapanan?: number; belirsiz?: number; hata?: string | null; turHatasi?: string | null };

const say = (x: number | readonly unknown[] | undefined): number => (x === undefined ? 0 : typeof x === 'number' ? x : x.length);

// Turun sonucu günlüğe hangi satırla girer (saf). Engel (kapalı, adres yok), erken tur ve yapacak işi olmayan gönderim yazılmaz.
export function gunlukSatiri(a: YonetimAkisi, r: TurCevabi): { sonuc: 'tamam' | 'hata'; sayi: number | null; ileti: string | null } | null {
  switch (r.tur) {
    case 'kapali': case 'ortam-degiskeni-yok': case 'akis-kapali': case 'erken':
      return null;
    case 'okundu':
      return { sonuc: 'tamam', sayi: r.okunan, ileti: null };
    case 'hata': case 'atlandi':
      return { sonuc: 'hata', sayi: null, ileti: r.ileti };
    case 'islendi': {
      const hatali = say(r.hatali) + (r.belirsiz ?? 0);
      const hata = r.hata ?? r.turHatasi ?? null;
      const sayi = a.yon === 'yazma' ? (r.gonderilen ?? 0) + (r.kapanan ?? 0) : say(r.okunan);
      if (a.yon === 'yazma' && sayi === 0 && hatali === 0 && hata === null) return null;
      if (a.yon === 'okuma' && (a.anahtar === 'hesap' || a.anahtar === 'liste') && sayi === 0 && hatali === 0) return null;
      if (hata !== null || hatali > 0) return { sonuc: 'hata', sayi, ileti: hata ?? `${hatali} kayıt işlenemedi` };
      return { sonuc: 'tamam', sayi, ileti: null };
    }
  }
}

// Sıklık kapısına giden sonuç: SmartES okuması pencereyle okur, tur başına bir istek yeter; engelde null (zaman yazılmaz).
export function kapiSonucu(r: { tur: string }): { kayitGeldi: boolean } | null {
  return r.tur === 'kapali' || r.tur === 'ortam-degiskeni-yok' || r.tur === 'akis-kapali' ? null : { kayitGeldi: false };
}

/* ---------------- SmartES duruş ve fire listesini CORE'a aktarma (3655 B) ---------------- */

export interface AktarimGirdisi { anahtar: string; smartesId: number | null; ad: string; grup: string | null; pasif: boolean | null }
export interface AktarimCoreNedeni { id: number; kod: string; ad: string }
export interface AktarimEsleme { ad: string; nedenId: number }
export interface AktarimSatiri {
  anahtar: string;
  ad: string;
  eylem: 'ekle' | 'esle' | 'eslenmis' | 'ad-farkli' | 'atla';
  // Eklenecekte ve kodla bulunanda `SME-<SmartES kimliği>`; yalnız adla eşlenende null.
  kod: string | null;
  kategori: 'planli' | 'plansiz' | null;
  aktif: boolean;
  // Var olan CORE nedeni (eşlenecek); aynı çalıştırmada eklenecek nedene bağlananda null, `kod` ile bulunur.
  coreNedenId: number | null;
  coreAdi: string | null;
  not: string | null;
}

export const NEDEN_AD_EN_UZUN = 80;
export const AKTARIM_KOD_ONEKI = 'SME-';
// Duruş/fire neden kodu deseni {1,12} (paylasilan/sozlesme/durus-nedenleri.ts KOD_DESENI)
export const AKTARIM_KOD_EN_UZUN = 12;
// Büyük-küçük harf ve boşluk farkı gözetilmez.
export const nedenAdAnahtari = (ad: string): string => ad.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');
export const aktarimKategorisi = (grup: string | null): 'planli' | 'plansiz' => (grup !== null && grup.toLocaleUpperCase('tr').includes('PLANLI') ? 'planli' : 'plansiz');

// Liste sırasıyla hesaplanır. Eşlenmiş ad atlanır (SmartES'te adı değişmişse "ad-farkli", güncellenmez); CORE'da aynı adlı ya da `SME-<id>` kodlu
// neden varsa yalnız eşlenir; yoksa eklenir. Aynı adlı iki SmartES satırı tek CORE nedenine bağlanır. Kimliksiz, adı boş ya da çok uzun satır atlanır.
export function aktarimPlani(
  liste: readonly AktarimGirdisi[], eslemeler: ReadonlyMap<string, AktarimEsleme>, core: readonly AktarimCoreNedeni[],
): AktarimSatiri[] {
  const adlaCore = new Map<string, AktarimCoreNedeni>();
  for (const c of core) if (!adlaCore.has(nedenAdAnahtari(c.ad))) adlaCore.set(nedenAdAnahtari(c.ad), c);
  const kodlaCore = new Map(core.map((c) => [c.kod.toUpperCase(), c]));
  const bu = new Map<string, { kod: string; ad: string }>();
  return liste.map((g): AktarimSatiri => {
    const ad = g.ad.trim().replace(/\s+/g, ' ');
    const taban = { anahtar: g.anahtar, ad, kod: null, kategori: null, aktif: g.pasif !== true, coreNedenId: null, coreAdi: null, not: null };
    const e = eslemeler.get(g.anahtar);
    if (e !== undefined) {
      const farkli = nedenAdAnahtari(e.ad) !== nedenAdAnahtari(ad);
      return { ...taban, eylem: farkli ? 'ad-farkli' : 'eslenmis', coreAdi: core.find((c) => c.id === e.nedenId)?.ad ?? null, not: farkli ? `Eşlenirken adı "${e.ad}" idi` : null };
    }
    if (ad === '') return { ...taban, eylem: 'atla', not: 'Ad boş' };
    if (g.smartesId === null) return { ...taban, eylem: 'atla', not: 'SmartES kimliği gelmedi' };
    if (ad.length > NEDEN_AD_EN_UZUN) return { ...taban, eylem: 'atla', not: `Ad ${NEDEN_AD_EN_UZUN} karakterden uzun` };
    const kod = `${AKTARIM_KOD_ONEKI}${g.smartesId}`;
    if (kod.length > AKTARIM_KOD_EN_UZUN) return { ...taban, eylem: 'atla', not: `SmartES kimliği çok uzun (kod ${AKTARIM_KOD_EN_UZUN} karakteri aşar)` };
    const mevcut = adlaCore.get(nedenAdAnahtari(ad)) ?? kodlaCore.get(kod);
    if (mevcut !== undefined) return { ...taban, eylem: 'esle', kod: mevcut.kod, coreNedenId: mevcut.id, coreAdi: mevcut.ad };
    const ayni = bu.get(nedenAdAnahtari(ad));
    if (ayni !== undefined) return { ...taban, eylem: 'esle', kod: ayni.kod, coreAdi: ayni.ad };
    bu.set(nedenAdAnahtari(ad), { kod, ad });
    return { ...taban, eylem: 'ekle', kod, kategori: aktarimKategorisi(g.grup), coreAdi: ad };
  });
}

// --- Hareket aktarımı (3760) -------------------------------------------------------
// ACTIVITY değerinin anlamı tek yerde: belge "aktif hareket (1, 2, 3)" der; 1 üretim, 2 hazırlık, 3 arıza/duruş kullanıcının okumasıdır,
// canlı satırda doğrulanmadı. Farklı çıkarsa yalnız bu tablo değişir. Tabloda olmayan değer hareket üretmez.
export const AKTIVITE_DURUMLARI: Readonly<Record<number, 'uretim' | 'hazirlik' | 'durus'>> = { 1: 'uretim', 2: 'hazirlik', 3: 'durus' };

export const HAREKET_ILETILERI = {
  kapsamDisi: 'Satır artık aktarılmıyor: iş emri CORE’un değil ya da makine terminale alınmış.',
  bilinmeyen: 'CORE hareketi yazmadı.',
  emirKapandi: 'Emir CORE’da kapandı; hareket yazılmadı.',
  topluKisiEslemesi: 'Kullanıcı eşlemesi toplu onaylanmaz; her kişi ayrı seçilir.',
  // 4623 B7: çalışmanın sahibi CORE'a önce kaydedendir; terminal önce başlattıysa SmartES hareketi yazılmaz.
  ikiYerde: 'İki yerde başlatıldı: çalışmayı terminal başlattı; SmartES hareketi yazılmadı.',
  kisiBitirdi: 'Adımı CORE’da bir kişi bitirdi; SmartES’in yeni satırı onu kendiliğinden açmaz.',
  eskiSatir: 'Adım bitmiş ve SmartES satırı 12 saatten eski ya da ardından yenisi açılmış; adım yeniden açılmaz.',
  // 4943: değişiklik emriyle hurdaya ya da yeniden oluşturmaya ayrılmış emrin SmartES'te yapılmış işi.
  kararliSayim: 'SmartES’te üretildiyse sayımını reddedin.',
} as const;

// 4915: biten adımı yalnız güncel satır açar: bitmiş satırda bitişe, açık satırda son okumaya bakılır.
export const YENIDEN_ACMA_SINIRI_MS = 12 * 3_600_000;
export const eskiSatirMi = (k: Pick<IsEmriDurumuKaydi, 'bitis'>, sonOkuma: Date, zaman: Date): boolean =>
  zaman.getTime() - (k.bitis ?? sonOkuma).getTime() > YENIDEN_ACMA_SINIRI_MS;
export const ADIM_YENIDEN_ACILDI_TURU = 'smartes.adim-yeniden-acildi' as const;
// Kişi açarken pencerede gördüğünü SmartES açınca planlamacı bildirimde görür; ikisi de yoksa haber verilmez.
export function yenidenAcilmaMetni(emirBitmisti: boolean, acikTelafi: string | null, ayirma: AyirmaSonucu = 'yok'): string | null {
  const parcalar = [
    emirBitmisti ? `Emir bitmişti, SmartES üretimi sürdürüyor.${ayirma === 'eksik' ? ' Malzeme ayırmasının tamamı geri gelmedi, arada başka işe gitti; gerekiyorsa malzemeyi yeniden isteyin.' : ''}` : null,
    acikTelafi === null ? null : `Telafi emri ${acikTelafi} açık; SmartES asıl emirde üretmeye devam ettiği için telafi adedini gözden geçirin.`,
  ].filter((x) => x !== null);
  return parcalar.length === 0 ? null : parcalar.join(' ');
}
// Aynı adımda bir satırın bitişi ile ötekinin başlangıcı birlikte beklerse önce bitiş yazılır; satır kimliğinin sırası zamanı göstermeyebilir.
export function bitisiOnce<T extends { tur: string; adimId: number | null }>(liste: readonly T[]): T[] {
  const baslayan = new Set(liste.filter((h) => h.tur === 'baslat' || h.tur === 'ayar').map((h) => h.adimId));
  const once = (h: T): boolean => h.tur === 'bitir' && h.adimId !== null && baslayan.has(h.adimId);
  return [...liste.filter(once), ...liste.filter((h) => !once(h))];
}

export type HareketTuru = 'ayar' | 'baslat' | 'duraklat' | 'devam' | 'durdur' | 'bitir';
// CORE'daki iş durumu, yazılmış hareketlerden: planlı, hazırlıkta (ayar yazıldı), çalışıyor, duraklı, durdu, bitti.
export type HareketDurumu = 'planli' | 'hazirlik' | 'calisiyor' | 'durakli' | 'durdu' | 'bitti';

export interface HareketIzi {
  sira: number;
  tur: HareketTuru | 'zaman-degisti';
  an: Date;
  aktiviteAdi: string | null;
}

export interface YeniHareket {
  tur: HareketTuru | 'zaman-degisti';
  an: Date;
  aktiviteAdi: string | null;
}

const SONRAKI_DURUM: Readonly<Record<HareketTuru, HareketDurumu>> = {
  ayar: 'hazirlik', baslat: 'calisiyor', duraklat: 'durakli', devam: 'calisiyor', durdur: 'durdu', bitir: 'bitti',
};

export function hareketDurumu(iz: readonly HareketIzi[]): HareketDurumu {
  let durum: HareketDurumu = 'planli';
  for (const h of iz) if (h.tur !== 'zaman-degisti') durum = SONRAKI_DURUM[h.tur];
  return durum;
}

// SmartES satırının istediği durum: bitiş (IS_DONE ya da END_DATETIME) her şeyden önce gelir; ACTIVITY yoksa ya da tanınmıyorsa istek yok.
export function hedefDurum(k: Pick<IsEmriDurumuKaydi, 'aktivite' | 'bitti' | 'bitis'>): HareketDurumu | null {
  if (k.bitti === true || k.bitis !== null) return 'bitti';
  const a = k.aktivite === null ? undefined : AKTIVITE_DURUMLARI[k.aktivite];
  if (a === 'uretim') return 'calisiyor';
  if (a === 'hazirlik') return 'hazirlik';
  if (a === 'durus') return 'durdu';
  return null;
}

// CORE kuralları: hazırlık yalnız planlı işte bir kez açılır; durdurma yalnız çalışırken; bitiş adım çalışırken. Başlamış işte SmartES'in
// yeniden hazırlığa geçmesi CORE'da duraklatmadır (hazırlık başlatmadan öncedir). Duruş adı değişirse duruş kapanıp yenisi açılır.
const GECISLER: Readonly<Record<HareketDurumu, Partial<Record<HareketDurumu, readonly HareketTuru[]>>>> = {
  planli: { hazirlik: ['ayar'], calisiyor: ['baslat'], durdu: ['baslat', 'durdur'], bitti: ['baslat', 'bitir'] },
  hazirlik: { calisiyor: ['baslat'], durdu: ['baslat', 'durdur'], bitti: ['baslat', 'bitir'] },
  calisiyor: { hazirlik: ['duraklat'], durdu: ['durdur'], bitti: ['bitir'] },
  durakli: { calisiyor: ['devam'], durdu: ['devam', 'durdur'], bitti: ['bitir'] },
  durdu: { calisiyor: ['devam'], hazirlik: ['devam', 'duraklat'], bitti: ['bitir'] },
  bitti: {},
};

// Satırın yeni hareketleri. Zaman: ilk başlatma ve hazırlık satırın başlangıcıyla, bitiş bitişiyle, öteki geçişler hareketin başlangıcıyla
// (alan yoksa okuma anıyla) yazılır. An geriye gidemez: önceki hareketten eski an önceki hareketin anına çekilir. Yazılmış başlangıç ya da
// bitiş SmartES'te değişirse "zaman-degisti" izi düşer (CORE kaydı kendiliğinden değişmez); aynı değişim bir kez düşer.
export function yeniHareketler(iz: readonly HareketIzi[], k: IsEmriDurumuKaydi, okuma: Date): YeniHareket[] {
  const sonuc: YeniHareket[] = [];
  const durum = hareketDurumu(iz);
  const hedef = hedefDurum(k);
  const son = iz.at(-1)?.an ?? null;
  const ilkAn = (t: HareketTuru): Date => {
    const aday = t === 'bitir' ? (k.bitis ?? k.aktiviteBaslangic ?? okuma)
      : (t === 'ayar' || (t === 'baslat' && durum === 'planli')) ? (k.baslangic ?? k.aktiviteBaslangic ?? okuma)
        : (k.aktiviteBaslangic ?? okuma);
    return son !== null && aday.getTime() < son.getTime() ? son : aday;
  };
  if (hedef !== null && hedef !== durum) {
    for (const t of GECISLER[durum][hedef] ?? []) sonuc.push({ tur: t, an: ilkAn(t), aktiviteAdi: t === 'durdur' ? k.aktiviteAdi : null });
  } else if (hedef === 'durdu' && durum === 'durdu') {
    const sonDurus = [...iz].reverse().find((h) => h.tur === 'durdur');
    if (sonDurus && (sonDurus.aktiviteAdi ?? null) !== (k.aktiviteAdi ?? null)) {
      const an = ilkAn('durdur');
      sonuc.push({ tur: 'devam', an, aktiviteAdi: null }, { tur: 'durdur', an, aktiviteAdi: k.aktiviteAdi });
    }
  }
  const zamanDegisti = (tur: HareketTuru, yeni: Date | null): void => {
    const yazilan = iz.find((h) => h.tur === tur);
    if (yazilan === undefined || yeni === null || yazilan.an.getTime() === yeni.getTime()) return;
    const bildirilen = iz.some((h) => h.tur === 'zaman-degisti' && h.aktiviteAdi === `${tur}:${yeni.toISOString()}`);
    if (!bildirilen) sonuc.push({ tur: 'zaman-degisti', an: okuma, aktiviteAdi: `${tur}:${yeni.toISOString()}` });
  };
  const ilk = iz.find((h) => h.tur === 'ayar' || h.tur === 'baslat');
  if (ilk && ilk.tur !== 'zaman-degisti') zamanDegisti(ilk.tur, k.baslangic);
  zamanDegisti('bitir', k.bitis);
  return sonuc;
}

/* ---------------- 4531 D2: SmartES iş emri aynası ---------------- */

// Varsayılan kapalı; açıkken SmartES'teki her iş emri satırı smartes_is_emri'ye yazılır (SmartES'e yalnız okuma).
export const AYNA_AYARI = 'smartes.is-emri-senkronu';
export const AYNA_BOS_TAM_OKUMA = 'Tam okuma SmartES’ten hiç iş emri görmedi; satırlar silinmiş sayılmadı.';
export const AYNA_ARALIGI_MS = 5 * 60_000;
// Silinen satır ancak tam okumada görülür: tam okuma günde bir.
export const AYNA_TAM_ARALIGI_MS = 24 * 60 * 60_000;
// Tam okuma bugünden geriye pencere pencere gider; art arda bu kadar boş pencerede geçmiş bitmiş sayılır.
export const AYNA_SAYFA_GUN = 90;
export const AYNA_BOS_SAYFA_SINIRI = 8;
export const AYNA_TUR_SAYFA_SINIRI = 40;

export type AynaDurumu = 'core' | 'bekliyor' | 'alindi' | 'kapandi';
export interface AynaSatiri {
  smartesId: number; no: string; takipNo: string | null; stok: string | null; operasyon: string | null; istasyon: string | null; makine: string | null;
  adet: number | null; uretilen: number | null; isEmriTarihi: Date | null; termin: Date | null; pasif: boolean; bitti: boolean; guncelleme: Date | null;
  erpId: string | null; ham: TabloSatiri; proje: string | null; projeBilinmiyor: boolean;
}

export function aynaParametreleri(bas: Date, son: Date): Parametreler {
  return [
    ['StartDate', bas], ['EndDate', son], ['IncludeRejectInProducedQuantity', false], ['IncludeEstimatedEndDateTime', true],
    ['TrackingNo', ''], ['WorkOrderNo', ''], ['StockInformation', ''], ['WorkStationInformation', ''], ['OperationInformation', ''], ['MachineInformation', ''],
  ];
}

// 5099: emrin üretilen adetleri. SmartES hatalıyı ayrı sütunda vermez: aynı liste hatalı dahil ikinci kez okunur, fark hatalıdır.
export interface UretilenSuzgeci { ad: 'TrackingNo' | 'WorkOrderNo'; deger: string }
export function uretilenParametreleri(suzgec: UretilenSuzgeci, bas: Date, son: Date, hataliDahil: boolean): Parametreler {
  return aynaParametreleri(bas, son).map(([ad, d]) => [ad, ad === 'IncludeRejectInProducedQuantity' ? hataliDahil : ad === suzgec.ad ? suzgec.deger : d]);
}
export function uretilenOku(s: TabloSatiri): { smartesId: number; no: string; uretilen: number | null } | null {
  const x = aynaSatiriOku(s, new Map());
  return x === null ? null : { smartesId: x.smartesId, no: x.no, uretilen: x.uretilen };
}

// Kimliksiz ya da numarasız satır yazılmaz (anahtar SmartES ID; eski programda numara operasyonlar arasında tekrarlar).
export function aynaSatiriOku(s: TabloSatiri, stoklar: SmartesStoklari, projeler: SmartesProjeleri | null = new Map()): AynaSatiri | null {
  const smartesId = sayi(s, ['ID', 'WORKORDER_ID']);
  const no = metin(s, ['WORKORDER_NO', 'WORKORDERS_NO'])?.trim();
  if (smartesId === null || smartesId <= 0 || no === undefined || no === '') return null;
  const miktar = (adlar: readonly string[]): number | null => { const n = ondalik(s, adlar); return n !== null && n >= 0 ? n : null; };
  return {
    smartesId, no, takipNo: metin(s, ['TRACKING_NO']), stok: satirStokKodu(s, stoklar), operasyon: metin(s, ['OPERATION_INFORMATION', 'OPERATION_CODE']),
    istasyon: metin(s, ['WORKSTATION_INFORMATION', 'WORKSTATION_CODE']), makine: metin(s, ['MACHINE_INFORMATION', 'MACHINE_CODE']),
    adet: miktar(['TOTAL_QUANTITY', 'QUANTITY']), uretilen: miktar(['PRODUCED_QUANTITY']),
    isEmriTarihi: tarih(s, ['WORKORDER_DATE', 'WORKORDERS_DATE']), termin: tarih(s, ['DELIVERY_DATETIME', 'DELIVERY_DATE']),
    pasif: bayrak(s, ['ISPASSIVE', 'IS_PASSIVE']) ?? false, bitti: bayrak(s, ['ISDONE', 'IS_DONE']) ?? false,
    guncelleme: tarih(s, ['UPDATE_DATETIME', 'UPDATE_DATE']), erpId: metin(s, ['ERP_ID', 'ERPID', 'ERP_ID_NO']), ham: s,
    ...satirProjeKodu(s, projeler),
  };
}

// CORE'un gönderdiği satır: numarası giden kutusunda ya da ErpID'si gönderilen adım. Öteki: bitti/pasif ise kapandi, değilse bekliyor.
// D3'ün aldığı (alindi) satır yeniden okunurken alindi kalır. Silinme ayrı işarettir (silindi), durumu değiştirmez.
export function aynaDurumu(
  satir: Pick<AynaSatiri, 'no' | 'erpId' | 'pasif' | 'bitti'>, onceki: AynaDurumu | null, coreAdimi: (no: string, erpId: string | null) => number | null,
): { durum: AynaDurumu; isEmriId: number | null } {
  const isEmriId = coreAdimi(satir.no, satir.erpId);
  if (isEmriId !== null) return { durum: 'core', isEmriId };
  if (onceki === 'alindi') return { durum: 'alindi', isEmriId: null };
  return { durum: satir.bitti || satir.pasif ? 'kapandi' : 'bekliyor', isEmriId: null };
}

export interface AynaOkumaDurumu { tamImlec: Date | null; tamBaslangic: Date | null; bosSayfa: number; sonTam: Date | null; sonPencere: Date | null; acilisAni: Date | null }
export type AynaIsi = { tur: 'pencere' } | { tur: 'tam'; bas: Date; son: Date } | { tur: 'erken' };

// Sıradaki iş: süren tam okuma (imleçten geriye bir pencere), günü dolan tam okuma, ya da 5 dakikası dolan son 30 gün penceresi.
export function aynaSiradakiIs(d: AynaOkumaDurumu, simdi: Date): AynaIsi {
  const pencere = AYNA_SAYFA_GUN * 86_400_000;
  if (d.tamImlec !== null) return { tur: 'tam', bas: new Date(d.tamImlec.getTime() - pencere), son: d.tamImlec };
  if (d.sonTam === null || simdi.getTime() - d.sonTam.getTime() >= AYNA_TAM_ARALIGI_MS) return { tur: 'tam', bas: new Date(simdi.getTime() - pencere), son: simdi };
  if (d.sonPencere === null || simdi.getTime() - d.sonPencere.getTime() >= AYNA_ARALIGI_MS) return { tur: 'pencere' };
  return { tur: 'erken' };
}

/* ---------------- 4531 D3: aynadan CORE emri (eşleştirme) ---------------- */

// Eşleşmeyen satırın nedenleri (ayna eksikler sütunu; ekran D3b'de metne çevirir).
export const ALIM_EKSIKLERI = [
  'stok-yok', 'kart-yok', 'kart-farkli', 'kart-ad', 'operasyon-kodu', 'operasyon-tipi', 'rota-yok', 'rota-adimi', 'adet',
  'core-acik-emir', 'core-grubu', 'emir-acik', 'kisi', 'acilamadi', 'bag-koptu', 'devir-yok', 'taban', 'parca-is-emri', 'gecmis-sayim',
] as const;
export type AlimEksigi = (typeof ALIM_EKSIKLERI)[number];
// Eksik kodu, ":" sonrası ileti taşıyabilir (4598 core-acik-emir engelleyen emir numarasıyla).
export type AlimEksikMetni = AlimEksigi | `${AlimEksigi}: ${string}`;

// 4598: eksik iletisi engelleyen emri adıyla söyler (kişi neyi kapatacağını görsün); çok emirde ilk üçü ve kalan sayısı.
export const AYRI_IS_GEREKCE_EN_AZ = 10;
export function acikEmirlerMetni(nolar: readonly string[]): string {
  const ilk = nolar.slice(0, 3).join(', ');
  return `${ilk}${nolar.length > 3 ? ` ve ${String(nolar.length - 3)} emir daha` : ''} (SmartES'e gitmedi)`;
}

// 4597: "SmartES'te eksik" sekmesi sayfalıdır; arama ve eksik süzgeci sunucuda bütün listeye uygulanır. Küme grubun ilk eksiğidir
// (eksikler kural sırasıyla dizili gelir); yok sayılan grup yalnız kendi kümesindedir, öteki süzgeçlere girmez.
export const EKSIK_KUMELERI = ['sirada', 'kart', 'rota', 'core', 'diger', 'yok-say'] as const;
export type EksikKumesi = (typeof EKSIK_KUMELERI)[number];
const KUME_EKSIKLERI: Readonly<Record<'kart' | 'rota' | 'core', readonly string[]>> = {
  kart: ['stok-yok', 'kart-yok', 'kart-ad', 'kart-farkli'],
  rota: ['operasyon-kodu', 'operasyon-tipi', 'rota-yok', 'rota-adimi', 'parca-is-emri'],
  core: ['core-acik-emir', 'core-grubu', 'emir-acik', 'bag-koptu'],
};
const eksikKodu = (e: string): string => e.split(':')[0]!.trim();
export function eksikKumesi(eksikler: readonly string[], yokSayildi: boolean): EksikKumesi {
  if (yokSayildi) return 'yok-say';
  const ilk = eksikler[0];
  if (ilk === undefined) return 'sirada';
  const kod = eksikKodu(ilk);
  return (['kart', 'rota', 'core'] as const).find((k) => KUME_EKSIKLERI[k].includes(kod)) ?? 'diger';
}
// Süzgeç boşsa yok sayılmayan bütün gruplar; küme adı o kümedeki gruplar; eksik kodu (ALIM_EKSIKLERI) o eksiği taşıyan bekleyen gruplar.
// Bilinmeyen değer null döner (uç 422 verir, sessizce boş liste dönmez).
export function eksikSuzgeci(deger: string): ((eksikler: readonly string[], yokSayildi: boolean) => boolean) | null {
  if (deger === '') return (_e, yok) => !yok;
  if ((EKSIK_KUMELERI as readonly string[]).includes(deger)) return (e, yok) => eksikKumesi(e, yok) === deger;
  if ((ALIM_EKSIKLERI as readonly string[]).includes(deger)) return (e, yok) => !yok && e.some((x) => eksikKodu(x) === deger);
  return null;
}
// Arama büyük-küçük harf ve Türkçe i/ı farkı gözetmez: i, ı, I ve İ aynı harfe katlanır, boşluklar teke iner.
export const aramaKatla = (d: string): string => d.trim().replace(/\s+/g, ' ').toLocaleUpperCase('tr-TR').replaceAll('İ', 'I');
export function aramadaVar(ara: string, alanlar: readonly (string | null | undefined)[]): boolean {
  const a = aramaKatla(ara);
  return a === '' || alanlar.some((x) => x !== null && x !== undefined && aramaKatla(x).includes(a));
}

export interface AlimSatiri {
  smartesId: number; no: string; takipNo: string | null; stok: string | null; operasyon: string | null;
  adet: number | null; termin: Date | null; pasif: boolean; bitti: boolean; silindi: boolean; durum: AynaDurumu; ham: TabloSatiri;
  // 4584 md4: SmartES proje kodu (aynada çözülmüş); emir açılırken CORE projesiyle eşlenir.
  proje?: string | null;
}

// 4584 (kullanıcı kararı a, 17.12): grup SmartES iş emri numarasıdır. Takip numarası serbest metindir (sipariş, proje, ad karışık);
// bir takip numarası aynı parçanın ayrı partilerini ve başka stokları taşır, tek rotaya bağlanamaz. Takip numarası yalnız bilgidir.
export const alimGrubu = (s: Pick<AlimSatiri, 'no'>): string => s.no.trim();

// SmartES operasyon kodu önek ve numaradır (TRN20); ilk sözcük okunur. Numarasız ya da öneksiz kod çözülmez.
export function operasyonKoduCoz(kod: string | null): { onek: string; no: number } | null {
  const ilk = kod?.trim().split(/\s+/)[0] ?? '';
  const m = /^(.*\D)(\d{1,6})$/.exec(ilk);
  return m?.[1] && m[2] ? { onek: m[1].toUpperCase(), no: Number(m[2]) } : null;
}

// Gönderim kuralının tersi (smartesOperasyonKodu): önek tipin SmartES eşlemesidir, eşlemesi olmayan tipte CORE tip kodu. Tek tip çıkmazsa null.
export function onektenTip(onek: string, tipler: readonly { id: number; kod: string; smartesOnek: string | null }[]): number | null {
  const esli = tipler.filter((t) => t.smartesOnek !== null && t.smartesOnek.toUpperCase() === onek);
  if (esli.length > 0) return esli.length === 1 ? esli[0]!.id : null;
  const kodlu = tipler.filter((t) => t.smartesOnek === null && t.kod.toUpperCase() === onek);
  return kodlu.length === 1 ? kodlu[0]!.id : null;
}

const adBicimi = (s: string): string => s.toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ').trim();

export interface AlimOrtami {
  // SmartES stok kodunun kartı (etkin kart); stokKodu CORE kodu. Kod kartın kendi CORE koduysa tanım gönderiminin otomatik yazdığı olabilir.
  kart: (stok: string) => { malzemeId: number; stokKodu: string; ad: string | null } | null;
  tip: (onek: string) => number | null;
  rota: (malzemeId: number) => readonly { opNo: number; operasyonTipiId: number; sira: number; ad?: string; sayimsiz?: boolean }[] | null;
  // 4598: kartın SmartES'e hiç gitmemiş açık CORE emirleri (numara); boşsa yok. Bir adımı gönderilmiş emir SmartES'te kendi iş emirleriyle durur, saymaz.
  coreAcikEmri: (malzemeId: number) => readonly string[];
  // 4598 (karar a): "Bu ayrı bir iş; yine de aç": yalnız CORE'a al penceresinde, gerekçeyle, o istekte; tur hiçbir zaman vermez.
  ayriIs?: boolean;
  // 4598: ayrı işle açılan emrin açıklaması; yalnız ayriIs ile birlikte, o istekte.
  aciklama?: string;
  kisiVar: boolean;
  // 4556: "CORE'a al" penceresinde kişinin seçtiği rota adımı (SmartES satırı -> opNo); yalnız o istekte, kalıcı değil.
  elle?: ReadonlyMap<number, number>;
  // 4584: "CORE'a al" penceresinde elle seçilen kart (genel stoklu grup); yalnız o istekte, kartın SmartES koduna yazılmaz.
  elleKart?: { malzemeId: number; stokKodu: string; ad: string | null };
  // 4584 md4: CORE'a al penceresinde seçilen proje (null: projesiz); verilmezse SmartES projesi eşlenir. Karar kuralı kullanmaz.
  elleProjeId?: number | null;
}
export type AlimKarari =
  | { tur: 'ac'; malzemeId: number; adet: number; teslim: string | null; smartesNo: string; adimlar: { smartesId: number; opNo: number }[] }
  // 4556: bağlanabilen satırların adımı da döner (sekme bağlanan ve bağlanamayan adımları yan yana gösterir).
  | { tur: 'bekle'; eksikler: Map<number, AlimEksikMetni[]>; adimlar?: { smartesId: number; opNo: number }[]; malzemeId?: number | null }
  | { tur: 'kapali' };

// Bir grubun kararı. Silinmiş ve pasif satır grupta sayılmaz; açık (bitmemiş) satırı kalmayan grup emir açmaz (4531 karar e: kapanmış eski
// iş yalnız aynada). Grubun bir satırı CORE'un gönderdiği ya da zaten alınmışsa yeni emir açılmaz. Kart ve rota adımı her satırda tek olmalı:
// satır kartın yürürlükteki rotasında aynı tipin n'inci adımına bağlanır (SmartES numarası sırasıyla). Otomatik yazılmış olabilecek kodda
// (kod = kartın CORE kodu) SmartES stok adı kartın adından farklıysa eşleşme kendiliğinden kurulmaz (Risk D1 notu 2).
export function alimKarari(grup: readonly AlimSatiri[], o: AlimOrtami): AlimKarari {
  const canli = grup.filter((s) => !s.silindi && !s.pasif);
  const bekleyen = canli.filter((s) => s.durum === 'bekliyor');
  if (bekleyen.length === 0) return { tur: 'kapali' };
  const hepsine = (e: AlimEksigi): AlimKarari => ({ tur: 'bekle', eksikler: new Map(bekleyen.map((s) => [s.smartesId, [e]])) });
  if (canli.some((s) => s.durum === 'core')) return hepsine('core-grubu');
  if (canli.some((s) => s.durum === 'alindi')) return hepsine('emir-acik');
  const satirlar = canli.filter((s) => s.durum === 'bekliyor' || s.durum === 'kapandi');
  if (!satirlar.some((s) => !s.bitti)) return { tur: 'kapali' };
  const eksikler = new Map<number, AlimEksikMetni[]>(satirlar.map((s) => [s.smartesId, []]));
  const ekle = (s: AlimSatiri, e: AlimEksikMetni): void => { eksikler.get(s.smartesId)!.push(e); };
  const kartlar = new Map<number, number>();
  const tipler = new Map<number, { tip: number; no: number }>();
  for (const s of satirlar) {
    const kart = (s.stok === null || s.stok.trim() === '' ? undefined : o.kart(s.stok));
    if (o.elleKart !== undefined) kartlar.set(s.smartesId, o.elleKart.malzemeId);
    else if (kart === undefined) ekle(s, 'stok-yok');
    else if (kart === null) ekle(s, 'kart-yok');
    else {
      const smartesAdi = aynaStokAdi(s.ham, s.stok);
      const otomatik = adBicimi(s.stok!) === adBicimi(kart.stokKodu);
      if (otomatik && smartesAdi !== null && kart.ad !== null && adBicimi(smartesAdi) !== adBicimi(kart.ad)) ekle(s, 'kart-ad');
      else kartlar.set(s.smartesId, kart.malzemeId);
    }
    if (o.elle?.has(s.smartesId) === true) continue;
    const kod = operasyonKoduCoz(s.operasyon);
    if (kod === null) { ekle(s, 'operasyon-kodu'); continue; }
    const tip = o.tip(kod.onek);
    if (tip === null) ekle(s, 'operasyon-tipi');
    else tipler.set(s.smartesId, { tip, no: kod.no });
  }
  const farkli = new Set(kartlar.values());
  if (farkli.size > 1) for (const s of satirlar) ekle(s, 'kart-farkli');
  const malzemeId = farkli.size === 1 ? [...farkli][0]! : null;
  const adimlar: { smartesId: number; opNo: number }[] = [];
  if (malzemeId !== null) {
    const rota = o.rota(malzemeId);
    if (rota === null) for (const s of satirlar) ekle(s, 'rota-yok');
    else {
      // Aynı tipin satırları SmartES numarasıyla sıralanır; n'inci satır rotadaki o tipin n'inci adımına.
      const sirali = [...satirlar].filter((s) => tipler.has(s.smartesId)).sort((a, b) => tipler.get(a.smartesId)!.no - tipler.get(b.smartesId)!.no || a.smartesId - b.smartesId);
      const sayac = new Map<number, number>();
      // 4556: elle seçilen adım önce ayrılır; kendiliğinden kural kalan adımlara uygulanır. Rotada olmayan ya da iki satıra seçilen adım bağlanmaz.
      const elleAdimlari = new Map<number, number>();
      for (const s of satirlar) {
        const opNo = o.elle?.get(s.smartesId);
        if (opNo === undefined) continue;
        const adim = rota.find((a) => a.opNo === opNo);
        if (adim === undefined || adim.sayimsiz === true || [...elleAdimlari.values()].includes(opNo)) ekle(s, 'rota-adimi');
        else elleAdimlari.set(s.smartesId, opNo);
      }
      const ayrilan = new Set(elleAdimlari.values());
      for (const [smartesId, opNo] of elleAdimlari) adimlar.push({ smartesId, opNo });
      for (const s of sirali) {
        const { tip } = tipler.get(s.smartesId)!;
        const n = sayac.get(tip) ?? 0;
        sayac.set(tip, n + 1);
        // Fason ve dış kontrol adımı sayım almaz: SmartES satırı oraya bağlanmaz (4556, Risk tur 1 v).
        const adim = rota.filter((a) => a.operasyonTipiId === tip && !ayrilan.has(a.opNo) && a.sayimsiz !== true).sort((a, b) => a.sira - b.sira)[n];
        if (adim === undefined) ekle(s, 'rota-adimi');
        else adimlar.push({ smartesId: s.smartesId, opNo: adim.opNo });
      }
      // 4584: rotanın yalnız bir kısmını taşıyan iş emri (yalnız TRN20 gibi) kendiliğinden bağlanırsa tipin ilk adımına düşer (TRN10):
      // yanlış adıma sayım yazılır. Kişi CORE'a al penceresinde elle bağlar. 4607 a: denetim tip bazlıdır: grupta satırı olan tipin sayılan
      // her adımı bir satıra düşmeli; satırı olmayan tipin adımları (tesviye, muayene, sevk) emirde CORE adımı olarak açılır, kapsam dışıdır.
      const kapsanan = new Set(adimlar.map((a) => a.opNo));
      const satirliTipler = new Set([...tipler.values()].map((t) => t.tip));
      if ((o.elle === undefined || o.elle.size === 0) && rota.some((a) => a.sayimsiz !== true && satirliTipler.has(a.operasyonTipiId) && !kapsanan.has(a.opNo))) {
        for (const s of satirlar) ekle(s, 'parca-is-emri');
      }
    }
    const acikEmirler = o.coreAcikEmri(malzemeId);
    if (acikEmirler.length > 0 && o.ayriIs !== true) for (const s of satirlar) ekle(s, `core-acik-emir: ${acikEmirlerMetni(acikEmirler)}`);
  }
  const adet = Math.max(0, ...satirlar.map((s) => Math.floor(s.adet ?? 0)));
  if (adet <= 0) for (const s of satirlar) ekle(s, 'adet');
  if (!o.kisiVar) for (const s of satirlar) ekle(s, 'kisi');
  if ([...eksikler.values()].some((e) => e.length > 0) || malzemeId === null) {
    return { tur: 'bekle', eksikler: new Map([...eksikler].map(([k, v]) => [k, [...new Set(v)]])), adimlar, malzemeId };
  }
  const terminler = satirlar.flatMap((s) => (s.termin === null ? [] : [s.termin.getTime()]));
  return {
    tur: 'ac', malzemeId, adet, teslim: terminler.length === 0 ? null : tesisGunu(Math.min(...terminler)),
    smartesNo: alimGrubu(satirlar[0]!).slice(0, 64).trim(), adimlar,
  };
}

// 4556 (Risk tur 1): "CORE'a al" penceresindeki elle bağın doğrulaması; hata varsa ileti (422), yoksa tip uyuşmazlığı uyarıları.
// Bağ, makine kayıtlarının adımını (adım başına tek SmartES satırı) ve açılış tabanının öncül ilişkisini (sıra) taşır: yanlış bağ kayıt kaybı
// ya da yanlış devir yazar, bu yüzden durdurulur. Tip farklıysa (SmartES operasyonu başka tipte) uyarıyla geçer.
export function elleBagDenetimi(
  grup: readonly AlimSatiri[], elle: readonly { smartesId: number; opNo: number }[],
  rota: readonly { opNo: number; operasyonTipiId: number; sira: number; sayimsiz?: boolean }[] | null,
  baglar: readonly { smartesId: number; opNo: number }[], tip: (onek: string) => number | null,
): { hata: string } | { uyarilar: string[] } {
  const bekleyen = new Map(grup.filter((s) => s.durum === 'bekliyor' && !s.silindi && !s.pasif).map((s) => [s.smartesId, s]));
  if (elle.some((e) => !bekleyen.has(e.smartesId))) return { hata: 'Elle bağlanan satır bu grubun bekleyen satırı değil.' };
  if (new Set(elle.map((e) => e.smartesId)).size !== elle.length) return { hata: 'Bir SmartES satırına birden çok adım seçilemez.' };
  if (new Set(elle.map((e) => e.opNo)).size !== elle.length) return { hata: 'Bir rota adımına birden çok SmartES satırı bağlanamaz.' };
  if (rota === null) return { hata: 'Kartın yürürlükte rotası yok.' };
  const uyarilar: string[] = [];
  for (const e of elle) {
    const adim = rota.find((a) => a.opNo === e.opNo);
    if (adim === undefined) return { hata: `OP ${e.opNo} kartın rotasında yok.` };
    if (adim.sayimsiz === true) return { hata: `OP ${e.opNo} fason ya da dış kontrol adımı; SmartES satırı bağlanamaz.` };
    const s = bekleyen.get(e.smartesId)!;
    const kod = operasyonKoduCoz(s.operasyon);
    const t = kod === null ? null : tip(kod.onek);
    if (t !== adim.operasyonTipiId) uyarilar.push(`${s.operasyon ?? s.no} başka tipte bir adıma (OP ${e.opNo}) elle bağlandı.`);
  }
  if (new Set(baglar.map((b) => b.opNo)).size !== baglar.length) return { hata: 'Bir rota adımına birden çok SmartES satırı bağlanamaz.' };
  // SmartES operasyon sırası (kod numarası, yoksa kimlik) ile rota sırası aynı yönde artmalı.
  const sira = (smartesId: number) => {
    const s = bekleyen.get(smartesId) ?? grup.find((x) => x.smartesId === smartesId);
    return operasyonKoduCoz(s?.operasyon ?? null)?.no ?? smartesId;
  };
  const rotaSirasi = (opNo: number) => rota.find((a) => a.opNo === opNo)?.sira ?? 0;
  const dizi = [...baglar].sort((a, b) => sira(a.smartesId) - sira(b.smartesId) || a.smartesId - b.smartesId).map((b) => rotaSirasi(b.opNo));
  if (dizi.some((x, i) => i > 0 && x <= dizi[i - 1]!)) return { hata: 'Bağlar SmartES operasyon sırasıyla rota sırasında ilerlemiyor; ters bağ yanlış devir yazar.' };
  return { uyarilar };
}

// 4584: iş emri satırında stok açıklaması ayrı alan değildir; STOCK_INFORMATION "kod - açıklama"dır. Kod stok listesinden çözüldüğü
// için önek kesin bilinir; kod " - " içerse de açıklama doğru ayrılır. Açıklaması boş stokta alan yalnız koddur (null).
export function aynaStokAdi(ham: TabloSatiri, stok: string | null): string | null {
  const ayri = metin(ham, ['STOCK_DESCRIPTION', 'STOCK_NAME']);
  if (ayri !== null) return ayri;
  const bilgi = metin(ham, ['STOCK_INFORMATION'])?.trim();
  const kod = stok?.trim();
  if (bilgi === undefined || kod === undefined || kod === '' || !bilgi.startsWith(`${kod} - `)) return null;
  return bilgi.slice(kod.length + 3).trim() || null;
}

/* ---------------- 4677: SmartES'te kapanan emrin CORE kapanışı ---------------- */

export interface KapanisSatiri {
  smartesId: number; pasif: boolean; bitti: boolean; silindi: boolean; uretilen: number | null; tabanYazildi: boolean; gecmisBitti: boolean;
}
export interface KapanisAdimi { smartesId: number | null; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; sayimVar: boolean }
export type KapanisDayanagi = 'pasif' | 'bitti' | 'silindi';

// Satırın kapalı sayılma nedeni; "silindi" en zayıfıdır (yokluktan çıkar), başka neden varsa ona dayanılmaz.
export const kapanisDayanagi = (s: Pick<KapanisSatiri, 'pasif' | 'bitti' | 'silindi'>): KapanisDayanagi | null =>
  (s.pasif ? 'pasif' : s.bitti ? 'bitti' : s.silindi ? 'silindi' : null);

// satirlar: adımlara bağlı satırların iş emri numarasındaki bütün satırlar (sonradan eklenmiş bağsız satır dahil). Bağlı satırı aynada hiç
// olmayan emir bilinmiyordur, kapalı sayılmaz.
export function satirlarKapaliMi(bagli: readonly number[], satirlar: readonly KapanisSatiri[]): boolean {
  const gorulen = new Set(satirlar.map((x) => x.smartesId));
  return bagli.length > 0 && bagli.every((id) => gorulen.has(id)) && satirlar.every((x) => kapanisDayanagi(x) !== null);
}

// Kendiliğinden kapanışın kararı. Yazılmamış kayıt (sayım, fire, hareket, taban, geçmiş okuma ya da SmartES'te üretilip CORE'da hiç
// sayılmamış adım) varken beklenir. SmartES'te olmayan adımı (4607 a) süren, başlamış emir canlıdır: kişi "Durdur ve arşive al" ile kapatır.
export type KapanisKarari = { tur: 'bekle' } | { tur: 'iptal' | 'arsiv'; dayanak: KapanisDayanagi[] };
export function emirKapanisKarari(g: {
  adimlar: readonly KapanisAdimi[]; satirlar: readonly KapanisSatiri[]; izVar: boolean; bekleyenSayim: number; bekleyenHareket: number;
}): KapanisKarari {
  const bagli = new Map(g.adimlar.flatMap((a) => (a.smartesId === null ? [] : [[a.smartesId, a] as const])));
  if (!satirlarKapaliMi([...bagli.keys()], g.satirlar) || g.bekleyenSayim > 0 || g.bekleyenHareket > 0) return { tur: 'bekle' };
  if (g.satirlar.some((x) => {
    const adim = bagli.get(x.smartesId);
    return adim === undefined ? (x.uretilen ?? 0) > 0 : !x.tabanYazildi || !x.gecmisBitti || ((x.uretilen ?? 0) > 0 && !adim.sayimVar);
  })) return { tur: 'bekle' };
  const dayanak = [...new Set(g.satirlar.map(kapanisDayanagi))].filter((d) => d !== null).sort();
  if (!g.izVar && g.adimlar.every((a) => a.durum === 'bekliyor')) return { tur: 'iptal', dayanak };
  if (g.adimlar.some((a) => a.smartesId === null && (a.durum === 'bekliyor' || a.durum === 'calisiyor'))) return { tur: 'bekle' };
  return { tur: 'arsiv', dayanak };
}

// Toplu yokluk şüpheli okumadır (servis hata vermeden eksik liste dönmüş olabilir) ve iptal geri alınmaz: yalnız "silindi"ye dayanan
// kapanış turda bu sayıyı aşarsa hiçbiri yapılmaz.
export const SILINDI_KAPANIS_SINIRI = 5;
export const KAPANIS_TUR_SINIRI = 20;
export const silindiyeDayananlar = <T extends { dayanak: readonly KapanisDayanagi[] }>(l: readonly T[]): T[] => l.filter((x) => x.dayanak.includes('silindi'));
export const cokSilinenIletisi = (n: number): string =>
  `${String(n)} emrin SmartES satırları listede görünmüyor; toplu kapanış yapılmadı. SmartES'i denetleyin, doğruysa emirleri CORE'da iptal edin ya da arşive alın.`;
export const KAPANIS_KISISIZ = "SmartES'te kapanan emirler CORE'da kapanmadı: iş emri aynası ayarını son değiştiren kişinin üretim emri iptal yetkisi yok.";
