import { KONTROL_TIPI_KODU, donusKontroluOku, eskiKontrolAyariIletisi, fasonYolu, kontrolTipiEksikIletisi } from '#paylasilan/fason-kontrol.ts';
import type { DonusKontrolu, FasonKontrol, FasonYolu, KontrolModeli } from '#paylasilan/fason-kontrol.ts';
import { ayniMuayeneTanimi, type MuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';
import { sayilmayanMetni, type HataliSayilmayan } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { KOD_ONEKI } from '#paylasilan/kod-sozlugu.ts';
import { lotlardanAzIletisi } from './kontrol-lotu-kurallar.ts';
import { REWORK_TURU_KAPALI } from '#paylasilan/sozlesme/emir-turleri.ts';
import { KARTSIZ_IZIN_SURE_DK } from '#paylasilan/sozlesme/kartsiz-izin.ts';
import { tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { ADIMLI_OKUMA_ISLEMLERI, ELLE_DEGISMEZ_MADDELER, TALIMAT_OKUNDU, AZAMI_LISTE_MADDESI, BEKLEME_NEDENI_ADLARI, HAZIRLIK_MADDELERI, MUAF_TUTULABILEN_MADDELER, OPERASYONA_OZGU_MADDELER, OPERASYONA_OZGU_MADDE_ADI, YALNIZ_GORUNUM_MADDELERI, hazirlikUyarirMi, listeKontrolSemasi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import type { FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import type { BekleyenHatali, ListeKanitiGirdisi, ListeKontrolu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  AdimStatusu, BeklemeNedeni, AdimTedariki, CalismaDurumu, EmirDurumu, EmirIlerlemesi, EmirTuru, HataliKarari, HazirlikCevabi, HazirlikMaddesi, IlerlemeEsasi, KapanisAsamasi, KapanisMaddeBilgisi, KapanisMaddeHali, KapanisMaddesi, KapanisOnayi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { IsAcmaYolu } from '#paylasilan/sozlesme/is-acma.ts';
import type { TalimatAsamasi } from '#paylasilan/sozlesme/talimat-asamasi.ts';
import type { AyirmaSonucu } from './emir-olaylari.ts';

// Adım Durumu okuması (2893-5 a): kendi sayfası olan okuma; emri gören de okur. Ortak Dosyalar fotoğraf grubu da bununla süzer.
export const ADIM_DURUMU_OKUMA_ISLEMLERI = [...ADIMLI_OKUMA_ISLEMLERI, 'sayfa.adim-durumu'] as const;
// Emir ayrıntısını (GET /uretim-emirleri/:id) listeyi okuyan da terminaldeki kişi de görür; kart kullanımı örneği bu sayfayı açar (4359).
export const EMIR_AYRINTISI_OKUMA_ISLEMLERI = [...ADIMLI_OKUMA_ISLEMLERI, 'terminal.uret'] as const;
// Onaylı kapanış (1072 a, 1078 a): listeyi ve ayrıntıyı onay verenler de okur. Üretim akışı kapanış defterini de bu işlemlerle gösterir (4248 G1).
export const KAPANIS_OKUMA_ISLEMLERI = ['uretim-emirleri.kapanis-oku', 'uretim-emirleri.kapanis-kalite', 'uretim-emirleri.kapanis-onay'] as const;

export type IstasyonDurumu = 'yok' | 'pasif' | 'aktif';

export const EMIR_YOK = 'Üretim emri bulunamadı.';
// 3437-3b-3b: satın almanın alternatif kartla emrin bileşenini ikamesi.
export const IKAME_BILESEN_YOK = 'Emrin bileşenlerinde istenen malzeme yok; alternatif emre bağlanamaz.';
export const IKAME_CAKISMA = 'Alternatif malzeme bu emrin aynı adımında zaten bileşen; ikame yapılamaz.';
export const IKAME_BASKA = 'Bu emirde istenen malzeme başka bir alternatifle değiştirilmiş.';
export const ISTASYON_YOK = 'İstasyon bulunamadı.';
export const ISTASYON_PASIF_ACMA = 'Pasif istasyona emir açılamaz.';
export const ISTASYON_PASIF_BASLATMA = 'Emrin istasyonu pasif; emir başlatılamaz.';
export const BASLATMA_DURUMU = 'Yalnız planlı emir başlatılır.';
export const BITIRME_DURUMU = 'Yalnız başlamış emir bitirilir.';
export const KAPSAM_DISI = 'Bu istasyonun iş merkezinde çalışma yetkiniz yok.';
// UE20 (karar 86 b): istasyonda bugün geçerli yetkinliği olmayan kişi iş başlatamaz; bütün işlemleri taşıyan yönetici rolü muaftır.
export const YETKINLIK_YOK = 'Bu istasyonda geçerli yetkinlik kaydınız yok; iş başlatılamaz. Yetkinlik İstasyonlar > Personel sekmesinden verilir.';
export const baslatmaYetkinlikIhlali = (yetkin: boolean, muaf: boolean): string | null => (yetkin || muaf ? null : YETKINLIK_YOK);
// 2046 a: bugün geçerli makine yetkinliği kaydı olan makine "kayıtlı"dır ve yalnız kaydı olan kişi onda başlatır. Kaydı olmayan makine
// kayıtsızdır, istasyon yetkinliğiyle açık kalır (563 c). Yönetici muaftır.
export const MAKINE_YETKINLIGI_YOK = 'Bu makinede geçerli yetkinlik kaydınız yok; iş başlatılamaz. Makine yetkinliği İstasyonlar > Personel sekmesinden verilir.';
export const makineYetkinlikIhlali = (
  kisiId: number, makineler: readonly number[], kayitlar: readonly { kisiId: number; makineId: number }[], muaf: boolean,
): string | null => {
  if (muaf) return null;
  const kayitli = new Set(kayitlar.map((k) => k.makineId));
  const yetkin = new Set(kayitlar.filter((k) => k.kisiId === kisiId).map((k) => k.makineId));
  return makineler.some((m) => kayitli.has(m) && !yetkin.has(m)) ? MAKINE_YETKINLIGI_YOK : null;
};
// Soru 185 a: sayımı yalnız emrin çalışan adımına başlamış ya da katılmış kişi yazar; düzeltme işlemi olan (yönetici, vardiya sorumlusu) da yazar.
export const SAYIM_DUZELTME_ISLEMI = 'uretim-emirleri.sayim-duzelt' satisfies Islem;

// 3337-2 a, 4706: kartsız başlatma kuralı Durdurur iken gerekçeyle başlatmak bu işlemi ister.
export const KARTSIZ_BASLATMA_ISLEMI = 'uretim-emirleri.kartsiz-baslat' satisfies Islem;
// 4213 karar 3: Üretim Terminali başlatma ve bitirme kurallarının kipini değiştirmek (yönetici ve üretim müdürü).
export const TERMINAL_KURALI_ISLEMI = 'uretim-emirleri.terminal-kural' satisfies Islem;
export const KARTSIZ_GEREKCE_AZAMI = 500;
export const KARTSIZ_YETKI_YOK = 'Malzeme kartı okutulmadan iş başlatmak yetkili kişinin işidir. Kartı okutun ya da yetkiliye başlattırın.';
export const KARTLA_GEREKCE_BIRDEN = 'Kart okutulduysa gerekçe yazılmaz.';
export const KARTSIZ_GEREKCE_UZUN = `Gerekçe en çok ${KARTSIZ_GEREKCE_AZAMI} karakter olur.`;
export function kartsizBaslatmaIhlali(
  kart: { refakatPartisiId: number | null; gerekce: string | null }, yetkili: boolean,
): { tur: 'yetki' | 'gecersiz'; ileti: string } | null {
  if (kart.gerekce === null) return null;
  if (kart.refakatPartisiId !== null) return { tur: 'gecersiz', ileti: KARTLA_GEREKCE_BIRDEN };
  if (kart.gerekce.trim() === '') return { tur: 'gecersiz', ileti: 'Kartsız başlatmanın gerekçesi yazılmalı.' };
  if (kart.gerekce.length > KARTSIZ_GEREKCE_AZAMI) return { tur: 'gecersiz', ileti: KARTSIZ_GEREKCE_UZUN };
  return yetkili ? null : { tur: 'yetki', ileti: KARTSIZ_YETKI_YOK };
}
// 3771 a: yetkilinin telefondan verdiği izin. Süre kayıttaki anlardan hesaplanır: bekleyen istek istekten, verilmiş izin karardan
// KARTSIZ_IZIN_SURE_DK sonra düşer. İzin yalnız isteyen kişinin aynı işinde (emir ve adım) ve bir kez kullanılır.
export const KARTSIZ_IZIN_YOK = 'Kartsız başlatma izni bulunamadı.';
export const KARTSIZ_IZIN_KARARLI = 'Bu isteğe cevap verilmiş ya da istek düşmüş; yeni istek gelirse ondan izin verin.';
export const KARTSIZ_IZIN_BASKASI = 'Bu izin başka kişinin ya da başka işin; kartı okutun ya da yetkiliyi yeniden çağırın.';
export const KARTSIZ_IZIN_GECERSIZ = 'Kartsız başlatma izni geçerli değil (verilmedi, kullanıldı ya da süresi doldu); kartı okutun ya da yetkiliyi yeniden çağırın.';
export const KARTSIZ_IZIN_KENDI = 'Kendi isteğinize izin veremezsiniz; yetkiniz varsa işi "Kartsız başlat" ile başlatın.';
export const KARTSIZ_IZIN_GEREKCE_BIRDEN = 'Kartsız başlatma izni varken kart ya da gerekçe ayrıca verilmez.';
type IzinKaydi = { durum: 'bekliyor' | 'izin' | 'ret' | 'iptal' | 'kullanildi'; istekAn: string; kararAn: string | null };
export function kartsizIzinGorunenDurumu(z: IzinKaydi, simdiMs: number): IzinKaydi['durum'] | 'sure-doldu' {
  const bitis = kartsizIzinBitisi(z);
  return bitis !== null && simdiMs > bitis ? 'sure-doldu' : z.durum;
}
// Bekleyen istekte cevap süresinin, verilmiş izinde kullanma süresinin sonu (ms); başka durumda null.
export function kartsizIzinBitisi(z: IzinKaydi): number | null {
  const dk = KARTSIZ_IZIN_SURE_DK * 60_000;
  if (z.durum === 'bekliyor') return Date.parse(z.istekAn) + dk;
  if (z.durum === 'izin' && z.kararAn !== null) return Date.parse(z.kararAn) + dk;
  return null;
}
export function kartsizIzinKullanimIhlali(
  z: IzinKaydi & { uretimEmriId: number; isEmriId: number | null; isteyenKisiId: number },
  b: { uretimEmriId: number; isEmriId: number | null; kisiId: number; anMs: number },
): string | null {
  if (z.isteyenKisiId !== b.kisiId || z.uretimEmriId !== b.uretimEmriId || (z.isEmriId !== null && z.isEmriId !== b.isEmriId)) return KARTSIZ_IZIN_BASKASI;
  // Başlatma anı izinden önce olamaz: terminalden gelen eski tarihli kayıt izni geriye taşımaz.
  if (z.kararAn !== null && b.anMs < Date.parse(z.kararAn)) return KARTSIZ_IZIN_GECERSIZ;
  return kartsizIzinGorunenDurumu(z, b.anMs) === 'izin' ? null : KARTSIZ_IZIN_GECERSIZ;
}
// Başlatma kaydına düşen gerekçe: yetkilinin gerekçesi ve adı (kart listesinde "Gerekçeli" olarak görünür).
export const izinliGerekce = (gerekce: string, kararVeren: string): string => `${gerekce} (izin: ${kararVeren})`.slice(0, KARTSIZ_GEREKCE_AZAMI);
export const SAYIM_KATILIMSIZ = 'Bu işe başlamadınız ya da katılmadınız; sayımı işteki kişi, yönetici ya da vardiya sorumlusu girer.';
export const sayimYetkiIhlali = (katilmis: boolean, duzeltebilir: boolean): string | null => (katilmis || duzeltebilir ? null : SAYIM_KATILIMSIZ);
export const KATILIM_CALISMIYOR = 'Yalnız çalışan işe katılınır; iş duraklatılmış ya da durdurulmuşsa önce devam ettirin.';
export const KATILIM_ACIK = 'Bu işte zaten çalışıyorsunuz.';
export const KATILIM_YOK = 'Bu işte açık ya da duraklatılmış çalışmanız yok.';
export const EKIP_DISI = 'Bu istasyonun ekibinde değilsiniz; işe katılamazsınız.';
export const KATILIM_TEK_ACIK = 'uretim_emirleri_katilim_kiside_tek_acik';
export const DURAKLI_DURDUR = 'Duraklamış iş durdurulamaz; önce devam ettirin.';
export const MAKINE_DOLU = 'Bu makinede başka bir iş açık; önce onun durdurulması gerek. Onaylarsanız o iş durdurulur ve sizinki başlatılır.';
export const MAKINEDE_AYNI_IS = 'Bu iş bu makinede zaten çalışıyor.';
export const MAKINE_SECILEMEZ = 'Seçilen makine bu istasyonda değil ya da çalışır durumda değil.';
// 2055 a: makinesi olan istasyonda iş makinesiz başlamaz. Seçim ve plan ataması yoksa tek çalışır makine kendiliğinden alınır;
// birden çok çalışır makinede seçim istenir. İnsanlı istasyon (kapasite kaynağı insan) ve çalışır makinesi olmayan istasyon muaftır.
export const MAKINE_SECILMELI = 'Bu istasyonda iş makinesiz başlatılamaz; çalışacağınız makineyi seçin.';
// 4693: bir iş terminalde tek makineye yazılır. Birden çok makinede durmuş iş (eski çoklu seçim) atanmış makinesi aralarındaysa orada sürer;
// değilse hangisinde süreceğini operatör seçer.
export const devamMakinesi = (son: readonly number[], atanan: number | null): readonly number[] | 'secilmeli' => {
  if (son.length <= 1) return son;
  return atanan !== null && son.includes(atanan) ? [atanan] : 'secilmeli';
};
// 4693 D2: adımın emirdeki makineleri birincil, adaylar ve bölünmüş payların makineleridir. Birincil yoksa emir makine seçmemiştir, kural yoktur.
export const emirDisiMakineler = (secilen: readonly number[], birincil: number | null, digerleri: readonly number[]): number[] =>
  (birincil === null ? [] : secilen.filter((m) => m !== birincil && !digerleri.includes(m)));
export const emirDisiMakineMetni = (secilen: readonly string[], emirdeki: readonly string[]): string =>
  `${secilen.join(', ')} üretim emrinde bu adım için seçili değil; emirde seçili ${emirdeki.length > 1 ? 'makineler' : 'makine'}: ${emirdeki.join(', ')}.`;
export const DEVAM_MAKINESI_SECILMELI = 'Bu iş son olarak birden çok makinede çalıştı; hangisinde süreceğini seçin.';
export const kendiligindenMakine = (insanli: boolean, calisir: readonly number[]): number[] | 'secilmeli' => {
  if (insanli || calisir.length === 0) return [];
  return calisir.length === 1 ? [...calisir] : 'secilmeli';
};
export const DEVRAL_DEGISTI = 'Makinedeki iş değişti; ekranı yenileyip yeniden deneyin.';
export const DEVRAL_DURUMU = 'Makine devralınarak yalnız planlı, duraklamış ya da durmuş iş başlatılır.';
export const ISTASYON_DOLU = 'Bu istasyonda başka bir iş açık; önce onun durdurulması gerek. Onaylarsanız o iş durdurulur ve sizinki başlatılır.';
export const MAKINEDE_TEK = 'uretim_emirleri_makine_kullanimi_makinede_tek';
export const ISTASYONDA_TEK = 'uretim_emirleri_makine_kullanimi_istasyonda_tek';

// Kurallar ihlal iletisini döner (null: kural geçti); hata türünü servis seçer.
export const baslatmaIhlali = (durum: EmirDurumu): string | null => (durum === 'planli' ? null : BASLATMA_DURUMU);
export const bitirmeIhlali = (durum: EmirDurumu): string | null => (durum === 'basladi' ? null : BITIRME_DURUMU);

// 4695: bitişi geri alma ("Devam et"). Yalnız terminalde, eksik adetle bitirilmiş adım yeniden açılır; iş duraklamış döner. Son adımı
// bitince tamamlanan emir de açılır; kapanışında onay varsa, planlamadan kapatıldıysa ya da sonraki kontrol adımı bittiyse açılmaz.
export interface GeriAlinanKapanis { onayVar: boolean; elleKapandi: boolean; bitenKontrolOpNo: number | null }
export const GERI_AL_BITMEDI = 'Bu adım bitmiş değil; geri alınacak bir bitiş yok.';
export const GERI_AL_KAPANIS_ONAYLI = 'Emrin kapanışında onay var; önce kapanış geri açılır ya da onay geri çekilir.';
export const GERI_AL_ELLE_KAPANDI = 'Emir planlamadan kapatıldı; adım yeniden açılmaz.';
export const geriAlKontrolBitti = (opNo: number): string => `Emrin kontrol adımı (OP ${opNo}) bitti; yeni parça kontrolden geçemez, adım yeniden açılmaz.`;
// 5098: bitişte kalkan malzeme ayırması boşta duran kadar geri gelir.
export const GERI_AL_AYIRMA: Record<AyirmaSonucu, string> = {
  yok: 'Emir yeniden açıldı.',
  tam: 'Emir yeniden açıldı; malzeme ayırması geri geldi.',
  eksik: 'Emir yeniden açıldı. Malzeme ayırmasının tamamı geri gelmedi, arada başka işe gitti; gerekiyorsa malzemeyi yeniden isteyin.',
};
export const GERI_AL_EMIR_KAPALI = 'İptal edilmiş ya da arşivdeki emrin adımı yeniden açılmaz.';
export const GERI_AL_TERMINALDEN_DEGIL = 'Bu adım terminalden bitirilmedi; yeniden açılmaz.';
export const GERI_AL_HURDAYLA_KAPANDI = 'Bu hatalı parçanın hepsi hurda sayılıp kapandı; adım yeniden açılmaz. Parça kurtulduysa planlamaya bildirin.';
// SmartES panelinde eski numara seçilmiştir: parça ayrılan iştedir, burada sayılsa ürün ve hammadde iki kez yazılırdı (5439).
// Eski numarada bekleyen satır, parçası kendi işinde sayıldıktan sonra kendiliğinden yazılmaz: aynı parça mı, yeni üretim mi kişi bilir.
export const smartesKoldaSayildi = (nolar: readonly string[]): string => `Bu adımın kalan parçası ${nolar.join(', ')} numaralı işte sayıldı; aynı parçaysa bu satırı reddedin.`;
export const smartesKolNumarasi = (nolar: readonly string[]): string => `Bu adımın kalan parçası ${nolar.join(', ')} numaralı işte; SmartES’te o iş emrini açıp orada sayın.`;
export const geriAlTamam = (hedef: number): string => `Bu adım hedefini (${hedef} adet) tamamladı; devam edilecek eksik yok.`;
export const geriAlTelafi = (emirNo: string): string => `Eksik adet için telafi emri açık (${emirNo}); adım yeniden açılırsa parça iki kez üretilir.`;
export const geriAlSonrakiBitti = (opNo: number): string => `OP ${opNo} bitmiş; yeni parçalar oradan geçecekse onu da yeniden açın.`;
export function bitisiGeriAlIhlali(
  emir: { durum: EmirDurumu; arsiv: boolean }, adim: { durum: string }, sayi: { hedef: number; sayilan: number } | null, kapanis: GeriAlinanKapanis | null = null,
): string | null {
  if (emir.arsiv || emir.durum === 'iptal' || emir.durum === 'taslak') return GERI_AL_EMIR_KAPALI;
  if (adim.durum !== 'tamam') return GERI_AL_BITMEDI;
  if (sayi !== null && sayi.sayilan >= sayi.hedef) return geriAlTamam(sayi.hedef);
  if (kapanis === null) return null;
  if (kapanis.onayVar) return GERI_AL_KAPANIS_ONAYLI;
  if (kapanis.elleKapandi) return GERI_AL_ELLE_KAPANDI;
  return kapanis.bitenKontrolOpNo === null ? null : geriAlKontrolBitti(kapanis.bitenKontrolOpNo);
}
// 5623: "Ayrı ilerler" denmiş parti öteki dalın parçasını üst işten alır. Üst işte birleşmeden önce gelen, partinin bölündüğü operasyona varmayan
// ve yol üstündeki partilerin yapmadığı operasyonlar öteki daldır. Birleşme ve sonrası, ancak öteki dal sonradan yeniden açılmışsa sayılır: düzeltme sırayla ilerler.
interface EksikDalEmri { id: number; ustId: number | null; no: string; bolunmeSira: number | null; adet: number; durum: string; arsiv: boolean; birlesti: boolean; birlesmeOpNo: number | null; telafili: boolean; hurdaKolu: boolean; sonSaglam: number }
interface EksikDalAdimi { id: number; emirId: number; opNo: number; sira: number; tur: string; durum: string; dal: string | null; saglam: number; bekleyen: number; hurda: number; onceki: readonly number[]; acilmis: boolean }
export interface DalAdayi { emirId: number; adim: EksikDalAdimi; oncekiler: ReadonlySet<number>; partiler: string[]; gelebilecek: number | null; aileEksigi: number | null }
export function eksikDalAdaylari(kollar: readonly { id: number; opNo: number }[], emirler: readonly EksikDalEmri[], adimlar: readonly EksikDalAdimi[]): DalAdayi[] {
  const emir = new Map(emirler.map((e) => [e.id, e])), adim = new Map(adimlar.map((a) => [a.id, a]));
  const cocuklar = grupla(emirler, (e) => e.ustId), adimlari = grupla(adimlar, (a) => a.emirId);
  const once = new Map<number, ReadonlySet<number>>();
  const oncekiler = (id: number): ReadonlySet<number> => {
    let s = once.get(id);
    if (s === undefined) { s = new Set((adim.get(id)?.onceki ?? []).flatMap((o) => [o, ...oncekiler(o)])); once.set(id, s); }
    return s;
  };
  const hurda = (l: readonly EksikDalAdimi[]): number => l.reduce((n, a) => n + a.hurda, 0);
  const altlar = (id: number): EksikDalEmri[] => (cocuklar.get(id) ?? []).filter((c) => c.durum !== 'iptal' && !c.hurdaKolu);
  const oncekiHurda = (e: EksikDalEmri, opNo: number): number => { const l = adimlari.get(e.id) ?? [], b = l.find((a) => a.opNo === opNo); return hurda(b === undefined ? l : l.filter((a) => a.sira < b.sira)); };
  // Partinin (ve partilerinin) birleşmeye getirebileceği parça.
  const partiden = (e: EksikDalEmri, opNo: number): number => e.adet - oncekiHurda(e, opNo) + altlar(e.id).filter((c) => !c.birlesti).reduce((n, c) => n + partiden(c, opNo), 0);
  const partininHurdasi = (e: EksikDalEmri, opNo: number): number => oncekiHurda(e, opNo) + altlar(e.id).filter((c) => !c.birlesti).reduce((n, c) => n + partininHurdasi(c, opNo), 0);
  // Üst işin kendi dalından ve partilerinden birleşmeye gelebilecek parça: öteki daldan fazlası istenmez. Kendi dalında son biten operasyonun sağlamı,
  // ondan sonra ayrılanlarla birlikte; açık operasyonların ve o sağlamın
  // içinden sonra ayrılmış partinin hurdası düşülür. Kendi dalı daha bitmemişse işin adedi.
  const gelebilecek = (ata: EksikDalEmri, kendiDal: readonly EksikDalAdimi[], opNo: number): number => {
    const biten = kendiDal.filter((a) => a.durum === 'tamam').at(-1), sira = biten?.sira ?? 0, atanin = adimlari.get(ata.id) ?? [];
    const sonra = altlar(ata.id).filter((c) => (biten === undefined || (c.bolunmeSira ?? 0) <= sira) && (!c.birlesti || (atanin.find((a) => a.opNo === c.birlesmeOpNo)?.sira ?? 0) > sira));
    const icinden = altlar(ata.id).filter((c) => biten !== undefined && !c.birlesti && (c.bolunmeSira ?? 0) > sira);
    return (biten === undefined ? ata.adet : biten.saglam + biten.bekleyen) - hurda(kendiDal.filter((a) => a.sira > sira)) + sonra.reduce((n, c) => n + partiden(c, opNo), 0) - icinden.reduce((n, c) => n + partininHurdasi(c, opNo), 0);
  };
  // İş ve bütün partileri bittiyse, gelebilecek parçadan son operasyonda sağlam çıkmayan; birleşme ve sonrasının hurdası eksik değildir. Sürüyorsa null.
  const aileEksigi = (ata: EksikDalEmri, gelen: number, opNo: number): number | null => {
    let eksik = gelen;
    for (const yigin = [ata]; yigin.length > 0;) {
      const e = yigin.pop()!;
      if (e.durum !== 'bitti') return null;
      const l = adimlari.get(e.id) ?? [], b = l.find((a) => a.opNo === opNo);
      eksik -= e.sonSaglam + (b === undefined ? 0 : hurda(l.filter((a) => a.sira >= b.sira)));
      yigin.push(...altlar(e.id).filter((c) => !c.birlesti));
    }
    return eksik;
  };
  const sonuc = new Map<number, DalAdayi>();
  for (const kol of kollar) {
    const yapilan = new Set((adimlari.get(kol.id) ?? []).map((a) => a.opNo));
    for (let alt = emir.get(kol.id), ata = alt?.ustId == null ? undefined : emir.get(alt.ustId); alt !== undefined && ata !== undefined; alt = ata, ata = ata.ustId === null ? undefined : emir.get(ata.ustId)) {
      const atanin = adimlari.get(ata.id) ?? [], birlesme = atanin.find((a) => a.tur === 'rota' && a.opNo === kol.opNo), bolunen = atanin.find((a) => a.sira === alt!.bolunmeSira);
      if (birlesme !== undefined && ata.durum !== 'iptal' && !ata.arsiv && !ata.telafili) {
        const kendi = bolunen === undefined ? new Set<number>() : new Set([bolunen.id, ...oncekiler(bolunen.id)]);
        const oteki = atanin.filter((a) => oncekiler(birlesme.id).has(a.id) && !kendi.has(a.id) && !yapilan.has(a.opNo));
        const ortak = oteki.some((a) => a.acilmis) ? atanin.filter((a) => a.id === birlesme.id || oncekiler(a.id).has(birlesme.id)) : [];
        const gelen = gelebilecek(ata, atanin.filter((a) => oncekiler(birlesme.id).has(a.id) && !oteki.includes(a)), kol.opNo), eksigi = aileEksigi(ata, gelen, kol.opNo);
        for (const a of [...oteki, ...ortak]) {
          if (a.tur !== 'rota' || a.durum !== 'tamam') continue;
          const aday = sonuc.get(a.id) ?? { emirId: ata.id, adim: a, oncekiler: oncekiler(a.id), partiler: [], gelebilecek: oteki.includes(a) ? gelen : null, aileEksigi: eksigi };
          aday.partiler.push(emir.get(kol.id)!.no);
          sonuc.set(a.id, aday);
        }
      }
      for (const a of atanin) yapilan.add(a.opNo);
    }
  }
  return [...sonuc.values()];
}
// Gerekenden az sayılmış operasyonlardan ilki. Öncesinde eksik operasyon varsa sıra ona gelir; iki ayrı dalda eksik varsa ikisi de döner. gereken: çıkabilecek sağlam;
// hurda eksik sayılmaz. İş bütünüyle bittiyse eksik, son operasyonda eksik kalan adedi aşmaz; orada eksik yoksa ürün tamdır.
export interface EksikDal { isEmriId: number; emirId: number; opNo: number; sayilan: number; gereken: number; eksik: number; partiler: string[] }
export function eksikDallar(adaylar: readonly DalAdayi[], hedefler: ReadonlyMap<number, number>): EksikDal[] {
  const eksikler = adaylar.flatMap((d): (EksikDal & { oncekiler: ReadonlySet<number> })[] => {
    const { id, opNo, saglam, bekleyen, hurda } = d.adim, gereken = Math.min((hedefler.get(id) ?? 0) - hurda, d.gelebilecek ?? Infinity), sayilan = saglam + bekleyen;
    const eksik = Math.min(gereken - sayilan, d.aileEksigi ?? Infinity);
    return eksik <= 0 ? [] : [{ isEmriId: id, emirId: d.emirId, opNo, sayilan, gereken, eksik, partiler: [...d.partiler].sort((a, b) => a.localeCompare(b, 'tr')), oncekiler: d.oncekiler }];
  });
  const idler = eksikler.map((e) => e.isEmriId);
  return eksikler.filter((e) => !idler.some((o) => e.oncekiler.has(o))).map(({ oncekiler: _, ...e }) => e);
}
export const ROTASIZ_EMIR_KAPALI = 'Rotasız üretim emri ayarlardan kapalı: emri Reçete ve Rota\'dan açın.';


export const acmaIstasyonIhlali = (durum: IstasyonDurumu): string | null => {
  if (durum === 'yok') return ISTASYON_YOK;
  return durum === 'pasif' ? ISTASYON_PASIF_ACMA : null;
};

// Emrin istasyonu sonradan silinemez (yabancı anahtar); yine de 'yok' sessizce geçmez.
export const baslatmaIstasyonIhlali = (durum: IstasyonDurumu): string | null => {
  if (durum === 'yok') return ISTASYON_YOK;
  return durum === 'pasif' ? ISTASYON_PASIF_BASLATMA : null;
};

// Yerde (makine ya da makinesiz istasyon yeri) açık kullanım varsa başlatma reddedilir; kilit yerdedir, kişide değil. Aynı emrin başka
// adımı yeri tutuyorsa yer doludur (paralel adım, 639); adım bilinmiyorsa aynı emir aynı iş sayılır.
export const makineDoluIhlali = (
  acikEmirId: number | null, emirId: number, makineli = true, acikIsEmriId: number | null = null, isEmriId: number | null = null,
): string | null => {
  if (acikEmirId === null) return null;
  if (acikEmirId === emirId && (acikIsEmriId === null || isEmriId === null || acikIsEmriId === isEmriId)) return MAKINEDE_AYNI_IS;
  return makineli ? MAKINE_DOLU : ISTASYON_DOLU;
};

// 4851: tezgâhı SmartES'in başlattığı iş tutuyor; o iş durdurulamaz, onayla yalnız tezgâhtan ayrılır.
export const MAKINEDE_SMARTES_ISI = 'SmartES bu tezgâhta başka bir iş gösteriyor.';

// 4274: geçmişe elle girilen çalışma aynı makinede kayıtlı başka çalışmayla üst üste binemez.
export const elleAralikCakismasi = (makineAd: string | null, emirNo: string, baslama: string): string =>
  `${makineAd ?? 'Bu istasyon'} girilen aralıkta başka bir işte çalışıyor: ${emirNo} (başlangıç ${baslama}). Aralığı değiştirin.`;

// 393 d: operatör planınkinden başka makine seçebilir; seçtiği makinede başka emre ayrılmış, önümüzdeki 4 saat içinde başlayan ve henüz
// başlamamış bir iş varsa başlatamaz (o emrin yeri korunur). Ayrım canlı plandandır; aynı emrin adımı ayrım sayılmaz.
export const MAKINE_AYRIM_UFKU_DK = 240;
export interface MakineAyrimi {
  makineId: number;
  uretimEmriId: number;
  emirNo: string;
  opNo: number;
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
  baslangic: string;
}
export const ilkAyrim = (ayrimlar: readonly MakineAyrimi[], emirId: number, secilen: readonly number[], atanan: number | null): MakineAyrimi | null =>
  ayrimlar.filter((a) => a.makineId !== atanan && secilen.includes(a.makineId) && a.durum === 'bekliyor' && a.uretimEmriId !== emirId)
    .sort((x, y) => Date.parse(x.baslangic) - Date.parse(y.baslangic))[0] ?? null;
export const makineAyrildiMetni = (makine: string, a: Pick<MakineAyrimi, 'emirNo' | 'opNo'>, saat: string, planMakinesi: string | null): string =>
  `${makine} önümüzdeki ${MAKINE_AYRIM_UFKU_DK / 60} saat için başka işe ayrılmış: ${a.emirNo} op ${a.opNo}, başlangıç ${saat}. `
  + `Bu işi ${planMakinesi === null ? 'planlanan makinede' : `planlanan makinede (${planMakinesi})`} başlatın ya da planlamacıdan planı taşımasını isteyin.`;

// Seçilmeyen makine iş emrinin makinesidir; o da yoksa iş makinesiz çalışır.
export const calisilacakMakineler = (secilen: readonly number[] | undefined, atanmis: number | null): number[] => {
  if (secilen !== undefined) return [...secilen];
  return atanmis === null ? [] : [atanmis];
};

export const BASLAMAMIS_EMIR = 'Yalnız başlamış emirde sayım ve duruş işlemi yapılır.';
export const DURUSTA_SAYIM = 'Duruşta sayım yapılamaz; önce devam edin.';
export const SMARTES_ISTASYONU_SAYIMI = 'Bu istasyonda sağlam adet SmartES’ten gelir; terminalden sayılmaz.';
// 3760: SmartES'ten üretilen makinede (ya da bütün makineleri SmartES'te olan istasyonda) iş hareketi, sayım, hurda ve duruş yalnız SmartES'ten gelir.
export const SMARTES_URETIMI = 'Bu makinede üretim SmartES’ten gelir; başlat, bitir, sayım, hurda ve duruş SmartES’ten girilir.';
// 4248 K2: üretim kaynağı istasyon ya da makine başına Terminal, SmartES ve Elle'den seçilir ('ikisi' = Terminal + SmartES, 'yok' = yalnız
// elle). Terminal + SmartES'te çalışmanın sahibi onu başlatan kaynaktır; öteki kaynağın komutu o çalışmada reddedilir (sahip bilinmiyorsa
// bugünkü kural). Komutun gelen kaynağı: SmartES aktarımı, terminal ya da Üretim akışındaki elle giriş.
export type SayimKanali = 'terminal' | 'smartes' | 'elle';
export interface EtkinUretimKaynagi { kaynak: 'terminal' | 'smartes' | 'ikisi' | 'yok'; elle: boolean }
export const TERMINAL_KAYNAK = 'Bu makinede terminal üretim kaynağı değil; giriş Kayıtlar sayfasından elle yapılır (İstasyonlar > Üretim kaynağı).';
export const ELLE_KAYNAK = 'Bu makinede elle giriş kapalı (İstasyonlar > Üretim kaynağı).';
const KANAL_ADI: Record<SayimKanali, string> = { terminal: 'terminal', smartes: 'SmartES', elle: 'elle giriş' };
export const sahipReddiMetni = (sahip: SayimKanali): string =>
  `Bu çalışmayı ${KANAL_ADI[sahip]} başlattı; sayım, duruş ve bitiş de ${KANAL_ADI[sahip]} ile girilir.`;
export function kaynakReddi(etkin: EtkinUretimKaynagi, gelen: SayimKanali, sahip: SayimKanali | null): string | null {
  if (gelen === 'elle' && !etkin.elle) return ELLE_KAYNAK;
  if (gelen === 'terminal' && etkin.kaynak === 'yok') return TERMINAL_KAYNAK;
  if (etkin.kaynak === 'ikisi' && sahip !== null && sahip !== gelen) return sahipReddiMetni(sahip);
  return null;
}
// 4623 A: tezgâhtan gelen adet onayı, duruş sorusu ve Doğrudan kip yalnız terminalin sayabildiği çalışmada açıktır. Karar makinenin
// etkin kaynağı ve çalışmanın sahibiyle verilir (SmartES'in makineyi okuması tek başına kapatmaz). Sahip kuralı kaynakReddi'dir; Terminal +
// SmartES'te sahibi bilinmeyen çalışma tezgâhtan yazılmaz (hangi kanalın sayacağı belli değil).
export const TEZGAH_SMARTES_BASLATTI = 'Bu işi SmartES başlattı; adet ve duruş SmartES’ten gelir.';
export const TEZGAH_SAHIP_BILINMIYOR = 'Bu çalışmayı kimin başlattığı bilinmiyor; tezgâh adedi ve duruş sorusu kapalı.';
export function tezgahKaynakReddi(etkin: EtkinUretimKaynagi, sahip: SayimKanali | null): string | null {
  if (etkin.kaynak === 'smartes') return SMARTES_URETIMI;
  if (etkin.kaynak === 'ikisi' && sahip === null) return TEZGAH_SAHIP_BILINMIYOR;
  if (etkin.kaynak === 'ikisi' && sahip === 'smartes') return TEZGAH_SMARTES_BASLATTI;
  return kaynakReddi(etkin, 'terminal', sahip);
}
export const CALISAN_DEGIL_DURAKLAT = 'Yalnız çalışan iş duraklatılır.';
// 3784: Üretim Hazırlık'ın saha ataması bağlayıcıdır; hedef dışında başlatma ve devam reddedilir.
export const atamaDisiMetni = (hedef: string): string => `Üretim bu işi ${hedef} için verdi; iş yalnız orada başlar ve sürer.`;
export const ATAMA_DURUSTA = 'İş duruşta; başka yere vermeden önce duruşu kapatın.';
export const DURMUS_DURDUR = 'İş zaten durmuş.';
export const CALISAN_DEVAM = 'İş zaten çalışıyor; devam edilecek bir duruş yok.';
export const SAGLAM_EKSIYE_INER = 'Sağlam adet sıfırın altına inemez.';
export const HURDA_EKSIYE_INER = 'Hurda adet sıfırın altına inemez.';
export const DURUS_NEDENI_YOK = 'Duruş nedeni bulunamadı.';
export const DURUS_NEDENI_PASIF = 'Duruş nedeni pasif; aktif bir neden seçin.';
export const HURDA_NEDENI_YOK = 'Hurda nedeni bulunamadı.';
export const HURDA_NEDENI_PASIF = 'Hurda nedeni pasif; aktif bir neden seçin.';

// Çalışma durumu son olaydan türer: olay yoksa ya da son olay devamsa iş çalışıyordur.
export function calismaDurumu(sonOlay: 'duraklat' | 'durdur' | 'devam' | null): CalismaDurumu {
  if (sonOlay === 'duraklat') return 'durakli';
  return sonOlay === 'durdur' ? 'durdu' : 'calisiyor';
}

// Sayım çalışırken ve duraklıyken serbest, durmuşken kapalıdır.
export function sayimIhlali(durum: EmirDurumu, calisma: CalismaDurumu): string | null {
  if (durum !== 'basladi') return BASLAMAMIS_EMIR;
  return calisma === 'durdu' ? DURUSTA_SAYIM : null;
}

export function duraklatmaIhlali(durum: EmirDurumu, calisma: CalismaDurumu): string | null {
  if (durum !== 'basladi') return BASLAMAMIS_EMIR;
  return calisma === 'calisiyor' ? null : CALISAN_DEGIL_DURAKLAT;
}

// Yalnız çalışırken durdurulur (duraklamış emir önce devam eder: durdurmak kilit alırdı); neden denetimi ayrıdır (nedenIhlali).
export function durdurmaIhlali(durum: EmirDurumu, calisma: CalismaDurumu): string | null {
  if (durum !== 'basladi') return BASLAMAMIS_EMIR;
  if (calisma === 'durdu') return DURMUS_DURDUR;
  return calisma === 'durakli' ? DURAKLI_DURDUR : null;
}

export function devamIhlali(durum: EmirDurumu, calisma: CalismaDurumu): string | null {
  if (durum !== 'basladi') return BASLAMAMIS_EMIR;
  return calisma === 'calisiyor' ? CALISAN_DEVAM : null;
}

// Sağlam toplam sıfırın altına inemez; emir adedini aşabilir (emir adedi üst sınır değildir; adımda giren adet sınırdır, #31).
export const saglamToplamIhlali = (mevcut: number, fark: number): string | null =>
  mevcut + fark < 0 ? SAGLAM_EKSIYE_INER : null;

// Denetim #31: bir adımın sağlamı (karar bekleyen dahil) o adıma girenden fazla olamaz. Giren, önceki adımın sağlamı ve bu adımda
// katılan kollar, aynı sırada bölünenler düşülür (fason gidişiyle aynı hesap). İlk adımda giren bilinmez (null): üst sınır yoktur.
export const ADIM_GIRDI_ASIMI = 'Adımın sağlamı bu adıma giren adedi aşamaz.';
export const adimGirdiAsimiIhlali = (giren: number | null, mevcut: number, fark: number): string | null =>
  giren !== null && fark > 0 && mevcut + fark > giren ? ADIM_GIRDI_ASIMI : null;

// UE-HD-1 (kart #1194): hurda düzeltmesi (eksi adet) toplam hurdayı sıfırın altına indiremez.
export const hurdaToplamIhlali = (mevcut: number, fark: number): string | null =>
  mevcut + fark < 0 ? HURDA_EKSIYE_INER : null;

interface Neden { aktif: boolean }

export function durusNedeniIhlali(neden: Neden | null): string | null {
  if (neden === null) return DURUS_NEDENI_YOK;
  return neden.aktif ? null : DURUS_NEDENI_PASIF;
}

export function hurdaNedeniIhlali(neden: Neden | null): string | null {
  if (neden === null) return HURDA_NEDENI_YOK;
  return neden.aktif ? null : HURDA_NEDENI_PASIF;
}

// Sayaç int4'te tutulur (emrin sağlam adedi de); aşan istek 500 değil anlamlı ret alır.
export const AZAMI_TOPLAM = 2147483647;
export const TOPLAM_ASIMI = 'Sayaç üst sınırı aşılır; bu adet eklenemez.';
export const toplamAsimiIhlali = (mevcut: number, fark: number): string | null =>
  mevcut + fark > AZAMI_TOPLAM ? TOPLAM_ASIMI : null;

export const ADIM_YOK = 'Adım bu emirde bulunamadı.';
// 3338-4 a: atlama kaydı tek iş emrinin talimatıdır; iş emrine bağlı olmayan eski adım atlanamaz.
export const ATLAMA_TEK_IS_EMRI = 'Atlanan maddeler aynı iş emrinin talimatı olmalı.';
export const atlamaIhlali = (adimlar: readonly { isEmriId: number | null }[]): string | null => {
  const isEmirleri = new Set(adimlar.map((a) => a.isEmriId));
  return isEmirleri.size === 1 && !isEmirleri.has(null) ? null : ATLAMA_TEK_IS_EMRI;
};
// Madde başka operasyonunsa hangisinin olduğu söylenir: operatör yanlış listeye değil, doğru istasyona yönelir.
export const baskaOperasyonunMaddesi = (op: { opNo: number; ad: string }): string =>
  `Bu madde OP ${op.opNo} ${op.ad} operasyonunun; o operasyonun ekranından işaretlenir.`;
export const ADIM_BASLAMAMIS = 'Adımlar yalnız başlamış emirde işaretlenir.';
export const ON_HAZIRLIK_KAPALI = 'Ön hazırlık adımları yalnız planlı ya da başlamış emirde işaretlenir.';
export const HAZIRLIK_AYARSIZ = 'Üretim hazırlığı adımları ayar başlayınca işaretlenir.';

// Adım işaretleme çalışma durumundan bağımsızdır (çalışırken, duraklıyken, durmuşken). Üretim adımı yalnız başlamış emirde.
// Ön hazırlık başka iş sürerken yapılır: planlı emirde de işaretlenir, emrin durumu değişmez (2098-2 teyit).
// Üretim hazırlığı ayarda yapılır ve ayar emri başlatmaz: planlı emirde ayar açılmışsa işaretlenir (2098-10).
export const adimIhlali = (durum: EmirDurumu, asama: TalimatAsamasi = 'uretim', ayarVar = false): string | null => {
  if (durum === 'basladi') return null;
  if (asama === 'on_hazirlik') return durum === 'planli' ? null : ON_HAZIRLIK_KAPALI;
  if (asama === 'hazirlik' && durum === 'planli') return ayarVar ? null : HAZIRLIK_AYARSIZ;
  return ADIM_BASLAMAMIS;
};

// Operasyonu belli maddede izin operasyonun durumundan okunur: emir iki operasyon arasında "planlı" görünür, biten operasyonun "Bitince"
// maddesi o anda işaretlenir; başlamamış operasyonunki emir başka operasyonla sürerken açılmaz. Kapanmış emirde emrin durumu geçerlidir.
export const talimatDurumu = (emir: EmirDurumu, isEmri: IsEmriDurumu): EmirDurumu => {
  if (emir !== 'planli' && emir !== 'basladi') return emir;
  if (isEmri === 'iptal') return 'iptal';
  return isEmri === 'bekliyor' ? 'planli' : 'basladi';
};

export const NOT_ROTASIZ = 'Adım notu yalnız rotalı emirde bırakılır.';
export const NOT_KAPALI = 'Adım notu yalnız açık emirde bırakılır.';
export const adimNotuIhlali = (durum: EmirDurumu, rotali: boolean): string | null => {
  if (!rotali) return NOT_ROTASIZ;
  return durum === 'planli' || durum === 'basladi' ? null : NOT_KAPALI;
};

// Aynı duruma yeniden ayarlama olay yazmaz: çift dokunuş defteri kirletmez.
export const adimDegisiyorMu = (suAnTamam: boolean, istenen: boolean): boolean => suAnTamam !== istenen;

/* ---------------- iş emirli üretim emri (K1, K3; kart #262) ---------------- */

export type IsEmriDurumu = 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
export type IsEmriKaynakTuru = 'makine' | 'kisi' | 'fason';

export const ISTASYONSUZ_ADIM = 'Sıradaki iş emrinin kaynağı yok (tezgahsız) ya da fason; plan kaynak atayınca başlatılır.';
export const ISTASYONSUZ_KISI = 'Kişiye atanan adımın istasyonu yok ve başlatanın da istasyon ataması yok; önce kişiye istasyon atanır.';
export const IS_EMRI_YOK = 'İş emri bulunamadı.';

// 1890 a: kişiye atanan adımın istasyonu emir açılırken kişinin o günkü atamasından gelir; atama yoksa boş kalır. Böyle bekleyen
// adım terminalde başlatanın o günkü istasyonunda başlar.
export function baslatanIstasyonuGerekirMi(a: { durum: IsEmriDurumu; kisiId: number | null; makineId: number | null; fasonFirmaId: number | null; istasyonId: number | null }): boolean {
  return a.durum === 'bekliyor' && a.istasyonId === null && a.kisiId !== null && a.makineId === null && a.fasonFirmaId === null;
}
export const IS_EMIRSIZ = 'Üretim emrinde en az bir iş emri olmalı.';
export const OP_YINELENDI = 'Aynı operasyon numarası iki iş emrinde olamaz.';
export const SIRA_YINELENDI = 'Aynı sıra iki iş emrinde olamaz.';
export const FIRMASIZ_KAYNAKLI = 'Firması seçilmemiş fason adımın kaynağı olmaz.';
export const FASON_TERMINSIZ = 'Fason iş emrinin termin günü olmalı; süresi olmaz.';
export const TERMIN_FASON_DISI = 'Termin günü yalnız fason ve dış kontrol iş emrinde olur.';
export const KONTROL_DISI_KAYNAKLI = 'Dış kontrol iş emrinde kaynak ve süre olmaz; yalnız gün girilir.';
// 4298 (Risk r1): dış kontrol fason dönüşünün kararıyla ya da kaynağında muayene onayıyla kapanır; ikisi de tek öncül fasonu arar.
export const KONTROL_DISI_ONCULSUZ = 'Dış kontrol iş emri yalnız fason iş emrinin hemen ardında olur (tek öncülü fason).';
export const DEVIR_TUTARSIZ = 'Devir adedi yalnız akışlı iş emrinde ve sıfırdan büyük olur.';
export const TESLIM_ONCE = 'Teslim başlangıçtan önce olamaz.';
export const PLANA_AL_DURUMU = 'Yalnız taslak emir plana alınır.';
export const ADIMLI_IPTAL_DURUMU = 'Yalnız hiç iş emri başlamamış taslak ya da planlı emir iptal edilir.';
export const ADIMLI_IPTAL_KOLLU = 'Açık kolu olan emir iptal edilmez; önce kolları birleştirin ya da iptal edin.';
export const ACIK_DEGIL = 'Bitmiş, iptal edilmiş ya da arşivdeki emir değişmez.';
export const SIPARIS_SATIRI_YOK = 'Sipariş satırı bulunamadı.';
export const SIPARIS_SATIRI_PROJESIZ = 'Sipariş satırına bağlanan emir, o siparişten açılmış bir projeye bağlı olmalı.';
export const SIPARIS_SATIRI_PROJE_DISI = 'Sipariş satırı emrin projesinin siparişine ait değil.';
export const SIPARIS_SATIRI_ONAYSIZ = 'Yalnız onaylı siparişin satırına emir bağlanır.';
export const SIPARIS_SATIRI_MALZEME = 'Sipariş satırının malzemesi emrin malzemesiyle aynı olmalı.';
export const PROJE_ZORUNLU = 'Üretim emri bir projeyle açılmalı.';
export const PROJE_GECERSIZ = 'Proje bulunamadı ya da aktif değil.';
export const SIPARIS_SATIRI_SECILMELI = 'Projenin siparişinde bu malzemenin birden çok satırı var; sipariş satırı seçilmeli.';
// 224: müşteriye giden emir projeyle açılır, plan bedeli ve proje maliyeti sipariş satırından okunur. Stoğa üretim, rework ve bakım-deneme
// emrinin müşterisi yoktur.
export const PROJESIZ_ACILABILEN_TURLER: readonly string[] = ['stok', 'rework', 'bakim_deneme'];
export const projeZorunluMu = (emirTuru: string): boolean => !PROJESIZ_ACILABILEN_TURLER.includes(emirTuru);
export const ONCELIK_BASLAMIS = 'Yalnız başlamamış (taslak ya da planlı) emrin önceliği doğrudan değişir.';
export const KAYNAK_BEKLEYENDE = 'Yalnız bekleyen iş emrinin kaynağı değişir.';
export const FASON_KAYNAGI_SABIT = 'Fason iş emrinin kaynağı rotadan gelir; plan ya da ekran makine ya da kişi atayamaz.';
export const KAYNAK_YOK = 'Kaynak bulunamadı ya da pasif.';
// 2874: firması seçilmemiş fason adım da fasondur (operatörle başlamaz, planda iç adım sayılmaz); gidiş, dönüş ve belge firma ister.
export const fasonMu = (a: { fasonFirmaId: number | null; fasonFirmasiz?: boolean }): boolean => a.fasonFirmaId !== null || a.fasonFirmasiz === true;
export const FASON_FIRMA_BEKLENIYOR = 'Firma bekleniyor: bu fason adımın firması seçilmeden gidiş, dönüş ve dış işlem emri yazılmaz.';
export const FASON_DEGIL = 'Bu iş emri fason değil; gidiş ve dönüş yalnız fason iş emrinde yazılır.';
export const FASON_SIRASI_DEGIL = 'Önceki adım başlamadan fasona gönderilmez; önce sayılmış sağlam parça olmalı.';
// 4668 D2: Üretim akışında sıra engelinin metni (Uyarıyla geç onayında görünür).
// 4668 D3: firması seçilmemiş adımda gidiş ve dış işlem emri iletisi nedeni söyler: adım için verilmiş siparişin tedarikçisi kayıtlı firma
// değilse adıyla. Üretim akışı satırdan seçtirir; öteki ekranlar (Okut, Dış operasyonlar, sevkiyat, dış işlem emri) emrin adımına ya da siparişe.
export function firmaBekleniyorMetni(sp: { siparisNo: string | null; firmaId: number | null; tedarikciAdi: string | null } | null | undefined, yer: 'satir' | 'diger'): string {
  const kayitsiz = sp === null || sp === undefined || sp.firmaId !== null ? ''
    : ` ${sp.siparisNo ?? 'Siparişin'} tedarikçisi${sp.tedarikciAdi === null ? '' : ` '${sp.tedarikciAdi}'`} kayıtlı firma değil.`;
  return `Bu adımın firması yok.${kayitsiz} ${yer === 'satir' ? 'Firmayı bu satırdan seçin.' : 'Firmayı emrin adımından ya da siparişten seçin.'}`;
}
// 4668 D1: Üretim akışında firması seçilmemiş fason adımının firması gidişle aynı işlemde yazılır.
// 4669: kısmi fason (kol ayır + kolu fasona al) iletileri.
export const KISMI_FASON_YETKISI = 'Bir kısmı fasona göndermek emir bölme ve fason yetkisini birlikte ya da plan canlıya alma yetkisini ister.';
export const KISMI_FASON_ZATEN = 'Bu adım zaten fasonda; kalan adet bu adımdan gönderilir.';
// 4669-2 a (kullanıcı 22.12): son adımda reddedilir, bölme kuralı değişmez; ileti yolu gösterir.
export const KISMI_FASON_SON_ADIM = 'Son adımın bir kısmı fasona ayrılamaz. Emri Böl ile partilere ayırın, sonra partinin adımını fasona alın.';
export const GIDIS_FIRMASI_DOLU = 'Bu adımın firması seçilmiş; farklı firma emir ekranındaki üretim yeriyle değiştirilir.';
export const GIDIS_FIRMASI_ISARETSIZ = 'Seçilen firma fason olarak işaretli değil; "Fason olarak işaretle ve kullan" onayı gerekir.';
export const GIDIS_FIRMASI_ISARET_YETKISI = 'Firmayı fason olarak işaretlemek için müşteri-tedarikçi yetkisi gerekir; Müşteri ve Tedarikçi sorumlusundan isteyin.';
export const FASON_SIRA_ENGELI = 'Önceki adım başlamadı; parça önceki adımda sayılmadan fasona gider, önceki adımın istasyonunda eksiye düşer.';
export const FASON_ONCUL_SURUYOR = 'Önceki adım bitmeden fason adımı tamamlanmaz; kalan parça da fasona gidecek.';
export const fasonGonderilecekVar = (kalan: number): string =>
  `Fasona gönderilecek ${String(kalan)} parça var; hepsi gidip dönmeden fason adımı tamamlanmaz.`;
export const FASON_BITTI = 'Bu fason iş emri tamamlandı; gidiş ve dönüş yazılmaz.';
export const FASON_GIDIS_ASIMI = 'Gönderilen toplam, fasona gönderilebilecek adedi aşar.';
export const FASON_BIRLESTIRME_TASINMAZ = 'Bu fason adımı dalları birleştiriyor ama dalların hiçbirinde malzeme tanımlı değil; firmaya geçecek parça bilinmiyor, dönüşü de yazılamaz. Gidiş yazılmadı. Reçetede malzemeyi dalın kendi adımına bağlayın; yeni açılan işte parça firmaya geçer.';
export const FASON_DONUS_ASIMI = 'Dönen toplam, gönderilen adedi aşar.';
export const FASON_DONUSSUZ = 'Fasondan dönüş yazılmadan iş emri tamamlanmaz.';
export const FASON_DISARIDA = 'Fasonda parça var; hepsi dönmeden iş emri tamamlanmaz.';
// 4477: 'karantina' emirde GKK'ya dönen fason kararla biter; karar verilmiş kabulü bitmiş adımda düşüren yazım reddedilir.
export const FASON_KARARLA_BITTI = 'Fason adımı kararla bitti; karar geri alınamaz.';
export const fasonGkkKabulAsimi = (kabul: number, donen: number): string =>
  `GKK kabulü (${String(kabul)}) fasondan dönen sağlamı (${String(donen)}) aşıyor.`;
export const TERMINAL_FASON = 'Fason iş emri operatörle başlamaz; gidiş ve dönüş kaydıyla ilerler.';
export const FIRMA_HATALISI_GKK_DISI = 'Firmada hurda ve Firmadan gelmedi yalnız fason adımının arkasındaki GKK adımında girilir.';
export const FIRMA_HATALISI_ASIMI = 'Firmada hurda ve firmadan gelmeyen toplamı, fasona gönderilen ile dönen arasındaki farkı aşamaz.';

// Sıradaki iş emri bitmemiş ilk iş emridir (sıra numarasıyla); terminal ve plan bunu işler (UE-04, karar S2).
export function siradakiIsEmri<T extends { sira: number; durum: IsEmriDurumu }>(isEmirleri: readonly T[]): T | null {
  return [...isEmirleri].sort((a, b) => a.sira - b.sira).find((a) => a.durum !== 'tamam') ?? null;
}

// Ekranın gösterdiği emir durumu: iş emirli emir adımlar arasında satırda planlıdır (sıradaki istasyonun terminaline düşer),
// ama bir iş emri başladıysa emir üretimdedir.
export function gorunenDurum<D extends string>(durum: D, baslamisIsEmriVar: boolean): D | 'basladi' {
  return durum === 'planli' && baslamisIsEmriVar ? 'basladi' : durum;
}

// Ana sayfa özeti: emir listesinin gösterdiği durumla (gorunenDurum) sayar; açık emir taslak, planlı ya da başladı, geciken yalnız açık emirdir.
export function adimliOzetSay(gruplar: readonly { durum: EmirDurumu; baslamis: boolean; gecikmis: boolean; sayi: number }[]) {
  const ozet = { taslak: 0, planli: 0, basladi: 0, acik: 0, geciken: 0, biten: 0 };
  for (const g of gruplar) {
    const durum = gorunenDurum(g.durum, g.baslamis);
    if (durum === 'bitti') ozet.biten += g.sayi;
    if (durum === 'taslak' || durum === 'planli' || durum === 'basladi') {
      ozet[durum] += g.sayi;
      ozet.acik += g.sayi;
      if (g.gecikmis) ozet.geciken += g.sayi;
    }
  }
  return ozet;
}

// İş emirli emir adımlar arasında satırda yeniden 'planli' olur (sıradaki istasyonda başlatılsın diye). Dışarıya ilk adım başlayınca
// 'basladi' görünür; başlama ilk adımın başlaması, sağlam adet (emir bitmeden) son biten adımın sağlamıdır (deneme H3).
export function adimlardanGorunum<D extends string>(
  e: { durum: D; baslama: string | null; saglamAdet: number | null },
  adimlar: readonly { sira: number; durum: string; baslama: string | null; saglamAdet: number | null }[],
): { durum: D | 'basladi'; baslama: string | null; saglamAdet: number | null } {
  const baslamis = adimlar.filter((a) => a.baslama !== null).map((a) => a.baslama!).sort();
  const sonBiten = adimlar.filter((a) => a.durum === 'tamam').sort((a, b) => b.sira - a.sira)[0];
  return {
    durum: gorunenDurum(e.durum, adimlar.some((a) => a.durum !== 'bekliyor')),
    baslama: e.baslama ?? baslamis[0] ?? null,
    saglamAdet: e.saglamAdet ?? sonBiten?.saglamAdet ?? null,
  };
}

export interface IsEmriGirdisiOzeti {
  sira: number;
  opNo: number;
  kaynakTuru: IsEmriKaynakTuru | null;
  // 2874: firması seçilmemiş fason adım; kaynağı boştur.
  fasonFirmasiz?: boolean;
  ayarSuresiDk: string | null;
  birimSureDk: string | null;
  terminGun: number | null;
  bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz';
  devirAdedi: number | null;
  // 4298: dış kontrol adımı kaynaksız (istasyonsuz da) ve süresizdir; termin günü isteğe bağlıdır.
  kontrolDisi?: boolean;
  istasyonId?: number | null;
  // Adımın öncüllerinin op numaraları (dallı emir); null ya da yok: bir önceki sıra, adımın bağımlılığıyla.
  oncullerOpNo?: readonly number[] | null;
}

// Açılışta iş emirlerinin tutarlılığı; ilk ihlal döner. Tablonun kısıtları aynı kuralları ikinci kez korur.
export function isEmirleriIhlali(isEmirleri: readonly IsEmriGirdisiOzeti[]): string | null {
  if (isEmirleri.length === 0) return IS_EMIRSIZ;
  if (new Set(isEmirleri.map((i) => i.opNo)).size !== isEmirleri.length) return OP_YINELENDI;
  if (new Set(isEmirleri.map((i) => i.sira)).size !== isEmirleri.length) return SIRA_YINELENDI;
  for (const i of isEmirleri) {
    if (i.kontrolDisi === true) {
      if (i.kaynakTuru !== null || (i.istasyonId ?? null) !== null || i.fasonFirmasiz === true || i.ayarSuresiDk !== null || i.birimSureDk !== null) return KONTROL_DISI_KAYNAKLI;
    } else if (i.fasonFirmasiz === true) {
      // Firmasız adımın termini isteğe bağlıdır (rotadaki gibi); boşsa plan varsayılan süreyi kullanır.
      if (i.kaynakTuru !== null) return FIRMASIZ_KAYNAKLI;
      if (i.ayarSuresiDk !== null || i.birimSureDk !== null) return FASON_TERMINSIZ;
    } else if (i.kaynakTuru === 'fason') {
      if (i.terminGun === null || i.ayarSuresiDk !== null || i.birimSureDk !== null) return FASON_TERMINSIZ;
    } else if (i.terminGun !== null) {
      return TERMIN_FASON_DISI;
    }
    if ((i.bagimlilik === 'akisli') !== (i.devirAdedi !== null) || (i.devirAdedi !== null && i.devirAdedi <= 0)) return DEVIR_TUTARSIZ;
  }
  return onculsuzDisKontroller(isEmirleri).length > 0 ? KONTROL_DISI_ONCULSUZ : null;
}

// 4298 (Risk r1): tek öncülü fason olmayan dış kontrol adımlarının op numaraları; karar yolu onları bulamaz, adım kapanmazdı.
type OnculOzeti = Pick<IsEmriGirdisiOzeti, 'sira' | 'opNo' | 'kaynakTuru' | 'fasonFirmasiz' | 'bagimlilik' | 'kontrolDisi' | 'oncullerOpNo'>;
export function onculsuzDisKontroller(isEmirleri: readonly OnculOzeti[]): number[] {
  return isEmirleri.filter((i) => {
    if (i.kontrolDisi !== true) return false;
    const onceki = [...isEmirleri].filter((x) => x.sira < i.sira).sort((a, b) => b.sira - a.sira)[0];
    const onculler = i.oncullerOpNo != null ? isEmirleri.filter((x) => i.oncullerOpNo!.includes(x.opNo))
      : i.bagimlilik === 'bagimsiz' || onceki === undefined ? [] : [onceki];
    const oncul = onculler.length === 1 ? onculler[0] : undefined;
    return oncul === undefined || (oncul.kaynakTuru !== 'fason' && oncul.fasonFirmasiz !== true);
  }).map((i) => i.opNo);
}

export const teslimIhlali = (baslangic: string | null, teslim: string | null): string | null =>
  baslangic !== null && teslim !== null && teslim < baslangic ? TESLIM_ONCE : null;

export const planaAlIhlali = (durum: EmirDurumu, arsiv: boolean): string | null =>
  !arsiv && durum === 'taslak' ? null : PLANA_AL_DURUMU;

// UE-06: emir silinmez; yalnız hiçbir iş emri başlamamış taslak ya da planlı emir iptal edilir. 1883: açık kolu olan emir iptal
// edilmez; kol iptal edilmiş üste bağlı kalırdı.
export function adimliIptalIhlali(durum: EmirDurumu, arsiv: boolean, baslamisIsEmriVar: boolean, acikKolVar: boolean): string | null {
  if (arsiv || baslamisIsEmriVar) return ADIMLI_IPTAL_DURUMU;
  if (durum !== 'taslak' && durum !== 'planli') return ADIMLI_IPTAL_DURUMU;
  return acikKolVar ? ADIMLI_IPTAL_KOLLU : null;
}

// 5489: kararı verilmemiş hatalı parçası olan emir iptal edilmez; iptal emre karar yazılamaz, ayrılan parça ne işe döner ne stoktan düşer.
// Metin parçanın neyi beklediğini söyler: bekleyen öneri ya da imza varken doğrudan karar verilemez.
export interface KararBekleyen { karar: number; oneri: number; imza: number }
export function kararBekleyenIptalIhlali(b: KararBekleyen | undefined): string | null {
  if (b === undefined) return null;
  return [
    ...(b.karar > 0 ? [`Bu partinin ${String(b.karar)} parçası kalite kararı bekliyor; önce Kalite Merkezi'nde karar verin ya da ayırmayı geri alın.`] : []),
    ...(b.oneri > 0 ? [`Bu partinin ${String(b.oneri)} parçası için rework önerisi planlama onayını bekliyor; önce onaylansın ya da öneri geri çekilsin.`] : []),
    ...(b.imza > 0 ? [`Bu partinin ${String(b.imza)} parçasının kararı kurul imzasında; önce imzalansın ya da karar geri çekilsin.`] : []),
  ].join(' ') || null;
}
const bekleyenKararOzeti = (b: KararBekleyen): string => [
  ...(b.karar > 0 ? [`${String(b.karar)} parça kalite kararı`] : []), ...(b.oneri > 0 ? [`${String(b.oneri)} parça rework onayı`] : []),
  ...(b.imza > 0 ? [`${String(b.imza)} parça kurul imzası`] : []),
].join(', ');

// 4677: SmartES emrinin iş kaynağı SmartES'tir: satırları orada kapanmadan CORE'da iptal edilmez, arşive alınmaz. Yazılmamış sayım kapanan
// emre yazılamazdı; önce yazılır ya da reddedilir.
export const SMARTES_ACIK_ILETISI = "Önce SmartES'te iş emrini pasife alın ya da silin; sonraki okumada CORE'da kapanır.";
export const smartesBekleyenSayim = (adet: number): string =>
  `SmartES'ten gelen ${String(adet)} sayım CORE'a yazılmayı bekliyor; önce yazılsın ya da reddedilsin.`;
export function smartesKapanisIhlali(d: { kapali: boolean; bekleyenSayim: number }): string | null {
  if (!d.kapali) return SMARTES_ACIK_ILETISI;
  return d.bekleyenSayim > 0 ? smartesBekleyenSayim(d.bekleyenSayim) : null;
}

// 3576: alt emirleriyle tek seferde iptal. Ağaçtaki her açık düğüm (kök ve bütün alt emirler) bugünkü iptal kuralından geçer, açık kol
// engel sayılmaz (hepsi birlikte iptal olur); biri geçmezse hiçbiri iptal olmaz. Ret metni başlamış alt emirlerin tamamını adlandırır.
export const ZINCIR_LISTE_DEGISTI = 'Alt emir listesi değişti; pencereyi yenileyip yeniden deneyin.';
export interface ZincirDugumu { id: number; emirNo: string; durum: EmirDurumu; arsiv: boolean; baslamis: boolean; kararBekleyen?: KararBekleyen | undefined }
export function zincirIptalIhlali(kok: ZincirDugumu, altlar: readonly ZincirDugumu[]): string | null {
  const kokIhlali = adimliIptalIhlali(kok.durum, kok.arsiv, kok.baslamis, false)
    ?? kararBekleyenIptalIhlali(kok.kararBekleyen);
  if (kokIhlali !== null) return kokIhlali;
  const baslayan = altlar.filter((a) => adimliIptalIhlali(a.durum, a.arsiv, a.baslamis, false) !== null);
  const bekleyen = altlar.flatMap((a) => (a.kararBekleyen === undefined || baslayan.includes(a) ? [] : [`${a.emirNo} (${bekleyenKararOzeti(a.kararBekleyen)})`]));
  return [
    ...(baslayan.length === 0 ? [] : [`${String(baslayan.length)} alt emir başlamış: ${baslayan.map((a) => a.emirNo).join(', ')}. `
      + 'Her birini bitirin ya da emir ayrıntısında "Diğer > Durdur ve arşive al" ile arşive alın, sonra yeniden deneyin. Başlamış alt emir üst emre geri katılamaz.']),
    ...(bekleyen.length === 0 ? [] : [`${String(bekleyen.length)} alt emirde hatalı parça sonuç bekliyor: ${bekleyen.join(', ')}. Önce kararı tamamlansın, sonra yeniden deneyin.`]),
  ].join(' ') || null;
}
// Pencerede görülen liste ile sunucudaki açık ağaç aynı kümedir (sıra önemsiz); kullanıcının görmediği alt emir iptal edilmez.
export const zincirListesiAyni = (gorulen: readonly number[], sunucu: readonly number[]): boolean =>
  gorulen.length === sunucu.length && new Set(gorulen).size === gorulen.length && sunucu.every((id) => gorulen.includes(id));

// 2721: başlamış emir silinmez, arşive alınır: çalışan iş durur, sayılanlar ve tüketim kalır, emir iptal olur ve kapanışı açık kalır.
// Hiç başlamamış emir için iptal yeter; açık kolu olan emir iptal gibi reddedilir. Fasondaki parça engel değil, uyarıdır (2721 2/3 b).
export const ARSIV_DURUMU = 'Yalnız açık (taslak, planlı, başlamış) emir arşive alınır.';
export const ARSIV_BASLAMAMIS = 'Hiç adımı başlamamış emir arşive alınmaz; iptal edin.';
// 4677: SmartES emrinde "iptal edin" yönlendirmesi çıkmaz.
export const ARSIV_BASLAMAMIS_SMARTES = 'Hiç adımı başlamamış emir arşive alınmaz.';
export const ARSIV_FASONDA = 'Fasondaki parçaların dış işlemi açık kalır.';
// 2731 b: kararsız hatalı parça arşivi durdurmaz; arşivde hurda, red ve kabul kararı verilir, rework kapalıdır (iş durmuştur).
export const ARSIV_HATALI_ACIK = (adet: number): string =>
  `${String(adet)} hatalı parça kaydı kararsız; arşivde Kalite Merkezi hurda ya da kabul kararı verir, rework kapalıdır.`;
export const HATALI_ARSIVDE_REWORK = 'Arşivdeki emirde rework kararı verilmez; hurda, red ya da kabul verin.';
export const ARSIV_GIRIS =
  'İptalden farkı: iş durur, sayılanlar ve tüketim kalır, kapanış açık kalır. Tezgahtaki parçaları ve refakat kartlarını amire teslim edin.';
export const ARSIV_YARI_MAMUL = 'Tezgahtaki yarı mamulün emir rezervesi kalkar; parça Stok > Sahipsiz statülü stok listesine düşer.';
// Arşivde firma seçilmez ve tablodan yazılmaz: firması boş kalan parçanın dönüşünü yazacak yer kalmazdı.
export const arsivFirmasizFasonda = (opNo: number, adet: number): string =>
  `OP ${String(opNo)}: firması seçilmeden fasona giden ${String(adet)} parça dönmedi; önce operasyonun firmasını seçin ya da dönüşünü üretim girişi tablosundan yazın.`;
export interface ArsivDurumu {
  durum: EmirDurumu; arsiv: boolean; baslamisAdimVar: boolean; acikKolVar: boolean; smartesKaynakli?: boolean;
}
export function arsivIhlali(d: ArsivDurumu): string | null {
  if (acikEmirIhlali(d.durum, d.arsiv) !== null) return ARSIV_DURUMU;
  if (!d.baslamisAdimVar) return d.smartesKaynakli === true ? ARSIV_BASLAMAMIS_SMARTES : ARSIV_BASLAMAMIS;
  return d.acikKolVar ? ADIMLI_IPTAL_KOLLU : null;
}
// Arşivdeki (iptal ve kapanışı açılmış) emirde fason dönüşü yazılır; hiç başlamamış iptal emrin kapanışı yoktur.
export const arsivdeFasonDonusuAcik = (durum: EmirDurumu, eskiArsiv: boolean, kapanisVar: boolean): boolean =>
  durum === 'iptal' && !eskiArsiv && kapanisVar;
// Önizlemenin cümleleri: ekran yalnız bunları yazar.
export function arsivUyarilari(d: {
  calisan: readonly { opNo: number | null; operator: string | null }[]; saglam: { opNo: number; adet: number } | null; hurda: number; kararBekleyen: number; fasondaAdet: number; hataliAcik: number; acilmamisTelafi: number; reworkOnerisi: number;
}): string[] {
  const l = [ARSIV_GIRIS];
  if (d.acilmamisTelafi > 0) l.push(`${String(d.acilmamisTelafi)} adet için telafi emri açılmadı; arşive alınca açılamaz.`);
  for (const c of d.calisan) l.push(`${c.opNo === null ? 'İş' : `OP ${String(c.opNo)}`} çalışıyor${c.operator === null ? '' : ` (${c.operator})`}: iş terminalden hemen düşer.`);
  if (d.saglam !== null || d.hurda > 0) {
    l.push(`Sayılanlar kalır: sağlam ${d.saglam === null ? 'yok' : `${String(d.saglam.adet)} (OP ${String(d.saglam.opNo)})`}, hurda ${String(d.hurda)}.`);
  }
  if (d.kararBekleyen > 0) l.push(`${String(d.kararBekleyen)} parça kalite kararı bekliyor; karar arşivde de verilir.`);
  if (d.hataliAcik > 0) l.push(ARSIV_HATALI_ACIK(d.hataliAcik));
  if (d.reworkOnerisi > 0) l.push(`${String(d.reworkOnerisi)} rework önerisi düşecek; parça kalite kararına döner.`);
  if (d.fasondaAdet > 0) l.push(ARSIV_FASONDA);
  l.push(ARSIV_YARI_MAMUL);
  return l;
}

// Plan bilgisi (öncelik, başlangıç, teslim) ve kaynak yalnız açık emirde değişir.
// 3396 Risk K-A: emri biten, iptal edilen ya da artık olmayan (silinmiş) hazırlık görevi kapanır; taslak, planlı ve başlamış emrinki sürer.
export const hazirligiKapatanEmir = (durum: EmirDurumu | undefined): boolean => durum === undefined || durum === 'bitti' || durum === 'iptal';

export const acikEmirIhlali = (durum: EmirDurumu, arsiv: boolean): string | null =>
  !arsiv && (durum === 'taslak' || durum === 'planli' || durum === 'basladi') ? null : ACIK_DEGIL;

// 163 a: öncelik plan senaryosu açmadan yalnız başlamamış emirde doğrudan değişir; başlamış emrin sırası atölyede kurulmuştur.
export const oncelikDegisimIhlali = (durum: EmirDurumu, arsiv: boolean): string | null =>
  !arsiv && (durum === 'taslak' || durum === 'planli') ? null : ONCELIK_BASLAMIS;

// UE-TUR (3099): tür yalnız bölünmüş alt emirde ve açık emirde değişir (kapanış maddeleri türe bağlıdır); başlamış emirde de serbesttir.
// Proje isteyen türe yalnız projeli emir geçer (224).
export const TUR_ANA_EMIR = 'Ana emrin türü açılışta seçilir; yalnız partinin ya da kolun türü sonradan değişir.';
export const TUR_PROJESIZ = 'Bu tür proje ister; projesiz emir bu türe geçmez.';

// 3296-2 a: partinin türünün rotası emrinkinden farklıysa parti o rotayla ayrı emir olarak açılır; ancak emirde hiçbir adım başlamadıysa.
// Başlamış emirden ayrılmaz (yanlış adımlarla üretilmez); kol ve ek adım da o rotayla birleşmez.
export const farkliRotaBaslamisIletisi = (turAdi: string): string =>
  `${turAdi} türünün rotası bu emrinkinden farklı ve bu emirde adım başladı; ${turAdi} partisini yeni emir olarak açın.`;
export const farkliRotaKolIletisi = (turAdi: string): string =>
  `${turAdi} türünün rotası bu emrinkinden farklı; kol ya da ek adımla ayrılmaz, ${turAdi} partisini yeni emir olarak açın.`;
export const farkliRotaYururlukteDegilIletisi = (turAdi: string, rotaAdi: string): string =>
  `${turAdi} türünün rotası (${rotaAdi}) yürürlükte değil; parti ayrılmadı.`;
// Risk K1: ana emre stoktan ayrılan malzeme ayrı emre geçmez; bölünürse ana emir artık üretmeyeceği adedin malzemesini tutar.
export const farkliRotaRezerveliIletisi = (turAdi: string): string =>
  `Bu emre stoktan malzeme ayrılmış; ${turAdi} partisi ayrı emir olarak ayrılırsa ayrılan malzeme ana emirde kalır. Önce rezerveyi Stok Merkezi'nde azaltın ya da ${turAdi} partisini yeni emir olarak açın.`;
export function farkliRotaliBolmeIhlali(
  g: { turAdi: string; adimBasladi: boolean; kolVeyaEk: boolean },
): string | null {
  if (g.adimBasladi) return farkliRotaBaslamisIletisi(g.turAdi);
  if (g.kolVeyaEk) return farkliRotaKolIletisi(g.turAdi);
  return null;
}
// 4322 a (Risk x5): telafi yalnız kendi açılış ucundan doğar ve kaynağına bağlıdır; hiçbir emir telafiye ya da telafiden döndürülmez.
export const TUR_TELAFI = 'Telafi türü değişmez; telafi emri hatalı parça kaynağından açılır.';
// 4322 a: telafi açılışı (UE-TF-1..4).
export const TELAFI_IPTAL = 'İptal edilmiş emre telafi açılmaz.';
export const TELAFI_ARSIV = 'Arşivdeki emre telafi açılmaz.';
export const TELAFI_ROTASIZ = 'Kaynak emrin rotası yok; telafi emri aynı rotayla açılır. Emri Üretim Emirleri\'nden elle açın.';
export const TELAFI_ROTA_YURURLUKTE_DEGIL = 'Kaynak emrin rotasının yürürlükte revizyonu yok; önce rotayı yürürlüğe alın.';
export const TELAFI_SMARTES = 'Emri SmartES yönetiyor; telafisi CORE\'da açılmaz. Eksiği için SmartES\'te emir açın ya da emri CORE\'a devralın.';
export const TELAFI_PARTIDE = 'Emir partilere dağıtıldı; partide çıkan hurdanın telafisi partinin sayfasından açılır.';
export const TELAFI_EKSIK_DEGISTI = 'Eksik adet bu sırada değişti; pencereyi kapatıp yeniden bakın.';
export const TELAFI_VAZGECIS_ACILDI = 'Vazgeçilen adedin telafi emri açıldı.';
export const TELAFI_VAZGECIS_DUZELDI = 'Vazgeçilen adedin hurdası düzeltildi.';
export const TELAFI_KAYNAK_DEGISTI = 'Emir bu sırada başka emirle birleşti; sayfayı yenileyip yeniden deneyin.';
export const telafiFazlaIletisi = (onerilen: number): string =>
  `Adet önerilenden (${String(onerilen)}) fazla: hurda ve redle eksik kalandan çok. Onaylayıp yeniden gönderin.`;
// 4923: hurdanın yerine zaten üretilmiş adet. Yalnız emir (ve açık kalan kolları) bitince bilinir; süren emirde sonraki adımlarda ne çıkacağı
// belli değildir, düşülmez.
export const telafiFazlasi = (x: { hurda: number; red: number; bitti: boolean; hedef: number; saglam: number }): number =>
  (x.bitti ? Math.max(0, x.hurda + x.red - Math.max(0, x.hedef - x.saglam)) : 0);
export const telafiOnerisi = (x: { hurda: number; red: number; onceki: number; fazla: number }): number =>
  Math.max(0, x.hurda + x.red - x.fazla - x.onceki);
// "Telafi gerekmiyor" denen adet listeden düşer; yeni hurda onun üstüne eklenir ve yeniden görünür.
export const telafiKalani = (onerilen: number, vazgecilen: number): number => Math.max(0, onerilen - vazgecilen);
// Vazgeçilenin telafisi yine de açılırsa o adet artık vazgeçilmiş değildir; kalmasa sonraki hurdayı örterdi.
export const vazgecistenDusen = (acilan: number, onerilen: number, vazgecilen: number): number =>
  Math.min(Math.max(0, vazgecilen), Math.max(0, acilan - telafiKalani(onerilen, vazgecilen)));
// Hurda sonradan azaltılınca vazgeçilen kayıptan çok kalır; fazlası düşmezse sonraki hurdayı örter. Biten emirde yerine üretilen (fazla) sayılmaz:
// emir geri açılınca kişinin vazgeçtiği adet yeniden sorulmasın.
export const kayiptanFazlaVazgecis = (vazgecilen: number, x: { hurda: number; red: number; onceki: number }): number =>
  Math.max(0, vazgecilen - telafiOnerisi({ ...x, fazla: 0 }));
export const telafiBekler = (k: { siparis: string; miktar: number; sevk: number }): boolean => k.siparis === 'onayli' && k.sevk < k.miktar;

// Bekleyen işlerin sırası: emri bitmiş ve müşterisi bekleyen, geciken, eski.
interface BekleyenIsOzu { emir: { bitti: boolean }; musteriTermini: string | null; gecikti: boolean; bekliyor: string }
export function bekleyenIsSirasi(a: BekleyenIsOzu, b: BekleyenIsOzu): number {
  const once = (x: BekleyenIsOzu): number => Number(x.emir.bitti && x.musteriTermini !== null) * 2 + Number(x.gecikti);
  return once(b) - once(a) || Date.parse(a.bekliyor) - Date.parse(b.bekliyor);
}
// Dağıtılmış ana emir yalnız kendi hurdasının (dağıtımdan önce çıkan) kaynağıdır; kendi eksiği yoksa telafi partilerdedir.
export function telafiEngeli(
  e: { durum: string; arsiv: boolean; kaynakRotaRevizyonId: number | null; smartesYonetiyor?: boolean; ustKayit?: boolean }, onerilen: number,
): string | null {
  if (e.durum === 'iptal') return TELAFI_IPTAL;
  if (e.arsiv) return TELAFI_ARSIV;
  if (e.smartesYonetiyor === true) return TELAFI_SMARTES;
  if (e.kaynakRotaRevizyonId === null) return TELAFI_ROTASIZ;
  return e.ustKayit === true && onerilen === 0 ? TELAFI_PARTIDE : null;
}
// Telafi bir öncelik üstte açılır (1 en yüksek); 1'deki kaynak 1'de kalır.
export const telafiOnceligi = (oncelik: number): number => Math.max(1, oncelik - 1);
// 4322 (Risk n3): telafinin partisi ve kolu telafi kalır; başka türe ayrılan parti telafi sayımından ve kaynağından kopardı.
export const partiTuruIhlali = (anaTur: string, partiTur: string | undefined): string | null =>
  partiTur === undefined || partiTur === anaTur ? null : anaTur === 'telafi' || partiTur === 'telafi' ? TUR_TELAFI : partiTur === 'rework' ? REWORK_TURU_KAPALI : null;
export function turDegisimIhlali(
  e: { durum: EmirDurumu; arsiv: boolean; ustEmirId: number | null; projeId: number | null; emirTuru?: string }, yeniTur: string,
): string | null {
  if (yeniTur === 'telafi' || e.emirTuru === 'telafi') return TUR_TELAFI;
  if (yeniTur === 'rework' && e.emirTuru !== 'rework') return REWORK_TURU_KAPALI;
  if (e.ustEmirId === null) return TUR_ANA_EMIR;
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) return acik;
  return e.projeId === null && projeZorunluMu(yeniTur) ? TUR_PROJESIZ : null;
}

// 176 a, 4020 c: sipariş, proje, emir zinciri. Satır emrin projesinin siparişlerinden birindendir, sipariş onaylıdır, malzeme aynıdır.
export function siparisSatiriIhlali(
  satir: { siparisId: number; siparisDurumu: string; malzemeNo: number } | null, projeSiparisIdleri: readonly number[] | null | undefined, malzemeNo: number,
): string | null {
  if (satir === null) return SIPARIS_SATIRI_YOK;
  if (projeSiparisIdleri === undefined || projeSiparisIdleri === null || projeSiparisIdleri.length === 0) return SIPARIS_SATIRI_PROJESIZ;
  if (!projeSiparisIdleri.includes(satir.siparisId)) return SIPARIS_SATIRI_PROJE_DISI;
  if (satir.siparisDurumu !== 'onayli') return SIPARIS_SATIRI_ONAYSIZ;
  return satir.malzemeNo === malzemeNo ? null : SIPARIS_SATIRI_MALZEME;
}

// UE-TB (3244 b): kalemden açılan emrin teslimi kalemin terminidir; boş ya da termine eşit teslim bağlı açılır, başka tarih bağsızdır.
// Kalemsiz emirde teslim girildiği gibidir, bağ yoktur. Terminsiz kalemde (4763) teslim boş ve bağlıdır; termin girilince dolar.
export function kalemTeslimi(teslim: string | null, kalem: { termin: string | null } | null): { teslim: string | null; bagli: boolean } {
  if (kalem === null) return { teslim, bagli: false };
  const { termin } = kalem;
  if (teslim === null || teslim === termin) return { teslim: termin, bagli: true };
  return { teslim, bagli: false };
}

export const PARTI_KALEMSIZ = 'Parti seçmek için siparişin kalemi seçilmeli.';
export const PARTI_KALEM_DISI = 'Seçilen parti bu kalemin değil.';
export const PARTI_TURU_FARKLI = 'Emir türü partinin üretim çeşidiyle aynı olmalı.';
// UE-TB (3244 b): parti emrin kaleminin partisi olmalı; emrin türü partiden gelir, başka tür verilmişse reddedilir.
export function partiIhlali(
  satirPartileri: readonly { id: number; emirTuru: string }[] | null, partiId: number, emirTuru: string | undefined,
): string | null {
  if (satirPartileri === null) return PARTI_KALEMSIZ;
  const parti = satirPartileri.find((p) => p.id === partiId);
  if (parti === undefined) return PARTI_KALEM_DISI;
  return emirTuru === undefined || emirTuru === parti.emirTuru ? null : PARTI_TURU_FARKLI;
}

export const SIPARIS_ONAYI_GERI_ALINDI = 'Projenin siparişinin onayı geri alındı; sipariş yeniden onaylanınca emir açılır.';
export const TESLIM_KALEMSIZ = 'Bu emir sipariş kalemine bağlı değil; teslim termine bağlanamaz.';
export const TESLIM_BASLAMIS = 'Başlamış emrin teslimi termine bağlanmaz; elle değiştirilir.';

// 3429-3 G: kalemin termini açık emrin tesliminden farklıysa öneri çıkar. Karar o termin ve kararın verildiği teslim içindir: termin
// başka tarihe gidip geri gelirse ya da teslim sonradan değişirse öneri yeniden çıkar (uygulanan kararda teslim termine eşittir).
// Bağlı ve başlamamış emrin teslimi olayla kendiliğinden kayar (3244 b, 3254 a); bu yine de farklı kalmışsa (başlangıcı yeni terminden
// sonra) öneri çıkar. Arşivdeki, biten ve iptal emir öneri vermez.
// 4323 a: takvim satırına bağlı partinin termini satırınkidir, yoksa kalemin.
// Sipariş Logo'dan terminsiz alındıysa null (4763).
export const kalemTermini = (satir: { termin: string | null; teslimTakvimi: readonly { id: number; termin: string }[] }, takvimId: number | null): string | null =>
  satir.teslimTakvimi.find((t) => t.id === takvimId)?.termin ?? satir.termin;
// 4702: emrin yanında gösterilen müşteri termini siparişten okunur, emre yazılmaz; iptal siparişin termini yoktur.
export const musteriTermini = (
  satir: { termin: string | null; siparisDurumu: string; teslimTakvimi: readonly { id: number; termin: string }[] } | undefined, takvimId: number | null,
): string | null => (satir === undefined || satir.siparisDurumu === 'iptal' ? null : kalemTermini(satir, takvimId));
export const TESLIM_TERMINSIZ = 'Siparişin termini boş; teslim bağlanamaz.';
export const TERMIN_ONERISI_YOK = 'Bu emir için termin önerisi yok (termin değişmiş ya da karar verilmiş); sayfayı yenileyin.';
export const terminKarariAnahtari = (termin: string, teslim: string | null): string => `${termin}|${teslim ?? ''}`;
export function terminOnerisiVarMi(
  e: { durum: string; arsiv: boolean; teslim: string | null }, termin: string | null, kararlar: ReadonlySet<string>,
): termin is string {
  if (termin === null || e.arsiv || (e.durum !== 'taslak' && e.durum !== 'planli' && e.durum !== 'basladi')) return false;
  return e.teslim !== termin && !kararlar.has(terminKarariAnahtari(termin, e.teslim));
}
// UE-TB (3244 b): teslim yalnız kalemden açılmış, başlamamış (taslak ya da planlı), arşivlenmemiş emirde yeniden bağlanır.
export function teslimBaglaIhlali(e: { siparisSatiriId: number | null; durum: string; arsiv: boolean }, baslamis: boolean): string | null {
  if (e.siparisSatiriId === null) return TESLIM_KALEMSIZ;
  return e.arsiv || baslamis || (e.durum !== 'taslak' && e.durum !== 'planli') ? TESLIM_BASLAMIS : null;
}

// Emre bağlanabilecek satırlar: projenin onaylı siparişinde emrin malzemesiyle aynı malzemeli satırlar (176 a). Açılış seçenekleri de bunu
// gösterir, ekran sunucunun kabul etmeyeceği satırı sunmasın.
export function adaySatirlar<S extends { malzemeNo: number }>(siparis: { durum: string; satirlar: readonly S[] } | null, malzemeNo: number): S[] {
  return siparis === null || siparis.durum !== 'onayli' ? [] : siparis.satirlar.filter((x) => x.malzemeNo === malzemeNo);
}

// 224, 4020 c: satırı verilmeyen emir, projenin onaylı siparişlerinde aynı malzemeli tek satır varsa ona bağlanır; birden çoksa
// seçilmesi istenir; hiç yoksa (yarımamul, onaysız sipariş) satırsız açılır.
export function kendiligindenSatir(
  siparisler: readonly { durum: string; satirlar: readonly { id: number; malzemeNo: number }[] }[], malzemeNo: number,
): { satirId: number | null } | { ihlal: string } {
  const adaylar = siparisler.flatMap((s) => adaySatirlar(s, malzemeNo));
  if (adaylar.length > 1) return { ihlal: SIPARIS_SATIRI_SECILMELI };
  return { satirId: adaylar[0]?.id ?? null };
}

// 1713 (1682 b): iş emrinin süresi kaynağının süresidir. Açılışta rotadan kopyalanan adaylar kendi süresini taşır; seçilen kaynak bir adaysa
// süre o adaydan gelir ve eski ana kaynak süresiyle adaylara geçer (takas), ki plan sonra eski tezgâha dönerse onun süresi kaybolmasın.
// Seçilen kaynak aday değilse (aynı kaynak, rotada olmayan kaynak) süre ve adaylar değişmez: bilinmeyen süre uydurulmaz. Kaynaksız ana satırın
// süresi adaya geçemez (adayın makinesi ya da kişisi olmalı).
export interface KaynakRef { makineId: number | null; kisiId: number | null }
export interface SureliKaynak extends KaynakRef { ayarSuresiDk: string | null; birimSureDk: string | null }
const ayniKaynakMi = (a: KaynakRef, b: KaynakRef) => (a.makineId !== null && a.makineId === b.makineId) || (a.kisiId !== null && a.kisiId === b.kisiId);
export function kaynakSuresi(
  mevcut: SureliKaynak, yeni: KaynakRef, adaylar: readonly SureliKaynak[],
): { sure: { ayarSuresiDk: string | null; birimSureDk: string | null }; cikanAday: KaynakRef; girenAday: SureliKaynak | null } | null {
  if (ayniKaynakMi(mevcut, yeni)) return null;
  const aday = adaylar.find((a) => ayniKaynakMi(a, yeni));
  if (aday === undefined) return null;
  const girenAday = mevcut.makineId !== null || mevcut.kisiId !== null
    ? { makineId: mevcut.makineId, kisiId: mevcut.kisiId, ayarSuresiDk: mevcut.ayarSuresiDk, birimSureDk: mevcut.birimSureDk } : null;
  return { sure: { ayarSuresiDk: aday.ayarSuresiDk, birimSureDk: aday.birimSureDk }, cikanAday: { makineId: aday.makineId, kisiId: aday.kisiId }, girenAday };
}

// 4549: iş emrinin aday kaynakları (birincilin yanında işi yapabilecek öteki makine ya da kişi) bekleyen ve çalışan iş emrinde değişir;
// birincil listede olmaz (takas birincili adaya, adayı birincile taşır).
export const ADAY_FASON = 'Fason iş emrinin adayı olmaz; kaynak rotadan gelir.';
export const ADAY_KAPALI = 'Bitmiş ya da iptal iş emrinin adayları değişmez.';
export const ADAY_BIRINCIL = 'Birincil kaynak aday listesine yazılmaz.';
export function adayListesiIhlali(x: {
  durum: IsEmriDurumu; kaynakTuru: IsEmriKaynakTuru | null; birincil: { makineId: number | null; kisiId: number | null };
  adaylar: readonly { tur: 'makine' | 'kisi'; id: number }[];
}): string | null {
  if (x.kaynakTuru === 'fason') return ADAY_FASON;
  if (x.durum === 'tamam' || x.durum === 'iptal') return ADAY_KAPALI;
  const birincilde = (a: { tur: 'makine' | 'kisi'; id: number }) => (a.tur === 'makine' ? x.birincil.makineId === a.id : x.birincil.kisiId === a.id);
  return x.adaylar.some(birincilde) ? ADAY_BIRINCIL : null;
}

export function kaynakDegisimIhlali(isEmri: { durum: IsEmriDurumu; kaynakTuru: IsEmriKaynakTuru | null }): string | null {
  if (isEmri.kaynakTuru === 'fason') return FASON_KAYNAGI_SABIT;
  return isEmri.durum === 'bekliyor' ? null : KAYNAK_BEKLEYENDE;
}

// 4549 D4: başlamamış iş emrinin adı, türü ve süreleri düzenlenir; çalışan iş emrinde yalnız kaynak değişir (D2-D3 uçları). Tür değişimi
// türden türeyen anlamı kaydırır (kontrol adımı, fason kontrol eşleşmesi, SmartES OperationCode): kontrol, fason, rework ve tamir adımında
// tür değişmez; kontrol türüne (GKK, KYM) geçiş de yoktur (Risk D4 R1).
export const DUZENLE_BEKLEYENDE = 'Başlamış iş emrinde yalnız makine değişir.';
export const TUR_DEGISMEZ = 'Bu adımın türü değişmez.';
export const EMIR_TESLIM_BAGLI = 'Teslim sipariş terminine bağlı; buradan değişmez.';
export const BASLANGIC_TESLIMDEN_SONRA = 'Başlangıç teslimden sonra olamaz.';
export function isEmriDuzenlemeIhlali(i: {
  durum: IsEmriDurumu; tur: IsEmriTuru; kontrolDisi: boolean; ekAciklama: string | null; operasyonTipiId: number; fasonFirmaId: number | null; fasonFirmasiz: boolean; muayene?: MuayeneTanimi | null;
}, yeniTipId: number | undefined, kontrolTipleri: readonly number[]): string | null {
  if (i.durum !== 'bekliyor') return DUZENLE_BEKLEYENDE;
  if (yeniTipId === undefined || yeniTipId === i.operasyonTipiId) return null;
  if (i.tur === 'rework' || i.tur === 'tamir' || kontrolAdimiMi(i) || bizdeMuayeneMi(i) || fasonMu(i) || kontrolTipleri.includes(yeniTipId)) return TUR_DEGISMEZ;
  return null;
}
export function emirDuzenlemeIhlali(e: { teslimBagli: boolean; teslim: string | null; baslangic: string | null }, g: { teslim?: string | null; baslangic?: string | null }): string | null {
  if (g.teslim !== undefined && g.teslim !== e.teslim && e.teslimBagli) return EMIR_TESLIM_BAGLI;
  const baslangic = g.baslangic === undefined ? e.baslangic : g.baslangic;
  const teslim = g.teslim === undefined ? e.teslim : g.teslim;
  return baslangic !== null && teslim !== null && baslangic > teslim ? BASLANGIC_TESLIMDEN_SONRA : null;
}

// 4710: ekran kilitli alanı nedeniyle birlikte gösterir. Kilidin kendisi yazma uçlarının kurallarından okunur; burada yalnız kısa nedeni seçilir.
export const KILIT_SMARTES = "SmartES'ten geldi; değişiklik SmartES'te yapılır.";
export const KILIT_KAPANDI = 'Emir kapandı; bilgileri değişmez.';
export const KILIT_TESLIM = 'Sipariş terminine bağlı; termin önerisinden değişir.';
export const KILIT_ONCELIK = 'Üretim başladı; sıra planlamadan yönetilir.';
export const KILIT_IS_BITTI = 'İş emri bitti; bilgileri değişmez.';
export const KILIT_IS_IPTAL = 'İş emri iptal edildi; bilgileri değişmez.';
export const KILIT_IS_BASLADI = 'İş başladı.';
export const KILIT_FASON_TUR = 'Fason adımın türü değişmez.';
export const KILIT_FASON_KAYNAK = 'Fason adım: firma "Nerede yapılır" ile değişir.';
export const KILIT_DIS_KONTROL = 'Dış kontrol adımının makinesi olmaz.';
interface KilitEmri { durum: EmirDurumu; arsiv: boolean; smartesKaynakli: boolean; teslimBagli: boolean }
export interface EmirKilitleri { hepsi: string | null; teslim: string | null; oncelik: string | null }
export interface IsEmriKilitleri { is: string | null; tur: string | null; makine: string | null; adaylar: string | null }
const emirKilidi = (e: Pick<KilitEmri, 'durum' | 'arsiv' | 'smartesKaynakli'>): string | null =>
  (e.smartesKaynakli ? KILIT_SMARTES : acikEmirIhlali(e.durum, e.arsiv) !== null ? KILIT_KAPANDI : null);
export function emirKilitleri(e: KilitEmri): EmirKilitleri {
  const hepsi = emirKilidi(e);
  return {
    hepsi, teslim: hepsi ?? (e.teslimBagli ? KILIT_TESLIM : null),
    oncelik: hepsi ?? (oncelikDegisimIhlali(e.durum, e.arsiv) !== null ? KILIT_ONCELIK : null),
  };
}
export function isEmriKilitleri(e: Omit<KilitEmri, 'teslimBagli'>, i: Parameters<typeof isEmriDuzenlemeIhlali>[0]): IsEmriKilitleri {
  const hepsi = emirKilidi(e) ?? (i.durum === 'tamam' ? KILIT_IS_BITTI : i.durum === 'iptal' ? KILIT_IS_IPTAL : null);
  if (hepsi !== null) return { is: hepsi, tur: hepsi, makine: hepsi, adaylar: hepsi };
  const kaynakTuru: IsEmriKaynakTuru | null = fasonMu(i) ? 'fason' : null;
  const is = isEmriDuzenlemeIhlali(i, undefined, []) !== null ? KILIT_IS_BASLADI : null;
  // Bugünkünden başka bir tür (0) sorulur: adımın türü hiç değişebilir mi?
  const tur = isEmriDuzenlemeIhlali(i, 0, []) !== null ? (kaynakTuru === 'fason' ? KILIT_FASON_TUR : TUR_DEGISMEZ) : null;
  const kaynak = kaynakTuru === 'fason' ? KILIT_FASON_KAYNAK : i.kontrolDisi ? KILIT_DIS_KONTROL : null;
  const makine = kaynakDegisimIhlali({ durum: i.durum, kaynakTuru }) !== null ? KILIT_IS_BASLADI : null;
  const adaylar = adayListesiIhlali({ durum: i.durum, kaynakTuru, birincil: { makineId: null, kisiId: null }, adaylar: [] });
  return { is, tur: is ?? tur, makine: is ?? kaynak ?? makine, adaylar: kaynak ?? adaylar };
}

// UE-URY: açılmış emirde adımın üretim yeri (içeride ya da fason) yalnız adım başlamadan ve fasona parça gitmeden değişir; rota değişmez.
export type UretimYeri = 'ic' | 'fason';
// 4298: dış kontrol adımı kaynaksızdır (kısıt); yeri rotada seçilir, emirde değişirse kısıt satırı reddederdi.
// Risk n3: ardında dış kontrol adımı olan fason içeri alınırsa dış kontrolün öncülü fason olmaktan çıkar (r1 çıkmazı).
export const URETIM_YERI_DIS_KONTROL_ONCULU = 'Ardında dış kontrol adımı olan fason adımı içeri alınmaz; dış kontrolün öncülü fason kalmalı.';
export const URETIM_YERI_DIS_KONTROL = 'Dış kontrol adımının yeri rotadan gelir; emirde içeriye ya da fasona alınmaz.';
// 5526: bizdeki muayenenin kararı istasyondaki adıma yazılır; fasona alınan adımda karar yolu kalmaz.
export const URETIM_YERI_MUAYENE = 'Kaynağında muayene adımının yeri rotadan gelir; emirde fasona alınmaz.';
export const URETIM_YERI_BASLAMIS = 'Başlamış ya da bitmiş adımın üretim yeri değişmez; yalnız başlamamış adım içeriye ya da fasona alınır.';
export const URETIM_YERI_FASON_HAREKETI = 'Bu adımda fasona gönderim yazılmış; üretim yeri değişmez.';
// Termin isteğe bağlıdır (kullanıcı kararı, CA-2): boşsa plan süreyi geçmiş teslimattan ya da FASON_VARSAYILAN_GUN'den alır.
export const URETIM_YERI_FASON_EKSIK = 'Fasona alınan adımda fason firma olmalı; termin girilirse 1-365 gün.';
export const URETIM_YERI_IC_EKSIK = 'İçeriye alınan adımda fason firma ve termin günü verilmez.';

export function uretimYeriIhlali(
  isEmri: { durum: IsEmriDurumu; fasonHareketiVar: boolean },
  istenen: { yer: UretimYeri; firmaId: number | null; terminGun: number | null },
): string | null {
  if (istenen.yer === 'fason') {
    if (istenen.firmaId === null || (istenen.terminGun !== null && (istenen.terminGun < 1 || istenen.terminGun > 365))) return URETIM_YERI_FASON_EKSIK;
  } else if (istenen.firmaId !== null || istenen.terminGun !== null) {
    return URETIM_YERI_IC_EKSIK;
  }
  if (isEmri.durum !== 'bekliyor') return URETIM_YERI_BASLAMIS;
  return isEmri.fasonHareketiVar ? URETIM_YERI_FASON_HAREKETI : null;
}

// Kişinin iş emrindeki istasyonu: o gün geçerli istasyon atamalarından en büyük yüzdeli olanı; eşitlikte küçük istasyon
// kimliği (rotadaki seçimle aynı; seçim okuyan modüldedir, IR5 b).
export function kisininIstasyonu(atamalar: readonly { kisiId: number; istasyonId: number; yuzde: string }[], kisiId: number): number | null {
  let enIyi: { istasyonId: number; yuzde: number } | null = null;
  for (const a of atamalar) {
    if (a.kisiId !== kisiId) continue;
    const yuzde = Number(a.yuzde);
    if (enIyi === null || yuzde > enIyi.yuzde || (yuzde === enIyi.yuzde && a.istasyonId < enIyi.istasyonId)) enIyi = { istasyonId: a.istasyonId, yuzde };
  }
  return enIyi?.istasyonId ?? null;
}

export interface FasonDurumu {
  durum: IsEmriDurumu;
  fason: boolean;
  siradaki: boolean;
  gonderilen: number;
  donenSaglam: number;
  donenHurda: number;
  // Fasona gidebilecek en çok adet: önceki iş emrinin sağlam adedi, ilk iş emriyse emir adedi.
  gonderilebilir: number;
  // 1207 c: arkadaki GKK adımında Firmada hurda ya da Firmadan gelmedi diye hatalı sayılan; dönmemiş ama hesabı kapanmış adet.
  firmadaHatali?: number;
  // 2874: fason ama firması seçilmedi.
  firmaBekleniyor?: boolean;
  // 4657: öncüllerin hepsi bitti (1346 sırası). Gidiş öncül sürerken de açıktır (siradaki); tamamlama bunu ister. Verilmezse bitti sayılır.
  onculBitti?: boolean;
}

// Firması seçilmeden gidişi yazılmış adımın (5382) dönüşü ve tamamlaması firmayı beklemez; gidişi yine bekler.
function fasonOrtak(f: FasonDurumu, gidis = false): string | null {
  if (!f.fason) return FASON_DEGIL;
  if (f.firmaBekleniyor === true && (gidis || f.gonderilen <= 0)) return FASON_FIRMA_BEKLENIYOR;
  if (f.durum === 'tamam') return FASON_BITTI;
  return f.siradaki ? null : FASON_SIRASI_DEGIL;
}

// Kısmi gönderim serbesttir (kullanıcı kararı c); toplam, gönderilebilecek adedi aşamaz.
export function fasonGidisIhlali(f: FasonDurumu, adet: number): string | null {
  return fasonOrtak(f, true) ?? (f.gonderilen + adet > f.gonderilebilir ? FASON_GIDIS_ASIMI : null);
}

// 4560 (karar 17.12 madde 3): Üretim akışının fason satırında gönderilebilir adedi aşan kısım (önceki adımda sayılmamış parça). Yalnız bu
// aşım elle engeldir; fason olmayan, sırası gelmemiş ya da bitmiş iş bugünkü gibi durur.
export function fasonGidisAsimi(f: FasonDurumu, adet: number): number {
  return Math.min(adet, fasonGidisFazlasi({ gonderilen: f.gonderilen + adet, gonderilebilir: f.gonderilebilir }));
}
// 4827: yazılmış gidişlerin gönderilebilir adedi aşan toplamı. Önceki adım sonradan sayılınca kendiliğinden sıfıra iner.
export const fasonGidisFazlasi = (f: Pick<FasonDurumu, 'gonderilen' | 'gonderilebilir'>): number => Math.max(0, f.gonderilen - f.gonderilebilir);
// 4827: fason dönüşünde fazla bildirilen, stoğa girmeyen parçanın özeti; karşılaştırılacak sipariş miktarı yoktur.
export const fazlaBildirimiOzeti = (l: readonly { fazlaAdet: number; kabulKisiId: number | null }[]): FazlaOzeti => ({
  istenen: null, gerceklesen: null, birim: 'adet', fazla: null, bildirilen: l.reduce((n, b) => n + b.fazlaAdet, 0), durum: l.some((b) => b.kabulKisiId === null) ? 'acik' : 'kabul', kabul: null,
});
export const fasonGidisAsimMetni = (f: FasonDurumu, adet: number): string =>
  `Önceki adımın sağlamı ${String(f.gonderilebilir)}, daha önce giden ${String(f.gonderilen)}; ${String(fasonGidisAsimi(f, adet))} adet önceki adımda sayılmadan fasona gider, istasyonda eksiye düşer.`;

const hesabiKapanan = (f: FasonDurumu): number => f.donenSaglam + f.donenHurda + (f.firmadaHatali ?? 0);

// Dönen (sağlam + hurda) ve GKK'da firmada kalmış sayılan toplam gönderileni aşamaz.
export function fasonDonusIhlali(f: FasonDurumu, saglam: number, hurda: number): string | null {
  return fasonOrtak(f) ?? (hesabiKapanan(f) + saglam + hurda > f.gonderilen ? FASON_DONUS_ASIMI : null);
}

// Fason iş emri, gönderilenin hepsinin hesabı kapanınca tamamlanır: dönen ya da GKK'da Firmada hurda veya Firmadan gelmedi sayılan
// (1207 c). Sağlam adedi dönen sağlamdır.
// 4657 (kullanıcı kararı 21.12): kısmi gidişte adım erken kapanmaz; öncüller bitmeli ve gönderilebilir parçanın hepsi gitmiş olmalı.
export function fasonTamamIhlali(f: FasonDurumu): string | null {
  const ortak = fasonOrtak(f);
  if (ortak !== null) return ortak;
  if (f.onculBitti === false) return FASON_ONCUL_SURUYOR;
  if (f.gonderilen < f.gonderilebilir) return fasonGonderilecekVar(f.gonderilebilir - f.gonderilen);
  if (hesabiKapanan(f) === 0) return FASON_DONUSSUZ;
  return hesabiKapanan(f) < f.gonderilen ? FASON_DISARIDA : null;
}

// 4410: fazla yazılmış gidiş silinmeden düzeltilir; fark kadar eksi adetli ters satır yazılır. Sayaçlar toplam olduğundan ters satır
// gönderileni kendiliğinden düşürür. Düşülebilen en çok: gidişin net adedi (gidiş + önceki tersleri) ve firmada açık adet (gönderilen -
// hesabı kapanan); fazlası gönderileni dönenin altına indirir, dönüş ve tamamlama kuralları iki kez sayardı (Durdur).
export const FASON_TERS_FAZLA_DEGIL = 'Doğru adet kayıtlı adetten küçük olmalı; eksik gönderilen için Gönder kullanılır.';
export const FASON_TERS_TERSE = 'Düzeltme satırı yeniden düzeltilmez; yanlış düzeltmeden sonra farkı Gönder ile yazın.';
export const FASON_TERS_GIDIS_DEGIL = 'Düzeltilecek kayıt bu iş emrinin fason gidişi değil.';
export const FASON_TERS_DIS_ISLEM = 'Dış işlem emri gidişi buradan düzeltilmez.';
export const fasonTersAsimi = (acik: number, enCok: number): string => `Firmada açık ${String(acik)} adet var; en çok ${String(enCok)} düşülür.`;
export const fasonAcigi = (f: FasonDurumu): number => f.gonderilen - hesabiKapanan(f);

export function fasonTersIhlali(f: FasonDurumu, net: number, dogruAdet: number): { alan: string } | { cakisma: string } | null {
  if (!f.fason) return { cakisma: FASON_DEGIL };
  if (dogruAdet >= net) return { alan: FASON_TERS_FAZLA_DEGIL };
  const acik = Math.max(0, fasonAcigi(f));
  const enCok = Math.min(net, acik);
  return net - dogruAdet > enCok ? { cakisma: fasonTersAsimi(acik, enCok) } : null;
}

// 4410: ilk gidiş (termin, fasonda kalış) yalnız düzeltilmemiş ya da kısmen düzeltilmiş gidiştir: ters satır ve tamamı ters edilen gidiş
// aday değildir, yanlış gidişin günü termini başlatmasın.
export function canliGidisler<T extends { id?: number; yon: 'gidis' | 'donus'; adet: number; tersHareketId?: number | null; kaynak?: string }>(hareketler: readonly T[]): T[] {
  const ters = new Map<number, number>();
  for (const h of hareketler) if (h.tersHareketId != null) ters.set(h.tersHareketId, (ters.get(h.tersHareketId) ?? 0) + h.adet);
  return hareketler.filter((h) => h.yon === 'gidis' && h.kaynak !== 'aktarim' && h.tersHareketId == null && h.adet + (h.id === undefined ? 0 : ters.get(h.id) ?? 0) > 0);
}

// 1208: fason adımının hemen arkasında GKK adımı yoksa emre otomatik GKK girer. Yalnız bitmemiş fason adımına ve arkasındaki adım
// başlamamışsa (başlamış adımın önüne girdi konmaz); op numarası iki adımın arasından, boş numara yoksa girmez (rota uyarısı görünür kalır).
export const GKK_TIPI = KONTROL_TIPI_KODU.gkk;
export const OTOMATIK_GKK_ADI = 'GKK (otomatik)';
export const OTOMATIK_GKK = 'Otomatik GKK';
// Otomatik GKK rotada yoktur; rota emre yeniden uygulanırken bekleyeni kalkar ve yeniden konur (öteki ek adımlar uygulamayı durdurur).
export const otomatikGkkMi = (i: { tur: string; ekAciklama: string | null }): boolean => i.tur === 'ek' && i.ekAciklama === OTOMATIK_GKK;
export function gkkTipiSec<T extends { kod: string; grup: string; aktif: boolean }>(tipler: readonly T[]): T | null {
  return tipler.find((t) => t.aktif && t.grup === 'KAL' && t.kod === GKK_TIPI) ?? null;
}
type KontrolAdimi = { id?: number; sira: number; opNo: number; operasyonTipiId: number; fasonFirmaId: number | null; durum: IsEmriDurumu; kontrolTuru?: FasonKontrol; kontrolDisi?: boolean };
type KontrolYeri = { oncekiOpNo: number; opNo: number };

// 3708: seçilmemiş kontrol (eski satır) 'gkk' sayılır. Kontrol adımı yalnız seçimi o tür olan fason adımının arkasına konur.
// firmasizGiden: firması seçilmeden gidişi yazılan adım; kontrolü firmalı fason gibi arkasına girer.
function kontrolYerleri(adimlar: readonly KontrolAdimi[], tipId: number, tur: FasonKontrol, firmasizGiden: number | null): KontrolYeri[] {
  const sirali = [...adimlar].sort((a, b) => a.sira - b.sira);
  const yerler: KontrolYeri[] = [];
  for (const [n, a] of sirali.entries()) {
    if ((a.fasonFirmaId === null && (firmasizGiden === null || a.id !== firmasizGiden)) || a.durum === 'tamam' || (a.kontrolTuru ?? 'gkk') !== tur) continue;
    const sonraki = sirali[n + 1];
    // 4298 (Risk): ardında dış kontrol adımı olan fasona otomatik adım konmaz; araya girse dış kontrolün öncülü fason olmaktan çıkardı.
    if (sonraki !== undefined && (sonraki.operasyonTipiId === tipId || sonraki.durum !== 'bekliyor' || sonraki.kontrolDisi === true)) continue;
    const op = araOpNolari(a.opNo, buyukOpNo(a.opNo, sonraki?.opNo ?? null), 1)?.[0];
    if (op !== undefined) yerler.push({ oncekiOpNo: a.opNo, opNo: op });
  }
  return yerler;
}
export const otomatikGkkYerleri = (adimlar: readonly KontrolAdimi[], gkkTipiId: number, firmasizGiden: number | null = null): KontrolYeri[] => kontrolYerleri(adimlar, gkkTipiId, 'gkk', firmasizGiden);
// 3708: "Kaynağında muayene" seçili fason adımının arkasına muayene adımı konur (tip yoksa çağıran hiç çağırmaz; rota uyarısı kalır).
export const otomatikMuayeneYerleri = (adimlar: readonly KontrolAdimi[], muayeneTipiId: number, firmasizGiden: number | null = null): KontrolYeri[] => kontrolYerleri(adimlar, muayeneTipiId, 'kaynakta', firmasizGiden);

// 3809: tip koddan bulunur (KYM); ad sonradan değişse de eşleme bozulmaz.
export const KAYNAKTA_MUAYENE_TIPI = KONTROL_TIPI_KODU.kaynakta;
export const OTOMATIK_MUAYENE_ADI = 'Kaynağında muayene (otomatik)';
export const OTOMATIK_MUAYENE = 'Otomatik kaynağında muayene';
export const otomatikMuayeneMi = (i: { tur: string; ekAciklama: string | null }): boolean => i.tur === 'ek' && i.ekAciklama === OTOMATIK_MUAYENE;
// Rota emre yeniden uygulanırken bekleyen otomatik kontrol adımı (GKK ya da muayene) kalkar ve seçime göre yeniden konur.
export const otomatikKontrolMu = (i: { tur: string; ekAciklama: string | null }): boolean => otomatikGkkMi(i) || otomatikMuayeneMi(i);
// 4298: rotadan gelen dış kontrol adımı (GKK ya da KYM tipli, kaynaksız) otomatik kontrol adımıyla aynı yoldan yürür: terminalden
// başlamaz, Kalite Merkezi'nin kararıyla kapanır. Türü operasyon tipinden okunur (bayrak yalnız bu iki tipte durur).
export const kontrolAdimiMi = (i: { tur: string; ekAciklama: string | null; kontrolDisi?: boolean }): boolean => otomatikKontrolMu(i) || i.kontrolDisi === true;
// 5526: bizdeki kaynağında muayene. İstasyonludur ve sayımı vardır; terminalden değil Kalite Merkezi'nin kararıyla yürür.
export const dagitimMuayeneKararli = (opNo: number): string =>
  `OP ${String(opNo)} kaynağında muayenesinde karar var; iş partilere dağıtılamaz. Bekleyen parçaların kararını yazın ya da verilen kararı geri alın.`;
export const muayeneTanimiKorundu = (opNo: number): string => `OP ${String(opNo)}: muayene randevusu ya da kararı var, değiştirilmedi`;
export const bizdeMuayeneMi = (i: { muayene?: MuayeneTanimi | null }): boolean => i.muayene?.yer === 'bizde';
// Adımdan önceki, henüz bitmemiş en yakın muayene (öncüllerin öncülleri dahil); bağımsız adım kimseyi beklemez.
export function onundekiAcikMuayene<T extends OnculluAdim & { durum: string; muayene?: MuayeneTanimi | null }>(adimlar: readonly T[], adim: T): T | null {
  const gorulen = new Set<number>([adim.id]);
  const sira = [adim];
  let bulunan: T | null = null;
  for (let a = sira.shift(); a !== undefined; a = sira.shift()) {
    for (const { adim: o } of adimOnculleri(adimlar, a)) {
      if (gorulen.has(o.id)) continue;
      gorulen.add(o.id);
      sira.push(o);
      if (bizdeMuayeneMi(o) && o.durum !== 'tamam' && (bulunan === null || o.sira > bulunan.sira)) bulunan = o;
    }
  }
  return bulunan;
}
const MUAYENE_BEKLERKEN: Record<KararBeklerkenEylem, string> = { baslat: 'başlamaz', say: 'sayılmaz', gonder: 'fasona gönderilmez' };
// gecen: muayeneden (ya da aradaki adımdan) bu adıma gelen adet.
export const muayeneBeklerkenMetni = (muayeneOp: number, opNo: number, eylem: KararBeklerkenEylem, gecen: number): string => {
  const op = `OP ${String(muayeneOp)} kaynağında muayene kararını bekliyor`;
  return gecen > 0
    ? `${op}; karar gelmeden OP ${String(opNo)} için yalnız gelen ${String(gecen)} parça ${eylem === 'gonder' ? 'fasona gönderilir' : 'sayılır'}.`
    : `${op}; karar gelmeden OP ${String(opNo)} ${MUAYENE_BEKLERKEN[eylem]}.`;
};
// Önceki operasyonun sağlamı muayenede karara bağlanan adedin altına inemez.
export function muayeneAltinaIhlali(
  once: ReadonlyMap<number, { asim: number }>, sonra: ReadonlyMap<number, { opNo: number; kararli: number; asim: number }>,
): string | null {
  for (const [id, m] of sonra) {
    if (m.asim > (once.get(id)?.asim ?? 0)) return `OP ${String(m.opNo)} kaynağında muayenede ${String(m.kararli)} parça karara bağlandı; önceki adımın sağlamı ${String(m.kararli)} adedin altına inemez.`;
  }
  return null;
}
// 5363: adımın terminale gidip gitmediği kendisinden okunur. Hazırlık şablonunda "Terminale gönderildi" maddesinin kapalı olması yalnız denetimi
// kaldırır; iş yine gönderilir.
export const terminaleGiderMi = (i: Parameters<typeof fasonMu>[0] & Parameters<typeof kontrolAdimiMi>[0] & Parameters<typeof bizdeMuayeneMi>[0]): boolean =>
  !fasonMu(i) && !kontrolAdimiMi(i) && !bizdeMuayeneMi(i);
// 5221: emrin çıktısı fasondan mı dönüyor. Adımlar sondan başa verilir; fasonun ardındaki kontrol adımı plana girmez, atlanır.
export function ciktiFasonu<T extends { fason: boolean; tur: string; ekAciklama: string | null; kontrolDisi?: boolean }>(sondanBasa: readonly T[]): T | null {
  const son = sondanBasa.find((a) => a.fason || !kontrolAdimiMi(a));
  return son?.fason === true ? son : null;
}
type KontrolAdayi = { tur: string; ekAciklama: string | null; kontrolDisi?: boolean; operasyonTipiId: number; muayene?: MuayeneTanimi | null };
export const gkkAdimiMi = (i: KontrolAdayi, gkkTipiId: number | null): boolean => otomatikGkkMi(i) || (i.kontrolDisi === true && i.operasyonTipiId === gkkTipiId);
// Firmadaki kaynağında muayene. 5526: tanımı olan adım emirdeki kaydından tanınır, tip sonradan değişse de; tanımsız adım eski düzende KYM tipinden.
export const muayeneAdimiMi = (i: KontrolAdayi, kymTipiId: number | null): boolean =>
  (i.muayene != null ? i.muayene.yer === 'firmada' : otomatikMuayeneMi(i) || (i.kontrolDisi === true && i.operasyonTipiId === kymTipiId));
export function muayeneTipiSec<T extends { kod: string; grup: string; aktif: boolean }>(tipler: readonly T[]): T | null {
  return tipler.find((t) => t.aktif && t.grup === 'KAL' && t.kod === KAYNAKTA_MUAYENE_TIPI) ?? null;
}

// Sonraki adım fasonsa fason adımı firmaya aktarımla, değilse mal kabulden dönüşle kapanır (3708 madde 2-4).
export const AKTARIM_YOLU_DEGIL = 'Bu fason adımı firmaya aktarımla değil, mal kabulden dönüşle kapanır.';
export const DONUS_YOLU_DEGIL = 'Bu fason adımı mal kabulden dönüşle değil, firmaya aktarımla kapanır.';
export const AKTARIM_HEDEFI_SONRAKI_FIRMA_DEGIL = 'Aktarım hedefi, sonraki fason adımın firması olmalı.';
export const AKTARIM_HEDEFI_YOK = 'Aktarım kaydı için hedef firma gerekir.';
export const MUAYENE_BELGESI_EKSIK = 'Zorunlu belge yüklenmeden kaynağında muayene onaylanamaz.';

export function aktarimIhlali(f: FasonDurumu, yol: FasonYolu, saglam: number, hurda: number, hedefFirmaId: number | null): string | null {
  if (yol.kapanis !== 'aktarim') return AKTARIM_YOLU_DEGIL;
  if (hedefFirmaId === null) return AKTARIM_HEDEFI_YOK;
  return fasonDonusIhlali(f, saglam, hurda);
}
// Kaynağında muayeneli fasonda (sonraki adım fason değil) dönüş, muayene adımı bitmeden ve onayladığı sağlam adedin üstünde girmez; adım yoksa
// (muayene tipi tanımsız) kapı yoktur.
export const MUAYENE_BITMEDI = 'Kaynağında muayene bitmeden fason dönüşü girilemez.';
export const MUAYENE_SAGLAM_ASIMI = 'Dönen sağlam adet, kaynağında muayenenin onayladığı sağlam adedi aşamaz.';
export function muayeneDonusIhlali(muayene: { durum: string; saglamAdet: number | null } | null, donenSaglam: number, saglam: number): string | null {
  if (muayene === null) return null;
  if (muayene.durum !== 'tamam') return MUAYENE_BITMEDI;
  return donenSaglam + saglam > (muayene.saglamAdet ?? 0) ? MUAYENE_SAGLAM_ASIMI : null;
}
// Mal kabuldeki dönüş kaydı aktarımla kapanan adıma yazılamaz.
export const donusYoluIhlali = (yol: FasonYolu): string | null => (yol.kapanis === 'donus' ? null : DONUS_YOLU_DEGIL);

// Ardışık fasonda ikinci adımın gönderilebilir adedi: önceki adımın aktarımlarındaki sağlam adetlerin toplamı (kontrollüyse kabul edilen).
export const aktarilanSaglam = (aktarimlar: readonly { saglam: number }[]): number => aktarimlar.reduce((t, a) => t + a.saglam, 0);

export const muayeneBelgeEksikleri = (zorunlu: readonly string[], yuklenen: readonly string[]): string[] => zorunlu.filter((z) => !yuklenen.includes(z));
// 3809: Kalite Merkezi'nin kaynağında muayene onayı: sağlam ve red, firmaya gönderilenin içindedir; ikisi birden sıfır olamaz.
export const MUAYENE_ADET_YOK = 'Sağlam ya da red adedi girilir.';
export const MUAYENE_GONDERILEN_ASIMI = 'Sağlam ve red toplamı firmaya gönderilen adedi aşıyor.';
export const MUAYENE_GIDIS_YOK = 'Bu fason adımında firmaya gönderilen parça yok; muayene gönderimden sonra onaylanır.';
export function muayeneOnayAdetIhlali(gonderilen: number, saglam: number, red: number): string | null {
  if (gonderilen <= 0) return MUAYENE_GIDIS_YOK;
  if (saglam + red <= 0) return MUAYENE_ADET_YOK;
  return saglam + red > gonderilen ? MUAYENE_GONDERILEN_ASIMI : null;
}
// 5529: firmaya sonradan giden parça da muayene edilir; bekleyen adet kaynakta-muayene/kurallar.ts muayeneHesabi'ndadır.
export const MUAYENE_ONAYLI = 'Bu muayene onaylanmış.';
export const muayeneBekleyenAsimi = (bekleyen: number): string => `Sağlam ve red toplamı, muayene bekleyen ${String(bekleyen)} adedi aşıyor.`;
export const muayeneBekleyenDegisti = (bekleyen: number): string =>
  `Bu arada muayene bekleyen adet değişti, şimdi ${String(bekleyen)} adet bekliyor. Onay yazılmadı; adetleri yeniden girin.`;
// Onay geçmişinin sonucu (4455): bir kısmı red ise tek söz yoktur.
export const muayeneOnaySonucu = (saglam: number, red: number): 'onaylandi' | 'reddedildi' | 'kapandi' =>
  red === 0 ? 'onaylandi' : saglam === 0 ? 'reddedildi' : 'kapandi';
// 3809: otomatik kontrol adımı (fason arkasındaki GKK ve kaynağında muayene) terminalden başlatılmaz ve bitirilmez; Kalite Merkezi'nin
// kararıyla kapanır.
export const KONTROL_ADIMI_KALITEDEN = 'Bu kontrol adımı terminalden yürütülmez; Kalite Merkezi\'nin kararıyla kapanır.';
export const muayeneOnayIhlali = (zorunlu: readonly string[], yuklenen: readonly string[]): string | null =>
  muayeneBelgeEksikleri(zorunlu, yuklenen).length > 0 ? MUAYENE_BELGESI_EKSIK : null;

export interface MuayeneSonucu {
  kayit: 'aktarim' | 'donus';
  stokHareketi: false;
  malKabulBekler: boolean;
  karantina: boolean;
  gkk: boolean;
}
// Karar (kabul, şartlı kabul, red) fason adımını kapatır; stok hareketi, karantina ve GKK yoktur (3708 madde 3).
export function muayeneSonucu(kontrol: FasonKontrol, sonrakiFason: boolean): MuayeneSonucu | null {
  if (kontrol !== 'kaynakta') return null;
  const yol = fasonYolu(kontrol, sonrakiFason);
  return { kayit: yol.kapanis, stokHareketi: false, malKabulBekler: yol.kapanis === 'donus', karantina: false, gkk: false };
}

// Plan: TMI'ye dönüş payı yalnız parça TMI'ye dönüyorsa eklenir (madde 6).
// 4708: firmadaki parça. depoda: gidişi yazılmış, henüz depodan çıkmamış adet. Depo işleri, Üretim emri işleri ve siparişin fason sekmesi bununla yazar.
export const fasondaAdet = (h: { gonderilen: number; donen: number; hurda: number }, depoda: number): number =>
  Math.max(0, h.gonderilen - h.donen - h.hurda - depoda);
// 5455: fason adımındaki parçanın durumu. Döndü yalnız adım bitince ya da gönderilecek parça kalmayınca; bir kısmı dönmüşken içerideki kalan gidecektir.
export function fasonParcaDurumu(f: { tamam: boolean; ustKayit: boolean; cikan: number; firmada: number; donen: number; hurda: number; gidecekVar: boolean }): FasonParcaHali['durum'] {
  if (!f.tamam) {
    if (f.ustKayit) return null;
    if (f.cikan <= 0) return 'gidecek';
    if (f.firmada > 0) return 'firmada';
    if (f.gidecekVar) return 'gidecek';
  }
  return f.donen === 0 && f.hurda > 0 ? 'hurda' : 'dondu';
}
// Satır adımın bütününü değil tek gönderimi anlatıyorsa: dönmemiş parça önceki operasyondan çıkmış hâldedir, dönen bu adımdan.
export const donmemisParcaHali = (h: FasonParcaHali): FasonParcaHali => (h.durum === 'dondu' || h.durum === 'hurda' ? { ...h, durum: null } : h);
export const donenParcaHali = (h: FasonParcaHali): FasonParcaHali => (h.durum === 'hurda' ? h : { ...h, cikti: true, durum: 'dondu', adet: null });
export const fasonDonusPayiMs = (kontrol: FasonKontrol, sonrakiFason: boolean, payMs: number): number => (fasonYolu(kontrol, sonrakiFason).donusPayi ? payMs : 0);

// GKK adımı fason adımının hemen arkasındaki GKK tipli adımdır; girdisi fasona gönderilendir, dönen değil (1207 c). Fason adımı döner.
// Dallı rotada fason, GKK'nın öncülüdür; sırası bir küçük olan adım başka dalda olabilir.
export function gkkFasonu<T extends { id?: number; sira: number; operasyonTipiId: number; fasonFirmaId: number | null; fasonFirmasiz?: boolean }>(
  adimlar: readonly T[], adim: { sira: number; operasyonTipiId: number; onculler?: readonly { id: number }[] | null }, gkkTipiId: number | null,
): T | null {
  if (gkkTipiId === null || adim.operasyonTipiId !== gkkTipiId) return null;
  const onculler = adetOnculleri(adimlar, adim);
  const onceki = onculler.length === 1 ? onculler[0] : undefined;
  return onceki !== undefined && fasonMu(onceki) ? onceki : null;
}

// 1207 c: Firmada hurda ve Firmadan gelmedi yalnız GKK adımında, gönderilen eksi dönen kadar girilir.
export function firmaHatalisiIhlali(gkk: { gonderilen: number; donen: number; firmadaHatali: number } | null, adet: number): string | null {
  if (gkk === null) return FIRMA_HATALISI_GKK_DISI;
  return gkk.firmadaHatali + adet > gkk.gonderilen - gkk.donen ? FIRMA_HATALISI_ASIMI : null;
}

// 3250 b: rota yeniden dizilse de açık emir eski numarasını korur. Rotayı emre uygulamadan önce rota adımları emrin numarasına çevrilir:
// operasyonu emirde olan adım emrin numarasını alır, kimliksiz eski iş emri aynı numaralı adımla eşlenir, emirde olmayan adım emrin en büyük
// numarası + 10 alır (rota sırasıyla). Öncül listesi de aynı çeviriyle yazılır. Rotada kimlik yoksa rota olduğu gibi döner.
export function rotayiEmreCevir<T extends { opNo: number; operasyonId?: number | null; onculler?: readonly { opNo: number }[] | null }>(
  emir: readonly { opNo: number; operasyonId: number | null }[], rota: readonly T[],
): T[] {
  if (rota.every((r) => r.operasyonId == null)) return [...rota];
  const kimlikle = new Map(emir.flatMap((e) => (e.operasyonId === null ? [] : [[e.operasyonId, e.opNo] as const])));
  const kimliksiz = new Set(emir.filter((e) => e.operasyonId === null).map((e) => e.opNo));
  return numaralariCevir(emir, rota, (r) => (r.operasyonId == null ? undefined : kimlikle.get(r.operasyonId)) ?? (kimliksiz.has(r.opNo) ? r.opNo : undefined));
}

// 5693: patlamış rotanın adımları emrin numarasına (düğüm, operasyon) ikilisiyle çevrilir; aynı parça iki düğümdeyse operasyonu emirde iki kez
// geçer. esler: yeni patlatmanın düğümü -> emirdeki düğüm; eşi olmayan düğümün adımları yenidir.
export function katmanliRotayiEmreCevir<
  T extends { opNo: number; operasyonId?: number | null; onculler?: readonly { opNo: number }[] | null; dugum?: { ad: string; kaynakOpNo: number } | null },
>(emir: readonly { opNo: number; operasyonId: number | null; dugum: string; kaynakOpNo: number }[], rota: readonly T[], esler: ReadonlyMap<string, string>): T[] {
  return numaralariCevir(emir, rota, (r) => {
    const dugum = r.dugum == null ? undefined : esler.get(r.dugum.ad);
    const adimlar = emir.filter((e) => e.dugum === dugum);
    return (adimlar.find((e) => e.operasyonId !== null && e.operasyonId === r.operasyonId) ?? adimlar.find((e) => e.operasyonId === null && e.kaynakOpNo === r.dugum?.kaynakOpNo))?.opNo;
  });
}

function numaralariCevir<T extends { opNo: number; onculler?: readonly { opNo: number }[] | null }>(emir: readonly { opNo: number }[], rota: readonly T[], emirdeki: (r: T) => number | undefined): T[] {
  let enBuyuk = Math.max(0, ...emir.map((e) => e.opNo));
  const cevir = new Map(rota.map((r) => [r.opNo, emirdeki(r) ?? (enBuyuk += 10)] as const));
  return rota.map((r) => ({
    ...r, opNo: cevir.get(r.opNo)!,
    ...(r.onculler ? { onculler: r.onculler.map((o) => ({ ...o, opNo: cevir.get(o.opNo) ?? o.opNo })) } : {}),
  }));
}

export type IsEmriPlani = { koru: number[]; guncelle: number[]; sil: number[]; ekle: number[]; sira: number[] };

// UE-02 güvenli kip: başlamış ya da bitmiş iş emri korunur; bekleyen iş emri rotadakiyle güncellenir, rotada yoksa çıkar; rotada
// olup emirde olmayan eklenir. Yeni sıra: korunanlar kendi sıralarıyla önce, sonra rotanın kalanları rota sırasıyla.
export function guvenliUygula(
  emir: readonly { opNo: number; sira: number; durum: IsEmriDurumu }[],
  rota: readonly { opNo: number }[],
): IsEmriPlani {
  const rotada = new Set(rota.map((r) => r.opNo));
  const sirali = [...emir].sort((a, b) => a.sira - b.sira);
  const koru = sirali.filter((a) => a.durum !== 'bekliyor').map((a) => a.opNo);
  const korunan = new Set(koru);
  const bekleyen = sirali.filter((a) => a.durum === 'bekliyor');
  const emirde = new Set(emir.map((a) => a.opNo));
  return {
    koru,
    guncelle: bekleyen.filter((a) => rotada.has(a.opNo)).map((a) => a.opNo),
    sil: bekleyen.filter((a) => !rotada.has(a.opNo)).map((a) => a.opNo),
    ekle: rota.filter((r) => !emirde.has(r.opNo)).map((r) => r.opNo),
    sira: [...koru, ...rota.map((r) => r.opNo).filter((o) => !korunan.has(o))],
  };
}

// Rotadaki yeni adım, emirde başlamış ya da bitmiş bir adımın önüne düşüyorsa emre eklenmez: güvenli kip onu korunan adımların
// arkasına koyardı ve adım rotadakinden başka sırada yapılırdı. Dönen, böyle adımların op numaraları (boşsa uygulanabilir).
export function oneDusenYeniAdimlar(plan: IsEmriPlani, rota: readonly { opNo: number }[]): number[] {
  const yer = new Map(rota.map((r, i) => [r.opNo, i]));
  const sonKorunan = Math.max(-1, ...plan.koru.map((op) => yer.get(op) ?? -1));
  return plan.ekle.filter((op) => (yer.get(op) ?? -1) < sonKorunan);
}

export type IsEmriAlanlari = {
  opNo: number; operasyonTipiId: number; ad: string; makineId: number | null; kisiId: number | null; fasonFirmaId: number | null;
  istasyonId: number | null; ayarSuresiDk: string | null; birimSureDk: string | null; terminGun: number | null;
  bagimlilik: string; devirAdedi: number | null; firePayiYuzde: string; makineKullanimi: string; enKucukParca: number | null;
  yenidenAyar: boolean; talimatSurumu: number | null; kontrolTuru?: string; muayeneSuresiSaat?: string | number | null; cevrimdeParca?: number;
  kontrolDisi?: boolean; beklemeDk?: string | number | null; muayene?: MuayeneTanimi | null;
};

// Ondalık sütun metin gelir ("30.00" ile "30" aynıdır); karşılaştırma sayıyla, gösterim kullanıcının yazdığı biçime yakın yapılır.
const sayiAyni = (a: string | null, b: string | null) => (a === null || b === null ? a === b : Number(a) === Number(b));
const sureMetni = (x: string | null) => (x === null ? 'boş' : `${String(Number(x)).replace('.', ',')} dk`);

// ROT-2: güvenli kipte güncellenen bekleyen iş emrinin neyinin değiştiği "değişenler" listesine yazılır; yalnız ekleme ve çıkarma
// yazıldığında süre ya da kaynak değişikliği kullanıcıya görünmüyordu. Süreler eski ve yeni değeriyle, ötekiler adıyla verilir.
export function isEmriFarki(eski: IsEmriAlanlari, yeni: IsEmriAlanlari): string | null {
  const fark: string[] = [];
  const sure = (ad: string, a: string | null, b: string | null) => { if (!sayiAyni(a, b)) fark.push(`${ad} ${sureMetni(a)} → ${sureMetni(b)}`); };
  const alan = (ad: string, degisti: boolean) => { if (degisti) fark.push(ad); };
  alan('ad', eski.ad !== yeni.ad);
  alan('operasyon tipi', eski.operasyonTipiId !== yeni.operasyonTipiId);
  alan('kaynak', eski.makineId !== yeni.makineId || eski.kisiId !== yeni.kisiId || eski.fasonFirmaId !== yeni.fasonFirmaId);
  alan('istasyon', eski.istasyonId !== yeni.istasyonId);
  sure('hazırlık', eski.ayarSuresiDk, yeni.ayarSuresiDk);
  sure('birim süre', eski.birimSureDk, yeni.birimSureDk);
  alan('termin günü', eski.terminGun !== yeni.terminGun);
  alan('bağımlılık', eski.bagimlilik !== yeni.bagimlilik || eski.devirAdedi !== yeni.devirAdedi);
  alan('fire payı', !sayiAyni(eski.firePayiYuzde, yeni.firePayiYuzde));
  alan('makine kullanımı', eski.makineKullanimi !== yeni.makineKullanimi || eski.enKucukParca !== yeni.enKucukParca || eski.yenidenAyar !== yeni.yenidenAyar);
  alan('talimat', eski.talimatSurumu !== yeni.talimatSurumu);
  if ((eski.cevrimdeParca ?? 1) !== (yeni.cevrimdeParca ?? 1)) fark.push(`çevrimde parça ${String(eski.cevrimdeParca ?? 1)} → ${String(yeni.cevrimdeParca ?? 1)}`);
  alan('fason kontrolü', (eski.kontrolTuru ?? 'gkk') !== (yeni.kontrolTuru ?? 'gkk') || !sayiAyni(eski.muayeneSuresiSaat == null ? null : String(eski.muayeneSuresiSaat), yeni.muayeneSuresiSaat == null ? null : String(yeni.muayeneSuresiSaat)));
  alan('dış kontrol', (eski.kontrolDisi ?? false) !== (yeni.kontrolDisi ?? false));
  alan('kaynağında muayene', !ayniMuayeneTanimi(eski.muayene, yeni.muayene));
  sure('bekleme', eski.beklemeDk == null ? null : String(eski.beklemeDk), yeni.beklemeDk == null ? null : String(yeni.beklemeDk));
  return fark.length === 0 ? null : `OP ${yeni.opNo} güncellendi (${fark.join('; ')})`;
}

export const yeniAdimOndeIletisi = (oplar: readonly number[]): string =>
  `${oplar.map((o) => `OP ${String(o)}`).join(', ')} başlamış ya da bitmiş adımların önüne düşüyor; emre eklenmedi. Bu emirde adım ancak başlamamış adımların arasına ya da sona eklenebilir.`;

// Statü rota revizyonunundur: rota emre yeniden uygulanınca parçası girilmiş ya da başka işten verilmiş adım, parçasının durduğu eski revizyonu taşır (ilk yazılan kalır).
// Parçası girilmemiş adım yeni rotanın hâlinden okunur; yeni rotada yeri olmayan başlamış adımın hâli yalnız eski revizyondadır.
export function statuRevizyonlari(
  adimlar: readonly { id: number; baslamis: boolean; rotadaVar: boolean; girilen: number; verilmis?: boolean; statuRevizyonId: number | null }[], eskiRevizyonId: number,
): { id: number; revizyonId: number | null }[] {
  return adimlar.map((a) => ({
    id: a.id, revizyonId: a.girilen > 0 || a.verilmis === true || (a.baslamis && !a.rotadaVar) ? a.statuRevizyonId ?? eskiRevizyonId : null,
  }));
}

// Son adımın parçası stoğa ürün olarak girer, ara adımınki sonraki adımı bekler. Parçası girilmiş adım rota uygulanınca son adım olur ya da son
// olmaktan çıkarsa parçanın yarısı ürün, yarısı ara parça kalırdı.
export function sonAdimDegisimi(
  adimlar: readonly { opNo: number; girilen: number; sondu: boolean; son: boolean }[], cikan: readonly number[],
): string | null {
  const a = adimlar.find((x) => x.girilen > 0 && x.sondu !== x.son);
  if (a === undefined) return null;
  const parca = `${String(a.girilen)} parça`;
  if (a.sondu) return `OP ${String(a.opNo)}: ${parca} ürün olarak girdi, sonuna adım eklenemez. Emri bu rotayla bitirin.`;
  const cikanlar = cikan.length === 0 ? 'sonraki adım' : cikan.map((o) => `OP ${String(o)}`).join(', ');
  return `OP ${String(a.opNo)}: ${parca} sonraki adımı bekliyor, ${cikanlar} bu emirden çıkarılamaz. Emri bu rotayla bitirin.`;
}

// Başka işten bu işe verilmiş parça, adımın çıktısı olarak bekler; adım başlamamıştır ama parça onun hâlindedir. Adım rotadan çıkarsa ya da son adım
// olursa parçayı bekleyen kalmaz. Numaralı lotla gelen parça geri alınamaz, tek çıkış emri bitirmektir.
export function verilmisParcaIhlali(adimlar: readonly { opNo: number; cikar: boolean; son: boolean; lotla: boolean }[]): string | null {
  const a = adimlar.find((x) => x.cikar || x.son);
  if (a === undefined) return null;
  const op = `OP ${String(a.opNo)}`;
  return `${op}: başka işten bu operasyondan çıkmış parça verildi; ${a.cikar ? `${op} bu emirden çıkarılamaz` : `${op} son adım olamaz`}. ${a.lotla ? 'Emri' : 'Önce verilen parçayı geri alın ya da emri'} bu rotayla bitirin.`;
}

// Katılmış kolun parçası, emrin aynı operasyonundan sonraki adımda beklenir. Yeni rota o adımı değiştirirse ya da araya adım koyarsa kolun parçası
// arada kalır: araya giren adım yalnız emrin kendi parçasını işler, sonraki adım eksik görür. once, sonra: adımın ardındaki op numaraları (sonra
// null: adım emirden çıktı).
export function kolParcasiAradaKalir(adimlar: readonly { opNo: number; koldan: number; once: readonly number[]; sonra: readonly number[] | null }[]): string | null {
  const a = adimlar.find((x) => x.koldan > 0 && (x.sonra === null || x.once.length !== x.sonra.length || x.once.some((o) => !x.sonra!.includes(o))));
  if (a === undefined) return null;
  const sonraki = a.once.map((o) => `OP ${String(o)}`).join(', ');
  return `OP ${String(a.opNo)}: katılmış kolun ${String(a.koldan)} parçası sonraki adımı (${sonraki}) bekliyor; yeni rota bu sırayı değiştiriyor. Emri bu rotayla bitirin.`;
}

// Rota uygulanınca korunan adımın malzemesi emirdeki gibi kalır; yeni rota aynı malzemeyi başka adıma koyduysa ihtiyaç iki kez sayılır ya da
// kaybolurdu. Korunan adımların toplamı rotadakinden fazlaysa fazlası bekleyen adımların miktarından rota sırasıyla düşer. Malzeme bekleyen
// adımdan, onu hiç almamış korunan adıma taşınmışsa bekleyen adımda kalır. Toplam üzerinden sayılır: ikinci uygulamada düşüm yinelenmez.
export interface AdimMalzemesi { malzemeNo: number; miktar: string; fireYuzde?: string | undefined }
export interface MalzemeFarki { opNo: number; malzemeNo: number; korunanOpNolari: number[]; rotadaki: number; istenen: number }
const MIKTAR_BASAMAGI = 4;
const yuvarla = (n: number): number => Number(n.toFixed(MIKTAR_BASAMAGI));
export function bekleyenMalzemeleri(
  korunan: readonly { opNo: number; emirde: readonly AdimMalzemesi[]; rotada: readonly AdimMalzemesi[] }[],
  bekleyen: readonly { opNo: number; emirde: readonly AdimMalzemesi[]; rotada: readonly AdimMalzemesi[] }[],
  kalkan: readonly AdimMalzemesi[],
): { malzemeler: Map<number, AdimMalzemesi[]>; farklar: MalzemeFarki[] } {
  const miktar = (l: readonly AdimMalzemesi[], no: number): number => l.reduce((t, m) => t + (m.malzemeNo === no ? Number(m.miktar) : 0), 0);
  const malzemeler = new Map(bekleyen.map((a) => [a.opNo, a.rotada.map((m) => ({ ...m }))]));
  const farklar: MalzemeFarki[] = [];
  const yaz = (a: { opNo: number; emirde: readonly AdimMalzemesi[] }, no: number, istenen: number, korunanOpNolari: number[]): void => {
    const l = malzemeler.get(a.opNo)!;
    const rotadaki = miktar(l, no);
    const satir = l.find((m) => m.malzemeNo === no) ?? a.emirde.find((m) => m.malzemeNo === no) ?? { malzemeNo: no, miktar: '0' };
    malzemeler.set(a.opNo, [...l.filter((m) => m.malzemeNo !== no), ...(istenen > 0 ? [{ ...satir, miktar: String(istenen) }] : [])]);
    farklar.push({ opNo: a.opNo, malzemeNo: no, korunanOpNolari, rotadaki, istenen });
  };
  for (const no of new Set([...korunan.flatMap((a) => [...a.emirde, ...a.rotada]), ...kalkan].map((m) => m.malzemeNo))) {
    const fark = yuvarla(korunan.reduce((t, a) => t + miktar(a.emirde, no) - miktar(a.rotada, no), 0));
    if (fark > 0) {
      const girdigi = korunan.filter((a) => miktar(a.emirde, no) > miktar(a.rotada, no)).map((a) => a.opNo);
      let kalan = fark;
      for (const a of bekleyen) {
        const rotadaki = miktar(a.rotada, no);
        const dusen = Math.min(kalan, rotadaki);
        if (dusen <= 0) continue;
        yaz(a, no, yuvarla(rotadaki - dusen), girdigi);
        kalan = yuvarla(kalan - dusen);
      }
    } else if (fark < 0) {
      const alan = korunan.filter((a) => miktar(a.emirde, no) === 0 && miktar(a.rotada, no) > 0);
      const azalan = (a: { emirde: readonly AdimMalzemesi[]; rotada: readonly AdimMalzemesi[] }): number => Math.max(0, miktar(a.emirde, no) - miktar(a.rotada, no));
      let kalan = Math.min(-fark, alan.reduce((t, a) => t + miktar(a.rotada, no), 0));
      for (const [n, a] of bekleyen.entries()) {
        // Malzemenin durduğu adım rotadan kalktıysa ihtiyaç ilk bekleyen adıma geçer.
        const geri = yuvarla(Math.min(kalan, azalan(a) + (n === 0 ? miktar(kalkan, no) : 0)));
        if (geri <= 0) continue;
        yaz(a, no, yuvarla(miktar(a.rotada, no) + geri), alan.map((x) => x.opNo));
        kalan = yuvarla(kalan - geri);
      }
    }
  }
  return { malzemeler, farklar };
}
export function malzemeFarkiMetni(f: MalzemeFarki, malzeme: string): string {
  const oplar = f.korunanOpNolari.map((o) => `OP ${String(o)}`).join(', ');
  const sayi = (n: number): string => String(n).replace('.', ',');
  return f.istenen < f.rotadaki
    ? `OP ${String(f.opNo)}: ${malzeme} ${oplar} adımında girdi, ${sayi(f.rotadaki)} yerine ${sayi(f.istenen)} istenir`
    : `OP ${String(f.opNo)}: ${malzeme} bu adımda istenir (${sayi(f.istenen)}), rotada ${oplar} adımında ama o adım başlamıştı`;
}

// Emrin malzeme ihtiyacı (brüt): bileşenin iş emrindeki adım miktarı x bir adet miktarı x (1 + bileşen firesi). Adım miktarı emir adedidir,
// o adımın ve ardıllarının (adımın çıktısını tüketen adımlar, zincirle) fire paylarıyla büyür: adet / Π(1 - pay); birden çok ardıl yolunda en
// büyüğü. Dallı rotada bir dalın firesi paralel dalı büyütmez. Bileşen miktarı mamul başınadır; dal çarpanı malzemeyi çarpmaz (1333 a).
// Çok katmanlı emirde (1476) alt düğümün bileşeni kendi rotasındaki gibi alt parça başınadır: kök başına adet (birimCarpani) ile çarpılır.
// Bölünmüş emrin kola kopyalanmayan adımları (bölünmeden önceki, dallı rotada paralel dal) alt partiler için de yapılmıştır: alt partinin
// (ağacıyla) adedi bu adımlara eklenir (kolAdimlari). Alt parti yalnız kendi adımlarını sayar; böylece malzeme ne kaybolur ne iki kez
// sayılır. Planlı birleşmeli kol birleşme adımı ve sonrasını taşımaz: o adımları üst kolun adedi için de yapar (birlesmeSira, üstün sırasıdır).
export function malzemeIhtiyaci(
  adet: number,
  isEmirleri: readonly { id: number; sira: number; opNo: number; firePayiYuzde: number; tur?: string; dal?: string | null; onculler?: readonly { id: number }[] | null; birimCarpani?: number | null }[],
  bilesenler: readonly { isEmriId: number; malzemeNo: number; miktar: number; fireYuzde: number }[],
  altPartiler: readonly { bolunmeSira: number; adet: number; birlesmeSira?: number | null; opNolari?: readonly number[] }[] = [],
  parcaKollari: readonly KatilanKol[] = [],
): { malzemeNo: number; opNo: number; brut: number }[] {
  const sirali = [...isEmirleri].sort((a, b) => a.sira - b.sira);
  const ardillar = new Map<number, number[]>();
  for (const ie of sirali) for (const o of adetOnculleri(sirali, ie)) ardillar.set(o.id, [...(ardillar.get(o.id) ?? []), ie.id]);
  // Alt parti kola kopyalanan adımları kendisi yapar; ötekileri (bölünmeden önceki, birleşmeden sonraki, paralel dal) emir yapar.
  const kolda = new Map(altPartiler.map((p) => [p, new Set(kolAdimlari(sirali, p.bolunmeSira, p.birlesmeSira ?? null, p.opNolari).map((i) => i.id))]));
  const fireCarpani = new Map<number, number>();
  const adimMiktari = new Map<number, number>();
  for (let i = sirali.length - 1; i >= 0; i -= 1) {
    const ie = sirali[i];
    if (!ie) continue;
    const carpan = Math.max(1, ...(ardillar.get(ie.id) ?? []).map((a) => fireCarpani.get(a) ?? 1)) / (1 - ie.firePayiYuzde / 100);
    fireCarpani.set(ie.id, carpan);
    const tasinan = altPartiler.filter((p) => !kolda.get(p)!.has(ie.id)).reduce((t, p) => t + p.adet, 0);
    adimMiktari.set(ie.id, (adet + tasinan - katilaninYaptigi(parcaKollari, ie.sira)) * carpan * (ie.birimCarpani ?? 1));
  }
  const opNo = new Map(sirali.map((ie) => [ie.id, ie.opNo]));
  return bilesenler.flatMap((b) => {
    const m = adimMiktari.get(b.isEmriId);
    const op = opNo.get(b.isEmriId);
    return m === undefined || op === undefined ? [] : [{ malzemeNo: b.malzemeNo, opNo: op, brut: m * b.miktar * (1 + b.fireYuzde / 100) }];
  }).sort((a, b) => a.opNo - b.opNo || a.malzemeNo - b.malzemeNo);
}

/* ---------------- parti bölme ve birleştirme (kart #262, kullanıcı kararları A ve PB-K1..K6) ---------------- */

export const BOLME_ADIM_YOK = 'Bölünecek adım bu emirde yok.';
export const BOLME_BASLAMIS = 'Bölünen adım bitmemiş, sonraki adımlar başlamamış olmalı.';
export const BOLME_URETILMIS = 'Üretilen adet bölünemez: bölünen adet bu adımda henüz üretilmemiş adetten fazla olamaz.';
export const BOLME_ADET = 'Bölünen adet 1 ile elde kalan adedin bir eksiği arasında olmalı.';
export const BOLME_BIRLESME_ADIMI = 'Birleşme adımı bu emirde bölünen adımdan sonra gelen bir adım olmalı.';
export const BIRLESTIRME_KENDISI = 'Parti kendisiyle birleştirilemez.';
export const BIRLESTIRME_PARCA_KOLU = 'Hatalı parçanın kolu parça sayar; kararı verilince üst emre kendiliğinden katılır, elle birleştirilmez.';
export const BIRLESTIRME_KOK = 'Yalnız bölünmüş parti birleştirilir.';
export const BIRLESTIRME_ALT_PARTILI = 'Alt partisi olan parti birleştirilemez; önce alt partileri birleştirin.';
export const BIRLESTIRME_AKRABA_DEGIL = 'Parti yalnız üst emrine ya da aynı adımdan bölünmüş kardeşine birleşir.';
export const BIRLESTIRME_ADIM = 'İki parti aynı adımda beklemeli ve o adımdan sonrası başlamamış olmalı.';
export const BIRLESTIRME_ADIMLAR_FARKLI = 'İki partinin kalan adımları aynı değil.';
export const BIRLESTIRME_EK_ADIM = 'Partinin bitmemiş rework, tamir ya da ek adımı var; önce onları bitirin.';
export const UST_DONUS_LOTLU = 'Partiye üretim lotu hazırlandı ya da hazırlık listesinde; ana emre dönerse lot sahipsiz kalır.';
export const UST_DONUS_GIDISLI = 'Partinin sevkiyatta bekleyen fason gidiş kalemi var; ana emre dönmeden önce kalemi kaldırın.';
export const BIRLESTIRME_TASLAK = 'Taslak ile planlı parti birleştirilemez.';
export const KOL_ALT_PARTILI = 'Alt partisi olan kolun adımları ve birleşme planı değişmez; önce alt partileri birleştirin.';
export const EK_ADIM_YERI_YOK = 'Ek adımın girdiği yerdeki adım bu kolda yok.';
export const EK_ADIM_BASLAMIS = 'Ek adım yalnız başlamamış adımların önüne ya da kolun sonuna girer.';
export const EK_ADIM_OP = 'Op numarası emirde tekil ve önceki ile sonraki adımın op numaraları arasında olmalı.';
export const EK_ADIM_ROTA = 'Rotadan gelen adım koldan çıkarılmaz.';
export const EK_ADIM_KALDIR_BASLAMIS = 'Yalnız başlamamış ek adım çıkarılır.';
export const EK_ADIM_KALDIR_SON = 'Bu ek iş alt parçanın son işi ve önündeki iş başlamış; çıkarılırsa yapılan parça montaja geçemez. Ek işi sayarak bitirin.';
export const BIRLESME_PLANI_KOLDA = 'Birleşme planı yalnız bölünmüş partide (kolda) olur.';
// Dağıtılmış ana emir üretmez: ona katılan parti kalan adımları görmeden kapanırdı.
export const BIRLESME_UST_KAYIT = 'Ana emir partilere dağıtıldı, kendisi üretmez; parti ona katılamaz, adımlarını kendisi bitirir.';
export const BIRLESME_PLANI_VAR = 'Kolun birleşme planı var; önce onu kaldırın.';
export const BIRLESME_PLANI_YOK = 'Kolun kaldırılacak birleşme planı yok.';
export const birlesmeAdimiUstteYok = (opNo: number): string =>
  `Ana emirde OP ${String(opNo)} adımı yok; kolun kalan adımları oradan kopyalanamaz, kol ayrı ilerleyemez.`;
export const BIRLESME_ADIMI_YOK = 'Birleşme adımı üst emirde, kolun bölündüğü adımdan sonra gelen bir adım olmalı.';
export const BIRLESME_ADIMI_BASLAMIS = 'Üst emirde birleşme adımı başlamış; plan konamaz.';
export const BIRLESME_KOL_ILERLEDI = 'Kol birleşme adımına ulaşmış ya da adımlarını bitirmiş; plan konamaz, birleştir komutunu kullanın.';
export const BIRLESME_BEKLENIYOR = 'Bu adımda birleşecek parti henüz gelmedi; adım bekleyen olduğu için iki parti gelince başlar.';
export const KATILACAK_BEKLENIYOR = 'katılacak parça bekleniyor; parça gelince ya da hurda olunca bitirilir';
export const BIRLESME_GELMEDI = 'Bu adımda birleşecek parti henüz gelmedi; adım parti gelmeden bitirilemez.';
export const kolOtekiDalBitmedi = (oplar: readonly number[]): string => `Bu operasyon, ana işin ${oplar.map((o) => `OP ${String(o)}`).join(', ')} operasyonu bitmeden başlamaz.`;
export const KOL_ONCEKI_BITMEDI = 'Kol, üst emirde bölündüğü adımdan önceki adım bitmeden başlamaz.';

export type IsEmriTuru = 'rota' | 'rework' | 'tamir' | 'ek';
interface PartiAdimi { sira: number; opNo: number; durum: IsEmriDurumu; tur?: IsEmriTuru; id?: number; onculler?: readonly { id: number }[] | null; adetCarpani?: number | null; muayene?: MuayeneTanimi | null }

export interface BolmeDurumu {
  durum: EmirDurumu;
  arsiv: boolean;
  adet: number;
  isEmirleri: readonly (PartiAdimi & { saglamAdet: number | null })[];
  // Bu emirden aynı sırada daha önce bölünmüş, açık alt partilerin (ağaçlarıyla) ve kardeş açılmış hatalı kollarının adedi: önceki adımın
  // sağlamından çıkmıştır.
  ayniSiradanBolunen: number;
  // Bu adımda emre katılmış kolların çıkardığı sağlam: önceki adımın sağlamında yoktur, adıma girmiştir (UE-PB7).
  birlesenGelen?: number;
  // Bu adımı kendisi yapıp emre katılmış kolların adedi: emir adedindedir ama burada işlenmez (4694, katilaninYaptigi).
  katilanYapti?: number;
  // 5192: o kolların getirdiği sağlam (katilaninGetirdigi): kabul edilen, rework'ten dönen ya da kolda biten parça.
  katilanGetirdi?: number;
  // Bölünen adımda sayılmış adet (sağlam, hurda, karar bekleyen, red), parça: çalışan adımda üretilen bölünemez (kart #125, Soru 121 a).
  bolunenIslenen?: number;
  // 5701: bölünen fason adımında firmaya gitmiş adet (net), parça: dönmese de ana işin gidişidir, partiye dağıtılmaz.
  firmayaGiden?: number;
  // 5682: bölünen operasyon kontrol lotlarına bölünmüşse karara bağlanmamış lotların sayılmamışı; ayrılabilecek en çok parça.
  lotlardanAyrilabilir?: number;
  // 5069: adedi parça olan kollar; katilanYapti onların bu adımda yapmadığını mamulle içerir.
  parcaKollari?: readonly ParcaKolu[];
  // 5180: bu adımı kendisi yapmayan partilerin adedi: emrin adedinden düşmüştür, parçası bu adımda hâlâ emrin elindedir. bolunenKayip: bu adımda sayılmış hurda ve reddedilmiş ilk parça, ana işin payındandır. kolParcasi: emir de parça koludur.
  kolIcin?: number;
  bolunenKayip?: number;
  kolParcasi?: boolean;
}

// Elde kalan: öncül adım(lar) bitmişse sağlamı (birden çok öncülde en az gelen, mamul birimiyle) ve bu adımda katılan kolların sağlamı,
// aynı sırada bölünmüş olanlar düşülerek; öncül yoksa ya da bitmemişse (ileri adımdan bölme, PB-K2) emir adedi (önceki bölmeler
// adetten düşmüştür). Öncül adetOnculleri'dendir: dallı rotada sıradaki önceki adım başka dalın adımı olabilir.
export function eldekiAdet(d: BolmeDurumu, sira: number): number {
  return Math.floor(eldekiParca(d, sira) / adimCarpani(d, sira) + 1e-9);
}
const adimCarpani = (d: BolmeDurumu, sira: number): number => d.isEmirleri.find((i) => i.sira === sira)?.adetCarpani ?? 1;
// 5069: elde kalan, adımın parçasıyla. Hatalı ayırma parça sayar; mamul adediyle sınırlansa 27 parçalık adımda 9 parça "bütün iş" sanılırdı.
export function eldekiParca(d: BolmeDurumu, sira: number, kolIcin = 0): number {
  const adim: { sira: number; opNo?: number; adetCarpani?: number | null } = d.isEmirleri.find((i) => i.sira === sira) ?? { sira };
  const carpan = adim.adetCarpani ?? 1;
  const kollar = d.parcaKollari ?? [];
  const onculler = adetOnculleri(d.isEmirleri, adim);
  const adet = tamParca((beklenenMamul(d, adim) + kolIcin - (d.katilanYapti ?? 0)) * carpan);
  const gelen = onculler.length === 0 || onculler.some((o) => o.durum !== 'tamam')
    ? adet
    : Math.min(...onculler.map((o) => onculdenGelen((o.saglamAdet ?? 0) + kolunGetirdigi(kollar, adim, o), o, adim)))
      + (d.birlesenGelen ?? 0) - d.ayniSiradanBolunen * carpan - kolaAyrilan(kollar, adim);
  return Math.min(adet, gelen);
}
// Parça kolu emrin adedini düşürmez; öncülde ayrılıp henüz dönmemiş (ya da hurda olmuş) parça bu adımda bölünecek adede girmez. Dallarda en az gelen belirler.
const beklenenMamul = (d: BolmeDurumu, adim: { sira: number }): number => Math.min(d.adet, ...adetOnculleri(d.isEmirleri, adim).map((o) => beklenenMamul(d, o)
  - (d.parcaKollari ?? []).reduce((t, k) => t + (k.kaynak && sonYaptigi(k) === o.sira ? Math.max(0, k.adet - (k.cikan ?? 0)) / k.carpan : 0), 0)));
// Mamulün üçte biri gibi paylar toplanırken 23,999... çıkmasın.
const tamParca = (n: number): number => Math.round(n * 1e6) / 1e6;

// 5069, 5164: adedi parça olan kol (sorgudaki tanımıyla, parcaKollariGetir): dalın bir adımından ayrılır, dalın parçasını ardıldaki birleşme
// adımına getirir. siralar: üstteki adımlardan kolun yaptıkları (ayrıldığı adım dahil); hatalı parçada tek adımdır, planlamanın kolunda dalın kalanı.
export interface ParcaKolu {
  kaynak: boolean; gelir: boolean; sira: number | null; birlesmeOpNo: number | null; adet: number; carpan: number; acik: boolean; cikan: number | null; siralar?: readonly number[];
}
const sonYaptigi = (k: ParcaKolu): number | null => (k.sira === null ? null : Math.max(k.sira, ...(k.siralar ?? [])));
// Bu adımda emirden ayrılmış parça (adımın birimiyle); kol nerede olursa olsun bu adımda işlenmez.
export const kolaAyrilan = (kollar: readonly ParcaKolu[], adim: { sira: number }): number =>
  kollar.reduce((t, k) => t + (k.kaynak && k.sira === adim.sira ? k.adet : 0), 0);
// Bu adıma katılmış kolların öncülün yerine getirdiği parça, öncülün birimiyle: öncülün sağlamına eklenir, mamule ondan sonra çevrilir (26 sağlam
// ve 1 kabul 9 mamuldür; ayrı yuvarlansa 8 çıkardı). Öteki dalın öncülüne eklenmez.
export const kolunGetirdigi = (kollar: readonly ParcaKolu[], adim: { opNo?: number }, oncul: { sira: number }): number =>
  kollar.reduce((t, k) => t + (k.gelir && k.cikan !== null && k.birlesmeOpNo === adim.opNo && sonYaptigi(k) === oncul.sira ? k.cikan : 0), 0);
// adimAdetleri'nin okuduğu biçim: ayrılan parça kolun yaptığı adımlarda işlenmez, gelmeyeni (yolda, hurda, red) son yaptığı adımın kaybıdır.
export const parcaKollariYaptigi = (kollar: readonly ParcaKolu[]): KatilanKol[] => kollar.flatMap((k) => (k.sira === null ? [] : [{
  ilkSira: k.sira, katilmaSira: sonYaptigi(k)! + 1, siralar: k.siralar ?? [k.sira], adet: k.kaynak ? k.adet / k.carpan : 0, kayip: Math.max(0, k.adet - (k.cikan ?? 0)) / k.carpan, adimKaybi: true,
}]));
// Kol parça sayar mı: hatalı parçada çarpanı 1'den büyük adımda ve dalın içinde kalan her kolda evet (5164: öteki dal o mamulün parçasını yine
// yapar, mamul adedi düşerse iki dal birden eksilirdi). Adım ileride ayrılmış partiler için de yapılıyorsa hatalı parça
// yine parça sayar (5180): emrin kalan adedi kadar parça hatalıysa adet sıfıra inerdi. Kolun kendisinden ayrılan aynı emrin parçasıdır; onda kolun adedi düşer.
export const acilanParcaKolu = (
  e: { id: number; parcaEmirId: number | null; parcaCarpani: number | null },
  adimlar: readonly { id: number; sira: number; opNo: number; adetCarpani: number | null; onculler: readonly { id: number }[] | null }[],
  g: { adimSira: number; birlesmeOpNo: number | null; hatali: boolean; kolIcin?: number | undefined },
): { emirId: number; carpan: number } | null => {
  if (e.parcaEmirId !== null && e.parcaCarpani !== null) return { emirId: e.parcaEmirId, carpan: e.parcaCarpani };
  const adim = adimlar.find((i) => i.sira === g.adimSira);
  const carpan = adim?.adetCarpani ?? 1;
  if (g.hatali && (carpan > 1 || (g.kolIcin ?? 0) > 0)) return { emirId: e.id, carpan };
  const birlesmeSira = adimlar.find((i) => i.opNo === g.birlesmeOpNo)?.sira;
  if (adim === undefined || birlesmeSira === undefined) return null;
  const kolda = kolAdimlari(adimlar, g.adimSira, birlesmeSira);
  return dalIcindeMi(adimlar, kolda) && kolda.every((i) => (i.adetCarpani ?? 1) === carpan) ? { emirId: e.id, carpan } : null;
};
// Adımlar bir dalın parçası mı: ileride onlarla birleşen başka dal var ve ilki dışında dışarıdan parça almıyorlar (birleşme adımı mamulü yapar).
// Hatalı parçanın adımları konunca hatalı adım kimseye parça vermez; hiçbir yerde birleşmediği için dal sayılmaz.
export function dalIcindeMi(adimlar: readonly { id: number; sira: number; onculler: readonly { id: number }[] | null }[], bunlar: readonly { id: number; sira: number }[]): boolean {
  const ilk = adimlar.find((i) => i.id === bunlar[0]?.id);
  if (ilk === undefined || adimlar.some((i) => i.onculler === null)) return false;
  const gez = (bas: number, komsular: (id: number) => number[]): Set<number> => {
    const gorulen = new Set([bas]);
    for (const id of gorulen) for (const k of komsular(id)) gorulen.add(k);
    return gorulen;
  };
  const oncesi = gez(ilk.id, (id) => adetOnculleri(adimlar, adimlar.find((i) => i.id === id)!).map((o) => o.id));
  const ardil = (id: number): number[] => adimlar.filter((i) => adetOnculleri(adimlar, i).some((o) => o.id === id)).map((i) => i.id);
  const sonrasi = gez(ilk.id, ardil);
  const icinde = new Set(bunlar.map((i) => i.id));
  return adimlar.some((i) => !oncesi.has(i.id) && !sonrasi.has(i.id) && [...gez(i.id, ardil)].some((id) => sonrasi.has(id)))
    && bunlar.slice(1).every((b) => adetOnculleri(adimlar, adimlar.find((i) => i.id === b.id)!).every((o) => icinde.has(o.id)));
}
// Bu adımın çıkanını kullanan (doğrudan ya da arada) bir adım başladıysa ondan parça ayrılmaz. Dallı rotada öteki dalın başlamış olması
// engel değildir (5164).
export function ardiliBasladi(adimlar: readonly { id?: number; sira: number; durum: IsEmriDurumu; onculler?: readonly { id: number }[] | null }[], adimSira: number): boolean {
  const gelen = new Set([adimSira]);
  return [...adimlar].sort((a, b) => a.sira - b.sira).some((a) => {
    if (a.sira <= adimSira || !adetOnculleri(adimlar, a).some((o) => gelen.has(o.sira))) return false;
    gelen.add(a.sira);
    return a.durum !== 'bekliyor';
  });
}

// Soru 121 a (UE-PB1, UE-PB3'ün yerine): bölünen adım çalışıyor olabilir, yalnız orada henüz üretilmemiş adet bölünür; bitmiş adımdan
// bölünmez, sonraki adımlar başlamamış olmalı. Önceki adımların bitmesi gerekmez. Planlı birleşme adımı bölünen adımdan sonra gelir (UE-PB8).
// muayeneReti: bizdeki muayenede kabul edilenle sonraki adım başlamış olabilir; ret, karar bekleyen parçadan ayrılır ve o adıma sonra katılır.
export function bolmeIhlali(d: BolmeDurumu, adimSira: number, adet: number, birlesmeOpNo: number | null = null, muayeneReti = false): string | null {
  const acik = acikEmirIhlali(d.durum, d.arsiv);
  if (acik !== null) return acik;
  const bolunen = d.isEmirleri.find((i) => i.sira === adimSira);
  if (bolunen === undefined) return BOLME_ADIM_YOK;
  if (bolunen.durum === 'tamam' || (!muayeneReti && ardiliBasladi(d.isEmirleri, adimSira))) return BOLME_BASLAMIS;
  if (birlesmeOpNo !== null && !d.isEmirleri.some((i) => i.opNo === birlesmeOpNo && i.sira > adimSira)) return BOLME_BIRLESME_ADIMI;
  const elde = eldekiAdet(d, adimSira);
  if (!Number.isInteger(adet) || adet < 1 || adet >= elde) return BOLME_ADET;
  if (adet * adimCarpani(d, adimSira) <= eldekiParca(d, adimSira) - bolunendeSayilan(d, adimSira)) {
    return adet <= dagitilacakAdet(d, adimSira) ? null : lotlardanAzIletisi(dagitilacakAdet(d, adimSira));
  }
  const fasonda = fasondaKalan(d, adimSira);
  return fasonda === 0 ? BOLME_URETILMIS : bolmeFasondaIletisi(fasonda, dagitilacakAdet(d, adimSira));
}

// 4282 (kullanıcı kararı 08.12): partilere bölmede emrin bölünen adımdaki üretilmemiş bütün adedi 2-20 partiye dağıtılır; ana emirde
// yalnız o adımda sayılmış adet kalır. Sayılmış adet yoksa ana emrin o adımdan sonra işi kalmaz, partilerin üst kaydı olur.
export const DAGITIM_ASGARI_PARTI = 2;
export const DAGITIM_AZAMI_PARTI = 20;
export const DAGITIM_EN_AZ = 'En az 2 parti girin.';
export const DAGITIM_EN_COK = 'En çok 20 parti; parti başına adedi büyütün.';
export const DAGITIM_ADET = 'Her partinin adedi 1 ya da daha büyük tam sayı olmalı.';
export const dagitimToplamIletisi = (hedef: number, toplam: number): string =>
  toplam < hedef
    ? `Partilerin toplamı ${String(hedef)} olmalı; dağıtılmayan ${String(hedef - toplam)} adet.`
    : `Partilerin toplamı ${String(hedef)} olmalı; partiler ${String(toplam - hedef)} adet fazla.`;
// 4282 D6: /bol yalnız kol ayırır (birleşme adımı zorunlu); partiye bölme bütün adedi tek işlemde dağıtan ayrı uçtadır.
export const PARTI_BOL_KAPALI = 'Partilere bölme "Partilere dağıt" ile yapılır: emrin bütün adedi 2-20 partiye dağılır. Burada yalnız kol ayrılır; birleşme adımını seçin.';
export const UST_KAYIT_ISLEM = 'Bu emir partilere dağıtıldı; ana emir üretmez. İşlemi partilerden birinde yapın.';
// Açık kolu (planlı birleşmeli ya da hatalı parça kolu) olan emir dağıtılmaz: kol katılınca üst kayda adet düşer, üretilemezdi.
export const DAGITIM_ACIK_KOL = 'Emrin ana emre katılacak açık kolu var; kol katıldıktan sonra partilere dağıtın.';
// Katılacak kol birleşme adımını taşımaz: dağıtılsa partileri o adımı görmeden biter, ana emir de onları beklerdi.
export const dagitimKatilacakKol = (birlesmeOpNo: number): string =>
  `Bu emir ana emre OP ${String(birlesmeOpNo)} adımında katılacak; dağıtılan partiler o adımı görmeden biter. Önce emrin ayrıntısında "Kolun devamı" altından "Ayrı ilerler" deyin, sonra partilere dağıtın.`;

// 4282 madde 6 (Risk p3/p4): üst kaydın doğrudan partileri (birleşip kapananlar sayılmaz) kapanınca üst kayıt da kapanır. Karar durumdan:
// biri bitmişse 'bitti' (sağlamı 0: üretim partilerde sayılır, çift sayılmaz); başlama biten partilerin dolu başlamalarının en erkeni (yoksa
// en erken bitiş), bitiş en geç bitiş. Hepsi iptalse 'iptal'. Açık parti varsa ya da sayılan parti yoksa null (üst kayıt açık kalır).
// Anlar boş gelebilir (veride bitmiş emrin başlaması ve bitişi dolu olsa da kural buna dayanmaz); boşsa yazan o anı kullanır.
export interface UstKaydinPartisi { durum: EmirDurumu; birlesti: boolean; baslama: string | null; bitis: string | null }
export type UstKaydinKapanisi = { durum: 'bitti'; baslama: string | null; bitis: string | null } | { durum: 'iptal' };
export function ustKaydinKapanisi(partiler: readonly UstKaydinPartisi[]): UstKaydinKapanisi | null {
  const sayilan = partiler.filter((p) => !p.birlesti);
  if (sayilan.length === 0 || sayilan.some((p) => p.durum !== 'bitti' && p.durum !== 'iptal')) return null;
  const biten = sayilan.filter((p) => p.durum === 'bitti');
  if (biten.length === 0) return { durum: 'iptal' };
  const enErken = (anlar: readonly (string | null)[]): string | null =>
    anlar.reduce<string | null>((a, b) => (b !== null && (a === null || Date.parse(b) < Date.parse(a)) ? b : a), null);
  const bitis = biten.map((p) => p.bitis).reduce<string | null>((a, b) => (b !== null && (a === null || Date.parse(b) > Date.parse(a)) ? b : a), null);
  return { durum: 'bitti', baslama: enErken(biten.map((p) => p.baslama)) ?? enErken(biten.map((p) => p.bitis)), bitis };
}

// Ekranda üst kaydın durumu partilerinden gelir: veride 'planli' kalır; partilerden biri başladıysa (ya da bittiyse) Başladı.
export function ustKaydinGorunenDurumu<D extends string>(durum: D, partiBasladi: boolean): D | 'basladi' {
  return durum === 'planli' && partiBasladi ? 'basladi' : durum;
}

// 4282: üst kaydın "N parti, X adet" özeti; iptal edilen ve başka partiye birleşip kapanan parti sayılmaz (adedi birleştiği partidedir).
export function ustKaydinOzeti(partiler: readonly { durum: string; birlesti: boolean; adet: number }[]): { parti: number; adet: number } {
  const sayilan = partiler.filter((p) => p.durum !== 'iptal' && !p.birlesti);
  return { parti: sayilan.length, adet: sayilan.reduce((t, p) => t + p.adet, 0) };
}

// Bölünen (çalışan) adımda sayılmış ya da firmaya gitmiş adet; dönen, gidenin içindedir. Sıfırsa o adımın işi bütünüyle partilerdedir: makine, kişi ve istasyonu partiler alır.
export function bolunendeSayilan(d: BolmeDurumu, adimSira: number): number {
  const bolunen = d.isEmirleri.find((i) => i.sira === adimSira);
  return bolunen === undefined || bolunen.durum === 'bekliyor' ? 0 : Math.max(d.bolunenIslenen ?? 0, d.firmayaGiden ?? 0, 0);
}
// Ana işte sayımından değil gidişinden kalan varsa giden adet (mamulle), yoksa 0: iletiyi seçer.
const fasondaKalan = (d: BolmeDurumu, adimSira: number): number =>
  ((d.firmayaGiden ?? 0) > Math.max(d.bolunenIslenen ?? 0, 0) ? Math.ceil((d.firmayaGiden ?? 0) / adimCarpani(d, adimSira) - 1e-9) : 0);
export const bolmeFasondaIletisi = (giden: number, kalan: number): string =>
  `${String(giden)} adet fasona gönderildi, ana işte kalır; ${kalan > 0 ? `en çok ${String(kalan)} adet bölünebilir.` : 'bölünecek adet kalmadı.'}`;
export const dagitimFasondaIletisi = (giden: number, hedef: number): string =>
  `${String(giden)} adet fasona gönderildi, ana işte kalır; ${hedef > 1 ? `partilerin toplamı ${String(hedef)} olmalı.` : hedef === 1 ? 'kalan 1 adet iki partiye dağıtılamaz.' : 'dağıtılacak adet kalmadı.'}`;

// Bölünen adımda dağıtılacak adet: elde kalan, o adımda sayılmış olan (çalışan adım) düşülerek.
export function dagitilacakAdet(d: BolmeDurumu, adimSira: number): number {
  return Math.max(Math.floor(Math.min(eldekiParca(d, adimSira) - bolunendeSayilan(d, adimSira), d.lotlardanAyrilabilir ?? Infinity) / adimCarpani(d, adimSira) + 1e-9), 0);
}

export function dagitimIhlali(d: BolmeDurumu, adimSira: number, adetler: readonly number[]): string | null {
  const acik = acikEmirIhlali(d.durum, d.arsiv);
  if (acik !== null) return acik;
  if (adetler.length < DAGITIM_ASGARI_PARTI) return DAGITIM_EN_AZ;
  if (adetler.length > DAGITIM_AZAMI_PARTI) return DAGITIM_EN_COK;
  if (adetler.some((a) => !Number.isInteger(a) || a < 1)) return DAGITIM_ADET;
  const bolunen = d.isEmirleri.find((i) => i.sira === adimSira);
  if (bolunen === undefined) return BOLME_ADIM_YOK;
  if (bolunen.durum === 'tamam' || d.isEmirleri.some((i) => i.sira > adimSira && i.durum !== 'bekliyor')) return BOLME_BASLAMIS;
  const hedef = dagitilacakAdet(d, adimSira);
  const toplam = adetler.reduce((t, a) => t + a, 0);
  if (toplam === hedef) return null;
  if (d.lotlardanAyrilabilir !== undefined && toplam > hedef) return lotlardanAzIletisi(hedef);
  const fasonda = fasondaKalan(d, adimSira);
  return fasonda === 0 ? dagitimToplamIletisi(hedef, toplam) : dagitimFasondaIletisi(fasonda, hedef);
}

// Dağıtımdan sonra ana emrin adedi ve üst kayıt olup olmadığı: bölünen adımda sayılmış adet ve emre katılmış kolun getirdiği parça hiçbir
// partiye girmez, ana emirde üretilmeye devam eder (5192). Kolu hurdayla kapanan ana üst kayıttır: üretecek parçası yoktur.
export function dagitimSonrasiAna(d: BolmeDurumu, adimSira: number, toplam: number): { adet: number; ustKayit: boolean } {
  return { adet: d.adet - toplam, ustKayit: bolunendeSayilan(d, adimSira) === 0 && (d.katilanGetirdi ?? 0) <= 0 && (d.lotlardanAyrilabilir === undefined || toplam >= eldekiAdet(d, adimSira)) };
}

export interface BirlestirmeTarafi {
  id: number;
  durum: EmirDurumu;
  arsiv: boolean;
  ustEmirId: number | null;
  bolunmeSira: number | null;
  // Planlı birleşmeli kolun üste katılacağı adım; kol o adımı ve sonrasını taşımaz.
  birlesmeOpNo: number | null;
  acikAltPartiVar: boolean;
  isEmirleri: readonly PartiAdimi[];
}

// Kaynak kapanır, adedi hedefe geçer. Hedef kaynağın üst emri ya da aynı adımdan bölünmüş kardeşidir: bölünmeden önceki adımları
// ikisi için de aynı emir yapmıştır, malzeme hesabı birleşmeden sonra da tutar. İki taraf aynı op numarasında bekler (kolda ek adım
// sıraları kaydırır, op aynı adımı gösterir); kaynağın bitmemiş ek adımı varsa birleşme o adımı yok ederdi (UE-PB5).
// Hiç başlamamış parti üst emrine bölmenin tersiyle döner (4673): bölme üstün o adımı bitmemiş ve sonrası başlamamışken yapılır
// (bolmeIhlali), geri alma da aynı durumda geçer; üstün önceki adımları bitmemiş ya da o adımı çalışıyor olabilir. Üstün adımları
// bölmenin kola verdiği adımlarla (kolAdimlari) karşılaştırılır: planlı birleşmeli kol birleşme adımını ve sonrasını taşımaz.
export function birlestirmeIhlali(kaynak: BirlestirmeTarafi, hedef: BirlestirmeTarafi): string | null {
  if (kaynak.id === hedef.id) return BIRLESTIRME_KENDISI;
  const acik = acikEmirIhlali(kaynak.durum, kaynak.arsiv) ?? acikEmirIhlali(hedef.durum, hedef.arsiv);
  if (acik !== null) return acik;
  if (kaynak.ustEmirId === null) return BIRLESTIRME_KOK;
  if (kaynak.acikAltPartiVar) return BIRLESTIRME_ALT_PARTILI;
  const usteDoner = hedef.id === kaynak.ustEmirId;
  const kardes = hedef.ustEmirId === kaynak.ustEmirId && hedef.bolunmeSira === kaynak.bolunmeSira;
  if (!usteDoner && !kardes) return BIRLESTIRME_AKRABA_DEGIL;
  if ((kaynak.durum === 'taslak') !== (hedef.durum === 'taslak')) return BIRLESTIRME_TASLAK;
  const kalan = (t: BirlestirmeTarafi, bas = siradakiIsEmri(t.isEmirleri)?.sira ?? null) =>
    bas === null ? [] : [...t.isEmirleri].filter((i) => i.sira >= bas).sort((a, b) => a.sira - b.sira);
  const geriAlma = usteDoner && kaynak.isEmirleri.every((i) => i.durum === 'bekliyor');
  const [kk, hk] = [kalan(kaynak), geriAlma ? kalan(hedef, kaynak.bolunmeSira) : kalan(hedef)];
  if (kk.some((i) => (i.tur ?? 'rota') !== 'rota')) return BIRLESTIRME_EK_ADIM;
  if (kk[0] === undefined || hk[0] === undefined || kk[0].opNo !== hk[0].opNo) return BIRLESTIRME_ADIM;
  if (geriAlma ? hk[0].durum === 'tamam' : hk[0].durum !== 'bekliyor') return BIRLESTIRME_ADIM;
  if ([...kk, ...hk.slice(1)].some((i) => i.durum !== 'bekliyor')) return BIRLESTIRME_ADIM;
  const ops = (k: readonly PartiAdimi[]) => k.map((i) => i.opNo).join(',');
  const birlesmeSira = kaynak.birlesmeOpNo === null ? null : hedef.isEmirleri.find((i) => i.opNo === kaynak.birlesmeOpNo)?.sira ?? null;
  const koldaki = usteDoner && kaynak.bolunmeSira !== null ? new Set(kolAdimlari(hedef.isEmirleri, kaynak.bolunmeSira, birlesmeSira)) : null;
  return ops(kk) === ops(koldaki === null ? hk : hk.filter((i) => koldaki.has(i))) ? null : BIRLESTIRME_ADIMLAR_FARKLI;
}

// Üst emrine dönen parti kapanır; ona bağlı açık kayıt (fason talebi ya da siparişi, gidiş kalemi, üretim lotu) kapanan emirde sahipsiz
// kalmasın diye dönüş durur (4673).
export interface UstDonusBaglari {
  tedarikler: readonly { asama: 'talep' | 'siparis'; talepNo: string; siparisNo: string | null }[];
  acikGidisVar: boolean;
  uretimLotuVar: boolean;
}
export function ustDonusIhlali(b: UstDonusBaglari): string | null {
  const t = b.tedarikler.find((x) => x.asama === 'siparis') ?? b.tedarikler[0];
  if (t !== undefined) {
    return t.asama === 'siparis' && t.siparisNo !== null
      ? `Partinin fason adımı ${t.siparisNo} siparişine bağlı; ana emre dönmeden önce sipariş iptal edilmeli.`
      : `Partinin fason adımı ${t.talepNo} satın alma talebine bağlı; ana emre dönmeden önce talep iptal edilmeli.`;
  }
  if (b.acikGidisVar) return UST_DONUS_GIDISLI;
  return b.uretimLotuVar ? UST_DONUS_LOTLU : null;
}

export interface KolDurumu {
  ustEmirId: number | null;
  birlesmeOpNo?: number | null;
  durum: EmirDurumu;
  arsiv: boolean;
  acikAltPartiVar: boolean;
  isEmirleri: readonly PartiAdimi[];
}

// Bölünmemiş emir de kol da ek adım alır (2530 a). Açık alt partisi olan emir (kök ya da kol) almaz: alt parti kopyaladığı adımları
// kendisi yapar, üstte değişen adım dizisi alt partinin bölünme ve birleşme sırasını bozardı.
function kolOrtak(k: KolDurumu): string | null {
  const acik = acikEmirIhlali(k.durum, k.arsiv);
  if (acik !== null) return acik;
  return k.acikAltPartiVar ? KOL_ALT_PARTILI : null;
}

// Emir seçerek ek adım açma: yeri formda seçilir, burada yalnız emrin kendisi sorulur (kolOrtak ile aynı kural). Açık partisi olanda iş
// partide açılır.
export function ekAdimAcilisi(k: KolDurumu, acikPartiVar: boolean, smartesEngeli: string | null): { yol: IsAcmaYolu; engel: string | null } {
  const engel = kolOrtak(k) ?? smartesEngeli;
  if (engel === null) return { yol: 'form', engel: null };
  return engel === KOL_ALT_PARTILI && acikPartiVar ? { yol: 'parti', engel: null } : { yol: 'yok', engel };
}

// UE-PB4: ek adım bölünmemiş emre ya da kola, başlamamış bölgeye girer; op numarası tekildir ve komşularının arasındadır (sıra op sırasını izler).
export function ekAdimIhlali(k: KolDurumu, ek: { oncekiOpNo: number | null; opNo: number }): string | null {
  return kolOrtak(k) ?? adimYeriIhlali(k.isEmirleri, ek, k.birlesmeOpNo ?? null);
}

// Eklenen adım başlamamış bölgeye girer; op numarası tekildir ve komşularının arasındadır (sıra op sırasını izler).
function adimYeriIhlali(isEmirleri: readonly PartiAdimi[], ek: { oncekiOpNo: number | null; opNo: number }, birlesmeOpNo: number | null): string | null {
  const sirali = [...isEmirleri].sort((a, b) => a.sira - b.sira);
  const yer = ek.oncekiOpNo === null ? -1 : sirali.findIndex((i) => i.opNo === ek.oncekiOpNo);
  if (ek.oncekiOpNo !== null && yer < 0) return EK_ADIM_YERI_YOK;
  const onceki = yer < 0 ? undefined : sirali[yer];
  const sonraki = sirali[yer + 1];
  if (sonraki !== undefined && sonraki.durum !== 'bekliyor') return EK_ADIM_BASLAMIS;
  if (sonraki === undefined && onceki?.durum === 'tamam') return EK_ADIM_BASLAMIS;
  if (sirali.some((i) => i.opNo === ek.opNo)) return EK_ADIM_OP;
  if (onceki !== undefined && ek.opNo <= onceki.opNo) return EK_ADIM_OP;
  // Kolun sonuna giren adım üstteki birleşme adımından önce yapılır. 5781: alt parçadan üst parçaya geçilen yerde numara yeniden küçükten başlar
  // (1020, sonra 10); öncekinden küçük numara üst sınır değildir.
  const ustSinir = sonraki?.opNo ?? birlesmeOpNo;
  if (ustSinir !== null && ek.opNo >= ustSinir && (onceki === undefined || ustSinir > onceki.opNo)) return EK_ADIM_OP;
  return null;
}

// UE-RA-1..3 (B13): rotasız emrin adımları Reçete ve Rota'da eklenir, düzenlenir ve silinir. Rotalı emrin adımları rotadan gelir.
export const ROTALI_EMIR_ADIMI = 'Rotalı emrin adımları rotadan gelir.';
export const ROTASIZ_ADIM_BASLAMIS = 'Yalnız başlamamış adım düzenlenir ya da silinir.';
export const IS_EMRI_SIPARISE_BAGLI = 'Bu iş emri bir satın alma siparişine bağlı; önce siparişteki iş emri bağını kaldırın.';
export const IS_EMRI_STOK_HAREKETLI = 'Bu iş emrinin stok hareketi var, silinemez.';
export const IS_EMRI_SMARTESE_BAGLI = "SmartES'teki iş emrine bağlı adım silinmez; SmartES adedi bu adıma yazılır.";
// Randevu ve karar satırları geri alınsa da silinmez (değişmez kayıt); adım bu yüzden emirden çıkmaz, çıkışı söylenir.
export const IS_EMRI_MUAYENE_KAYITLI = 'Bu kaynağında muayene adımında randevu ya da karar kaydı var, adım emirden çıkarılamaz. Adımı rotada bırakın ya da emri şimdiki adımlarıyla bitirin.';
export const IS_EMRI_MALIYETI_DONDURULMUS = 'Bu iş emrinin maliyeti projede dondurulmuş, silinemez.';
export const IS_EMRI_BAGLI_KAYIT = 'Bu iş emrine başka bir kayıt bağlı; önce o bağı kaldırın.';

interface RotasizEmirDurumu { durum: EmirDurumu; arsiv: boolean; kaynakRotaRevizyonId: number | null; isEmirleri: readonly PartiAdimi[] }

const rotasizOrtak = (e: RotasizEmirDurumu): string | null =>
  acikEmirIhlali(e.durum, e.arsiv) ?? (e.kaynakRotaRevizyonId === null ? null : ROTALI_EMIR_ADIMI);

export const rotasizAdimEkleIhlali = (e: RotasizEmirDurumu, ek: { oncekiOpNo: number | null; opNo: number }): string | null =>
  rotasizOrtak(e) ?? adimYeriIhlali(e.isEmirleri, ek, null);

// Düzenleme ve silme: yalnız bekleyen adım. Rotasız emir son adımı da silinip adımsız kalabilir (IS_EMIRSIZ bu emirde aranmaz).
export function rotasizAdimDegisimIhlali(e: RotasizEmirDurumu, opNo: number): string | null {
  const ortak = rotasizOrtak(e);
  if (ortak !== null) return ortak;
  const adim = e.isEmirleri.find((i) => i.opNo === opNo);
  if (adim === undefined) return IS_EMRI_YOK;
  return adim.durum === 'bekliyor' ? null : ROTASIZ_ADIM_BASLAMIS;
}

// Rota ile aynı kural (rota/kurallar.ts girdiOlabilirMi): ticari mal alınıp satılır, hizmet malzeme değildir; ikisi girdi olmaz.
// Rota bu modülü çağırır (ADR 0006), bu yüzden kural burada ayrıca tutulur.
const GIRDI_OLMAYAN_TURLER: readonly string[] = ['ticari_mal', 'hizmet'];
export const BILESEN_GECERSIZ = 'Bileşen aktif bir malzeme olmalı; ticari mal ve hizmet girdi olamaz.';
export const bilesenOlabilirMi = (m: { tur: string; onayDurumu: string } | null | undefined): boolean =>
  m != null && m.onayDurumu === 'aktif' && !GIRDI_OLMAYAN_TURLER.includes(m.tur);

export function ekAdimKaldirIhlali(k: KolDurumu, opNo: number): string | null {
  const ortak = kolOrtak(k);
  if (ortak !== null) return ortak;
  const adim = k.isEmirleri.find((i) => i.opNo === opNo);
  if (adim === undefined) return IS_EMRI_YOK;
  if ((adim.tur ?? 'rota') === 'rota') return EK_ADIM_ROTA;
  if (adim.durum !== 'bekliyor') return EK_ADIM_KALDIR_BASLAMIS;
  return k.isEmirleri.length > 1 ? null : IS_EMIRSIZ;
}

// UE-PB8: plan kolda, üstteki birleşme adımı bölünme adımından sonradır ve başlamamıştır; kolun o adım ve sonrasındaki adımları
// başlamamıştır (kaldırılırlar) ve önünde en az bir bitmemiş adım kalır.
export function birlesmePlaniIhlali(
  k: KolDurumu & { bolunmeSira: number | null },
  ust: { durum: EmirDurumu; arsiv: boolean; ustKayit: boolean; isEmirleri: readonly PartiAdimi[] },
  birlesmeOpNo: number,
): string | null {
  if (k.ustEmirId === null) return BIRLESME_PLANI_KOLDA;
  if (ust.ustKayit) return BIRLESME_UST_KAYIT;
  const ortak = kolOrtak(k) ?? acikEmirIhlali(ust.durum, ust.arsiv);
  if (ortak !== null) return ortak;
  if (k.birlesmeOpNo != null) return BIRLESME_PLANI_VAR;
  const hedef = ust.isEmirleri.find((i) => i.opNo === birlesmeOpNo);
  if (hedef === undefined || k.bolunmeSira === null || hedef.sira <= k.bolunmeSira) return BIRLESME_ADIMI_YOK;
  if (hedef.durum !== 'bekliyor') return BIRLESME_ADIMI_BASLAMIS;
  const sirali = [...k.isEmirleri].sort((a, b) => a.sira - b.sira);
  const kesim = sirali.findIndex((i) => i.opNo === birlesmeOpNo);
  if (kesim < 0) return BIRLESME_KOL_ILERLEDI;
  if (sirali.slice(kesim).some((i) => i.durum !== 'bekliyor')) return BIRLESME_KOL_ILERLEDI;
  return sirali.slice(0, kesim).some((i) => i.durum !== 'tamam') ? null : BIRLESME_KOL_ILERLEDI;
}

// Dalın içinden ayrılan kol (5164) ayrı ilerlerse mamul adediyle sürer: birleşme adımını kendisi yapar, öteki dalın parçasını üst emirden alır.
// Üstte en az bir mamul kalmalıdır. Döner: kolun mamul adedi ya da ret.
export const DAL_KOLU_AYRILAMAZ = 'Bu kol işin yalnız bir dalının parçasını taşıyor ve ana işte onsuz tamamlanacak parça kalmıyor; ana işe katılması gerekir.';
export function ayriIlerleyenAdet(kol: { adet: number; parcaCarpani: number | null }, ustAdet: number): number | string {
  const mamul = kol.adet / (kol.parcaCarpani ?? 1);
  return Number.isInteger(mamul) && mamul < ustAdet ? mamul : DAL_KOLU_AYRILAMAZ;
}

// Birleşmeden iptal edilen kollarla işin vazgeçtiği mamul: aynı yoldaki kayıplar toplanır, ayrı dallarda eksilen aynı mamuldür (en çoğu sayılır).
export function vazgecilenMamul(
  adimlar: readonly { id?: number; sira: number; onculler?: readonly { id: number }[] | null }[], iptaller: readonly { sira: number; mamul: number }[],
): number {
  const kayip = new Map<number, number>();
  for (const a of [...adimlar].sort((x, y) => x.sira - y.sira)) {
    const burada = iptaller.reduce((t, k) => t + (k.sira === a.sira ? k.mamul : 0), 0);
    kayip.set(a.sira, burada + Math.max(0, ...adetOnculleri(adimlar, a).map((o) => kayip.get(o.sira) ?? 0)));
  }
  return Math.max(0, ...kayip.values());
}

// ustteAdimVar: kol birleşme adımı ve sonrasını üstten kopyalar; adım üstte yoksa kol o işi görmeden biterdi.
export function birlesmePlaniKaldirIhlali(k: KolDurumu, ustteAdimVar: boolean): string | null {
  if (k.ustEmirId === null) return BIRLESME_PLANI_KOLDA;
  return kolOrtak(k) ?? (k.birlesmeOpNo == null ? BIRLESME_PLANI_YOK : ustteAdimVar ? null : birlesmeAdimiUstteYok(k.birlesmeOpNo));
}

// UE-PB6, 6a: planlı birleşme adımı, kol gelmeden bekleyen bağımlılıkta başlamaz; hiçbir bağımlılıkta kol gelmeden bitmez.
// Akışlı (ya da bağımsız) adım gelen adet kadar başlar (PB-K3).
export function birlesmeBeklemeIhlali(
  adim: { opNo: number; bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz' },
  acikKollarinBirlesmeOplari: readonly number[],
  komut: 'baslat' | 'bitir',
): string | null {
  if (!acikKollarinBirlesmeOplari.includes(adim.opNo)) return null;
  if (komut === 'bitir') return BIRLESME_GELMEDI;
  return adim.bagimlilik === 'bekleyen' ? BIRLESME_BEKLENIYOR : null;
}

// 4697: birleşme adımını tutan açık kollar. Hatalı parçanın kolu (kararı bekleyen ya da rework'te) ayarla geçilebilir; planlamanın böldüğü
// ve kısmi fasona ayrılan kol geçilmez. 4877: kararı Durdur kipinde kurul imzası bekleyen kol da geçilmez.
export interface BekleyenKol { birlesmeOpNo: number; adet: number; hatali: 'karar' | 'rework' | 'kurul' | null }
export const kurulDurduruyor = (adet: number): string => `Bu adıma katılacak ${String(adet)} parçanın kararı kurul imzasında; imzalar bitmeden adım başlamaz.`;
export function hataliKolBeklemesi(
  adim: { opNo: number; bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz' }, kollar: readonly BekleyenKol[],
): { ihlal: string; gecilebilir: { karar: number; rework: number } | null } | null {
  const buAdim = kollar.filter((k) => k.birlesmeOpNo === adim.opNo);
  const ihlal = birlesmeBeklemeIhlali(adim, buAdim.map((k) => k.birlesmeOpNo), 'baslat');
  if (ihlal === null) return null;
  if (buAdim.some((k) => k.hatali === null)) return { ihlal, gecilebilir: null };
  const topla = (h: BekleyenKol['hatali']) => buAdim.reduce((t, k) => t + (k.hatali === h ? k.adet : 0), 0);
  if (topla('kurul') > 0) return { ihlal: kurulDurduruyor(topla('kurul')), gecilebilir: null };
  return { ihlal, gecilebilir: { karar: topla('karar'), rework: topla('rework') } };
}
export function hataliBeklerkenUyarisi(b: { karar: number; rework: number }): string {
  const parcalar = [...(b.karar > 0 ? [`${b.karar} parça kalite kararı`] : []), ...(b.rework > 0 ? [`${b.rework} parça rework`] : [])];
  return `Önceki adımda ${parcalar.join(', ')} bekliyor; iş sağlam parçalarla başladı.`;
}
// 5439: emrin sonucu belli olmamış hatalı parçaları. karar: kalite kararı bekleyen; islenen: rework'te ya da kabul edilip kalan adımlarını yapan.
// bitti: emrin ve sonuçlanmış hatalı kollarının sağlamı.
export type { BekleyenHatali };
const bekleyenler = (b: BekleyenHatali): string => [...(b.karar > 0 ? [`${b.karar} parça kalite kararı bekliyor`] : []), ...(b.islenen > 0 ? [`${b.islenen} parça işleniyor`] : [])].join(', ');
export const bitisteBekleyenUyarisi = (b: BekleyenHatali): string => `${b.bitti} parça bitti. ${bekleyenler(b)}; gelirse bu adım devam eder.`;
export const bekleyenHataliKapanisIhlali = (b: BekleyenHatali | undefined): string | null => (b === undefined ? null : `${bekleyenler(b)}; emir hepsi sonuçlanınca kapanır.`);
export const TESLIMSIZ_BASLATMA_UYARISI = 'Önceki adımın parçası bu istasyonda teslim alınmadan iş başladı; parça gelince teslim alın.';

// 4694-1 a: kalitede (ya da rework'te) bekleyen hatalı parçanın birleşeceği adım parça gelmeden biterse birleşme sıradaki bitmemiş adıma
// kayar ve parça aradaki adımları (kopya) kendi kolunda yapar. hedef null: arkada bitmemiş adım yok; kol son adımı da kendisi yapar, üste
// katılmaz (5439). null: kaymaz, adım parçayı bekler (BIRLESME_GELMEDI): dallı
// rota (sıradaki adım başka dalın olabilir), arada ya da hedefte kontrol adımı (kararı fasonun gidişine bağlıdır) ve kolda aynı OP'nin varlığı.
// kararAdimlari (5161): emrin kendisindeki hatalı parçanın kalite, rework ve tekrar adımları, yerine geçtikleri hatalı adımla. Onlar emrin kendi
// parçasınındır: kalite adımı kararla kapanır ve kolu beklemez. Birleşme onları atlar; arkalarında adım yoksa oraya konur, kol rotayı kendisi bitirir (5096).
export function birlesmeKaymasi<T extends {
  id: number; opNo: number; sira: number; durum: string; tur: string; ekAciklama: string | null; kontrolDisi?: boolean; onculler: readonly { id: number }[] | null;
}>(adimlar: readonly T[], adim: { sira: number }, kolOplari: ReadonlySet<number>, kararAdimlari: ReadonlyMap<number, number> = new Map()): { hedef: T | null; kopya: T[] } | null {
  const asil = (id: number): number => { const a = kararAdimlari.get(id); return a === undefined ? id : asil(a); };
  const butun = [...adimlar].sort((a, b) => a.sira - b.sira);
  const sirali = butun.filter((i) => !kararAdimlari.has(i.id));
  if (sirali.some((i, n) => i.onculler !== null && (n === 0 ? i.onculler.length > 0 : i.onculler.length !== 1 || asil(i.onculler[0]!.id) !== sirali[n - 1]!.id))) return null;
  const bekler = (i: T): boolean => i.sira > adim.sira && i.durum !== 'tamam';
  const hedef = sirali.find(bekler) ?? butun.find(bekler);
  if (hedef === undefined) {
    const kalan = sirali.filter((i) => i.sira >= adim.sira);
    return kalan.some((i) => kontrolAdimiMi(i)) ? null : { hedef: null, kopya: kalan };
  }
  const kopya = sirali.filter((i) => i.sira >= adim.sira && i.sira < hedef.sira);
  return [...kopya, hedef].some((i) => kontrolAdimiMi(i)) || kopya.some((i) => kolOplari.has(i.opNo)) ? null : { hedef, kopya };
}

// UE-PB2: ileri adımdan bölünen kol, üst emrin bölünme adımının öncülleri bitmeden başlamaz. Öncül adetOnculleri'ndendir: dallı rotada
// sıradaki önceki adım başka dalın adımı olabilir. Veride bölünme sırası kaymış kol (5164) yanlış adımı bekleyip kilitlenmesin: kolun üstte
// karşılığı olan ilk adımının öncülleri bittiyse de başlar.
export function kolBaslamaIhlali(
  bolunmeSira: number | null, ustIsEmirleri: readonly (PartiAdimi & { onculler?: readonly { id: number }[] | null })[] | null, kolIsEmirleri: readonly { opNo: number; sira: number }[] = [],
): string | null {
  if (bolunmeSira === null || ustIsEmirleri === null) return null;
  const hazir = (adim: { sira: number; onculler?: readonly { id: number }[] | null }): boolean => adetOnculleri(ustIsEmirleri, adim).every((o) => o.durum === 'tamam');
  const karsiligi = [...kolIsEmirleri].sort((a, b) => a.sira - b.sira).flatMap((k) => ustIsEmirleri.filter((i) => i.opNo === k.opNo))[0];
  return hazir(ustIsEmirleri.find((i) => i.sira === bolunmeSira) ?? { sira: bolunmeSira }) || (karsiligi !== undefined && hazir(karsiligi)) ? null : KOL_ONCEKI_BITMEDI;
}

// Dalların birleştiği adımı kol yapıyorsa, kolda olmayan paralel dalın üst emirdeki adımı bitince başlar (5532): bitmeden sayılsa parçanın
// karşılığı stokta bulunmaz, sonradan da düşmezdi. Bölündüğü adımın öncülleri kolBaslamaIhlali'ndedir.
export function kolOtekiDalIhlali(
  bolunmeSira: number | null, ustIsEmirleri: readonly (PartiAdimi & { id?: number; opNo: number; tur?: string; dal?: string | null; onculler?: readonly { id: number }[] | null })[] | null, koldakiOplar: readonly number[], opNo: number,
): string | null {
  const adim = ustIsEmirleri?.find((i) => i.opNo === opNo);
  if (bolunmeSira === null || ustIsEmirleri === null || adim?.onculler == null || adim.sira === bolunmeSira) return null;
  const kolda = new Set(kolAdimlari(ustIsEmirleri, bolunmeSira, null, koldakiOplar).map((i) => i.opNo));
  const bekleyen = adetOnculleri(ustIsEmirleri, adim).filter((o) => !koldakiOplar.includes(o.opNo) && !kolda.has(o.opNo) && o.durum !== 'tamam');
  return bekleyen.length === 0 ? null : kolOtekiDalBitmedi(bekleyen.map((o) => o.opNo));
}

// Emrin adım sıraları değişince ondan bölünmüş kolların bölünme sırası da aynı adımla gider (5164): sıra yerinde kalırsa başka adımı gösterir,
// kol o adımı bekler ve adedi o adımdan düşer. Bölündüğü adım silindiyse kol arkasındaki ilk kalan adımdan bölünmüş sayılır.
export function bolunmeSiralari(once: readonly { id: number; sira: number }[], simdi: ReadonlyMap<number, number>): { eski: number; yeni: number }[] {
  const sirali = [...once].sort((a, b) => a.sira - b.sira);
  return sirali.flatMap((a, n) => {
    const kalan = sirali.slice(n).find((x) => simdi.has(x.id));
    const yeni = kalan === undefined ? Math.max(0, ...simdi.values()) + 1 : simdi.get(kalan.id)!;
    return yeni === a.sira ? [] : [{ eski: a.sira, yeni }];
  });
}

// Bölünen parti kolu üstün numarasını taşır; kaçıncı kol olduğu sona eklenir (katılan ve iptal kollar da sayılır, numara yeniden verilmez).
export const kolEmirNo = (ustNo: string, kolSirasi: number): string => `${ustNo}/${kolSirasi}`;

export const AYAR_YINELENDI = 'Bu iş için hazırlık zaten başladı; başlatınca hazırlık kapanır.';
export const AYAR_PLANLI_DEGIL = 'Hazırlık yalnız başlamamış (planlı) işte başlar.';

// Ayar yalnız planlı emirde başlar (başlatma ayarı kapatır) ve iş başına bir kez yazılır.
export function ayarIhlali(durum: EmirDurumu, ayarVar: boolean): string | null {
  if (durum !== 'planli') return AYAR_PLANLI_DEGIL;
  return ayarVar ? AYAR_YINELENDI : null;
}

export const HAZIRLIK_BASLAMADI = 'Hazırlık başlamadı; durdurulacak bir şey yok.';
export const HAZIRLIK_ZATEN_DURDU = 'Hazırlık zaten durdu; önce hazırlığa devam edin.';
export const HAZIRLIK_DURMADI = 'Hazırlık durmuş değil; devam edilecek bir şey yok.';
// Hazırlık duruşu (5344) yalnız başlamamış ve hazırlığı açılmış işte olur; çalışan işin duruşu üretim duruşudur.
export function hazirlikDurdurmaIhlali(durum: EmirDurumu, ayarVar: boolean, durdu: boolean): string | null {
  if (durum !== 'planli') return AYAR_PLANLI_DEGIL;
  if (!ayarVar) return HAZIRLIK_BASLAMADI;
  return durdu ? HAZIRLIK_ZATEN_DURDU : null;
}

// 3649: adımın son "kurulum anı": durdurulup devam ile dönülen adımda son dönüşün (durdur'dan sonraki ilk devam) zamanı; dönüş yoksa adımın
// başladığı an. Duraklat-devam kısa moladır, dönüş sayılmaz; ama duraklatma sırasında makineyi başka iş kullandıysa (makine devri) o duraklatma
// 'devir' olarak gelir ve durdur gibi sayılır. Plan (hazırlığın yeniden eklenmesi) ve ilk parça kapısı aynı kuralı okur.
export interface KurulumOlayi { olay: 'ayar' | 'duraklat' | 'durdur' | 'devir' | 'devam'; zaman: string }
export function adimSonKurulumAni(baslama: string | null, olaylar: readonly KurulumOlayi[]): string | null {
  if (baslama === null) return null;
  let son = baslama;
  let durdu = false;
  for (const o of [...olaylar].sort((a, b) => Date.parse(a.zaman) - Date.parse(b.zaman))) {
    if (o.olay === 'durdur' || o.olay === 'devir') durdu = true;
    else if (o.olay === 'devam' && durdu) { durdu = false; son = o.zaman; }
  }
  return son;
}

export interface SureOlayi {
  olay: 'duraklat' | 'durdur' | 'devam';
  zaman: string;
}

export interface SureSayimi {
  tur: 'saglam' | 'hurda';
  adet: number;
  duzeltme: boolean;
  zaman: string;
}

export interface SureGirdisi {
  baslama: string | null;
  bitis: string | null;
  // Bitmemiş işte pencere bu ana kadar uzanır.
  simdi: string;
  ayarlar: readonly string[];
  olaylar: readonly SureOlayi[];
  sayimlar: readonly SureSayimi[];
  // Hazırlık sürerken durulan aralıklar; hazırlık süresinden düşülür.
  hazirlikDuruslari?: readonly HazirlikDurusu[];
  // 4851: iş SmartES'te sürerken tezgâhının başka işte olduğu aralıklar; net süreye girmez. Bitişi boş aralık pencere sonuna kadardır.
  tezgahsiz?: readonly { bas: string; bitis: string | null }[];
}

export interface SureOzeti {
  saglam: number;
  hurda: number;
  hazirlikDk: number | null;
  brutBirimDk: number | null;
  netBirimDk: number | null;
  tekliAraliklarDk: number[];
  tekliOrtalamaDk: number | null;
}

const ms = (iso: string): number => new Date(iso).getTime();
const dakika = (sure: number): number => Math.round((sure / 60_000) * 100) / 100;

// Duraklama ve duruş aralıkları: duraklat ya da durdur ile sonraki devam arası; kapanmamışsa pencere sonuna kadar.
function durusAraliklari(olaylar: readonly SureOlayi[], son: number): [number, number][] {
  const araliklar: [number, number][] = [];
  let bas: number | null = null;
  for (const o of [...olaylar].sort((a, b) => ms(a.zaman) - ms(b.zaman))) {
    if (o.olay === 'devam') {
      if (bas !== null) araliklar.push([bas, ms(o.zaman)]);
      bas = null;
    } else bas ??= ms(o.zaman);
  }
  if (bas !== null) araliklar.push([bas, son]);
  return araliklar;
}

// Çakışan aralıklar bir kez düşülür (duruş ile tezgâhsız süre üst üste gelebilir).
function birlesikAraliklar(araliklar: readonly [number, number][]): [number, number][] {
  const sonuc: [number, number][] = [];
  for (const [a, b] of [...araliklar].sort((x, y) => x[0] - y[0])) {
    const onceki = sonuc.at(-1);
    if (onceki !== undefined && a <= onceki[1]) onceki[1] = Math.max(onceki[1], b);
    else sonuc.push([a, b]);
  }
  return sonuc;
}

// Aralığın duruşlar düşülmüş (net) uzunluğu.
function netSure(bas: number, son: number, duruslar: readonly [number, number][]): number {
  const kesisen = duruslar.reduce((t, [a, b]) => t + Math.max(0, Math.min(b, son) - Math.max(a, bas)), 0);
  return Math.max(0, son - bas - kesisen);
}

export interface HazirlikDurusu { baslangic: string; bitis: string | null }
// Hazırlığın net süresi (ms): duruşlar düşülür, üst üste binen bir kez sayılır, süren duruş aralığın sonuna kadardır. Hazırlık süresini
// okuyan her yer (süre özeti, maliyet, akış) bunu kullanır; aralığın uçlarını okuyan verir.
export const netHazirlikMs = (bas: number, son: number, duruslar: readonly HazirlikDurusu[]): number =>
  netSure(bas, son, birlesikAraliklar(duruslar.map((d): [number, number] => [ms(d.baslangic), d.bitis === null ? son : ms(d.bitis)])));

// Birim süre: brüt başlattan beri geçen süre ÷ (sağlam + hurda); net duraklama ve duruş düşülmüştür. Sayım yoksa null.
// Hazırlık başlatmadan önceki son ayar ile başlatma arasıdır. Tekli dizi art arda 1'er girilen sayımların net aralığıdır:
// ilk aralık başlatmadan ölçülür; toplu ya da düzeltme sayımı diziyi keser ve ardındaki ilk aralık sayılmaz.
export function isEmriSureOzeti(g: SureGirdisi): SureOzeti {
  const saglam = g.sayimlar.filter((s) => s.tur === 'saglam').reduce((t, s) => t + s.adet, 0);
  const hurda = g.sayimlar.filter((s) => s.tur === 'hurda').reduce((t, s) => t + s.adet, 0);
  const bos: SureOzeti = { saglam, hurda, hazirlikDk: null, brutBirimDk: null, netBirimDk: null, tekliAraliklarDk: [], tekliOrtalamaDk: null };
  if (g.baslama === null) return bos;
  const bas = ms(g.baslama);
  const son = ms(g.bitis ?? g.simdi);
  const oncekiAyarlar = g.ayarlar.map(ms).filter((a) => a <= bas);
  // Bütünü duruş olan hazırlık ölçüm değildir: sıfır yazılsa rota süre önerisi hazırlıksız iş sanırdı.
  const ayar = oncekiAyarlar.length === 0 ? null : Math.max(...oncekiAyarlar);
  const netHazirlik = ayar === null ? null : netHazirlikMs(ayar, bas, g.hazirlikDuruslari ?? []);
  const hazirlikDk = netHazirlik === null || (netHazirlik === 0 && ayar! < bas) ? null : dakika(netHazirlik);
  const duruslar = birlesikAraliklar([
    ...durusAraliklari(g.olaylar, son),
    ...(g.tezgahsiz ?? []).map((t): [number, number] => [ms(t.bas), t.bitis === null ? son : ms(t.bitis)]),
  ]);
  const adet = saglam + hurda;
  const tekliAraliklarDk: number[] = [];
  let onceki: number | null = bas;
  for (const s of [...g.sayimlar].sort((a, b) => ms(a.zaman) - ms(b.zaman))) {
    const an = ms(s.zaman);
    if (s.duzeltme || s.adet !== 1) {
      onceki = null;
      continue;
    }
    if (onceki !== null) tekliAraliklarDk.push(dakika(netSure(onceki, an, duruslar)));
    onceki = an;
  }
  return {
    saglam, hurda, hazirlikDk,
    brutBirimDk: adet > 0 ? dakika((son - bas) / adet) : null,
    netBirimDk: adet > 0 ? dakika(netSure(bas, son, duruslar) / adet) : null,
    tekliAraliklarDk,
    tekliOrtalamaDk: tekliAraliklarDk.length === 0
      ? null : Math.round((tekliAraliklarDk.reduce((t, a) => t + a, 0) / tekliAraliklarDk.length) * 100) / 100,
  };
}

export const REFAKAT_IPTAL = 'İptal edilmiş emrin refakat kartı basılmaz.';

// Refakat kartı emir başına tektir; iptal edilmiş (birleşip kapanan parti dahil) emirde basılmaz.
export const refakatIhlali = (durum: EmirDurumu): string | null => (durum === 'iptal' ? REFAKAT_IPTAL : null);

// QR yalnız kimlik taşır; ad, adet ve parça okutunca sunucudan okunur (basılan kart eskimez).
export const refakatQrMetni = (emirId: number): string => `${KOD_ONEKI['uretim-emri']}:${emirId}`;

// Başka çalışan varken katılım reddedilmez, uyarı döner: herkes kendi girdiğinden sorumludur, adet işin toplamına eklenir.
export const katilimUyarisi = (digerAdlari: readonly string[]): string | null =>
  digerAdlari.length === 0 ? null : `Bu işte ${digerAdlari.join(', ')} de çalışıyor; girdiğiniz adet aynı işin toplamına eklenir.`;

export const katilmaIhlali = (durum: EmirDurumu, calisma: CalismaDurumu, acikVar: boolean): string | null => {
  if (durum !== 'basladi') return BASLAMAMIS_EMIR;
  if (calisma !== 'calisiyor') return KATILIM_CALISMIYOR;
  return acikVar ? KATILIM_ACIK : null;
};

// Katılmış kolların bu adımda kendilerinin yaptığı adet (bölündüğü adım dahil, katıldığı adım hariç).
const kolBuAdimda = (k: KatilanKol, sira: number): boolean =>
  k.siralar === undefined ? k.ilkSira <= sira && sira < k.katilmaSira : k.siralar.includes(sira);
export const katilaninYaptigi = (katilanlar: readonly KatilanKol[], sira: number): number =>
  katilanlar.reduce((t, k) => t + (kolBuAdimda(k, sira) ? k.adet : 0), 0);
// 5192: bu adımı kendisi yapıp emre katılmış kolların getirdiği sağlam; hurda ve red ile kapanan kol bir şey getirmez.
export const katilaninGetirdigi = (kollar: readonly KatilanKol[], parcaKollari: readonly ParcaKolu[], sira: number): number =>
  kollar.reduce((t, k) => t + (k.adimKaybi !== true && kolBuAdimda(k, sira) ? Math.max(0, k.adet - k.kayip) : 0), 0)
  + parcaKollari.reduce((t, k) => t + (k.gelir && (k.siralar ?? [k.sira]).includes(sira) ? (k.cikan ?? 0) / k.carpan : 0), 0);

// Her adımın işleyeceği adet: taban (emir adedi ve bu adımı birlikte yapan kollar) önceki bitmiş adımın kaybı kadar azalır. Kayıp,
// bitmiş adımın tabanı ile sağlamı arasındaki farktır ve bitmemiş adımlardan sonrakilere taşınır; adet tabanı aşmaz (deneme "sonraki
// adımın hedefi hurdayı düşmüyor": OP10 40'tan 39 sağlam çıkınca OP20 39 parça işler).
// 1257 a: dallı adımda taban çarpanla büyür (bir mamul için o daldan kaç adet) ve kayıp mamul birimiyle öncüllerden gelir; birleştirmede en
// çok kaybeden dal belirler. Listesi olmayan (eski) adımın öncülü sırası bir küçük olan adımdır.
// İlk parça kararı bekleyen adet (kararBekleyen) kayıp değildir: karar gelince sağlam ya da red olur; o zamana kadar sonraki adıma sayılır.
// Katılmış kolun adedi emrin adedindedir (PB-K5), ama kol bölündüğü adımdan katıldığı adıma kadarki işi kendisi yapmıştır (4694): o
// adımların tabanından düşer; kolun getirmediği adet (hurda, red) katıldığı adımda kayıptır.
// adimKaybi (5069): kayıp katıldığı adımda değil, kolun son yaptığı adımda doğar; birleşmede öteki dalın kaybıyla toplanmaz.
// siralar: kolun yaptığı adımlar. Dallı rotada aradaki sıralarda öteki dalın adımı da vardır; kol onu yapmaz.
export interface KatilanKol { ilkSira: number; katilmaSira: number; adet: number; kayip: number; adimKaybi?: boolean; siralar?: readonly number[] }
// Başka partiden gelen (kardeş) kolda ortak adım yoktur: katıldığı adımdan önceki hiçbir adımı bu emir onun için yapmamıştır. Katıldığı
// adımı emirde olmayan kol sayılmaz.
export const katilanKollar = (
  emirId: number, adimlar: readonly { id?: number; sira: number; opNo: number; onculler?: readonly { id: number }[] | null }[],
  kollar: readonly { ustEmirId: number | null; bolunmeSira: number | null; birlesmeOpNo: number | null; adet: number; cikis: number | null; parcaKolu?: boolean }[],
  parcaKollari: readonly ParcaKolu[] = [],
): KatilanKol[] => [...parcaKollariYaptigi(parcaKollari), ...kollar.flatMap((k) => {
  if (k.parcaKolu === true) return [];
  const katilmaSira = adimlar.find((a) => a.opNo === k.birlesmeOpNo)?.sira;
  if (katilmaSira === undefined) return [];
  const ilkSira = k.ustEmirId === emirId ? (k.bolunmeSira ?? 0) : 0;
  const dalli = k.ustEmirId === emirId && adimlar.some((a) => a.onculler != null);
  return [{ ilkSira, katilmaSira, ...(dalli ? { siralar: kolAdimlari(adimlar, ilkSira, katilmaSira).map((a) => a.sira) } : {}), adet: k.adet, kayip: Math.max(0, k.adet - (k.cikis ?? k.adet)) }];
})];
export function adimAdetleri(
  adimlar: readonly {
    sira: number; durum: string; saglamAdet: number | null; id?: number; onculler?: readonly { id: number }[] | null; adetCarpani?: number | null;
    kararBekleyen?: number | null;
  }[],
  taban: (sira: number) => number,
  katilanlar: readonly KatilanKol[] = [],
): Map<number, number> {
  const sonuc = new Map<number, number>();
  const kayipCikan = new Map<number, number>();
  const sirali = [...adimlar].sort((x, y) => x.sira - y.sira);
  const sirasi = new Map(sirali.flatMap((a) => (a.id === undefined ? [] : [[a.id, a.sira] as const])));
  for (const [i, a] of sirali.entries()) {
    const carpan = a.adetCarpani ?? 1;
    // Kesirli çarpanda (alt düğümün kök başına adedi) taban tam parçaya yukarı yuvarlanır: yarım parça işlenmez, eksik istenmez.
    const t = Math.ceil((taban(a.sira) - katilaninYaptigi(katilanlar, a.sira)) * carpan - 1e-9);
    const onculSiralari = a.onculler == null
      ? (i === 0 ? [] : [sirali[i - 1]!.sira])
      : a.onculler.flatMap((o) => { const s = sirasi.get(o.id); return s === undefined ? [] : [s]; });
    const kayip = Math.max(0, ...onculSiralari.map((s) => kayipCikan.get(s) ?? 0))
      + katilanlar.reduce((n, k) => n + (k.katilmaSira === a.sira && k.adimKaybi !== true ? k.kayip : 0), 0);
    sonuc.set(a.sira, Math.min(t, Math.max(0, Math.floor(t - kayip * carpan + 1e-9))));
    kayipCikan.set(a.sira, (a.durum === 'tamam' && a.saglamAdet !== null ? Math.max(0, t - a.saglamAdet - (a.kararBekleyen ?? 0)) / carpan : kayip)
      + katilanlar.reduce((n, k) => n + (k.adimKaybi === true && k.katilmaSira - 1 === a.sira ? k.kayip : 0), 0));
  }
  return sonuc;
}

// 4730: hedefi 0 olan adımda (adimAdetleri) hedefi sıfırlayan adımın OP numarası: öncül zincirinde geriye doğru ilk sağlamsız bitmiş adım.
// Öncüller adimAdetleri'nin okuduğu gibidir. Hedef başka nedenle 0 ise (parçaları kol yaptı) null.
export function hedefiSifirlayanOp<T extends { id: number; sira: number; opNo: number; durum: string; saglamAdet: number | null; onculler?: readonly { id: number }[] | null }>(
  adimlar: readonly T[], adim: T,
): number | null {
  const sirali = [...adimlar].sort((x, y) => x.sira - y.sira);
  const onculleri = (a: T): T[] => {
    if (a.onculler != null) return a.onculler.flatMap((o) => sirali.filter((x) => x.id === o.id && x.sira < a.sira));
    const onceki = sirali.filter((x) => x.sira < a.sira).at(-1);
    return onceki === undefined ? [] : [onceki];
  };
  for (let katman = onculleri(adim); katman.length > 0; katman = katman.flatMap((a) => (a.durum === 'tamam' ? [] : onculleri(a)))) {
    const sifir = katman.find((a) => a.durum === 'tamam' && a.saglamAdet === 0);
    if (sifir !== undefined) return sifir.opNo;
  }
  return null;
}

// Emri henüz açılmamış rotanın (planın deneme emri, satış teklifi kalemi) adım adetleri: adimAdetleri'nin kuralı, kayıpsız; dal adımı
// çarpanla büyür (1257 a). Plan çarpanı kendisi uygulamaz, adedi buradan alır. Anahtar OP no.
export function rotadanAdimAdetleri(adet: number, adimlar: readonly { opNo: number; adetCarpani?: number | null }[]): Map<number, number> {
  const adetler = adimAdetleri(adimlar.map((a, i) => ({ sira: i + 1, durum: 'bekliyor', saglamAdet: null, adetCarpani: a.adetCarpani ?? null })), () => adet);
  return new Map(adimlar.map((a, i) => [a.opNo, adetler.get(i + 1) ?? adet]));
}

// Kullanıcı kararı (CA-2): termini girilmemiş fason adım, satın almanın geçmiş teslimat tahmini yoksa bu kadar gün sürer.
export const FASON_VARSAYILAN_GUN = 7;
const GUN_MS = 24 * 60 * 60_000;

// Öncül zincirinde geriye, ilk iç adıma kadar bitmemiş fason adımların süresi: termin, yoksa tahmin, yoksa varsayilanGun (planın motor
// ayarındaki fason süresi, 3355 a; verilmezse FASON_VARSAYILAN_GUN). Gönderilmiş
// (başlamış) fason adımda termin ilk gidişten sayılır: geçen gün düşülür, termini geçmiş adım beklemez (0). simdi verilmezse düşülmez.
// Zincir adetOnculleri'ndendir (B-2): dallı rotada paralel dalın fasonu bu adımı bekletmez; birleşme adımı öncül dallarından en uzun
// bekleyeni bekler. Listesi olmayan eski emirde zincir sıradır.
// 3257 a: adımın açık fason siparişinde teslim tarihi varsa (siparisGelisi: dönüş anı, ms) o esastır; kalan süre dönüşe kadardır, gönderilmiş
// adımda da geçen gün ayrıca düşülmez. Tarih yoksa ya da simdi verilmezse sıra yukarıdaki gibidir.
export function fasonBeklemesi(
  emrinIsEmirleri: readonly BeklemeAdimi[], sira: number,
  tahmin: (x: { sira: number; fasonFirmaId: number }) => number | null = () => null, simdi?: number,
  siparisGelisi: (x: { id?: number; sira: number }) => number | null = () => null,
  varsayilanGun: number = FASON_VARSAYILAN_GUN,
): number {
  return beklemeHesabi(emrinIsEmirleri, sira, { tahmin, simdi, siparisGelisi, varsayilanGun, rotaFasonuHaric: false });
}
// 4366 a: motora giden fason beklemesi. Rota adımının adımdan sonraki beklemesini motor kendisi kurar (bekleme işlemi; bitmiş adımda kalanı
// emir diliminden, opBekleme): burada sayılmaz, iki kez beklenmez. Ek adımın (rework, tamir, ek) beklemesini motor bilmez, sayılır. Ek adıma
// bitmiş öncülü gitmez (plandan düşmüştür): bitmiş rota adımının kalanı onun önünde burada sayılır (5792). bitenKalani: gün motorda şimdiden
// sayılacaksa (önündeki iş bitmiş) rota adımının önünde de sayılır; motor ikisini art arda bilmez (5798).
export function motorFasonBeklemesi(
  emrinIsEmirleri: readonly BeklemeAdimi[], sira: number,
  tahmin: (x: { sira: number; fasonFirmaId: number }) => number | null = () => null, simdi?: number,
  siparisGelisi: (x: { id?: number; sira: number }) => number | null = () => null,
  varsayilanGun: number = FASON_VARSAYILAN_GUN, bitenKalani = false,
): number {
  return beklemeHesabi(emrinIsEmirleri, sira, { tahmin, simdi, siparisGelisi, varsayilanGun, rotaFasonuHaric: false, motorda: true, bitenKalani });
}
// 4366 a: adımdan sonraki bekleme (gün): bitmemiş adımda tamamı; bitmiş adımda bitişinden bu yana geçen düşülür (0'ın altına inmez),
// bitişi bilinmeyen bitmiş adım beklemez. simdi verilmezse düşülmez.
export function adimBeklemesiGun(x: Pick<BeklemeAdimi, 'beklemeDk' | 'durum' | 'bitis'>, simdi?: number): number {
  const dk = x.beklemeDk == null ? 0 : Number(x.beklemeDk);
  if (!(Number.isFinite(dk) && dk > 0)) return 0;
  const gun = dk / (24 * 60);
  if (x.durum !== 'tamam') return gun;
  if (!x.bitis) return 0;
  return simdi === undefined ? gun : Math.max(0, gun - (simdi - Date.parse(x.bitis)) / GUN_MS);
}
// 4366 a: bitmiş adımın kalan beklemesi (saat); motor girdisi (emir dilimi, opBekleme). Kalmadıysa null.
export function beklemeKalaniSaat(x: Pick<BeklemeAdimi, 'beklemeDk' | 'durum' | 'bitis'>, simdi: number): number | null {
  if (x.durum !== 'tamam') return null;
  const gun = adimBeklemesiGun(x, simdi);
  return gun > 0 ? gun * 24 : null;
}

// 4298, 4362: bitmemiş dış kontrol adımının bekleme başlangıcından bu yana geçen gün: adım başladıysa başlamasından, öncüllerinin hepsi
// bittiyse son bitişten; başlamamışsa null. Plan bekleme hesabı ve motora giden emir dilimi (opYer gecenGun) aynı kuralı kullanır.
export function disKontrolGecenGun(
  emrinIsEmirleri: readonly BeklemeAdimi[], x: Pick<BeklemeAdimi, 'id' | 'sira' | 'onculler' | 'baslama'>, simdi: number,
): number | null {
  const onc = adetOnculleri(emrinIsEmirleri, x);
  const bitisler = onc.every((y) => y.durum === 'tamam') ? onc.map((y) => (y.bitis ? Date.parse(y.bitis) : Number.NaN)) : [];
  const bas = x.baslama ? Date.parse(x.baslama) : bitisler.length > 0 && bitisler.every(Number.isFinite) ? Math.max(...bitisler) : null;
  return bas === null ? null : Math.max(0, (simdi - bas) / GUN_MS);
}

// 5186, 5222: bitmemiş fason adımın gidişi, yalnız işin tamamı gittiyse: öncüllerin hepsi bitmiş ve geri alınmamış gidişler adımın işleyeceği
// adede ulaşmış olmalı. Kısmi gidişte kalan parçalar daha gitmedi, adım plan motorunda gönderilmemiş gibi sonraki çıkışı bekler. Gidiş anı
// adedi tamamlayan gidişindir. Hareketi olmayan başlamış adımda (eski kayıt) adımın başlamasıdır.
export function fasonGidisAni(
  emrinIsEmirleri: readonly BeklemeAdimi[], x: Pick<BeklemeAdimi, 'id' | 'sira' | 'onculler' | 'baslama'>,
  hareketler: readonly { id: number; yon: string; adet: number; zaman: string; tersHareketId: number | null }[] = [], hedef = 0,
): string | null {
  if (!x.baslama || !adetOnculleri(emrinIsEmirleri, x).every((y) => y.durum === 'tamam')) return null;
  const gidisler = hareketler.filter((h) => h.yon === 'gidis');
  if (gidisler.length === 0) return x.baslama;
  let giden = 0;
  for (const g of gidisler.filter((h) => h.tersHareketId === null).sort((a, b) => Date.parse(a.zaman) - Date.parse(b.zaman) || a.id - b.id)) {
    const net = g.adet + gidisler.filter((h) => h.tersHareketId === g.id).reduce((t, h) => t + h.adet, 0);
    giden += net;
    if (net > 0 && giden >= hedef) return g.zaman;
  }
  return null;
}

// 5217: emrin sonundaki dış işler. Fason ve dış kontrol adımı canlı plana yazılmaz; ardında plana giren açık iş kalmayan dış adımın dönüşü emrin
// bitişidir. Dönüş plan motorunun kuralıyla hesaplanır (motor/kancalar.js, engine.js tFason): siparişteki gün tutuyorsa o, yoksa süre;
// gitmemişte öncülünün bitişinden, gitmişte gidişten. Firmanın çıkış gününü yalnız motor bilir (plan kayıtlı dönüşü okur).
export type DisZincirAdimi = BeklemeAdimi & { id: number; gidis: number | null; siparisGelisi: number | null; tahminGun: number | null };
export const disAdimMi = (x: BeklemeAdimi): boolean => fasonMu(x) || x.kontrolDisi === true;
const planaGirmezMi = (x: BeklemeAdimi): boolean => x.tur !== undefined && otomatikKontrolMu({ tur: x.tur, ekAciklama: x.ekAciklama ?? null });
export const bittiMi = (x: BeklemeAdimi): boolean => x.durum === 'tamam' || x.durum === 'iptal';
export function sondakiDisAdimlar<T extends DisZincirAdimi>(adimlar: readonly T[]): T[] {
  const ardindaAcik = (x: T): boolean => adimlar.some((y) => adetOnculleri(adimlar, y).some((o) => o.id === x.id) && ((!bittiMi(y) && !planaGirmezMi(y)) || ardindaAcik(y)));
  return adimlar.filter((x) => disAdimMi(x) && !bittiMi(x) && !ardindaAcik(x));
}
// 5657: dış işin planlanan gidişi, öncüllerinin plandaki en geç bitişidir (bitisi: işin canlı plandaki bitişi, ISO); biri planda yersizse ya da öncülü
// yoksa null. Kendiliğinden kapanan kontrol ve iptal adım plana girmez, yerine onun öncülleri sorulur; dış öncülün plandaki yeri yoktur.
export function planlananGidis<T extends BeklemeAdimi & OnculluAdim>(adimlar: readonly T[], adim: T, bitisi: (isEmriId: number) => string | null): string | null {
  const bitisler = (x: T): (string | null)[] => adimOnculleri(adimlar, x).flatMap(({ adim: o }) => (o.durum === 'iptal' || (!disAdimMi(o) && planaGirmezMi(o)) ? bitisler(o) : [disAdimMi(o) ? null : bitisi(o.id)]));
  const l = bitisler(adim);
  return l.length === 0 || l.includes(null) ? null : l.reduce((t, b) => (Date.parse(b!) > Date.parse(t!) ? b : t));
}
// Son dış adımdan geriye, plana giren ilk açık işlere kadar açık dış adımlar (son adım başta) ve o işler.
export function disZincir<T extends DisZincirAdimi>(adimlar: readonly T[], son: T): { zincir: T[]; onculler: T[] } {
  const zincir: T[] = [], onculler: T[] = [], gorulen = new Set<number>();
  const gez = (x: T): void => {
    if (gorulen.has(x.id)) return;
    gorulen.add(x.id);
    if (!bittiMi(x) && !disAdimMi(x) && !planaGirmezMi(x)) { onculler.push(x); return; }
    if (bittiMi(x)) return;
    if (disAdimMi(x)) zincir.push(x);
    for (const o of adetOnculleri(adimlar, x)) gez(o);
  };
  gez(son);
  return { zincir, onculler: onculler.sort((a, b) => a.id - b.id) };
}
// Kayıtlı dönüşün bugünkü işe ait olup olmadığı bununla anlaşılır: her dış adımın firması, gün sayısı, siparişteki günü ve son adımın gönderilmesi.
export function disZincirIzi(adimlar: readonly DisZincirAdimi[], son: DisZincirAdimi): string {
  return disZincir(adimlar, son).zincir.map((x) =>
    [x.id, x.fasonFirmaId ?? '-', x.terminGun ?? '-', x.kontrolBeklemeGun ?? 0, x.siparisGelisi ?? '-', x.id === son.id && x.gidis !== null ? 'gitti' : ''].join(':')).join('|');
}
// bitisi: plana giren açık işin plandaki bitişi (ms); yeri yoksa null, dönüş de bilinmez. siparisten: dönüş siparişteki gündür.
export function disDonus(adimlar: readonly DisZincirAdimi[], son: DisZincirAdimi, bitisi: (isEmriId: number) => number | null, simdi: number, varsayilanGun: number = FASON_VARSAYILAN_GUN): { an: number; siparisten: boolean } | null {
  const SAAT = GUN_MS / 24;
  const bitis = (x: DisZincirAdimi): number | null => {
    if (bittiMi(x)) return x.bitis ? Date.parse(x.bitis) : simdi;
    if (disAdimMi(x)) return donus(x)?.an ?? null;
    return planaGirmezMi(x) ? hazir(x) : bitisi(x.id);
  };
  const hazir = (x: DisZincirAdimi): number | null => {
    let an = -Infinity;
    for (const o of adetOnculleri(adimlar, x)) { const b = bitis(o); if (b === null) return null; an = Math.max(an, b); }
    return Number.isFinite(an) ? an : simdi;
  };
  const donus = (x: DisZincirAdimi): { an: number; siparisten: boolean } | null => {
    const gun = x.terminGun ?? x.tahminGun;
    if (x.kontrolDisi === true) {
      const gecen = disKontrolGecenGun(adimlar, x, simdi), h = gecen === null ? hazir(x) : simdi;
      return h === null ? null : { an: Math.max(h, simdi) + Math.max(0, (gun ?? varsayilanGun) - (gecen ?? 0)) * GUN_MS, siparisten: false };
    }
    const sure = (gun === null ? varsayilanGun : gun + (x.kontrolBeklemeGun ?? 0)) * GUN_MS;
    if (x.gidis !== null) {
      if (x.siparisGelisi !== null && tesisGunu(simdi) <= tesisGunu(x.siparisGelisi)) return { an: Math.max(x.siparisGelisi, simdi + SAAT), siparisten: true };
      return { an: Math.max(simdi, x.gidis + sure), siparisten: false };
    }
    const h = hazir(x);
    if (h === null) return null;
    const cikis = Math.max(h, simdi);
    if (x.siparisGelisi !== null && x.siparisGelisi >= cikis + SAAT) return { an: x.siparisGelisi, siparisten: true };
    return { an: cikis + sure, siparisten: false };
  };
  return donus(son);
}

// 4194 a: motorFasonBeklemesi'nin rotadaki fason dışındaki payı (gün): kaynağında muayene ve elle eklenen fason (5807). Motor rotadaki fasonun
// süresini kendisi bilir; ona yalnız bu pay ek bekleme olarak verilir (plan girdisi fasonBekleme.muayeneGun).
export function muayeneBeklemesi(
  emrinIsEmirleri: readonly BeklemeAdimi[], sira: number, simdi?: number, varsayilanGun: number = FASON_VARSAYILAN_GUN,
  tahmin: (x: { sira: number; fasonFirmaId: number }) => number | null = () => null, siparisGelisi: (x: { id?: number; sira: number }) => number | null = () => null,
): number {
  return beklemeHesabi(emrinIsEmirleri, sira, { tahmin, simdi, siparisGelisi, varsayilanGun, rotaFasonuHaric: true, motorda: true });
}

type BeklemeAdimi = {
  id?: number; sira: number; fasonFirmaId: number | null; fasonFirmasiz?: boolean; terminGun: number | null; durum: string; baslama?: string | null; tur?: string;
  ekAciklama?: string | null; onculler?: readonly { id: number }[] | null; ayarSuresiDk?: string | null; kontrolDisi?: boolean; bitis?: string | null;
  beklemeDk?: string | null; kontrolBeklemeGun?: number | null;
};
function beklemeHesabi(emrinIsEmirleri: readonly BeklemeAdimi[], sira: number, o: {
  tahmin: (x: { sira: number; fasonFirmaId: number }) => number | null; simdi: number | undefined;
  siparisGelisi: (x: { id?: number; sira: number }) => number | null; varsayilanGun: number; rotaFasonuHaric: boolean; motorda?: boolean; bitenKalani?: boolean;
}): number {
  const { tahmin, simdi, siparisGelisi, varsayilanGun } = o;
  // 4366 a: öncülün adımdan sonraki beklemesi onun ardında beklenir. Motorun kendi kurduğu (rota adımı) beklemede yok.
  const rotada = (x: BeklemeAdimi | undefined): boolean => x?.tur === undefined || x.tur === 'rota';
  const hedef = emrinIsEmirleri.find((x) => x.sira === sira);
  const sonra = (x: BeklemeAdimi): number =>
    o.motorda === true && rotada(x) && (o.rotaFasonuHaric || x.durum !== 'tamam' || (rotada(hedef) && o.bitenKalani !== true)) ? 0 : adimBeklemesiGun(x, simdi);
  // Başlamış (yoldaki) ya da bitmiş adım önündeki bitmiş işin kalan beklemesini beklemez.
  const bekleme = (a: Pick<BeklemeAdimi, 'sira' | 'onculler'>, basladi = false): number =>
    Math.max(0, ...adetOnculleri(emrinIsEmirleri, a).map((x) => (basladi && x.durum === 'tamam' ? 0 : sonra(x)) + oncul(x)));
  const oncul = (x: BeklemeAdimi): number => {
    // Otomatik GKK plana girmez (süresiz, kaynaksız): fasonun beklemesi arkasındaki adıma geçer.
    if (x.tur !== undefined && otomatikGkkMi({ tur: x.tur, ekAciklama: x.ekAciklama ?? null })) return bekleme(x, x.durum === 'tamam');
    // 4194 a: kaynağında muayene de plana girmez (kapasite aranmaz): fason dönüşünden sonra muayene süresi kadar beklenir; süre boşsa
    // yalnız fasonun termini sayılır (rota uyarısı MUAYENE_SURESI_YOK kalır).
    if (x.tur !== undefined && otomatikMuayeneMi({ tur: x.tur, ekAciklama: x.ekAciklama ?? null })) {
      if (x.durum === 'tamam') return bekleme(x, true);
      const dk = x.ayarSuresiDk == null || x.ayarSuresiDk.trim() === '' ? 0 : Number(x.ayarSuresiDk);
      const gecen = simdi !== undefined && x.baslama ? Math.max(0, (simdi - Date.parse(x.baslama)) / GUN_MS) : 0;
      return Math.max(0, (Number.isFinite(dk) ? dk : 0) / (24 * 60) - gecen) + bekleme(x);
    }
    // 4298: rotadan gelen dış kontrol plana girmez; günü (boşsa fason varsayılanı) fasonun ardında beklenir. Geçen gün adımın başlamasından,
    // yoksa öncüllerinin hepsi bittiyse son bitişten düşülür (disKontrolGecenGun). 4362: motor onu fason gibi bilir (plan opYer
    // kontrolDisi, gecenGun): günü motora giden muayene payına girmez.
    if (x.kontrolDisi === true) {
      if (x.durum === 'tamam' || o.rotaFasonuHaric) return bekleme(x, x.durum === 'tamam');
      const gecen = simdi === undefined ? 0 : disKontrolGecenGun(emrinIsEmirleri, x, simdi) ?? 0;
      return Math.max(0, (x.terminGun ?? varsayilanGun) - gecen) + bekleme(x);
    }
    if (!fasonMu(x)) return 0;
    if (x.durum === 'tamam' || (o.rotaFasonuHaric && rotada(x))) return bekleme(x, x.durum === 'tamam' || !!x.baslama);
    // 4477: GKK'ya dönen fasonda kontrol için bekleme (gün) dönüşün ardından beklenir; adım kararla bitince düşer.
    const kontrol = x.kontrolBeklemeGun ?? 0;
    const gelis = simdi === undefined ? null : siparisGelisi(x);
    // 5186: geçmiş dönüş günü tutamaz, fasonun kendi süresi sayılır. Firmadaki parçada gün ancak bitince geçmiştir.
    const tutar = gelis !== null && (gelis > simdi! || (x.baslama != null && tesisGunu(new Date(simdi!)) <= tesisGunu(new Date(gelis))));
    if (tutar) return Math.max(0, gelis - simdi!) / GUN_MS + kontrol + bekleme(x, !!x.baslama);
    const sure = x.terminGun ?? (x.fasonFirmaId === null ? null : tahmin({ sira: x.sira, fasonFirmaId: x.fasonFirmaId })) ?? varsayilanGun;
    const gecen = simdi !== undefined && x.baslama ? Math.max(0, (simdi - Date.parse(x.baslama)) / GUN_MS) : 0;
    return Math.max(0, sure + kontrol - gecen) + bekleme(x, !!x.baslama);
  };
  return bekleme(hedef ?? { sira });
}

// Hazırlık durdurucuları (120-122 a, denetim #14). Madde emirde seçiliyse (sahibi modül söyler) ve tamam değilse, muafiyeti yoksa iş emri
// başlamaz. Çizim muaf tutulamaz (121 a).
export const HAZIRLIK_ADI: Readonly<Record<HazirlikMaddesi, string>> = {
  cnc: 'NC program', cizim: 'Çizim revizyonu', rota: 'Rota yürürlükte', malzeme: 'Malzeme', 'takim-omru': 'Takım ömrü', 'takim-hazirla': 'Takım hazırla', makine: 'Makine durumu', yayin: 'Terminale gönderildi',
  talimat: 'Hazırlık talimatı', 'ek-madde': 'Ek hazırlık maddesi', aparat: 'Aparat', 'olcu-aleti': 'Ölçü aleti', [TALIMAT_OKUNDU]: 'Talimat okundu',
  ...Object.fromEntries(OPERASYONA_OZGU_MADDELER.map((m) => [m, OPERASYONA_OZGU_MADDE_ADI[m].ad])) as Record<(typeof OPERASYONA_OZGU_MADDELER)[number], string>,
};
// Muafiyet yalnız matristeki durduran maddeye verilir; özel proses matristen çıktı (2146-1 a), uyaran madde zaten durdurmaz.
export const MUAF_TUTULUR: ReadonlySet<HazirlikMaddesi> = new Set(
  HAZIRLIK_MADDELERI.filter((m) => !hazirlikUyarirMi(m) && (MUAF_TUTULABILEN_MADDELER as readonly string[]).includes(m)),
);
export const MUAF_MADDE_YOK = 'Bu madde muaf tutulamaz.';
// 2146-1 a: makine durumu yalnız uyarır. İş emrinde makine seçiliyse o makinenin durumu, seçili değilse istasyonda çalışır makine
// kalıp kalmadığı sorulur. Makinesi olmayan istasyon ve fason ya da kişiye verilen iş emrinde madde gerekmez.
export function makineHazirligi(a: { secili: 'calisir' | 'ariza' | 'bakim' | null; istasyondaMakine: number; calisir: number }): HazirlikBilgisi {
  if (a.secili !== null) return { durum: a.secili === 'calisir' ? 'tamam' : 'yok', secildi: true };
  if (a.istasyondaMakine === 0) return { durum: 'yok', secildi: false };
  return { durum: a.calisir > 0 ? 'tamam' : 'yok', secildi: true };
}
// 2227-1: rota talimatının ön hazırlık ve hazırlık adımları (2098-1 a) yalnız uyarır. Adımı olmayan iş emrinde madde gerekmez.
export function talimatHazirligi(a: { toplam: number; tamam: number } | undefined): HazirlikBilgisi {
  if (a === undefined || a.toplam === 0) return { durum: 'yok', secildi: false };
  return { durum: a.tamam >= a.toplam ? 'tamam' : a.tamam > 0 ? 'suruyor' : 'yok', secildi: true };
}
export interface HazirlikBilgisi { durum: 'yok' | 'suruyor' | 'tamam'; secildi: boolean; surum?: string | null }
export type HazirlikHali = 'tamam' | 'eksik' | 'muaf' | 'gerekmez' | 'bilinmiyor';
export function hazirlikHali(bilgi: HazirlikBilgisi | undefined, muaf: boolean): HazirlikHali {
  if (bilgi === undefined) return 'bilinmiyor';
  if (!bilgi.secildi) return 'gerekmez';
  if (bilgi.durum === 'tamam') return 'tamam';
  return muaf ? 'muaf' : 'eksik';
}
// Uyaran madde (2146-1 a) eksik olsa da engel değildir.
// UE-B13 (3870): uyaran madde eksikken iş emri başlar, başlatma cevabı uyarıyı taşır (terminal gösterir). Yalnız uyaran maddeler sayılır.
// 4273: hangi maddenin uyardığını madde tablosundaki etki söyler (`uyarir`); verilmezse kod listesi.
export type UyarirMi = (m: HazirlikMaddesi) => boolean;
export function hazirlikUyarisi(tumEksikler: readonly HazirlikMaddesi[], uyarir: UyarirMi = hazirlikUyarirMi): string | null {
  const eksikler = tumEksikler.filter((m) => uyarir(m));
  if (eksikler.length === 0) return null;
  return `Hazırlık uyarısı: ${eksikler.map((m) => HAZIRLIK_ADI[m]).join(', ')} eksik. İş başladı; eksik maddeyi tamamla.`;
}
// 3968 a: talimat okumasının madde hâli. Talimatı sabitlenmemiş iş emrinde okuma yoktur: madde gerekmez.
export const TALIMAT_YOK = 'Bu iş emrinde sabitlenmiş talimat yok.';
export const TALIMAT_DEFTERI_YOK = 'Talimat okuma defteri bağlı değil.';
export function talimatOkumaHazirligi(o: { tamam: boolean } | undefined): HazirlikBilgisi {
  if (o === undefined) return { durum: 'yok', secildi: false };
  return { durum: o.tamam ? 'tamam' : 'yok', secildi: true };
}
// 3968: yalnız talimat okuması eksikse terminal bu iletiyi tanır ve talimatı tam sayfa açar.
export const TALIMAT_OKUNMADI = 'Talimat okunmadı: talimatı açıp "Okudum, anladım" deyin; onaysız iş başlamaz.';
export function hazirlikEngeli(tumEksikler: readonly HazirlikMaddesi[], uyarir: UyarirMi = hazirlikUyarirMi): string | null {
  const eksikler = tumEksikler.filter((m) => !uyarir(m));
  if (eksikler.length === 0) return null;
  if (eksikler.length === 1 && eksikler[0] === TALIMAT_OKUNDU) return TALIMAT_OKUNMADI;
  const adlar = eksikler.map((m) => HAZIRLIK_ADI[m]).join(', ');
  return eksikler.every((m) => MUAF_TUTULUR.has(m))
    ? `Hazırlık eksik: ${adlar}. Tamamlanınca ya da müdür gerekçeyle muaf tutunca başlar.`
    : `Hazırlık eksik: ${adlar}. Tamamlanmadan başlamaz.`;
}
export const MUAF_ZATEN = 'Bu madde bu emirde zaten muaf tutulmuş.';
export const MUAF_KAPALI_EMIR = 'Bitmiş ya da iptal edilmiş emirde muafiyet verilmez.';
export const MUAF_IS_EMRI_YOK = 'İş emri bu emre ait değil.';

// Denetim #25: çevrimdışı kuyruktan gelen kayıt kendi anıyla yazılır; emrin süre, vardiya ve OEE hesabı olay sırasına dayandığı için
// emrin son anından önceye ya da sunucu saatinden ileriye düşemez.
export const KAYIT_ANI_GECERSIZ = 'Kayıt anı geçerli bir zaman değil.';
export const KAYIT_ANI_ESKI = 'Kayıt anı emrin son olayından önce olamaz.';
export const KAYIT_ANI_ILERI = 'Kayıt anı ileride olamaz.';

export function kayitAniIhlali(an: string, sonAn: string | null, simdi: string): string | null {
  const t = Date.parse(an);
  if (Number.isNaN(t)) return KAYIT_ANI_GECERSIZ;
  if (t > Date.parse(simdi)) return KAYIT_ANI_ILERI;
  if (sonAn !== null && t < Date.parse(sonAn)) return KAYIT_ANI_ESKI;
  return null;
}

/* ---------------- refakat kartının adet sınırı (Soru 132, 136 a) ---------------- */

// Kartın bir adımdaki sınırı. Adımın girdisi kartın malzemesiyse sınır kartla verilen malzemeden çıkan parçadır; değilse önceki adımda
// bu kartla sayılan sağlamdır (karar bekleyen ve red sonraki adıma geçmez). Sarf tanımsız ilk adımda ve dal başında sınır yoktur (null).
// Öncül adetOnculleri'ndendir; birden çok öncülde en az gelen, dal çarpanıyla bu adımın birimine çevrilir.
// verilen null: kartla verilen miktar bilinmiyor (adetsiz üretim lotu), sınır da bilinmez. Sınır yumuşaktır: dolunca ekran uyarır, sayım durmaz.
export function kartSiniri(
  adimlar: readonly { id: number; sira: number; onculler?: readonly { id: number }[] | null; adetCarpani?: number | null }[],
  adimId: number,
  girdiler: readonly { isEmriId: number; malzemeNo: number; miktar: number }[],
  kart: { malzemeNo: number | null; verilen: number | null },
  oncekiSaglam: (isEmriId: number) => number,
): number | null {
  const girdi = kart.malzemeNo === null ? undefined : girdiler.find((g) => g.isEmriId === adimId && g.malzemeNo === kart.malzemeNo);
  // Ondalık bölmede 2,5 / 0,5 gibi tam sonuç 4,9999... çıkmasın: kuruşun altı yuvarlanır.
  if (girdi !== undefined && kart.verilen === null) return null;
  if (girdi !== undefined && kart.verilen !== null && girdi.miktar > 0) return Math.max(0, Math.floor(kart.verilen / girdi.miktar + 1e-9));
  const adim = adimlar.find((a) => a.id === adimId);
  const onculler = adim === undefined ? [] : adetOnculleri(adimlar, adim);
  return adim === undefined || onculler.length === 0 ? null : Math.min(...onculler.map((o) => onculdenGelen(oncekiSaglam(o.id), o, adim)));
}

// 3337-3 a: adetli kartta toplam sabittir. Sınır, adetten önceki adımlarda düşen (hurda, red) ve kollara giden; dağılım bu adımda:
// sağlam (adımı geçen), hurda (bu adıma kadar düşen), kolda (bölünmüş kolların açık kartlarının adedi), işlemde (geri kalan).
// Sonraki adımların sayımı katılmaz (o parçalar bu adımın sağlamındadır).
export interface KartDagilimi { adet: number; saglam: number; hurda: number; kolda: number; islemde: number }
export function kartDagilimi(
  adet: number, adimlar: readonly { id: number; sira: number }[], adimId: number, sayim: (isEmriId: number) => { saglam: number; kayip: number } | undefined,
  kolda = 0,
): { sinir: number; dagilim: KartDagilimi } {
  const sira = adimlar.find((a) => a.id === adimId)?.sira ?? Number.POSITIVE_INFINITY;
  const kayip = (onceki: boolean) => adimlar.filter((a) => (onceki ? a.sira < sira : a.sira <= sira)).reduce((t, a) => t + (sayim(a.id)?.kayip ?? 0), 0);
  const hurda = kayip(false);
  const saglam = sayim(adimId)?.saglam ?? 0;
  return { sinir: Math.max(0, adet - kayip(true) - kolda), dagilim: { adet, saglam, hurda, kolda, islemde: Math.max(0, adet - saglam - hurda - kolda) } };
}

// Kartın sayıldığı adım: istasyondaki çalışan iş emri, yoksa istasyonun sıradaki iş emri; istasyon verilmezse ya da istasyonda
// bekleyen iş yoksa emrin terminaldeki adımı.
export function kartAdimi<T extends { sira: number; durum: IsEmriDurumu; istasyonId: number | null }>(isEmirleri: readonly T[], istasyonId: number | null): T | null {
  const burada = istasyonId === null ? [] : isEmirleri.filter((i) => i.istasyonId === istasyonId);
  return burada.find((i) => i.durum === 'calisiyor') ?? siradakiIsEmri(burada) ?? isEmirleri.find((i) => i.durum === 'calisiyor') ?? siradakiIsEmri(isEmirleri);
}

// 645 a: karar bekleyen satırlar (yazılış sırasıyla, eksi düzeltmeler dahil) üretim anlarına bölünür; eksi düzeltme en son sayılandan
// düşer. Aynı andaki satırlar birleşir, sıfıra inen an gelmez; toplam satırların toplamına eşittir. Önünde sayım kalmayan eksi
// (olağan akışta olmaz) kendi anında kalır.
export function kararAnlari(satirlar: readonly { zaman: string; adet: number }[]): { zaman: string; adet: number }[] {
  const anlar: { zaman: string; adet: number }[] = [];
  for (const { zaman, adet } of satirlar) {
    if (adet > 0) {
      const son = anlar.at(-1);
      if (son !== undefined && son.zaman === zaman && son.adet > 0) son.adet += adet;
      else anlar.push({ zaman, adet });
      continue;
    }
    let kalan = -adet;
    for (let i = anlar.length - 1; i >= 0 && kalan > 0; i -= 1) {
      const a = anlar[i]!;
      if (a.adet <= 0) continue;
      const dus = Math.min(a.adet, kalan);
      a.adet -= dus;
      kalan -= dus;
    }
    if (kalan > 0) anlar.push({ zaman, adet: -kalan });
  }
  return anlar.filter((a) => a.adet !== 0);
}

// 5425: karar bekleyen sayımın kararı verilmemiş ve sonradan azaltılmış adedi, sayım kimliğiyle. Satırlar yazılış sırasıyla ve karar
// satırlarıyla verilir. Azaltma önce sayanın, makinenin ve kartın kendi sayımından, kalanı adımın son sayılanından düşer: adımın
// toplamı hep satırların toplamıdır.
export interface BekleyenSayimSatiri {
  id: number; emirId: number; isEmriId: number | null; istasyonId: number; kisiId: number; makineId: number | null; refakatPartisiId: number | null;
  ayirmaId: number | null; adet: number; karar: boolean;
}
export function bekleyenDurumlari(satirlar: readonly BekleyenSayimSatiri[]): Map<number, { bekleyen: number; azaltilan: number }> {
  const gecerli: BekleyenSayimSatiri[] = [];
  for (const s of satirlar) {
    // Karttan karta taşıma parçayı ve anını değiştirmez: art arda yazılan eksi ve artı birlikte düşer.
    const tasinan = s.karar && s.adet > 0 ? gecerli.findLastIndex((x) => x.karar && x.adet === -s.adet && x.emirId === s.emirId && x.isEmriId === s.isEmriId) : -1;
    if (tasinan >= 0) gecerli.splice(tasinan, 1);
    else gecerli.push(s);
  }
  const bekleyen = sayimKalanlari(gecerli);
  const kararsiz = sayimKalanlari(gecerli.filter((s) => !s.karar));
  return new Map(gecerli.filter((s) => s.adet > 0 && !s.karar)
    .map((s) => [s.id, { bekleyen: bekleyen.get(s.id) ?? 0, azaltilan: s.adet - (kararsiz.get(s.id) ?? 0) }]));
}
function sayimGruplari(satirlar: readonly BekleyenSayimSatiri[], alanlar: (s: BekleyenSayimSatiri) => readonly (number | null)[]): BekleyenSayimSatiri[][] {
  const gruplar = new Map<string, BekleyenSayimSatiri[]>();
  for (const s of satirlar) {
    const anahtar = alanlar(s).join('/');
    const grup = gruplar.get(anahtar);
    if (grup === undefined) gruplar.set(anahtar, [s]);
    else grup.push(s);
  }
  return [...gruplar.values()];
}
function sayimKalanlari(satirlar: readonly BekleyenSayimSatiri[]): Map<number, number> {
  const kalan = new Map<number, number>();
  for (const adim of sayimGruplari(satirlar, (s) => [s.emirId, s.isEmriId, s.ayirmaId])) {
    const kendi = sayimGruplari(adim, (s) => [s.istasyonId, s.kisiId, s.makineId, s.refakatPartisiId])
      .flatMap((g) => kararAnlari(g.map((s) => ({ zaman: String(s.id), adet: s.adet }))));
    const sirali = kendi.sort((a, b) => Number(a.adet < 0) - Number(b.adet < 0) || Number(a.zaman) - Number(b.zaman));
    for (const a of kararAnlari(sirali)) if (a.adet > 0) kalan.set(Number(a.zaman), a.adet);
  }
  return kalan;
}

/* ---------------- paralel adım (kart 639; 626 a, 647 a, 649 a, 654 a) ---------------- */

export const ADIM_SECILMELI = 'Bu emirde birden çok adım açık; işlemi hangi adımda yaptığınızı seçin.';
export const ADIM_BASLAMIS = 'Bu adım zaten başlamış ya da bitmiş.';
export const ADIM_ACIK_DEGIL = 'Bu adım çalışmıyor; önce başlatın.';

/* ---------------- öncül listesi (1248 a, 1245 a): plan, terminal ve rota tek işlevden okur ---------------- */

export type OnculTuru = 'bekleyen' | 'akisli';
export const ONCUL_TURLERI: readonly OnculTuru[] = ['bekleyen', 'akisli'];
export const DAL_AZAMI = 20;

// Adımın bir öncülü; akışlı öncülde devirAdedi öncülden gelmesi beklenen adettir (bekleyende null).
export interface AdimOnculu { id: number; tur: OnculTuru; devirAdedi: number | null }

export interface OnculluAdim {
  id: number;
  sira: number;
  bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz';
  devirAdedi?: number | null;
  onculler?: readonly AdimOnculu[] | null;
}

// Öncül listesi olan adım (null değil; boş dizi dal başıdır, hiçbir adımı beklemez) yalnız listesindekileri bekler. Listesi null olan adım
// (1248 öncesi açılmış emir) plan motorunun bagOf kuralıdır (982 a, 1245 a): ilk adım ve bağımsız adım beklemez, bağımsız adımlar önde
// birikir; öteki adım son bağımlı adımı ve ondan sonra biriken bağımsızları bekler. Akışlı tür yalnız en yakın öncüle, ötekiler bekleyen.
// Sonuç eskiden yeniye sıralıdır (son öğe en yakın öncül). Öncül her zaman daha küçük sıralıdır; listede olup adımlarda olmayan ya da
// sırası büyük olan atlanır.
export function adimOnculleri<T extends OnculluAdim>(adimlar: readonly T[], adim: T): { adim: T; tur: OnculTuru; devirAdedi: number | null }[] {
  if (adim.onculler != null) {
    const kimlik = new Map(adimlar.map((a) => [a.id, a]));
    return adim.onculler.flatMap((o) => {
      const a = kimlik.get(o.id);
      return a === undefined || a.sira >= adim.sira ? [] : [{ adim: a, tur: o.tur, devirAdedi: o.tur === 'akisli' ? o.devirAdedi : null }];
    });
  }
  if (adim.bagimlilik === 'bagimsiz') return [];
  const oncekiler = adimlar.filter((a) => a.sira < adim.sira).sort((a, b) => b.sira - a.sira);
  const ilkSira = Math.min(...adimlar.map((a) => a.sira));
  const bekledigi: T[] = [];
  for (const a of oncekiler) {
    bekledigi.unshift(a);
    if (a.bagimlilik !== 'bagimsiz' || a.sira === ilkSira) break;
  }
  return bekledigi.map((a, n) => {
    const tur: OnculTuru = n === bekledigi.length - 1 ? adim.bagimlilik as OnculTuru : 'bekleyen';
    return { adim: a, tur, devirAdedi: tur === 'akisli' ? (adim.devirAdedi ?? null) : null };
  });
}

// 5453: ekranın gördüğü adımlar. Görünmeyen adımı bekleyen adım, onun öncülünü bekliyor görünür; yalnız çıkarılsa öncülsüz (dal başı) sanılırdı.
export function gorunenAdimlar<T extends OnculluAdim>(adimlar: readonly T[], gizli: ReadonlySet<number>): T[] {
  if (!adimlar.some((a) => gizli.has(a.id))) return [...adimlar];
  const kimlik = new Map(adimlar.map((a) => [a.id, a]));
  const yerine = (o: AdimOnculu): AdimOnculu[] => {
    const a = gizli.has(o.id) ? kimlik.get(o.id) : undefined;
    return a === undefined ? [o] : adimOnculleri(adimlar, a).flatMap((x) => yerine({ ...o, id: x.adim.id }));
  };
  return adimlar.filter((a) => !gizli.has(a.id)).map((a) => {
    if (!a.onculler?.some((o) => gizli.has(o.id))) return a;
    const onculler = [...new Map(a.onculler.flatMap(yerine).map((o) => [o.id, o])).values()];
    return { ...a, onculler };
  });
}

// 4852: verilen adımı doğrudan ya da arada başka adımla bekleyen adımların hepsi.
export function adimArdillari<T extends OnculluAdim>(adimlar: readonly T[], adimId: number): number[] {
  const gelen = new Set([adimId]);
  const ardil: number[] = [];
  for (const a of [...adimlar].sort((x, y) => x.sira - y.sira)) {
    if (gelen.has(a.id) || !adimOnculleri(adimlar, a).some((o) => gelen.has(o.adim.id))) continue;
    gelen.add(a.id);
    ardil.push(a.id);
  }
  return ardil;
}

// 1346: fason adımı gidişe sırası gelince açılır. Öncül listeli (dallı) adımda öncüllerin hepsi bitince; paralel daldaki adım beklenmez.
// Listesi null olan eski emirde sıradaki iş emri kuralı (siradakiIsEmri) aynen kalır.
export function fasonSirasindaMi<T extends OnculluAdim & { durum: IsEmriDurumu }>(adimlar: readonly T[], adim: T): boolean {
  if (adim.onculler == null) return siradakiIsEmri(adimlar)?.id === adim.id;
  return adim.durum !== 'tamam' && adimOnculleri(adimlar, adim).every((o) => o.adim.durum === 'tamam');
}

// 4657 (kullanıcı kararı 21.12, 1346'yı yalnız gidiş için değiştirir): fason gidişi öncül sürerken de açıktır; adet sınırı öncülün sayılmış
// sağlamıdır (adimaGiren). Öncüllerden biri hiç başlamadıysa kapalıdır. Tamamlama 1346 sırasını (fasonSirasindaMi) ister.
// 4679: sayilmis, sağlamı sayılmış adımlar: SmartES'ten devralınan adım açılıştan önce üretmiştir, CORE'da bekliyor görünse de başlamıştır.
export function fasonGidisAcikMi<T extends OnculluAdim & { durum: IsEmriDurumu }>(adimlar: readonly T[], adim: T, sayilmis: ReadonlySet<number> = new Set()): boolean {
  if (adim.durum === 'tamam') return false;
  const onculler = adim.onculler == null
    ? adimlar.filter((a) => a.sira < adim.sira).sort((a, b) => b.sira - a.sira).slice(0, 1)
    : adimOnculleri(adimlar, adim).map((o) => o.adim);
  return onculler.every((o) => o.durum !== 'bekliyor' || sayilmis.has(o.id));
}

// 4657 (kart madde 5): öncülün sağlamı fasona gönderilenin altına inmez. Önce ve sonra: fason adımı başına gönderilenin girenden fazlası.
export function fasonaGidenAltinaIhlali(
  once: ReadonlyMap<number, { asim: number }>, sonra: ReadonlyMap<number, { opNo: number; gonderilen: number; asim: number }>,
): string | null {
  for (const [id, f] of sonra) {
    if (f.asim > (once.get(id)?.asim ?? 0)) return `OP ${String(f.opNo)} fasonuna ${String(f.gonderilen)} parça gitti; önceki adımın sağlamı ${String(f.gonderilen)} adedin altına inemez.`;
  }
  return null;
}

// 4657: Okut > Sevk iletisi gerçek nedeni yazar; gidiş yazılabiliyorsa null.
export function siradakiFasonEngeli(f: {
  opNo: number; firmaBekleniyor: boolean; acik: boolean; gonderilen: number; gonderilebilir: number; onculOplari: readonly number[];
  // 4668 D3: firma bekleyen adımın siparişi (kayıtsız tedarikçi adıyla yazılır).
  siparis?: { siparisNo: string | null; firmaId: number | null; tedarikciAdi: string | null } | null;
}): string | null {
  const op = `OP ${String(f.opNo)} fason`;
  // Ek (-da/-de) OP numarasının okunuşuna göre değişir; parantezle yazılır.
  const oplar = f.onculOplari.length === 0 ? '' : ` (${f.onculOplari.map((o) => `OP ${String(o)}`).join(', ')})`;
  const oncul = `önceki adımda${oplar}`;
  if (f.firmaBekleniyor) return `${op}. ${firmaBekleniyorMetni(f.siparis, 'diger')}`;
  if (!f.acik) return `${op}; önceki adım${oplar} henüz başlamadı.`;
  if (f.gonderilebilir - f.gonderilen > 0) return null;
  return f.gonderilen === 0 ? `${op}; ${oncul} sayılmış sağlam parça yok.` : `${op}; gönderilecek yeni sağlam parça yok (${String(f.gonderilen)} gitti).`;
}

// Okutulan emrin gidişi açık ilk fason adımı (sıra numarasıyla); yoksa null.
export function siradakiFasonAdimi<T extends OnculluAdim & { durum: IsEmriDurumu; fasonFirmaId: number | null; fasonFirmasiz?: boolean }>(adimlar: readonly T[]): T | null {
  return [...adimlar].sort((a, b) => a.sira - b.sira).find((a) => fasonMu(a) && fasonGidisAcikMi(adimlar, a)) ?? null;
}

export const ONCUL_GECERSIZ = 'Öncül adım aynı emirde, kendinden önce gelen bir op olmalı; akışlı öncülün devir adedi artı, bekleyenin boş olur.';
export const DAL_GECERSIZ = `Dal etiketi boş olamaz, en çok ${DAL_AZAMI} karakterdir ve yalnız öncül listesiyle verilir.`;

// Açılış girdisindeki dal ve öncül listesi (op numarasıyla). Liste verilmeyen girdi eski kuraldır.
export function onculGirdisiIhlali(
  isEmirleri: readonly { sira: number; opNo: number; dal?: string | null; onculler?: readonly { opNo: number; tur: OnculTuru; devirAdedi: number | null }[] | null }[],
): string | null {
  const siraOp = new Map(isEmirleri.map((i) => [i.opNo, i.sira]));
  for (const i of isEmirleri) {
    if (i.dal != null && (i.dal.trim() === '' || i.dal.length > DAL_AZAMI || i.onculler == null)) return DAL_GECERSIZ;
    const goruldu = new Set<number>();
    for (const o of i.onculler ?? []) {
      const sira = siraOp.get(o.opNo);
      if (sira === undefined || sira >= i.sira || goruldu.has(o.opNo) || !ONCUL_TURLERI.includes(o.tur)) return ONCUL_GECERSIZ;
      if ((o.tur === 'akisli') !== (o.devirAdedi !== null) || (o.devirAdedi !== null && o.devirAdedi <= 0)) return ONCUL_GECERSIZ;
      goruldu.add(o.opNo);
    }
  }
  return null;
}

// 1476: çok katmanlı emir patlatmayla açılır ve her iş emri düğümünü taşır; tek katmanlı emirde düğüm yoktur. Stok adımı düğümün
// malzemesi ve rotadaki numarasıyla okur (1476-C). Düğüm adı patlatmanın yol biçimidir, rotadaki numara ve çarpan pozitiftir.
export const DUGUM_GECERSIZ = 'Çok katmanlı emrin adımları düğüm bilgisi taşımalı; tek katmanlı emirde düğüm olmaz.';
export function dugumGirdisiIhlali(
  patlatmaId: number | null,
  isEmirleri: readonly { dugum?: { ad: string; malzemeNo: number; kaynakOpNo: number; birimCarpani: string } | null }[],
): string | null {
  if (patlatmaId === null) return isEmirleri.some((i) => i.dugum != null) ? DUGUM_GECERSIZ : null;
  for (const i of isEmirleri) {
    const d = i.dugum;
    if (d == null || !/^0(\.[1-9][0-9]*)*$/.test(d.ad) || d.ad.length > 40 || !Number.isInteger(d.kaynakOpNo) || d.kaynakOpNo <= 0
      || !Number.isInteger(d.malzemeNo) || d.malzemeNo <= 0 || !(Number(d.birimCarpani) > 0)) return DUGUM_GECERSIZ;
  }
  return isEmirleri.some((i) => i.dugum?.ad === '0') ? null : DUGUM_GECERSIZ;
}

export interface ParalelAdim {
  id: number;
  sira: number;
  opNo: number;
  durum: IsEmriDurumu;
  bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz';
  devirAdedi: number | null;
  onculler?: readonly AdimOnculu[] | null;
  adetCarpani?: number | null;
}

// 1257 a: öncülün sağlamı bu adımın birimine çevrilir (pim dalından 140 gelmiş, çarpan 2: birleştirmede 70 mamullük); aşağı yuvarlanır.
export const onculdenGelen = (saglam: number, oncul: { adetCarpani?: number | null }, adim: { adetCarpani?: number | null }): number =>
  Math.floor((saglam * (adim.adetCarpani ?? 1)) / (oncul.adetCarpani ?? 1) + 1e-9);
// 5479: sonraki adımın eksiğini (kendi birimiyle) kapatmak için öncülün verdiğine eklenecek en az adet; küsur yukarı yuvarlanır.
export const oncudeEklenecek = (eksik: number, verdigi: number, oncul: { adetCarpani?: number | null }, adim: { adetCarpani?: number | null }): number =>
  (eksik <= 0 ? 0 : Math.max(0, Math.ceil(((onculdenGelen(verdigi, oncul, adim) + eksik) * (oncul.adetCarpani ?? 1)) / (adim.adetCarpani ?? 1) - 1e-9) - verdigi));

// Kola kopyalanan adımlar: bölünen adımdan birleşme adımına kadar. Dallı rotada (öncül listeli) yalnız bölünen adımdan öncül zinciriyle
// ulaşılan adımlar; sıra aralığındaki paralel dalın adımı ana partide kalır (B-3). Birleşmesiz bölme ve eski emir sıra aralığıdır.
// koldakiOplar: var olan birleşmesiz kolun adımları. Birleşecekken ayrı ilerleyen kola paralel dal gelmez, dağıtılan parti onu da taşır (5532).
// Ulaşılan adım kolda silinmiş olsa da kolundur: parça oradan geçmiştir. Üst emrin hatalı parçası için araya giren adım zinciri keser ama
// paralel dal değildir; dal adından, adı yoksa türünden tanınır.
export function kolAdimlari<T extends { id?: number; sira: number; opNo?: number; tur?: string; dal?: string | null; onculler?: readonly { id: number }[] | null }>(
  adimlar: readonly T[], adimSira: number, birlesmeSira: number | null, koldakiOplar?: readonly number[],
): T[] {
  const aralik = adimlar.filter((i) => i.sira >= adimSira && (birlesmeSira === null || i.sira < birlesmeSira)).sort((a, b) => a.sira - b.sira);
  const bas = aralik[0];
  if ((birlesmeSira === null && koldakiOplar === undefined) || bas === undefined || bas.sira !== adimSira || bas.onculler == null) return aralik;
  const ulasilan = new Set([bas.id]);
  for (const i of aralik) if ([...adetOnculleri(adimlar, i), ...tekrarlanan(adimlar, i)].some((o) => ulasilan.has(o.id))) ulasilan.add(i.id);
  if (birlesmeSira !== null) return aralik.filter((i) => ulasilan.has(i.id));
  const kolunki = aralik.filter((i) => ulasilan.has(i.id) || (i.opNo !== undefined && koldakiOplar!.includes(i.opNo)));
  const dallari = new Set(kolunki.map((i) => i.dal));
  // Araya giren adım, kendi dalında önündeki rota adımı kiminse onundur; önünde yoksa dal adına bakılır.
  const onundeki = (i: T): T | undefined => aralik.filter((a) => a.tur === 'rota' && a.sira < i.sira && (a.dal ?? null) === (i.dal ?? null)).at(-1);
  return aralik.filter((i) => {
    if (kolunki.includes(i) || i.tur === 'rota') return kolunki.includes(i);
    const o = onundeki(i);
    return o === undefined ? i.dal == null || dallari.has(i.dal) : kolunki.includes(o);
  });
}
// 5537: parçaların hepsi hatalı ayrılınca adımın ardılı tekrar zincirine bağlanır, zincirin başı öncülsüzdür. Hemen önünde ardılsız kalmış adım varsa onun
// yerini tutar; öteki dalın başı değildir.
function tekrarlanan<T extends { id?: number; sira: number; onculler?: readonly { id: number }[] | null }>(adimlar: readonly T[], bas: T): T[] {
  if (bas.onculler?.length !== 0) return [];
  const onceki = adimlar.filter((a) => a.sira < bas.sira).sort((a, b) => b.sira - a.sira)[0];
  return onceki === undefined || adimlar.some((a) => a.onculler?.some((o) => o.id === onceki.id) === true) ? [] : [onceki];
}

// Adımın adet aldığı öncüller (B-3): öncül listeli adımda listesi (dal başında boş), listesi olmayan (1248 öncesi) adımda sırası bir küçük
// olan adım. Dallı rotada sıradaki önceki adım başka dalın adımı olabilir; adet, bekleme ve sınır hesapları öncülü buradan okur.
export function adetOnculleri<T extends { id?: number; sira: number }>(
  adimlar: readonly T[], adim: { sira: number; onculler?: readonly { id: number }[] | null },
): T[] {
  if (adim.onculler != null) {
    const kimlik = new Map(adimlar.flatMap((a) => (a.id === undefined ? [] : [[a.id, a] as const])));
    return adim.onculler.flatMap((o) => { const a = kimlik.get(o.id); return a === undefined || a.sira >= adim.sira ? [] : [a]; });
  }
  const onceki = adimlar.filter((a) => a.sira < adim.sira).sort((a, b) => b.sira - a.sira)[0];
  return onceki === undefined ? [] : [onceki];
}

// Adımın öncülleri, onların öncülleri ve baştan beri hepsi (kendisi hariç).
export function butunOnculler(adimlar: readonly { id: number; sira: number; onculler?: readonly { id: number }[] | null }[], adim: { sira: number; onculler?: readonly { id: number }[] | null }): Set<number> {
  const sonuc = new Set<number>();
  const kuyruk = adetOnculleri(adimlar, adim);
  for (let a = kuyruk.pop(); a !== undefined; a = kuyruk.pop()) {
    if (sonuc.has(a.id)) continue;
    sonuc.add(a.id);
    kuyruk.push(...adetOnculleri(adimlar, a));
  }
  return sonuc;
}

// 5458: kalite kararı bekleyen parçanın adımları. Kolda ve emrin kendisindeki rework ile tekrar adımında işlenecek tek parça kararı bekleyendir
// ('parca'). Bütün parça hatalıysa emrin sonraki adımlarına da parça yalnız kararla gelir ('sonraki'); bağımsız adım ve hatalı adıma öncül
// zinciriyle bağlı olmayan dal bu kümede değildir. Hurda, red ve kabul parçayı rework ile tekrar adımından çıkarır; adım başlamışsa durur ama
// işleyecek parçası yoktur ('cikti').
export interface KararBeklemesi { tur: 'parca' | 'sonraki' | 'cikti'; adet: number }
const BEKLEME_ONCELIGI: Record<KararBeklemesi['tur'], number> = { cikti: 0, sonraki: 1, parca: 2 };
export function kararBekleyenAdimlar(
  emirId: number, adimlar: readonly { id: number; opNo: number; sira: number; tur: string; bagimlilik: string; onculler?: readonly { id: number }[] | null }[],
  kayitlar: readonly { uretimEmriId: number; hedefEmirId: number; isEmriId: number; opNo: number; kaliteIsEmriId: number; reworkIsEmriId: number | null; tekrarIsEmriId: number | null; adet: number; karar: string | null }[],
): Map<number, KararBeklemesi> {
  const sonuc = new Map<number, KararBeklemesi>();
  const ekle = (id: number, tur: KararBeklemesi['tur'], adet: number): void => {
    const o = sonuc.get(id);
    if (o === undefined || BEKLEME_ONCELIGI[tur] > BEKLEME_ONCELIGI[o.tur]) sonuc.set(id, { tur, adet });
    else if (o.tur === tur) o.adet += adet;
  };
  const sirali = [...adimlar].sort((a, b) => a.sira - b.sira);
  for (const k of kayitlar) {
    const kalite = sirali.find((i) => i.id === k.kaliteIsEmriId);
    if (k.hedefEmirId !== emirId || kalite === undefined || k.karar === 'rework') continue;
    const sonra = sirali.filter((i) => i.sira > kalite.sira);
    const bekler = k.karar === null;
    if (k.uretimEmriId !== emirId) {
      // Kabul edilen parça kolun tekrar adımından sonrakileri yapar (4694-1 a).
      const kabul = !bekler && kabulKarariMi(k.karar!);
      const son = kabul ? sonra.find((i) => i.opNo === k.opNo)?.sira ?? kalite.sira : Infinity;
      for (const i of sonra) if (i.sira <= son) ekle(i.id, bekler ? 'parca' : 'cikti', k.adet);
      continue;
    }
    if (!bekler) {
      // Karar yazılınca kayıt rework ve tekrar adımının kimliğini bırakır; kalan adım kalite adımının hemen arkasındadır.
      for (const i of sonra) { if (i.tur !== 'rework') break; ekle(i.id, 'cikti', k.adet); }
      continue;
    }
    const bagli = new Set([k.isEmriId, kalite.id, ...[k.reworkIsEmriId, k.tekrarIsEmriId].filter((id) => id !== null)]);
    for (const i of sonra) {
      if (bagli.has(i.id)) ekle(i.id, 'parca', k.adet);
      else if (i.bagimlilik !== 'bagimsiz' && adetOnculleri(sirali, i).some((o) => bagli.has(o.id))) {
        bagli.add(i.id);
        ekle(i.id, 'sonraki', k.adet);
      }
    }
  }
  return sonuc;
}
export type KararBeklerkenEylem = 'baslat' | 'say' | 'gonder';
const KARAR_BEKLERKEN: Record<KararBeklerkenEylem, string> = { baslat: 'başlamaz', say: 'sayılmaz', gonder: 'fasona gönderilmez' };
// giren: 'sonraki' adıma kararı beklenmeyen parçadan gelen (birleşmiş kol).
export function kararBeklerkenMetni(b: KararBeklemesi, opNo: number, eylem: KararBeklerkenEylem, giren = 0): string {
  if (b.tur === 'cikti') return `OP ${String(opNo)} için parça kalmadı: ${String(b.adet)} parçanın kalite kararı verildi. Adımı 0 adetle bitirin.`;
  if (b.tur === 'parca') return `${String(b.adet)} parça kalite kararı bekliyor; karar gelmeden OP ${String(opNo)} ${KARAR_BEKLERKEN[eylem]}.`;
  return giren > 0
    ? `${String(b.adet)} parça kalite kararı bekliyor; karar gelmeden OP ${String(opNo)} için yalnız gelen ${String(giren)} parça ${eylem === 'gonder' ? 'fasona gönderilir' : 'sayılır'}.`
    : `Bütün parça kalite kararı bekliyor; karar gelmeden OP ${String(opNo)} ${KARAR_BEKLERKEN[eylem]}.`;
}
export const kararBeklerkenBolme = (adet: number): string => `${String(adet)} parça kalite kararı bekliyor; iş karardan önce bölünmez. Bir kısmına karar vermek için Kalite Merkezi'nde adet yazın.`;

// 5458: karar gelmeden işlenmiş parça. Hurda, red ve kabul parçayı hatalı adımdan çıkarır; adımın sayımı, hatalı kaydı ya da fason hareketi varsa
// aynı parça ikinci kez düşer. Rework'te parça bu adımlardan zaten geçer, bu yüzden sorulmaz. 'sonraki' adım yalnız parça ayrılınca (hurda, red)
// sorulur: kabulde parça oraya gelir.
export interface KararOncesiIslem { opNo: number; tur: KararBeklemesi['tur']; sayilan: number; red: number; hatali: number; fasonda: number; giren: number }
export function kararOncesiIslemIhlali(karar: HataliKarari, islemler: readonly KararOncesiIslem[]): string | null {
  if (karar === 'rework') return null;
  const ayrilir = karar === 'hurda' || karar === 'red';
  for (const i of islemler) {
    if (i.tur === 'sonraki' && !ayrilir) continue;
    const gelen = i.tur === 'parca' ? 0 : Math.max(0, i.giren + i.hatali);
    const op = `OP ${String(i.opNo)}`;
    if (i.fasonda > gelen) return `${op} için ${String(i.fasonda)} parça kalite kararı gelmeden fasona gönderilmiş. Bu kararı Rework verin.`;
    if (i.hatali > gelen) return `${op} üzerinde ${String(i.hatali)} parça karar gelmeden yeniden hatalı ayrılmış. Bu kararı Rework verin; o parçanın kararı kendi kaydından verilir.`;
    if (i.red > 0 && i.sayilan > gelen) return `${op} üzerinde ${String(i.red)} parça karar gelmeden sayılıp ilk parçada reddedilmiş. Bu kararı Rework verin.`;
    if (i.sayilan + i.hatali > gelen) {
      return `${op} üzerinde ${String(i.sayilan)} parça kalite kararı gelmeden sayılmış. Önce sayımı düzeltme yetkisi olan kişi bu sayımı 0'a indirsin ya da kararı Rework verin.`;
    }
  }
  return null;
}
export const KURULDAKI_KARARI_GERI_CEK = 'Kurul isteği geri çekilince karar değiştirilebilir.';

// 5381: hatalı parçanın kolunu bekleyerek yarım kalan fason. Kol fasondan önce ayrılmış ve fason başladığında kapanmamışsa fasonun dönen
// parçası sonraki adıma girer. Kolun bugünkü hâline bakılmaz: katılması, hurda olması ya da başka adıma alınması girmiş adedi geri çekmez.
export function kolBekleyenFason(
  adimlar: readonly { id: number; sira: number; onculler?: readonly { id: number }[] | null }[],
  fason: { sira: number; baslama: string | null; onculler?: readonly { id: number }[] | null }, kollar: readonly { isEmriId: number; kapandi: string | null }[],
): boolean {
  if (fason.baslama === null) return false;
  const basladi = Date.parse(fason.baslama);
  const beklenen = kollar.filter((k) => k.kapandi === null || Date.parse(k.kapandi) > basladi);
  if (beklenen.length === 0) return false;
  const onceki = butunOnculler(adimlar, fason);
  return beklenen.some((k) => onceki.has(k.isEmriId));
}

// 4669: kısmi fasonda kolun ana emre katıldığı adım: bu adımdan çıkan bütün yolların geçtiği ilk adım. Düz rotada sıradaki adımdır.
// Dallı rotada sıradaki adım başka dalın olabilir (o dala kol hiç girmez) ya da adım çatallanır (kol iki dalı da taşır, dallar
// birleşince katılır); yoksa birleşen adım öncüllerinden birini eksik görür (Risk D1 notu). Sıra topolojiktir: adayı geçen bir bağ
// kalmadığında aday bütün yolları keser. Bulunmazsa (son adım ya da kimseye adet vermeyen dal sonu) undefined.
export function kismiFasonBirlesmesi<T extends { id: number; sira: number; onculler?: readonly { id: number }[] | null }>(
  adimlar: readonly T[], adim: { id: number; sira: number },
): T | undefined {
  const sonrakiler = adimlar.filter((a) => a.sira > adim.sira).sort((a, b) => a.sira - b.sira);
  const ulasilan = new Set([adim.id]);
  for (const aday of sonrakiler) {
    if (!adetOnculleri(adimlar, aday).some((o) => ulasilan.has(o.id))) continue;
    const gecen = sonrakiler.some((x) => x.sira > aday.sira && adetOnculleri(adimlar, x).some((o) => ulasilan.has(o.id)));
    // Kolun taşıdığı her adım adayda ya da öncesinde bir adıma adet vermeli; vermeyen dal sonu katılmadan biter.
    const biten = [...ulasilan].some((u) => !sonrakiler.some((x) => x.sira <= aday.sira && adetOnculleri(adimlar, x).some((o) => o.id === u)));
    if (!gecen) return biten ? undefined : aday;
    ulasilan.add(aday.id);
  }
  return undefined;
}

// 4298: fasonun ardındaki dış kontrol adımı: tek adet öncülü bu fason olan kontrolDisi adım (Risk r1 başka biçimi kayda almaz).
export function disKontrolArdili<T extends { id: number; sira: number; kontrolDisi?: boolean; onculler?: readonly { id: number }[] | null }>(
  adimlar: readonly T[], fason: { id: number },
): T | undefined {
  return adimlar.find((a) => {
    if (a.kontrolDisi !== true) return false;
    const o = adetOnculleri(adimlar, a);
    return o.length === 1 && o[0]!.id === fason.id;
  });
}

// 4298 (D4 e): dış kontrol parçayı çevirmez; dış kontrolün ardındaki adıma giden yarı parça, kontrolün tek öncülü fasonun statüsündedir.
// Öncül dış kontrol değilse ya da tek öncülü fason değilse undefined (bugünkü kural: önceki adımın statüsü).
export function disKontrolunFasonu<T extends { id: number; sira: number; kontrolDisi?: boolean; fasonFirmaId: number | null; fasonFirmasiz?: boolean;
  onculler?: readonly { id: number }[] | null }>(adimlar: readonly T[], adim: T): T | undefined {
  const o = adetOnculleri(adimlar, adim);
  if (o.length !== 1 || o[0]!.kontrolDisi !== true) return undefined;
  const f = adetOnculleri(adimlar, o[0]!);
  return f.length === 1 && fasonMu(f[0]!) ? f[0] : undefined;
}

// 4477: 'karantina' emirde fasonun dönüşü, arkasında dış kontrol adımı yoksa ve dönüşte kontrol "Yalnız adet ve hasar" değilse (boş = GKK)
// karantinaya girer; sonraki adıma yalnız GKK'nın serbest ve şartlı kararı girer, adım son kararla biter.
export function karantinaGkkFasonu<T extends { id: number; sira: number; kontrolDisi?: boolean; fasonFirmaId: number | null; fasonFirmasiz?: boolean;
  onculler?: readonly { id: number }[] | null; donusKontrolu?: DonusKontrolu | null }>(model: KontrolModeli | null | undefined, adimlar: readonly T[], adim: T): boolean {
  return model === 'karantina' && fasonMu(adim) && disKontrolArdili(adimlar, adim) === undefined && donusKontroluOku(adim.donusKontrolu ?? null) === 'gkk';
}

// 4298 (D4 d): 'rota' emirde fason adımına parça bir önceki fasonun TMI girişinden gelir. Adımın tek öncülü fason ya da GKK olmayan dış
// kontrol (onun tek öncülü fason) ise o fason döner; GKK arada ise karar yolu (adimaGiren GKK kolu) geçerlidir, undefined.
export function girisliFasonOnculu<T extends { id: number; sira: number; kontrolDisi?: boolean; fasonFirmaId: number | null; fasonFirmasiz?: boolean;
  onculler?: readonly { id: number }[] | null }>(adimlar: readonly T[], adim: T, gkkMi: (a: T) => boolean): T | undefined {
  if (!fasonMu(adim)) return undefined;
  const o = adetOnculleri(adimlar, adim);
  if (o.length !== 1) return undefined;
  const onceki = o[0]!;
  if (fasonMu(onceki)) return onceki;
  if (onceki.kontrolDisi !== true || gkkMi(onceki)) return undefined;
  const fason = adetOnculleri(adimlar, onceki);
  return fason.length === 1 && fasonMu(fason[0]!) ? fason[0] : undefined;
}

// Adımın en yakın öncülü (adimOnculleri'nin son öğesi): eski emirde sırası bir küçük olan adım; bağımsız adımın ve dal başının öncülü yoktur.
export function oncekiParalelAdim<T extends ParalelAdim>(adimlar: readonly T[], adim: T): T | null {
  return adimOnculleri(adimlar, adim).at(-1)?.adim ?? null;
}

// Komutun adımı verilmezse: terminalde açık (çalışan ya da duraklamış) adım tekse odur, yoksa sıradaki; birden çoksa adım sorulur.
// Fasondaki adım terminal komutu almaz, açık sayılmaz.
export function varsayilanAdim<T extends ParalelAdim & { fasonFirmaId: number | null; fasonFirmasiz?: boolean; muayene?: MuayeneTanimi | null }>(adimlar: readonly T[]): T | null | typeof ADIM_SECILMELI {
  const acik = adimlar.filter((a) => a.durum === 'calisiyor' && !fasonMu(a) && !bizdeMuayeneMi(a));
  if (acik.length > 1) return ADIM_SECILMELI;
  return acik[0] ?? siradakiIsEmri(adimlar);
}

export const KATILIM_TEK_ACIK_IS_EMIRSIZ = 'uretim_emirleri_katilim_is_emirsiz_tek_acik';

// 626 a: kuralı tutmayan başlatma reddedilmez, uyarı döner. Bekleyen öncül bitmeden, akışlı öncülden devir adedi gelmeden başlarsa uyarır;
// 1248 a ile her öncül ayrı denetlenir. oncekiSaglam: öncülün şu ana kadarki sağlamı (bitmişse kapanışı); sayı verilirse her öncüle aynısı.
// 2768 (2756 b): sıra dışı başlatma bir öncül başına bir kayıttır; uyarı cümlesi ve kayıt aynı koşuldan çıkar. gelen: öncülden bu adıma
// gelen (hazır) adet, sayilan: öncülün sayılan sağlamı. Bekleyen öncül bitmemişse, akışlı öncülde devir adedi gelmemişse kayıt vardır.
// Kola ayrılan adet öncülde sayılandan çoksa adıma daha parça gelmemiştir: hazır adet sıfırdır, başlatma bu yüzden durmaz.
export interface SiraDisiBaslatma<T> { onceki: T; tur: OnculTuru; devirAdedi: number | null; gelen: number; sayilan: number }
export function siraDisiBaslatmalar<T extends ParalelAdim>(adimlar: readonly T[], adim: T, oncekiSaglam: number | ((oncul: T) => number)): SiraDisiBaslatma<T>[] {
  return adimOnculleri(adimlar, adim).flatMap(({ adim: onceki, tur, devirAdedi }) => {
    if (onceki.durum === 'tamam') return [];
    const sayilan = typeof oncekiSaglam === 'number' ? oncekiSaglam : oncekiSaglam(onceki);
    const gelen = onculdenGelen(sayilan, onceki, adim);
    if (tur === 'akisli' && gelen >= (devirAdedi ?? 0)) return [];
    return [{ onceki, tur, devirAdedi, gelen: Math.max(0, gelen), sayilan }];
  });
}
export function siraDisiBaslatmaUyarisi<T extends ParalelAdim>(adimlar: readonly T[], adim: T, oncekiSaglam: number | ((oncul: T) => number)): string | null {
  return uyarilariBirlestir(...siraDisiBaslatmalar(adimlar, adim, oncekiSaglam).map(({ onceki, tur, devirAdedi, gelen }) => (tur === 'bekleyen'
    ? `OP ${onceki.opNo} bitmeden OP ${adim.opNo} başlatıldı.`
    : `OP ${onceki.opNo}'den devir adedi (${devirAdedi ?? 0}) gelmeden OP ${adim.opNo} başlatıldı; gelen ${gelen}.`)));
}

// 4366 a: adımın biten öncüllerinden en geç bekleme bitişi (bitiş + adımdan sonraki bekleme, ms); beklemesi olan biten öncül yoksa ya da
// bitişi bilinmiyorsa null. Bitmemiş öncül buraya girmez: sıra dışı başlatma kendi uyarısını verir.
export function beklemeBitisi<T extends ParalelAdim & { bitis?: string | null; beklemeDk?: string | null }>(adimlar: readonly T[], adim: T): { an: number; oncul: T } | null {
  let enGec: { an: number; oncul: T } | null = null;
  for (const { adim: o } of adimOnculleri(adimlar, adim)) {
    const dk = o.beklemeDk == null ? 0 : Number(o.beklemeDk);
    if (o.durum !== 'tamam' || !o.bitis || !(Number.isFinite(dk) && dk > 0)) continue;
    const an = Date.parse(o.bitis) + dk * 60_000;
    if (enGec === null || an > enGec.an) enGec = { an, oncul: o };
  }
  return enGec;
}

export const beklemeBitmediMetni = (oncul: { opNo: number }, adim: { opNo: number }, bitis: number): string =>
  `OP ${oncul.opNo} sonrası bekleme bitmedi (bitiş ${tesisSaati(bitis)}); OP ${adim.opNo} erken başlatılıyor.`;

// Kuralı tutan, şimdi başlatılabilecek adımlar: bekleyen, istasyonlu ve fason olmayan; sıra dışı uyarısı vermeyenler.
// oncekiSaglam(adim, oncul): adımın o öncülünden gelen sağlam. 4366 a: simdi verilirse öncülünün beklemesi sürmekte olan adım da yoktur
// (bekleme bitmeden başlatma kural geçişiyle sorulur).
export function baslatilabilirAdimlar<T extends ParalelAdim & { istasyonId: number | null; fasonFirmaId: number | null; fasonFirmasiz?: boolean; bitis?: string | null; beklemeDk?: string | null; bizdeMuayene?: boolean }>(
  adimlar: readonly T[], oncekiSaglam: (adim: T, oncul: T) => number, simdi?: number,
): number[] {
  return adimlar
    .filter((a) => a.durum === 'bekliyor' && a.istasyonId !== null && !fasonMu(a) && a.bizdeMuayene !== true)
    .filter((a) => siraDisiBaslatmaUyarisi(adimlar, a, (o) => oncekiSaglam(a, o)) === null)
    .filter((a) => simdi === undefined || (beklemeBitisi(adimlar, a)?.an ?? -Infinity) <= simdi)
    .map((a) => a.id);
}

// 649 a (uyarılı ret): akışlı ya da bekleyen adım, öncülleri bitmeden bitirilemez; bağımsız adım ve dal başı bekleme olmadan biter.
// 3708: kaynağında muayene parça firmadayken yapılır; fason adımı muayenenin kararıyla (aktarım) ya da ondan sonraki dönüşle kapanır.
// Muayene adımını kendi fason öncülü beklerse ikisi de kapanamaz: o öncül bitirme sırasından düşer. Muayeneden sonraki adım ise
// muayeneyle birlikte o fasonu da bekler: parça firmadayken (dönüş girmeden) iç adım bitmez.
// 4298: rotadaki dış kontrol adımı (öncülü tek fason) da böyledir: GKK zaten fason bitmeden kapanmaz, muayene parça firmadayken onaylanır.
type SiraAdimi = ParalelAdim & { tur?: string; ekAciklama?: string | null; fasonFirmaId?: number | null; fasonFirmasiz?: boolean; kontrolTuru?: string; kontrolDisi?: boolean };
const muayeneMi = (a: SiraAdimi): boolean => a.kontrolDisi === true || (a.tur !== undefined && otomatikMuayeneMi({ tur: a.tur, ekAciklama: a.ekAciklama ?? null }));
const muayeneninFasonu = (adim: SiraAdimi, oncul: SiraAdimi): boolean =>
  muayeneMi(adim) && fasonMu({ fasonFirmaId: oncul.fasonFirmaId ?? null, fasonFirmasiz: oncul.fasonFirmasiz }) && (oncul.kontrolTuru === 'kaynakta' || adim.kontrolDisi === true);
export function oncekiBitmediIhlali<T extends SiraAdimi>(adimlar: readonly T[], adim: T): string | null {
  const dogrudan = adimOnculleri(adimlar, adim).map((o) => o.adim);
  const muayeneFasonlari = dogrudan.filter(muayeneMi).flatMap((m) => adimOnculleri(adimlar, m).map((o) => o.adim).filter((f) => muayeneninFasonu(m, f)));
  const onceki = [...dogrudan.filter((o) => !muayeneninFasonu(adim, o)), ...muayeneFasonlari].find((o) => o.durum !== 'tamam');
  return onceki === undefined ? null : `OP ${onceki.opNo} bitmeden OP ${adim.opNo} bitirilemez; önce OP ${onceki.opNo} bitirilmeli.`;
}

// Adımın önceki adıma göre bakiyesi: önceki adımın sağlamı eksi bu adımda sayılan (sağlam, karar bekleyen, hurda). Artı: gelmiş, işlenmemiş;
// eksi: önceki adımın teslim etmediği parça sayıldı (647 a), önceki adım saydıkça kapanır. Önceki adımı olmayan adımda null.
export const adimEksigi = (giren: number | null, sayilan: number): number | null => (giren === null ? null : giren - sayilan);

// 647 a: sayım sınırı reddetmez, uyarır ve iz bırakır (aşan satır sayım defterinden okunur).
// 4672 (karar 21.12 madde 1 a): "hedefi aşan sağlam sayım" satırı sunucuda da geçerlidir, yalnız ekranda değil. Hedef
// adımın adedidir (emrin adedi, dalda çarpanlı); terminal de aynı sayıyı gösterir. Durdurur reddeder; Gerekçeyle geç'in gerekçesini terminal sorar, sunucu Uyarır gibi geçer.
export const HEDEF_ASIMI_AYARI = 'uretim-emirleri.terminal-hedef-asimi';
const HEDEF_ASIMI_RET = 'Hedefi aşan sağlam sayılmaz (ayar Durdurur).';
export const hedefAsimiIhlali = (hedef: number, toplam: number, opNo: number | null): string =>
  `Hedef ${hedef} adet${opNo === null ? '' : ` (OP ${opNo})`}; bu sayımla ${toplam} olur. ${HEDEF_ASIMI_RET}`;
// Tezgâhın Doğrudan yazımı bu reddi aşım beklemesi sayar (hata değil): sayaç imleci ilerlemez, sayım kaybolmaz.
export const hedefAsimiReddiMi = (ileti: string): boolean => ileti.endsWith(HEDEF_ASIMI_RET);
export function hedefAsimiUyarisi(hedef: number | null, mevcut: number, fark: number, opNo: number | null): string | null {
  if (hedef === null || fark <= 0 || mevcut + fark <= hedef) return null;
  return `Bu adımda sayılan ${mevcut + fark}, hedef ${hedef}; ${mevcut + fark - hedef} fazla${opNo === null ? '' : ` (OP ${opNo})`}.`;
}
export const hedefAsimiDurdurur = (kip: unknown, hedef: number | null, mevcut: number, fark: number): boolean =>
  kip === 'durdur' && hedef !== null && fark > 0 && mevcut + fark > hedef;

export function sayimAsimiUyarisi(giren: number | null, mevcut: number, fark: number, opNo: number | null): string | null {
  if (giren === null || fark <= 0 || mevcut + fark <= giren) return null;
  return `Bu adımda sayılan ${mevcut + fark}, önceki adımdan gelen ${giren}; ${mevcut + fark - giren} fazla${opNo === null ? '' : ` (OP ${opNo})`}. Önceki adımın sayımı eksik girilmiş olabilir.`;
}

export const HURDA_SONRASI_AZALTMA = 'Sayılmış parça hurdaya çıktıysa sağlam sayıyı azaltın.';

// 4514 b: adımın stoğa yansıyanı. sayilan sağlam akışıdır (sağlam + karar bekleyen + red; stokla aynı ölçü), girmis şimdiye kadar
// stoğa yansıyan, giren adıma girenin stoğa yansımış kısmı (öncülsüz adımda null: sınır yok). Sınırlar'da hurda giren parçayı önce
// tüketir, sağlam kalana sınırlanır. Yansıyan yalnız sayılan onun altına inince düşer: giren ya da hedef azalınca stoktan düşülmez
// (Risk R2); giren artınca ya da ayar Uyarır'a dönünce geri kalan girer. Durum tabanlıdır: sonuç olay sırasına bağlı değildir.
export function stokYansimasi(g: { sinirla: boolean; sayilan: number; girmis: number; giren: number | null; hurda: number }): { girmis: number; fark: number } {
  const hedef = g.sinirla && g.giren !== null ? Math.min(g.sayilan, Math.max(0, g.giren - g.hurda)) : g.sayilan;
  const girmis = Math.max(0, Math.min(g.sayilan, Math.max(g.girmis, hedef)));
  return { girmis, fark: girmis - g.girmis };
}

// 4514 b: Sınırlar'da stoğa girmeyen fark sayım cevabında görünür; Uyarır'da yalnız bugünkü aşım uyarısı vardır.
export function stokSiniriUyarisi(sayilan: number, girmis: number, opNo: number | null): string | null {
  if (sayilan <= girmis) return null;
  return `${opNo === null ? '' : `OP ${opNo}: `}${sayilan - girmis} adet stoğa girmedi (adıma gelenden fazla). Önceki adımın sayımı düzeltilince girer.`;
}

// 4514 b (B3): bölünmüş emrin öncülsüz adımında sınır emrin adedidir (kalanı kolda sayılır); aşım reddedilmez, uyarır. Terminal ekranı
// hedefi kendi tutar; bu uyarı her kanaldan (elle giriş, çevrimdışı eşleme) gelen sayıma sunucunun cevabıdır.
export function bolunmusAdetAsimiUyarisi(adet: number, mevcut: number, fark: number, opNo: number | null): string | null {
  if (fark <= 0 || mevcut + fark <= adet) return null;
  return `Bu adımda sayılan ${mevcut + fark}, bölünmüş emrin adedi ${adet}; ${mevcut + fark - adet} fazla${opNo === null ? '' : ` (OP ${opNo})`}. Kalan adet kolda sayılır.`;
}

// 654 a: önceki adım, sonraki adımın saydığından az sağlamla bitirilirse reddedilmez, uyarır.
// ayrilan (4988): sonraki adımda kola ayrılan hatalı; sayılanın içinde değildir ama o da bu adımdan çıkmıştır.
export function eksiyleBitirmeUyarisi(kapanis: number, sonraki: { opNo: number; sayilan: number; ayrilan?: number } | null, opNo: number | null = null): string | null {
  if (sonraki === null) return null;
  const fazla = Math.max(0, sonraki.sayilan - kapanis);
  const ayrilan = Math.max(0, sonraki.sayilan + (sonraki.ayrilan ?? 0) - kapanis) - fazla;
  const metinler = [
    ...(fazla === 0 ? [] : [`OP ${sonraki.opNo}'de bu adımdan ${fazla} fazla parça sayıldı; eksi ${fazla} kaldı.`]),
    ...(ayrilan === 0 ? [] : [`OP ${sonraki.opNo} hatalı ayırdı, ${opNo === null ? 'bu adımın' : `OP ${opNo}`} sayımında yok: ${ayrilan} adet.`]),
  ];
  return metinler.join(' ') || null;
}

// 2521 b: ilk parça kararı beklenirken sayılan parça varsa adım bitirilmez; Kalite Merkezi kararı (onay ya da ret) bekleyeni kapatır.
export function kararBekleyenBitisIhlali(kararBekliyor: number, opNo: number | null): string | null {
  if (kararBekliyor <= 0) return null;
  return `${kararBekliyor} parça ilk parça kararı bekliyor${opNo === null ? '' : ` (OP ${opNo})`}. Kalite Merkezi kararı gelmeden iş bitirilemez.`;
}
// 4471 D3: Uyarır'da bitişin kısa uyarısı (terminal bildirimi darda üç satırdır; tam metin buna sığar).
export function kararBekleyenBitisUyarisi(kararBekliyor: number, opNo: number | null): string {
  return `Adım bitti; ${kararBekliyor} parça Kalite Merkezi kararını bekliyor${opNo === null ? '' : ` (OP ${opNo})`}.`;
}
// 4877: sınır dışı ölçümle ayrılan parça. Terminal onu düşmez, bitişi durdurmaz; kararı kalitenindir.
export const ayrilanKaliteninMetni = (adet: number): string => `${adet} parça kalite kararı bekliyor; hatalıyı kalite ayırır.`;
export const ayrilanBitisUyarisi = (adet: number, opNo: number | null): string =>
  `Adım bitti; ${adet} parça sınır dışı ölçüm yüzünden kalite kararı bekliyor${opNo === null ? '' : ` (OP ${opNo})`}.`;

// Birden çok uyarı tek metne birleşir; hiçbiri yoksa null.
export const uyarilariBirlestir = (...uyarilar: readonly (string | null)[]): string | null => {
  const dolu = uyarilar.filter((u): u is string => u !== null && u !== '');
  return dolu.length === 0 ? null : dolu.join(' ');
};

// 1188: hatalı giriş adımda üretimdir, adımın girdisini tüketir. Kola ayrılan hatalı adıma girenden zaten düşer (adimaGiren); tüketime
// yalnız kol açmadan emirde kalan hatalı girer, yoksa iki kez düşülür.
export interface AdimSayimi { saglam: number; kararBekliyor: number; hurda: number; hataliEmirde: number }
export const adimTuketimi = (s: AdimSayimi | undefined): number => (s === undefined ? 0 : s.saglam + s.kararBekliyor + s.hurda + s.hataliEmirde);

// 4772: adımda daha işlenecek adet.
export const adimKalani = (hedef: number, s: AdimSayimi | undefined): number => Math.max(0, hedef - adimTuketimi(s));

// 4772, 4826: adımda işlenmiş sayılan ama malzemesi stoktan düşmediği için istasyonun rafında görünen hatalı parça; kalan işe yetmez.
// Kararı bekleyen ve red kararlı parçanın tamamı raftadır; reworkte parça hatalı adımı yeniden geçtikçe ya da rework adımında hurda oldukça
// malzemesi düşer, hatalı adımda yeniden hatalı olan kendi kaydıyla izlenir. Hurda ve kabul kararı malzemeyi düşürmüştür.
// rework: kaydın rework adımı. Orada yeniden hatalı olan, hurdaya gitmedikçe hatalı adımı yeniden geçecektir: kabulü de malzeme düşürmez.
// redler: red kararlı kayıtlar. Parçayı hiçbir emir işlemez, raftan ancak elle çıkar; zaman karar anıdır.
export interface HataliIzKaydi { id: number; adet: number; karar: string | null; kararZamani: string | null }
export interface HataliIzi { kayitId: number | null; rework?: boolean; islenen: number; kayitlar: readonly HataliIzKaydi[] }
export interface RedParca { kayitId: number; adet: number; zaman: string }
export interface BekleyenParca { kayitId: number; adet: number }
export interface RaftakiHatali { raftaHatali: number; redler: RedParca[] }
export function raftakiHatali(adimlar: readonly HataliIzi[]): RaftakiHatali {
  const { raftaHatali, redler } = raftakiDokum(adimlar);
  return { raftaHatali, redler };
}
// 5717: raftaki hatalının red dışındaki kaydı (kararını bekleyen, rework'te daha işlenmemiş): kendi lotuna ayrılmış olan serbestten çıkmıştır.
export const raftakiBekleyenler = (adimlar: readonly HataliIzi[]): BekleyenParca[] => raftakiDokum(adimlar).bekleyenler;
function raftakiDokum(adimlar: readonly HataliIzi[]): RaftakiHatali & { bekleyenler: BekleyenParca[] } {
  const redler: RedParca[] = [], bekleyenler: BekleyenParca[] = [];
  const reworkteDusen = (k: HataliIzKaydi): number => adimlar.filter((a) => a.kayitId === k.id && a.rework === true)
    .reduce((t, a) => t + a.islenen + a.kayitlar.reduce((n, x) => n + (x.karar === 'hurda' ? x.adet : reworkteDusen(x)), 0), 0);
  const rafta = (k: HataliIzKaydi): number => {
    if (k.karar === null) {
      bekleyenler.push({ kayitId: k.id, adet: k.adet });
      return k.adet;
    }
    if (k.karar === 'red') {
      if (k.kararZamani !== null) redler.push({ kayitId: k.id, adet: k.adet, zaman: k.kararZamani });
      return k.adet;
    }
    if (k.karar !== 'rework') return 0;
    const tekrar = adimlar.filter((a) => a.kayitId === k.id && a.rework !== true);
    const yeniden = tekrar.flatMap((a) => a.kayitlar);
    const islenmeyen = Math.max(0, k.adet - reworkteDusen(k) - tekrar.reduce((t, a) => t + a.islenen, 0) - yeniden.reduce((t, x) => t + x.adet, 0));
    if (islenmeyen > 0) bekleyenler.push({ kayitId: k.id, adet: islenmeyen });
    return islenmeyen + yeniden.reduce((t, x) => t + rafta(x), 0);
  };
  const raftaHatali = adimlar.filter((a) => a.kayitId === null).flatMap((a) => a.kayitlar).reduce((t, k) => t + rafta(k), 0);
  return { raftaHatali, redler, bekleyenler };
}

// 4695 D5: adımın giren sınırı, insanın saydığı gibi: kola ayrılan hatalı iki tarafta da görünür (giren 11, 9 sağlam + 2 hatalı). İlk
// adımda giren teslim alınan hammaddedir ve kola ayrılan ondan düşmez; öncüllü adımda adimaGiren kolu düşmüştür, geri eklenir.
// kesin: giren artık artmaz (öncüller bitti ya da ilk adımın teslimi hedefi karşılıyor); aşan her sayım sorulur, değilse iş başına bir kez.
export interface GirenSiniri { giren: number | null; sayilan: number; kesin: boolean; ilkAdim?: true }
export const GIREN_BILINMIYOR: GirenSiniri = { giren: null, sayilan: 0, kesin: false };
export function girenSiniri(g: { giren: number | null; ilkAdim: boolean; kesin: boolean }, sayim: (AdimSayimi & { hatali: number }) | undefined): GirenSiniri {
  const kolda = sayim === undefined ? 0 : sayim.hatali - sayim.hataliEmirde;
  return { giren: g.giren === null ? null : g.ilkAdim ? g.giren : g.giren + kolda, sayilan: adimTuketimi(sayim) + kolda, kesin: g.kesin, ...(g.ilkAdim && g.giren !== null ? { ilkAdim: true } : {}) };
}
export const girenAsimi = (g: GirenSiniri): { giren: number; sayilan: number } | null =>
  (g.giren !== null && g.sayilan > g.giren ? { giren: g.giren, sayilan: g.sayilan } : null);

export interface EksikAdimi extends ParalelAdim, AdimSayimi {
  saglamAdet: number | null;
}

// Adım başına eksik (adimEksigi): öncül bitmişse kapanışı, bitmemişse o ana kadarki sağlamı adıma girer; birden çok öncülde (1248 a)
// en az geleni. Kol ve bölünme hesabı istemeyen (partisiz) emir içindir; partili emirde girdi adimaGiren ile okunur.
export function adimEksikleri(adimlar: readonly EksikAdimi[]): Map<number, number | null> {
  return new Map(adimlar.map((a) => {
    // Eski emirde adet yalnız en yakın öncülden gelir (bekleme kuralı bağımsızları da sayar, adet akışı saymaz).
    const onculler = adimOnculleri(adimlar, a).map((o) => o.adim);
    const gelen = (a.onculler == null ? onculler.slice(-1) : onculler).map((o) => onculdenGelen(o.durum === 'tamam' ? (o.saglamAdet ?? 0) : o.saglam, o, a));
    return [a.id, adimEksigi(gelen.length === 0 ? null : Math.min(...gelen), adimTuketimi(a))];
  }));
}

// Emir eksi bakiyeyle biterse reddedilmez, uyarır (tasarım 639 §5 "Emir bitişi"); eksi iz sayım defterinde kalır.
export function emirEksiUyarisi(adimlar: readonly { opNo: number; eksik: number | null; onceki?: { opNo: number; gelmedi: boolean } | null }[]): string | null {
  const eksi = adimlar.filter((a) => a.eksik !== null && a.eksik < 0);
  if (eksi.length === 0) return null;
  return `Emir eksi bakiyeyle bitti: ${eksi.map((a) => {
    const adet = -(a.eksik ?? 0);
    return a.onceki == null ? `OP ${a.opNo}'de ${adet} fazla sayıldı` : `OP ${a.opNo} için ${sayilmayanMetni({ ...a.onceki, adet })}`;
  }).join(', ')}.`;
}

/* ---------------- hatalı parça (1033 a, 1034, 1036 a, 4 a, 7 a) ---------------- */

// 4988: hatalı ayrılan adedin önceki operasyonda sayılmamış payı: kayıttan sonraki aşım eksi kayıttan önceki. Önce sayılıp sonra hatalı çıkan
// (sayimdan) parça aşımı değiştirmez. giren null: önceki operasyon yok ya da adım bağımsız.
export function hataliSayilmayanPayi(g: { giren: number | null; tuketim: number; adet: number; sayimdan: boolean }): number {
  if (g.giren === null || g.sayimdan) return 0;
  return Math.max(0, g.tuketim + g.adet - g.giren) - Math.max(0, g.tuketim - g.giren);
}
// Bölünen kaydın payı da bölünür, toplam değişmez: kalan alabildiği kadarını tutar, artanı ayrılan taşır. Neden payı olana yazılır (kalanınki hiç
// sıfırlanmaz). null: payı yazılmamış eski kayıt; iki yarısı da bilinmez kalır, 0 yazılırsa açık adet eksik görünür.
export function sayilmayanBol(k: { sayilmayanAdet: number | null; sayilmayanNedeni: string | null }, kalan: number): { sayilmayanAdet: number | null; sayilmayanNedeni: string | null } {
  if (k.sayilmayanAdet === null) return { sayilmayanAdet: null, sayilmayanNedeni: null };
  const ayrilanin = k.sayilmayanAdet - Math.min(k.sayilmayanAdet, kalan);
  return { sayilmayanAdet: ayrilanin, sayilmayanNedeni: ayrilanin > 0 ? k.sayilmayanNedeni : null };
}
// Adımda hâlâ açık olan aşım son kayıttan geriye dağıtılır; kayıt kendi payından çoğunu almaz. sayilmayan null: payı yazılmamış eski kayıt.
// kok: bölünerek ayrılanın geldiği kayıt; ayrılan, sonradan yazılsa da geldiği kaydın sırasındadır, yoksa bölme uyarıyı başka kayıttan alırdı.
export function hataliSayilmayanDagit(asim: number, kayitlar: readonly { id: number; kok: number; adet: number; sayilmayan: number | null }[]): Map<number, number> {
  const sonuc = new Map<number, number>();
  let kalan = asim;
  for (const k of [...kayitlar].sort((a, b) => b.kok - a.kok || b.id - a.id)) {
    const pay = Math.min(kalan, k.sayilmayan ?? k.adet);
    if (pay <= 0) continue;
    sonuc.set(k.id, pay);
    kalan -= pay;
  }
  return sonuc;
}
export const hataliSayilmayanIletisi = (s: HataliSayilmayan): string =>
  `${sayilmayanMetni(s)}. Ayırmak için nedenini yazın; neden kutusu açılmıyorsa sayfayı yenileyin.`;

export const HATALI_ADIMSIZ = 'Hatalı parça yalnız adımlı emirde ayrılır.';
export const HATALI_NEDEN_YOK = 'Hatalı nedeni bulunamadı ya da pasif; aktif bir neden seçin.';
export const HATALI_AYRILAMAZ = 'Sonraki adım başladığı için hatalı parça bu adımdan ayrılamıyor; planlamaya bildirin.';
export const HATALI_ADET = 'Hatalı adet bu adımda henüz sayılmamış adedi aşamaz.';
export const HATALI_SAYILMAMIS = 'Bu adımda o kadar sayılmış parça yok; parça henüz sayılmadıysa "Sayılmadı" seçin.';
export const HATALI_ROTASIZ = 'Rotasız emirde hatalı parça yalnız adımdaki bütün parça hatalıysa ayrılır; planlamaya bildirin.';
export const HATALI_OP_YERI = 'Kalite ve rework adımlarına op numarası açılamıyor: komşu adımların arasında boş numara yok; planlamaya bildirin.';
// Rework adımının parçası hatalı adımdan geçmemiştir; oradan ayrılan kolun malzemesi hiçbir adımın hâlinden bulunamazdı (5085).
export const HATALI_REWORK_ADIMI = 'Rework adımında parçanın bir kısmı ayrılmaz: adımı bitirip parçayı sonraki adımda ayırın; kurtulmayacak parçayı burada hurda sayın.';
export const KISMI_REWORK_ADIMI = 'Rework adımında ayrılan parça bölünmez; bütün adede tek karar verilir.';
export const HATALI_KALITE_TIPI_YOK = 'Kalite kararı adımı için aktif kalite (KAL) operasyon tipi yok; Operasyon Tipleri\'nden ekleyin.';
type DurmaAdimi = { id: number; sira: number; opNo: number; durum: string; saglamAdet: number | null; onculler?: readonly { id: number }[] | null };
type DurmaKaydi = { uretimEmriId: number; hedefEmirId: number; isEmriId: number; kaliteIsEmriId: number; karar: string | null };
// 1045 b: emrin kendisinde (4 a) bütün parça hurda ya da red olduysa emir durur. Ayrı durum yoktur: bekleyen adımın önceki adımı bu
// kararın sağlamsız kalite adımıdır. adimId verilirse yalnız o adımın başlaması sorulur. besleyenOplar (5015): sağlamla katılmış ya da daha
// katılacak kolların birleşme adımları; o adıma ya da onun öncüllerinden birine gelen parça varken emir durmaz, yoksa koldaki parça
// kaybolurdu. Durmanın ardından 0 sağlamla geçilmiş adım zinciri koparmaz: ondan sonraki adımın da işleyecek parçası yoktur.
export function hataliDurduMu(
  adimlar: readonly DurmaAdimi[], kayitlar: readonly DurmaKaydi[], besleyenOplar: readonly number[], adimId?: number, parcasizGecilen: readonly number[] = [],
): boolean {
  const { duran } = durmaAdimlari(adimlar, kayitlar, besleyenOplar, parcasizGecilen);
  return adimId === undefined ? duran.size > 0 : duran.has(adimId);
}
// Duran emirde parça hiç mi kalmadı, yoksa yalnız bir dalda mı (1101 a). Kalan her adım duran adımın kendisi ya da ardılıysa emrin yapacağı iş
// yoktur ('hepsi'); çalışan, koldan parça bekleyen ya da öteki dalda sırası gelecek adım varsa durma o dalındır ('dal'). Durmayan emirde null.
export type ParcaKalmadi = 'hepsi' | 'dal';
export function parcaKalmadiHali(
  adimlar: readonly DurmaAdimi[], kayitlar: readonly DurmaKaydi[], besleyenOplar: readonly number[], parcasizGecilen: readonly number[] = [],
): ParcaKalmadi | null {
  const { duran, acik } = durmaAdimlari(adimlar, kayitlar, besleyenOplar, parcasizGecilen);
  if (duran.size === 0) return null;
  const kesik = new Set(duran);
  for (const a of [...adimlar].sort((x, y) => x.sira - y.sira)) {
    if (a.durum === 'tamam' || kesik.has(a.id)) continue;
    if (a.durum !== 'bekliyor' || acik.has(a.id) || !adetOnculleri(adimlar, a).some((o) => kesik.has(o.id))) return 'dal';
    kesik.add(a.id);
  }
  return 'hepsi';
}
// Duran emirde bitmiş adımdan çıkmış, sıradaki adımı bekleyen yarı mamul: dallı rotada öteki dalın parçası. Emir kapatılınca stokta kalır (5326).
export function birlesmeBekleyenler<A extends { id: number; sira: number; opNo: number; ad: string; durum: string; saglamAdet: number | null; onculler?: readonly { id: number }[] | null }>(
  adimlar: readonly A[],
): { opNo: number; ad: string; adet: number }[] {
  const beklenen = new Set(adimlar.filter((a) => a.durum === 'bekliyor').flatMap((a) => adetOnculleri(adimlar, a).map((o) => o.id)));
  return adimlar.filter((a) => a.durum === 'tamam' && (a.saglamAdet ?? 0) > 0 && beklenen.has(a.id)).map((a) => ({ opNo: a.opNo, ad: a.ad, adet: a.saglamAdet! }));
}
// duran: parçası gelmeyecek bekleyen adımlar; acik: katılacak koldan parça gelecek adım ve onun bütün öncülleri.
function durmaAdimlari(
  adimlar: readonly DurmaAdimi[], kayitlar: readonly DurmaKaydi[], besleyenOplar: readonly number[], parcasizGecilen: readonly number[],
): { duran: ReadonlySet<number>; acik: ReadonlySet<number> } {
  // Hatalı adımda sonradan sağlam sayıldıysa sıradaki adımın işleyecek parçası vardır.
  const saglamli = new Set(adimlar.filter((a) => (a.saglamAdet ?? 0) > 0).map((a) => a.id));
  const kok = new Set(kayitlar.filter((k) => k.hedefEmirId === k.uretimEmriId && (k.karar === 'hurda' || k.karar === 'red') && !saglamli.has(k.isEmriId)).map((k) => k.kaliteIsEmriId));
  for (const id of parcasizGecilen) if (!besleyenOplar.includes(adimlar.find((a) => a.id === id)?.opNo ?? -1)) kok.add(id);
  if (kok.size === 0) return { duran: kok, acik: kok };
  const sirali = [...adimlar].sort((a, b) => a.sira - b.sira);
  for (const a of sirali) {
    if (a.durum === 'tamam' && (a.saglamAdet ?? 0) === 0 && !besleyenOplar.includes(a.opNo) && adetOnculleri(adimlar, a).some((o) => kok.has(o.id))) kok.add(a.id);
  }
  // Besleyen adım ve onun bütün öncülleri: parça oraya varabilsin diye başlayabilirler.
  const acik = new Set(sirali.filter((a) => a.durum === 'bekliyor' && besleyenOplar.includes(a.opNo)).map((a) => a.id));
  for (const a of [...sirali].reverse()) if (acik.has(a.id)) for (const o of adetOnculleri(adimlar, a)) acik.add(o.id);
  // Dallı rotada kalite adımının ardılı öncül listesinden bulunur (B-3); paralel dalın adımı durmaz.
  const duran = new Set(adimlar.filter((a) => a.durum === 'bekliyor' && !acik.has(a.id)
    && adetOnculleri(adimlar, a).some((o) => o.durum === 'tamam' && (o.saglamAdet ?? 0) === 0 && kok.has(o.id))).map((a) => a.id));
  return { duran, acik };
}
// Parçayı kaybettirebilen karar: rework'te de parçanın hepsi hurda çıkabilir (5166).
export const kayipKarari = (karar: string | null): boolean => karar === 'hurda' || karar === 'red' || karar === 'rework';
// 5180: ayrılmış partisi yoldayken payının tamamı hatalıda kaybolan işin sonraki adımı parçasız geçilir. Aday, geri gelmeyebilecek hatalı kolun
// çıktığı adımın sağlamsız bitmiş ardılıdır; üstünde sayım yoksa (çağıran bakar) parti gelmeyince iş durmuştur.
export const parcasizAdaylar = <A extends { id: number; sira: number; durum: string; saglamAdet: number | null; onculler?: readonly { id: number }[] | null }>(
  adimlar: readonly A[], kayitlar: readonly { uretimEmriId: number; hedefEmirId: number; isEmriId: number; karar: string | null }[],
): number[] => {
  const kayip = new Set(kayitlar.filter((k) => k.hedefEmirId !== k.uretimEmriId && kayipKarari(k.karar)).map((k) => k.isEmriId));
  return adimlar.filter((a) => a.durum === 'tamam' && (a.saglamAdet ?? 0) === 0 && adetOnculleri(adimlar, a).some((o) => kayip.has(o.id))).map((a) => a.id);
};
export const HATALI_EMIR_DURDU = 'Emir durdu: bütün parça hurda ya da red oldu. Planlama telafi emri açar ya da emri kapatır.';
export const HATALI_KALITE_ADIMI = 'Bu adım kalite kararıyla kapanır; kararı Kalite Merkezi\'nde verin.';
export const HATALI_KAYIT_YOK = 'Hatalı parça kaydı bulunamadı.';
export const HATALI_INCELEME_KARARLI = 'Bu kaydın kararı verilmiş; inceleme yazılamaz. Formu yenileyin.';
export const HATALI_TESLIM_KARARLI = 'Bu kaydın kararı verilmiş; kaliteye teslim edilmez.';
export const HATALI_KURULDA = 'Kararı kurul imzasında; imzalar bitene ya da karar geri çekilene dek değişmez.';
export const HATALI_ONERIDE = 'Rework önerisi planlama onayını bekliyor. Önce rework önerisini geri çekin.';
export const ONERI_YOK = 'Rework önerisi bulunamadı.';
export const ONERI_KAPANDI = 'Bu rework önerisi artık beklemiyor; pencereyi kapatıp listeye bakın.';
export const ONERI_DEGISTI = 'Öneri değişti; yeni hâlini görmek için pencereyi kapatıp yeniden açın.';
export const ONERI_ARSIV_NEDENI = 'Emir arşivlendi.';
// Onay, geri verme ve geri çekme ekranda görülen, hâlâ bekleyen öneriye yazılır.
export const oneriIhlali = (o: { durum: string; surum: number }, gorulenSurum: number): string | null => (o.durum !== 'bekliyor' ? ONERI_KAPANDI : o.surum !== gorulenSurum ? ONERI_DEGISTI : null);
export const HATALI_KURUL_ONAYSIZ = 'Karar, kurul imzaları tamamlanmadan uygulanamaz.';
export const HATALI_KARAR_VERILMIS = 'Bu hatalı parçanın kalite kararı verilmiş.';
export const HATALI_KALITE_BASLAMIS = 'Kalite adımı başka yoldan başlamış ya da kalkmış; karar yazılamaz.';

// 4637 D6 (Hatalı −1, 20.12 a): operatör kendi son hatalı kaydını kalite karar vermeden iptal eder. Yalnız kol yolu ("emir" yolu adımı
// bitirir, geri açmak pahalı); kolda iş izi yoksa, üst emir ve hatalı adım açıksa, kayıt HATALI_IPTAL_SURESI_DK içindeyse. Başka her
// durumda kayıt kaliteden düzeltilir.
export const HATALI_IPTAL_SURESI_DK = 15;
export const HATALI_IPTAL_EDILMIS = 'Bu hatalı kaydı iptal edilmiş.';
export const HATALI_IPTAL_KALITEDEN = 'Bu hatalı kaydı kaliteden düzeltilir.';
export interface HataliIptalDurumu {
  kayit: { id: number; kisiId: number; zaman: string; karar: string | null; iptalZamani: string | null; uretimEmriId: number; hedefEmirId: number; ilkAdet?: number | null; bolunenKayitId?: number | null };
  // 5526: muayene kararıyla açılmış kaydı kararın geri alınması kaldırır; kişi, sıra ve süre aranmaz.
  karariyla?: boolean;
  kisiId: number;
  // Kişinin bu adımdaki iptalsiz son kaydı (sonHataliKaydi).
  sonKayitId: number | null;
  ust: { durum: EmirDurumu; arsiv: boolean; ustEmirId: number | null } | null;
  hataliAdimDurumu: IsEmriDurumu | null;
  kol: { durum: EmirDurumu; arsiv: boolean; ustEmirId: number | null } | null;
  kolAdimlari: readonly { durum: IsEmriDurumu }[];
  koldaIz: boolean;
  an: string;
}
export function hataliIptalIhlali(d: HataliIptalDurumu): string | null {
  const k = d.kayit;
  if (k.iptalZamani !== null) return HATALI_IPTAL_EDILMIS;
  // 4877: kalite kaydın bir kısmına karar verdiyse iki parça da kaliteden düzeltilir (ayrılan, kuruldan kararsız dönebilir).
  if (k.ilkAdet != null || k.bolunenKayitId != null) return HATALI_IPTAL_KALITEDEN;
  const operatorunki = k.kisiId === d.kisiId && d.sonKayitId === k.id && Date.parse(d.an) - Date.parse(k.zaman) <= HATALI_IPTAL_SURESI_DK * 60_000;
  if (k.karar !== null || (d.karariyla !== true && !operatorunki)) return HATALI_IPTAL_KALITEDEN;
  // Kolun son adımındaki hatalının kolu, kolun kardeşidir (4735).
  const kendiKolu = d.kol !== null && d.kol.ustEmirId !== null && (d.kol.ustEmirId === k.uretimEmriId || d.kol.ustEmirId === d.ust?.ustEmirId);
  if (k.hedefEmirId === k.uretimEmriId || d.kol === null || !kendiKolu) return HATALI_IPTAL_KALITEDEN;
  if (d.ust === null || acikEmirIhlali(d.ust.durum, d.ust.arsiv) !== null) return HATALI_IPTAL_KALITEDEN;
  if (d.hataliAdimDurumu === null || d.hataliAdimDurumu === 'tamam' || d.hataliAdimDurumu === 'iptal') return HATALI_IPTAL_KALITEDEN;
  if (d.kol.arsiv || (d.kol.durum !== 'planli' && d.kol.durum !== 'taslak')) return HATALI_IPTAL_KALITEDEN;
  if (d.koldaIz || d.kolAdimlari.some((a) => a.durum !== 'bekliyor')) return HATALI_IPTAL_KALITEDEN;
  return null;
}
export const SARTLI_KABUL_NOTSUZ = 'Şartlı kabulde şartı not olarak yazın.';
// 1211: kabul ve şartlı kabul parçayı olduğu gibi ana partiye katar (rework ve tekrar adımları kalkar); şartlı kabulde şart notu zorunludur.
export const kabulKarariMi = (karar: string): boolean => karar === 'kabul' || karar === 'sartli_kabul';
export const hataliKararNotuIhlali = (karar: string, not: string | null): string | null =>
  karar === 'sartli_kabul' && (not === null || not.trim() === '') ? SARTLI_KABUL_NOTSUZ : null;
export const REWORK_KARARSIZ = 'Rework adımı yalnız kalite rework kararı verdikten sonra seçilir.';
export const REWORK_BASLAMIS = 'Rework adımı başlamış ya da bitmiş; değiştirilemez.';
export const REWORK_ONCEDEN_BASLAMIS = 'Rework adımı kalite kararından önce başlamış; burada yazdığınız iş adıma işlenmedi.';

// Kalite kararı adımının tipi: görsel muayene, yoksa ilk aktif kalite tipi (VARSAYIM: karar formu ölçüm değil, ayırma kararıdır).
export const KALITE_KARARI_TIPI = 'GM';
export function kaliteTipiSec<T extends { kod: string; grup: string; aktif: boolean }>(tipler: readonly T[]): T | null {
  const kalite = tipler.filter((t) => t.aktif && t.grup === 'KAL');
  return kalite.find((t) => t.kod === KALITE_KARARI_TIPI) ?? kalite[0] ?? null;
}

// Kalite adımının istasyonu: tipin varsayılan istasyonu kalite istasyonuysa o, değilse ilk aktif kalite istasyonu. Kalite istasyonu yoksa
// adım istasyonsuzdur (4694): parça kalitededir, hatanın çıktığı makinede iş olarak görünmez; karar Kalite Merkezi'nden yazılır.
export function kaliteIstasyonuSec(
  tip: { varsayilanIstasyonId: number | null }, istasyonlar: readonly { id: number; tip: string; aktif: boolean }[],
): number | null {
  const kalite = istasyonlar.filter((i) => i.aktif && i.tip === 'kalite');
  return kalite.find((i) => i.id === tip.varsayilanIstasyonId)?.id ?? kalite[0]?.id ?? null;
}

// 3809: otomatik GKK ve kaynağında muayene adımı terminalden değil Kalite Merkezi'nin kararıyla ilerler; kalite türünde istasyon şartı yoktur.
// Adımın istasyonu tipin varsayılan istasyonudur (aktifse), yoksa adım istasyonsuz girer.
export function kontrolIstasyonuSec(tip: { varsayilanIstasyonId: number | null }, istasyonlar: readonly { id: number; aktif: boolean }[]): number | null {
  return istasyonlar.find((i) => i.aktif && i.id === tip.varsayilanIstasyonId)?.id ?? null;
}
// Fason adımın seçtiği kontrol adımı tip eksikliğinden konamadıysa uyarı (emir ayrıntısı); tip varsa adım her zaman konur.
export function kontrolAdimiUyarilari(
  adimlar: readonly { sira: number; opNo: number; tur: string; ekAciklama: string | null; fasonFirmaId: number | null; kontrolTuru?: FasonKontrol; durum: IsEmriDurumu }[],
  tipVar: { gkk: boolean; kaynakta: boolean },
): string[] {
  const uyarilar: string[] = [];
  const sirali = [...adimlar].sort((a, b) => a.sira - b.sira);
  sirali.forEach((a, i) => {
    const k = a.kontrolTuru;
    if (a.tur !== 'rota' || !fasonMu(a) || k === undefined || k === 'kontrolsuz' || tipVar[k]) return;
    const arkasi = sirali[i + 1];
    if (arkasi !== undefined && (k === 'gkk' ? otomatikGkkMi(arkasi) : otomatikMuayeneMi(arkasi))) return;
    uyarilar.push(kontrolTipiEksikIletisi(k, a.opNo));
  });
  return uyarilar;
}

// 4298 madde 7: 'rota' emirde rotası eski kontrol türünü (GKK, kaynağında muayene) taşıyan fason adımının arkasında dış kontrol adımı yoksa
// uyarı; emir açılır (Uyarıyla geç), kendiliğinden adım konmaz. Uyarı veriden hesaplanır: emir ayrıntısında da aynı satır kalır.
export function eskiKontrolAyariUyarilari(
  adimlar: readonly { id: number; sira: number; opNo: number; tur: string; fasonFirmaId: number | null; fasonFirmasiz?: boolean; kontrolTuru?: FasonKontrol;
    kontrolDisi?: boolean; onculler?: readonly { id: number }[] | null }[],
): string[] {
  return [...adimlar].sort((a, b) => a.sira - b.sira).flatMap((a) => {
    const k = a.kontrolTuru;
    if (a.tur !== 'rota' || !fasonMu(a) || k === undefined || k === 'kontrolsuz' || disKontrolArdili(adimlar, a) !== undefined) return [];
    return [eskiKontrolAyariIletisi(k, a.opNo)];
  });
}

// alt ile ust arasında (ikisi hariç) art arda n op numarası; aralığın ortasından başlar (OP 20 ile 30 arasında iki adım 25, 26).
// ust null: sondan sonra, ilk numara alt + 5. Boş numara yetmezse null.
export function araOpNolari(alt: number, ust: number | null, n: number): number[] | null {
  const ilk = ust === null ? alt + 5 : Math.min(alt + Math.ceil((ust - alt) / 2), ust - n);
  if (ilk <= alt || n < 1) return null;
  return Array.from({ length: n }, (_, i) => ilk + i);
}

// 5783: sonraki adımın numarası küçük olabilir (montajın 10'u son alt parçanın 2020'sinden, "Rotayı güncelle"nin eklediği 40 da 20'den önce gelir);
// küçük numara arayı daraltmaz.
const buyukOpNo = (alt: number, ust: number | null): number | null => (ust !== null && ust > alt ? ust : null);

// Bütün parçası hatalı adımın arkasına giren kalite, rework ve tekrar. Tekrar da hatalı çıkabilir: ortaya konunca kalan boşluk ikinci üçlüye
// yetmiyorsa önceki adımın hemen arkasına konur (OP 20 ile 30 arasında 21-23, 24-26, 27-29). Emrin adımları op numarasıyla da sıralı okunur.
// dolu: emrin ve üst emrin numaraları; aynı numara stok izinde başka emrin adımıyla eşleşirdi. Çakışan üçlünün yerine aradaki boş numaralar alınır;
// arada üç boş numara yoksa sondaki adımın arkasında ilk boşlar, ortada bugünkü üçlü. katilma: kolun katılacağı adımın numarası; kol sonra ayrı
// ilerlerse o adım bunların arkasına gelir.
export function kokOpNolari(alt: number, sonraki: number | null, dolu: readonly number[] = [], katilma: number | null = null): number[] | null {
  const ust = buyukOpNo(alt, sonraki);
  const orta = araOpNolari(alt, ust, 3);
  const secilen = orta === null || ust === null || ust - orta[2]! > 3 ? orta : [alt + 1, alt + 2, alt + 3];
  if (secilen === null || !secilen.some((n) => dolu.includes(n))) return secilen;
  const boslar = (ilk: number, son: number): number[] => Array.from({ length: Math.max(0, son - ilk) }, (_, i) => ilk + i).filter((n) => !dolu.includes(n)).slice(0, 3);
  const ara = boslar(alt + 1, ust ?? katilma ?? 0);
  if (ara.length === 3) return ara;
  return ust === null ? boslar(secilen[0]!, Math.max(secilen[2]!, ...dolu) + 4) : secilen;
}
// Kolun başına giren kalite ve rework. Önceki adım kolda yoktur; hemen önünde yer kalmamışsa daha küçük boş numaralar alınır. dolu: kolun ve
// üst emrin numaraları; aynı numara stok izinde başka emrin adımıyla eşleşirdi. Rework'ün kendisinde bütün parça yeniden hatalı çıkabilir: önce
// arkasında üç numara (kokOpNolari) bırakan çift aranır.
export function kolOpNolari(alt: number, adimOpNo: number, dolu: readonly number[]): number[] | null {
  const ara = araOpNolari(alt, adimOpNo, 2);
  if (ara !== null && ara.every((n) => !dolu.includes(n))) return ara;
  for (const ilk of [adimOpNo - 5, adimOpNo - 2]) for (let n = ilk; n >= 1; n -= 1) if (!dolu.includes(n) && !dolu.includes(n + 1)) return [n, n + 1];
  return null;
}

export type HataliYolu = 'kol' | 'kok';

// 1036 a: hatalı adet çalışan adımdan kola ayrılır, kol sonraki adımda ana partiye katılır (bölme kuralları, bolmeIhlali). Adımdaki
// bütün parça hatalıysa (adet 1 ya da hepsi) emir bölünemez; adımlar emrin kendisine girer (4 a). Sonraki adım başlamışsa iki yol da
// kapalıdır: parçanın yerine konacağı adım bekliyor olmalı. Hatalı parça bu adımda sayılmamış parçadır.
export function hataliIhlali(d: BolmeDurumu, adimSira: number, adet: number, rotali: boolean): string | null {
  const acik = acikEmirIhlali(d.durum, d.arsiv);
  if (acik !== null) return acik;
  const adim = d.isEmirleri.find((i) => i.sira === adimSira);
  if (adim === undefined) return BOLME_ADIM_YOK;
  if (adim.durum !== 'calisiyor') return ADIM_ACIK_DEGIL;
  if (!(bizdeMuayeneMi(adim) && hataliYolu(d, adimSira, adet) === 'kol') && ardiliBasladi(d.isEmirleri, adimSira)) return HATALI_AYRILAMAZ;
  const elde = eldekiParca(d, adimSira, d.kolIcin);
  if (!Number.isInteger(adet) || adet < 1 || adet > elde - Math.max(d.bolunenIslenen ?? 0, 0)) return HATALI_ADET;
  if ((d.kolIcin ?? 0) > 0 && adet > hataliPayi(d, adimSira)) return hataliPayIletisi(hataliPayi(d, adimSira));
  return adet < elde && !rotali ? HATALI_ROTASIZ : null;
}

// Emir seçerek yeniden işleme: hatalı parça yalnız süren iç operasyondan ayrılır. Kilit altındaki asıl denetim hataliIhlali'dir; burada kişiye
// göndermeden önce hangi operasyonun neden kapalı olduğu söylenir.
export const REWORK_IPTAL = 'Emir iptal edilmiş; yeniden işleme açılmaz. Karar bekleyen parçanın kararı Kalite Merkezi\'nde verilir.';
export const REWORK_ARSIV = 'Emir arşivde; yeniden işleme buradan açılmaz. Stoktaki parça için uygunsuzluk, karar bekleyen parçanın kararı Kalite Merkezi\'ndedir.';
export const REWORK_BASLAMADI = 'Emir başlamadı; yeniden işlenecek parça yok.';
export const REWORK_BITTI = 'Emrin üretimi bitti. Stoktaki parça için uygunsuzluk açılır, kararı "Yeniden işle" olur; sevk edilen parça önce müşteri iadesiyle döner.';
export const REWORK_SUREN_YOK = 'Hatalı parça yalnız süren operasyondan ayrılır; şu an uygun operasyon yok.';
export const REWORK_OP_FASON = 'Fason operasyon: hatalı parça döndükten sonra giriş kontrolünde ayrılır.';
export const REWORK_OP_BEKLIYOR = 'Operasyon başlamadı.';
export const REWORK_OP_BITTI = 'Operasyon bitti; hatalı parça sonraki operasyonda ayrılır.';
// calismaEngeli: duraklatılmış operasyonda sayım gibi hatalı ayırma da kapalıdır (sayimIhlali).
export type ReworkAdayi = Parameters<typeof ardiliBasladi>[0][number]
  & { fasonFirmaId: number | null; fasonFirmasiz?: boolean; istasyonId: number | null; calismaEngeli?: string | null };
export function reworkAdimiEngeli(adimlar: readonly ReworkAdayi[], a: ReworkAdayi): string | null {
  if (fasonMu(a)) return REWORK_OP_FASON;
  if (a.durum === 'bekliyor') return REWORK_OP_BEKLIYOR;
  if (a.durum !== 'calisiyor') return REWORK_OP_BITTI;
  if (a.istasyonId === null) return ISTASYONSUZ_ADIM;
  return ardiliBasladi(adimlar, a.sira) ? HATALI_AYRILAMAZ : a.calismaEngeli ?? null;
}
export function reworkAcilisi(
  e: { durum: EmirDurumu; arsiv: boolean; ustKayit: boolean; smartesEngeli: string | null; acikAltPartiVar: boolean }, adimlar: readonly ReworkAdayi[],
): { yol: IsAcmaYolu; engel: string | null } {
  const yok = (engel: string) => ({ yol: 'yok' as const, engel });
  if (e.durum === 'iptal') return yok(REWORK_IPTAL);
  if (e.arsiv) return yok(REWORK_ARSIV);
  if (e.smartesEngeli !== null) return yok(e.smartesEngeli);
  if (e.ustKayit && e.acikAltPartiVar) return { yol: 'parti', engel: null };
  if (e.durum === 'bitti') return { yol: 'uygunsuzluk', engel: REWORK_BITTI };
  if (adimlar.length === 0) return yok(HATALI_ADIMSIZ);
  if (adimlar.every((a) => a.durum === 'bekliyor')) return e.acikAltPartiVar ? { yol: 'parti', engel: null } : yok(REWORK_BASLAMADI);
  if (adimlar.some((a) => reworkAdimiEngeli(adimlar, a) === null)) return { yol: 'form', engel: null };
  return e.acikAltPartiVar ? { yol: 'parti', engel: null } : yok(REWORK_SUREN_YOK);
}

// Ayrılmış partinin payı hatalıya buradan geçmez: hangi partinin eksileceğini planlama belirler. Parça kolunun adedi hatalı kadar düşer, sıfıra inemez.
export const hataliPayi = (d: BolmeDurumu, adimSira: number): number => Math.max(0, Math.floor(eldekiParca(d, adimSira, d.kolIcin)
  - (d.kolIcin ?? 0) * adimCarpani(d, adimSira) - (d.bolunenKayip ?? 0) + 1e-9) - (d.kolParcasi === true ? 1 : 0));
export const hataliPayIletisi = (pay: number): string =>
  `${pay === 0 ? 'Bu işten hatalı ayrılacak parça kalmadı' : `Bu işten en çok ${String(pay)} hatalı ayrılır`}; öteki parçalar ayrılmış partinindir. Fazlası için önce partiyi bu işe katın ya da planlamaya bildirin.`;
export const hataliYolu = (d: BolmeDurumu, adimSira: number, adet: number): HataliYolu => (adet < eldekiParca(d, adimSira, d.kolIcin) ? 'kol' : 'kok');

// 4877: kararı bekleyen hatalı partinin bir kısmına karar. Ayrılan adet kendi koluna geçer; kalanı eski kayıtta kararını bekler.
export const KISMI_ADET = 'Adet 1 ile kayıttaki adet arasında tam sayı olmalı.';
export const KISMI_BEKLENEN = 'Kısmi kararda ekranda görülen adet de gönderilir.';
export const KISMI_ROTASIZ = 'Rotasız emirde bütün adede tek karar verilir.';
export const KISMI_ARSIVDE = 'Emir kapalı ya da iptal; bütün adede tek karar verilir.';
export const KISMI_AYRILAMAZ = 'Parçanın adımları kayıttan sonra değişmiş; bütün adede tek karar verilir.';
export const KISMI_AYRILAN = 'Bu parça önceki kısmi karardan ayrılmıştı, yeniden bölünmez; bütün adede tek karar verilir.';
export const kalanAdetIletisi = (adet: number): string => `${String(adet)} adet kaldı; ekran yenilendi, kararı kalan adede göre yazın.`;

// Ekranın gördüğü adet: bölünmüş kayda adedi görmeden karar yazılmaz.
export function gorulenAdetIhlali(kayit: { adet: number; ilkAdet: number | null }, beklenen: number | null): string | null {
  return beklenen === kayit.adet || (beklenen === null && kayit.ilkAdet === null) ? null : kalanAdetIletisi(kayit.adet);
}

// kolda: kayıt kendi kolunda (kol yolu); değilse hatalı adım emrin kendisindedir ve bitmiştir.
export function kismiKararIhlali(
  kayit: { adet: number; isEmriId: number; bolunenKayitId?: number | null }, hedef: { adet: number; durum: EmirDurumu; arsiv: boolean; kaynakRotaRevizyonId: number | null },
  adimlar: readonly { id: number; sira: number; durum: IsEmriDurumu; adetCarpani?: number | null; onculler?: readonly { id: number }[] | null }[], adet: number, kolda: boolean,
): string | null {
  if (acikEmirIhlali(hedef.durum, hedef.arsiv) !== null) return KISMI_ARSIVDE;
  if ((kayit.bolunenKayitId ?? null) !== null) return KISMI_AYRILAN;
  if (hedef.kaynakRotaRevizyonId === null) return KISMI_ROTASIZ;
  if (!Number.isInteger(adet) || adet < 1 || adet >= kayit.adet) return KISMI_ADET;
  const hatali = adimlar.find((i) => i.id === kayit.isEmriId);
  const ilerledi = kolda ? adimlar.some((i) => i.durum !== 'bekliyor') : hatali !== undefined && ardiliBasladi(adimlar, hatali.sira);
  // Emrin adedi kayıttan büyük olabilir (önceki operasyonun hurdası, geri katılan kol); kolunki kaydın adedidir.
  const adetTutar = kolda ? hedef.adet === kayit.adet : hatali !== undefined && hedef.adet * (hatali.adetCarpani ?? 1) >= kayit.adet;
  return !adetTutar || ilerledi ? KISMI_AYRILAMAZ : null;
}

// Yeni kolun adımlarının okunduğu liste: hatalı kayıtların kalite, rework ve tekrar adımları (cikan) kola kopyalanmaz. Listede onlara bağlı
// adımlar kendi kayıtlarının hatalı adımına bağlanır (cikan'ın değeri; o da çıkmışsa onunkine, null ise bağ düşer): dallı işte başka dalın kaydı
// başka adımındır. Sıra yeniden dizilir (öncül, listesi olmayan adımda bir önceki sıradır).
export function kismiKolKaynagi<T extends { id: number; sira: number; onculler: readonly { id: number }[] | null }>(
  adimlar: readonly T[], cikan: ReadonlyMap<number, number | null>, ilkSira = 1,
): T[] {
  const yerine = (id: number): number | null => {
    const gecilen = new Set<number>();
    let son: number | null = id;
    while (son !== null && cikan.has(son)) {
      // Kendine dönen kayıtta bağ düşer.
      if (gecilen.has(son)) return null;
      gecilen.add(son);
      son = cikan.get(son)!;
    }
    return son;
  };
  return adimlar.filter((i) => !cikan.has(i.id)).sort((a, b) => a.sira - b.sira).map((i, n) => {
    if (i.onculler === null) return { ...i, sira: ilkSira + n };
    const onculler = i.onculler.flatMap((o) => { const id = yerine(o.id); return id === null ? [] : [{ ...o, id }]; });
    return { ...i, sira: ilkSira + n, onculler: onculler.filter((o, k) => onculler.findIndex((x) => x.id === o.id) === k) };
  });
}

// arsivdeKarar: hedef 2721 arşivindedir (iptal, kapanışı açık); 2731 b ile yalnız rework kapalıdır.
export function hataliKarariIhlali(
  kayit: { karar: string | null; iptalZamani?: string | null }, kaliteAdimi: { durum: IsEmriDurumu } | null, hedef: { durum: EmirDurumu; arsiv: boolean } | null,
  arsivdeKarar: HataliKarari | null = null,
): string | null {
  if (kayit.karar !== null) return HATALI_KARAR_VERILMIS;
  if (kayit.iptalZamani != null) return HATALI_IPTAL_EDILMIS;
  if (hedef === null || kaliteAdimi === null) return HATALI_KALITE_BASLAMIS;
  if (arsivdeKarar === 'rework') return HATALI_ARSIVDE_REWORK;
  const acik = arsivdeKarar === null ? acikEmirIhlali(hedef.durum, hedef.arsiv) : null;
  return acik ?? (kaliteAdimi.durum === 'bekliyor' ? null : HATALI_KALITE_BASLAMIS);
}
// Arşivdeki emirin (iptal, kapanışı açık) hatalı kaydı: kök emir arşivde, hedef (kök ya da hatalı kolu) de iptaldir.
export const hataliArsivdeMi = (hedef: { durum: EmirDurumu; arsiv: boolean }, kok: { durum: EmirDurumu; arsiv: boolean }, kokKapanisVar: boolean): boolean =>
  hedef.durum === 'iptal' && !hedef.arsiv && arsivdeFasonDonusuAcik(kok.durum, kok.arsiv, kokKapanisVar);

export function reworkAdimiIhlali(kayit: { karar: string | null }, adim: { durum: IsEmriDurumu } | null): string | null {
  if (kayit.karar !== 'rework' || adim === null) return REWORK_KARARSIZ;
  return adim.durum === 'bekliyor' ? null : REWORK_BASLAMIS;
}

// 7 a: fasonda termin girilmezse 7 gün. Fasonun süresi ve iç kaynağın termini isEmirleriIhlali ile reddedilir.
export const reworkTermini = <T extends { kaynak: { tur: IsEmriKaynakTuru } | null; terminGun: number | null }>(g: T): T =>
  (g.kaynak?.tur === 'fason' && g.terminGun === null ? { ...g, terminGun: FASON_VARSAYILAN_GUN } : g);

// Onaylı kapanış (UE-KP, 1072 a, 1074 a, 1075 a, 1076 a, 1077 b, 1079 a, 1080 a).
export const KAPANIS_YOK = 'Bu emrin kapanış kaydı yok: emrin üretimi bitmemiş.';
export const KAPANIS_ANA_EMIRLE = 'Hatalı parçanın kapanışı ana emriyle verilir; ana emrin kapanışını açın.';
export const KAPANIS_EMIR_ACIK = 'Emrin bir adımı yeniden açıldı; kapanış emir bitince sürer.';
export const KAPANIS_TAMAM = 'Kapanış tamamlandı; değişiklik için müdür gerekçeyle geri açar.';
export const KAPANIS_TAMAM_DEGIL = 'Kapanış tamamlanmamış; geri açılacak bir şey yok.';
export const KAPANIS_EKSIK = 'Eksik madde var: önce sahibi modülde tamamlanmalı ya da müdür gerekçeyle muaf tutmalı.';
export const KAPANIS_ONAY_VERILMIS = 'Bu onay verilmiş.';
export const KAPANIS_MUAF_EKSIK_DEGIL = 'Yalnız eksik madde muaf tutulur.';
export const KAPANIS_KILITLI = 'Emrin kapanışı tamamlandı; kayıtları değişmez. Müdür gerekçeyle geri açabilir.';
export const KAPAT_DURMADI = 'Yalnız bütün parçası hurda ya da red olup duran emir kapatılır.';
export const KAPAT_DAL_SURUYOR = 'Yalnız bir dalda parça kalmadı; öteki dalın adımları bitmeden emir kapatılmaz.';
export const kapatSiparisli = (opNo: number, siparisler: readonly string[]): string =>
  `OP ${String(opNo)} fason adımının açık siparişi var (${siparisler.join(', ')}); emri kapatmadan önce sipariş kapatılmalı ya da iptal edilmeli.`;

// UE-KP1: madde hâli. Sahibi bağlı değilse ya da emri tanımıyorsa 'bilinmiyor' (durdurmaz); eksik madde muafsa 'muaf'.
export function kapanisMaddeHali(bilgi: KapanisMaddeBilgisi | undefined, muaf: boolean): KapanisMaddeHali {
  if (bilgi === undefined) return 'bilinmiyor';
  if (bilgi.durum === 'eksik') return muaf ? 'muaf' : 'eksik';
  return bilgi.durum;
}

// UE-KP2: sağlamsız emirde (1079 a) sevk ve stok, stok türündeki emirde (1075 a) sevk aranmaz; fason adımı olmayan emirde fason aranmaz.
export function gerekmeyenKapanisMaddeleri(e: { saglamAdet: number; emirTuru: EmirTuru; fasonVar: boolean }): ReadonlySet<KapanisMaddesi> {
  const l = new Set<KapanisMaddesi>();
  if (e.saglamAdet === 0) { l.add('sevkiyat'); l.add('stok'); }
  if (e.emirTuru === 'stok') l.add('sevkiyat');
  if (!e.fasonVar) l.add('fason');
  return l;
}

// UE-KP3: görünen aşama. Eksik madde varsa belge, yoksa onay; iki onay verilince tamam.
export function kapanisAsamasi(durum: 'acik' | 'tamam', maddeler: readonly { durum: KapanisMaddeHali }[]): KapanisAsamasi {
  if (durum === 'tamam') return 'tamam';
  return maddeler.some((m) => m.durum === 'eksik') ? 'belge' : 'onay';
}

export const kapanisSonucu = (durum: 'acik' | 'tamam', saglamAdet: number): 'tamamlandi' | 'saglamsiz' | null =>
  (durum !== 'tamam' ? null : saglamAdet === 0 ? 'saglamsiz' : 'tamamlandi');

// UE-KP4: onay sırasızdır (1077 b); kapanış açık ve eksiksiz olmalı, aynı onay ikinci kez verilmez. İki rolü olan kişi ikisini de verebilir.
export function kapanisOnayIhlali(
  k: { durum: 'acik' | 'tamam'; kaliteKisiId: number | null; mudurKisiId: number | null }, tur: KapanisOnayi, eksikSayisi: number,
): string | null {
  if (k.durum === 'tamam') return KAPANIS_TAMAM;
  if ((tur === 'kalite' ? k.kaliteKisiId : k.mudurKisiId) !== null) return KAPANIS_ONAY_VERILMIS;
  if (eksikSayisi > 0) return KAPANIS_EKSIK;
  return null;
}

// UE-KP5: ret ve muafiyet yalnız açık kapanışta; muafiyet yalnız eksik maddeye. Geri açma yalnız tamamda (1080 a).
export const kapanisAcikIhlali = (durum: 'acik' | 'tamam'): string | null => (durum === 'tamam' ? KAPANIS_TAMAM : null);
export function kapanisMuafIhlali(durum: 'acik' | 'tamam', hal: KapanisMaddeHali): string | null {
  if (durum === 'tamam') return KAPANIS_TAMAM;
  return hal === 'eksik' ? null : KAPANIS_MUAF_EKSIK_DEGIL;
}
export const kapanisGeriAcIhlali = (durum: 'acik' | 'tamam'): string | null => (durum === 'tamam' ? null : KAPANIS_TAMAM_DEGIL);

// Kart 1474 (1259 c): fason dönüşü tedarikçi karnesine iş emri başına tek teslim olayıdır. Termin ilk gidişin tesis günü artı termin
// günüdür; teslim günü son dönüşün tesis günü. Dönen sağlam ve hurda gönderilene ulaşınca tamdır. Fason firması, termin günü,
// gidişi ya da dönüşü olmayan iş emrinde olay yoktur (null; söz yoksa gecikme uydurulmaz).
export function fasonKarneOlayi(
  isEmri: { fasonFirmaId: number | null; terminGun: number | null },
  hareketler: readonly { id?: number; kaynak?: string; yon: 'gidis' | 'donus'; adet: number; hurdaAdet: number | null; zaman: string; tersHareketId?: number | null }[],
  gunu: (zaman: string) => string,
): { firmaId: number; termin: string; zaman: string; tam: boolean } | null {
  if (isEmri.fasonFirmaId === null || isEmri.terminGun === null) return null;
  // 4410: gönderilen net adettir (ters satırlar eksi); ilk gidiş tamamı ters edilmemiş gidişlerden.
  const gidisler = hareketler.filter((h) => h.yon === 'gidis');
  const donusler = hareketler.filter((h) => h.yon === 'donus');
  const adaylar = canliGidisler(hareketler);
  if (adaylar.length === 0 || donusler.length === 0) return null;
  const ilk = adaylar.reduce((a, h) => (Date.parse(h.zaman) < Date.parse(a.zaman) ? h : a));
  const son = donusler.reduce((a, h) => (Date.parse(h.zaman) >= Date.parse(a.zaman) ? h : a));
  const gonderilen = gidisler.reduce((t, h) => t + h.adet, 0);
  const donen = donusler.reduce((t, h) => t + h.adet + (h.hurdaAdet ?? 0), 0);
  const termin = new Date(Date.parse(`${gunu(ilk.zaman)}T00:00:00Z`) + isEmri.terminGun * 86_400_000).toISOString().slice(0, 10);
  return { firmaId: isEmri.fasonFirmaId, termin, zaman: son.zaman, tam: donen >= gonderilen };
}

// 1944, 1945 b: rota yüzdesi adım yüzdelerinin ortalamasıdır; esas tek yerdedir, karar değişirse yalnız bu satır değişir.
export const ILERLEME_ESASI: IlerlemeEsasi = 'adet';

export interface IlerlemeAdimi {
  id: number; sira: number; opNo: number; ad: string; dal: string | null; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
  saglamAdet: number | null; canliSaglam: number | null; ayarSuresiDk: string | null; birimSureDk: string | null;
  onculler: readonly { id: number }[] | null; adetCarpani: number | null;
  // Alt parçanın kendi rotasındaki OP; emrin kendi adımında yoktur.
  rotaOpNo?: number | null;
}

// Yüzde aşağı yuvarlanır: 99,6 "100" görünmez, 100 yalnız iş bitince. Biten adım her zaman 100'dür (son parçası hurda olsa da iş bitmiştir).
const yuzdeOf = (pay: number, payda: number): number => (payda <= 0 ? 0 : Math.min(100, Math.max(0, Math.floor((pay / payda) * 100 + 1e-9))));

// Adım yüzdesi: hedef adımın işleyeceği adettir (adimAdetleri: önceki biten adımın kaybı düşülür, dal adımı çarpanla büyür). Çalışan
// adımda canlı sağlam sayacı, bekleyende 0. Yarıda iptal olan adım (yalnız arşive alma çalışan adımı iptal eder) sayılanını korur: arşiv
// önizlemesi "sayılanlar kalır" der. Rota yüzdesi esasa göre: 'sure' adımın planlı süresiyle (ayar + birim x hedef) ağırlıklı,
// planlı süresi olmayan adım bilinenlerin ortalama ağırlığını alır (hiçbiri yoksa eşit); 'adet' adım yüzdelerinin ortalaması; 'adim'
// biten adım oranı. Adımsız emirde null.
export function adimIlerlemeleri(adet: number, adimlar: readonly IlerlemeAdimi[], katilanlar: readonly KatilanKol[] = []) {
  const sirali = [...adimlar].sort((x, y) => x.sira - y.sira);
  const hedefler = adimAdetleri(sirali, () => adet, katilanlar);
  return sirali.map((a) => {
    const hedef = hedefler.get(a.sira) ?? adet;
    const yapilan = a.durum === 'tamam' ? a.saglamAdet ?? 0 : a.canliSaglam ?? 0;
    const yuzde = a.durum === 'tamam' ? 100 : yuzdeOf(yapilan, hedef);
    return { a, hedef, yapilan, yuzde };
  });
}
export function emirIlerlemesi(
  adet: number, adimlar: readonly IlerlemeAdimi[], esas: IlerlemeEsasi = ILERLEME_ESASI, katilanlar: readonly KatilanKol[] = [],
  sonradan: ReadonlyMap<number, number> = new Map(),
): EmirIlerlemesi | null {
  if (adimlar.length === 0) return null;
  const satirlar = adimIlerlemeleri(adet, adimlar, katilanlar);
  const rota = (() => {
    if (esas === 'adim') return yuzdeOf(satirlar.filter((x) => x.a.durum === 'tamam').length, satirlar.length);
    const sureler = satirlar.map((x) => {
      const ayar = x.a.ayarSuresiDk === null ? null : Number(x.a.ayarSuresiDk);
      const birim = x.a.birimSureDk === null ? null : Number(x.a.birimSureDk);
      const s = ayar === null && birim === null ? null : (ayar ?? 0) + (birim ?? 0) * x.hedef;
      return s !== null && Number.isFinite(s) && s > 0 ? s : null;
    });
    const bilinen = sureler.filter((s): s is number => s !== null);
    const ortalama = bilinen.length === 0 ? 1 : bilinen.reduce((t, s) => t + s, 0) / bilinen.length;
    const agirlik = esas === 'sure' ? sureler.map((s) => s ?? ortalama) : satirlar.map(() => 1);
    const toplam = agirlik.reduce((t, w) => t + w, 0);
    const kazanilan = satirlar.reduce((t, x, i) => t + (x.yuzde / 100) * agirlik[i]!, 0);
    return satirlar.every((x) => x.a.durum === 'tamam') ? 100 : Math.min(99, yuzdeOf(kazanilan, toplam));
  })();
  return {
    esas, rota,
    adimlar: satirlar.map((x) => ({ id: x.a.id, opNo: x.a.opNo, ad: x.a.ad, dal: x.a.dal, durum: x.a.durum, hedef: x.hedef, yapilan: x.yapilan, yuzde: x.yuzde, ...(x.a.rotaOpNo == null ? {} : { rotaOpNo: x.a.rotaOpNo }), ...(sonradan.has(x.a.opNo) ? { sonradan: sonradan.get(x.a.opNo)! } : {}) })),
  };
}
// 4924: birleşen kolun bütün adedi ayrıldıysa ana emre parça dönmemiştir; kol "birleşti" değil hurda (hepsi reddedildiyse red) sayılır.
export const ayrilanKol = (k: { adet: number; hurda: number; red: number }): 'hurda' | 'red' | null =>
  (k.hurda + k.red < k.adet || k.hurda + k.red <= 0 ? null : k.hurda > 0 ? 'hurda' : 'red');

// 4710, 4922: biten ürün emrin kendi (dalsız) son adımından çıkan sağlamdır; o anki adımın sayacı biten ürün değildir. Biten emirde kapanış adedi,
// iş emri olmayan emirde sayaçtır (başlamamışsa bilinmez). İptal emrin iptal edilmemiş son adımı ara adımdır; biten ürünü yoktur (4990).
export function bitenUrun(
  e: { durum: EmirDurumu; saglamAdet: number | null }, sayac: number | null, ilerleme: EmirIlerlemesi | null,
): { adet: number | null; opNo: number | null } {
  if (e.durum === 'bitti') return { adet: e.saglamAdet, opNo: null };
  if (e.durum === 'iptal') return { adet: null, opNo: null };
  const son = ilerleme?.adimlar.filter((a) => a.dal === null && a.durum !== 'iptal').at(-1);
  return son === undefined ? { adet: e.durum === 'basladi' ? sayac : null, opNo: null } : { adet: son.yapilan, opNo: son.opNo };
}

// 1979 (2003 c): plandaki pay terminalde izindir; sayaç adımda tektir. Payın ilerlemesi payın sahibinin bu adımda saydığıdır (sağlam ve
// karar bekleyen): kişi payında kişinin, makine payında makinenin (2009 b). fazla payı aşan adettir, iş engellenmez.
export const PAYI_YOK_MAKINE = 'Bu makinenin bu adımda planda payı yok; çalışan adıma yalnız payı olan makine eklenir.';
export const MAKINE_ZATEN_ADIMDA = 'Bu makine bu adımda zaten çalışıyor.';
// 3784: Hazırlık payı başka makineye ya da kişiye verdiyse makineId/kisiId atananındır, plan planın kaynağını taşır (plana giden ilerleme
// planın kaynağıyla eşleşir); hedef atamanın adıdır.
export interface PlanPayi {
  no: number; adet: number; makineId: number | null; kisiId: number | null;
  plan?: { makineId: number | null; kisiId: number | null; hedef: string };
}
export const payiVarMi = (paylar: readonly PlanPayi[], k: { kisiId?: number; makineId?: number }): boolean =>
  paylar.some((p) => (k.kisiId !== undefined && p.kisiId === k.kisiId) || (k.makineId !== undefined && p.makineId === k.makineId));
// 5445: adım dururken çalışan kişi payları, plandaki kişileriyle. Payı ekipten başkası çalıştırıyorsa ya terminal hangi pay olduğunu söyler
// (payKisiId) ya da makinesiz çalışması tek boştaki paydır. Yalnız işe katılmış olan (calisanlar) yardımcıdır, onun çıkması duruş değildir.
export function duranKisiPaylari(paylar: readonly PlanPayi[], calisanlar: readonly number[], makinesizCalistiranlar: readonly number[], payKisiId: number | null, durduran: number | null = null): number[] {
  const kisiler = [...new Set(paylar.flatMap((p) => (p.makineId === null && p.kisiId !== null ? [p.kisiId] : [])))];
  // Terminalin söylediği payı durduran, planda kendi payı da olsa o payı çalıştırıyordu.
  const duran = kisiler.filter((k) => k === payKisiId || (calisanlar.includes(k) && (payKisiId === null || k !== durduran))), kalan = kisiler.filter((k) => !duran.includes(k));
  return payKisiId === null && kalan.length === 1 && makinesizCalistiranlar.some((k) => !kisiler.includes(k)) ? [...duran, ...kalan] : duran;
}
// 5445: yerin (makine ya da makinesiz çalışan kişi) değişiklikten önce payı vardı, sonra kalmadı. Planın vermediği yerde duran pay değişmemiştir.
export const payiAlindi = (yer: { makineId: number | null; kisiId: number }, once: readonly PlanPayi[], sonra: readonly PlanPayi[]): boolean => {
  const k = yer.makineId === null ? { kisiId: yer.kisiId } : { makineId: yer.makineId };
  return payiVarMi(once, k) && !payiVarMi(sonra, k);
};
// 3784 (Risk D4): Hazırlık'ın verdiği payda sayılan, atananın ve planın kaynağının sayımıdır: eski yerde sayılan adet payda kalır.
// Atama, başka payın planındaki ya da bugünkü yerine verilmez (arkon), iki pay aynı kaynağı saymaz.
export function payIlerlemesi(paylar: readonly PlanPayi[], kisiSaglami: ReadonlyMap<number, number>, makineSaglami: ReadonlyMap<number, number>) {
  const anahtar = (makineId: number | null, kisiId: number | null): string | null =>
    (makineId !== null ? `m${makineId}` : kisiId !== null ? `k${kisiId}` : null);
  const say = (a: string): number => (a[0] === 'm' ? makineSaglami : kisiSaglami).get(Number(a.slice(1))) ?? 0;
  const sirali = [...paylar].sort((a, b) => a.no - b.no);
  // Bir makine ya da kişinin sayımı en çok bir payda sayılır (Risk B1): önce onu atamayla alan pay, sonra kendi kaynağı olan pay,
  // en son onu planda bırakan pay; eşitlikte küçük pay no. Kaynağı başka paya giden pay `cakisma` ile işaretlenir.
  const sahip = new Map<string, { no: number; derece: number }>();
  const aday = (a: string | null, no: number, derece: number) => {
    if (a === null) return;
    const s = sahip.get(a);
    if (s === undefined || derece < s.derece || (derece === s.derece && no < s.no)) sahip.set(a, { no, derece });
  };
  for (const p of sirali) {
    aday(anahtar(p.makineId, p.kisiId), p.no, p.plan ? 0 : 1);
    if (p.plan) aday(anahtar(p.plan.makineId, p.plan.kisiId), p.no, 2);
  }
  return sirali.map((p) => {
    const kaynaklar = [anahtar(p.makineId, p.kisiId), p.plan ? anahtar(p.plan.makineId, p.plan.kisiId) : null].filter((a): a is string => a !== null);
    if (kaynaklar.length === 0) return { ...p, sayilan: null, fazla: null, cakisma: false };
    const benim = [...new Set(kaynaklar)].filter((a) => sahip.get(a)?.no === p.no);
    // Adedi başka makineye yazılmış pay sonradan azaltılırsa kendi makinesinin toplamı eksiye iner; ilerleme eksi gösterilmez.
    const sayilan = Math.max(0, benim.reduce((t, a) => t + say(a), 0));
    return { ...p, sayilan, fazla: Math.max(0, sayilan - p.adet), cakisma: benim.length < new Set(kaynaklar).size };
  });
}

// 5339: bölünmüş adımda payın hatalısı. Makinesi yazılı kayıt makinenin payınındır, makinesiz kayıt kişinin payının: aynı parça iki paydan
// düşmez. Plandaki pay hatalıyla küçülmez; payda duran, payların toplamının adımın bugünkü hedefini aştığı kadardır: plan payı sonradan
// küçülttüyse parça ikinci kez düşülmez. sahipsiz: hiçbir payın sahibi olmadığı hatalı (plan payı başka makineye aldıysa).
export interface PayHatalisi { no: number; hatali: number; payda: number }
export interface AdimPayHatalilari { paylar: PayHatalisi[]; sahipsiz: number }
export function payHatalilariBul(
  paylar: readonly PlanPayi[], kayitlar: readonly { kisiId: number; makineId: number | null; adet: number }[], adimHedefi: number,
): AdimPayHatalilari {
  const [kisi, makine] = [new Map<number, number>(), new Map<number, number>()];
  for (const k of kayitlar) {
    const [m, id] = k.makineId === null ? [kisi, k.kisiId] as const : [makine, k.makineId] as const;
    m.set(id, (m.get(id) ?? 0) + k.adet);
  }
  let dusulecek = Math.max(0, paylar.reduce((t, p) => t + p.adet, 0) - adimHedefi);
  const sonuc = payIlerlemesi(paylar, kisi, makine).map((p) => {
    const hatali = p.sayilan ?? 0, payda = Math.min(hatali, dusulecek);
    dusulecek -= payda;
    return { no: p.no, hatali, payda };
  });
  return { paylar: sonuc, sahipsiz: kayitlar.reduce((t, k) => t + k.adet, 0) - sonuc.reduce((t, p) => t + p.hatali, 0) };
}

// 2009 b: sayımın makinesi. İstenen makine adımda açık olmalıdır. İstenmezse kişinin adımda açtığı tek makine; kişinin açtığı makine
// yoksa ve planda kişi payı varsa sayım elle yapılan paydır (makinesiz); yoksa adımdaki tek açık makine (ekip makinenin işini sayar).
// Seçilemezse null: makine uydurulmaz.
export const MAKINE_ADIMDA_ACIK_DEGIL = 'Bu makine bu adımda çalışmıyor; sayım yalnız adımda açık makineye yazılır.';
export function sayimMakinesi(
  acik: readonly { makineId: number; kisiId: number }[], kisiId: number, istenen: number | null, kisiPayli: boolean,
): { makineId: number | null } | { ihlal: string } {
  if (istenen !== null) return acik.some((k) => k.makineId === istenen) ? { makineId: istenen } : { ihlal: MAKINE_ADIMDA_ACIK_DEGIL };
  const kisinin = [...new Set(acik.filter((k) => k.kisiId === kisiId).map((k) => k.makineId))];
  if (kisinin.length > 0) return { makineId: kisinin.length === 1 ? kisinin[0]! : null };
  if (kisiPayli) return { makineId: null };
  const makineler = [...new Set(acik.map((k) => k.makineId))];
  return { makineId: makineler.length === 1 ? makineler[0]! : null };
}

// 4027 a: bölünmüş adımda kapsam payın makinesinin istasyonundadır (3784'ün "başka istasyonun makinesine verilen adım" ilkesi paya). Komutun
// makineleri (seçilen ya da kişinin adımdaki açık makineleri) bir payın makinesiyse ve hepsi tek istasyondaysa o istasyon; değilse null
// (adımın sahası geçerli kalır). Pay dışı makine karışırsa pay istasyonu seçilmez.
export function payIstasyonu(paylar: readonly PlanPayi[], makineler: readonly number[], istasyonu: ReadonlyMap<number, number | null>): number | null {
  if (paylar.length === 0 || makineler.length === 0) return null;
  const payMakineleri = new Set(paylar.flatMap((p) => (p.makineId === null ? [] : [p.makineId])));
  if (!makineler.every((m) => payMakineleri.has(m))) return null;
  const istasyonlar = new Set(makineler.map((m) => istasyonu.get(m) ?? null));
  const [tek] = [...istasyonlar];
  return istasyonlar.size === 1 && tek !== undefined && tek !== null ? tek : null;
}

// 4019: hatalı parça kaydının makinesi. Adımın payı verilirse payın makinesi; verilmezse ya da pay adımda yoksa adımın saha makinesi (atama
// makineyse o, değilse adımın makinesi). İkisi de yoksa (kişi payı, makinesiz adım) sayımın kuralı: kişinin adımda açık makinesi, kişinin
// payı varsa başkasınınki değil.
export function hataliMakinesi(g: {
  paylar: readonly PlanPayi[]; payNo: number | null; atanan: number | null; acik: readonly { makineId: number; kisiId: number }[]; kisiId: number;
}): number | null {
  const pay = g.payNo === null ? undefined : g.paylar.find((p) => p.no === g.payNo);
  const birincil = pay === undefined ? g.atanan : pay.makineId;
  if (birincil !== null) return birincil;
  const secim = sayimMakinesi(g.acik, g.kisiId, null, pay !== undefined || payiVarMi(g.paylar, { kisiId: g.kisiId }));
  return 'makineId' in secim ? secim.makineId : null;
}

// Adım Durumu (2893). Sistem statüsü öncelik sırasıyla seçilir: bitmiş, çalışan (duruş ve duraklama dahil) ve fasondaki adım kendi
// hâlini söyler; bekleyen adımda önce durduran eksikler (program, çizim, yayın), sonra uyaranlar (makine, malzeme), sonra önceki adım.
// Muaf ya da elle onaylı madde eksik sayılmaz. Malzeme eksikse adımın girdisine açık talep varsa "talep", yalnız sipariş bekleniyorsa
// "siparis" görünür (D2, 2893); hiçbiri yoksa "malzeme". Fason adımın talebi siparişe dönmediyse "talep". Firma statüsü türetilmez.
export interface AdimStatuGirdisi {
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
  calisma: CalismaDurumu | null;
  fasonda: boolean;
  hal: ReadonlyMap<HazirlikMaddesi, HazirlikHali>;
  oncekiBekleniyor: boolean;
  // Adımın girdilerine (fason değil) ve fason iş emrine bağlı açık tedarik.
  tedarik: readonly AdimTedariki[];
  // 3050 a: emir beklemedeyse nedeni. Başlamamış ve fasonda olmayan adım "Beklemede" görünür; çalışan adım kendi hâlini söyler.
  // Emrin bekleme nedeninin adı.
  bekletme?: string | null;
  // 4372: öncülün adımdan sonraki beklemesi sürüyorsa bitiş anı (ms); bitmiş ya da beklemesiz öncülde null.
  beklemeBitisi?: number | null;
  // 4694: hatalı parçanın kararı bekleyen kalite adımı; terminalden başlamaz, hazırlığı yoktur, Kalite Merkezi'nin kararıyla kapanır.
  kaliteKarari?: boolean;
  // 5374: iş terminale gidiyor ama gönderilmemiş; terminal başlatmaz. Hazırlık maddesi kapalıyken de bilinir.
  gonderilmedi?: boolean;
  // 5344: başlamamış adımın süren hazırlık duruşunun nedeni.
  hazirlikDurusu?: string | null;
}
export const hazirlikDurduMetni = (neden: string): string => `Hazırlık durdu: ${neden}`;
export const TERMINALE_GONDERILMEDI = 'Terminale gönderilmedi';
export const KALITE_KARARI_BEKLENIYOR = 'Kalite kararı bekleniyor (Kalite Merkezi)';
const tedarikNedeni = (t: AdimTedariki): string => t.asama === 'talep'
  ? `${t.fason ? 'Fason talebi' : 'Talep'} ${t.talepNo} siparişe dönmedi`
  : `Sipariş ${t.siparisNo ?? t.talepNo} bekleniyor${t.termin === null ? '' : ` (termin ${t.termin})`}`;
const EKSIK_STATUSU: readonly [HazirlikMaddesi, AdimStatusu][] = [['cnc', 'program'], ['cizim', 'cizim'], ['yayin', 'yayin'], ['makine', 'makine'], ['malzeme', 'malzeme']];
// elleTemeli: elle statünün bağlandığı sistem statüsü; yazılmamışsa statünün kendisi.
export interface SistemStatusu { statu: AdimStatusu; nedenler: string[]; elleTemeli?: AdimStatusu }
export function adimSistemStatusu(g: AdimStatuGirdisi): SistemStatusu {
  const { hazirlikDurusu, ...oteki } = g;
  if (hazirlikDurusu == null || g.durum !== 'bekliyor') return hazirlikDisiStatusu(oteki);
  // Tezgah başında duran iş "Başlayabilir" görünmez. Elle statü duruş açılıp kapanınca düşmesin diye duruşsuz hâline bağlı kalır.
  // Beklemedeki adım beklemede kalır: elle statü ona yazılmaz (3050 a), duruşu nedeninde okunur.
  const durussuz = hazirlikDisiStatusu(oteki);
  if (durussuz.statu === 'beklemede') return { ...durussuz, nedenler: [...durussuz.nedenler, hazirlikDurduMetni(hazirlikDurusu)] };
  return { statu: 'durdu', nedenler: [hazirlikDurduMetni(hazirlikDurusu), ...durussuz.nedenler], elleTemeli: durussuz.elleTemeli ?? durussuz.statu };
}
function hazirlikDisiStatusu(g: Omit<AdimStatuGirdisi, 'hazirlikDurusu'>): SistemStatusu {
  const eksikler = HAZIRLIK_MADDELERI.filter((m) => g.hal.get(m) === 'eksik');
  const nedenler = eksikler.map((m) => `${HAZIRLIK_ADI[m]} eksik`);
  if (g.durum === 'tamam') return { statu: 'bitti', nedenler: [] };
  // 4479 D3: emir iptal edilince süren adım kapanır; hazırlık ve tedarik nedeni artık iş beklemez.
  if (g.durum === 'iptal') return { statu: 'iptal', nedenler: [] };
  if (g.durum === 'calisiyor') {
    const statu: AdimStatusu = g.calisma === 'durdu' ? 'durdu' : g.calisma === 'durakli' ? 'duraklatildi' : 'uretimde';
    return { statu, nedenler };
  }
  if (g.fasonda) return { statu: 'fasonda', nedenler };
  if (g.kaliteKarari === true) return { statu: 'beklemede', nedenler: [KALITE_KARARI_BEKLENIYOR] };
  if (g.bekletme != null) return { statu: 'beklemede', nedenler: [`Emir beklemede: ${g.bekletme}`, ...nedenler] };
  const hammadde = g.tedarik.filter((t) => !t.fason);
  const fasonTalebi = g.tedarik.filter((t) => t.fason && t.asama === 'talep');
  if (eksikler.includes('malzeme')) nedenler.push(...hammadde.map(tedarikNedeni));
  nedenler.push(...fasonTalebi.map(tedarikNedeni));
  if (g.oncekiBekleniyor) nedenler.push('Önceki adım bitmedi');
  const ilk = EKSIK_STATUSU.find(([m]) => eksikler.includes(m));
  if (ilk && ilk[0] === 'malzeme') {
    const asama = hammadde.some((t) => t.asama === 'talep') ? 'talep' : hammadde.length > 0 ? 'siparis' : 'malzeme';
    return { statu: fasonTalebi.length > 0 ? 'talep' : asama, nedenler };
  }
  if (ilk) return { statu: ilk[1], nedenler };
  if (fasonTalebi.length > 0) return { statu: 'talep', nedenler };
  if (g.oncekiBekleniyor) return { statu: 'onceki', nedenler };
  // 4372: bekleme bitmeden başlatma kural geçişiyle sorulur; satır yeşil "Başlayabilir" görünmez, bitiş nedende yazılır.
  if (g.beklemeBitisi != null) return { statu: 'bekleme', nedenler: [...nedenler, `Bekleme sürüyor (bitiş ${tesisSaati(g.beklemeBitisi)})`] };
  // Gönderme ve geri çekme elle yazılan statüyü düşürmez: ikisi de aynı temele bağlıdır.
  if (g.gonderilmedi === true) return { statu: 'yayin', nedenler: [...nedenler, TERMINALE_GONDERILMEDI], elleTemeli: 'baslayabilir' };
  return { statu: 'baslayabilir', nedenler };
}

// Önceki adım: dal öncülleri varsa onlar, yoksa sıraca önceki adımlar. Bekleyen bağımlılıkta öncül bitmeli, akışlıda başlamış olmalı;
// bağımsız adım beklemez.
interface BeklenebilenAdim { id: number; sira: number; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal' }
interface BekleyenAdim { sira: number; bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz'; oncul: readonly number[] | null }
export function beklenenAdimlar(adim: BekleyenAdim, hepsi: readonly BeklenebilenAdim[]): number[] {
  if (adim.bagimlilik === 'bagimsiz') return [];
  const oncekiler = adim.oncul === null ? hepsi.filter((h) => h.sira < adim.sira) : hepsi.filter((h) => adim.oncul?.includes(h.id));
  return oncekiler.filter((o) => (adim.bagimlilik === 'bekleyen' ? o.durum !== 'tamam' : o.durum === 'bekliyor')).map((o) => o.id);
}
export const oncekiBekleniyor = (adim: BekleyenAdim, hepsi: readonly BeklenebilenAdim[]): boolean => beklenenAdimlar(adim, hepsi).length > 0;

// Açık elle statü: iş emrinin son satırı 'yaz' ve yazıldığı andaki sistem statüsü bugünküyle aynıysa. Sistem statüsü değişince düşer.
export function acikElleStatu<T extends { olay: 'yaz' | 'kaldir'; sistemStatusu: string | null }>(defter: readonly T[], sistem: AdimStatusu): T | null {
  const son = defter.at(-1);
  return son !== undefined && son.olay === 'yaz' && son.sistemStatusu === sistem ? son : null;
}

// Açık onay: (iş emri, madde) başına son satır 'onay' ise. Onaylanan sürüm biliniyorsa ve madde başka sürüme geçtiyse geçmez (Atölye, 2893).
type ElleOlay = 'onay' | 'eksik' | 'kaldir';
const acikOlaylar = <T extends { madde: string; olay: ElleOlay }>(defter: readonly T[], olay: 'onay' | 'eksik'): Map<string, T> => {
  const son = new Map<string, T>();
  for (const s of defter) son.set(s.madde, s);
  return new Map([...son].filter(([, s]) => s.olay === olay));
};
export const acikOnaylar = <T extends { madde: string; olay: ElleOlay }>(defter: readonly T[]): Map<string, T> => acikOlaylar(defter, 'onay');
// 3322: elle "hazır değil" (madde başına son satır 'eksik'). Onaydan farklı olarak kaynak sürümü değişince düşmez, yalnız elle kaldırılır
// (Risk K3): sessizce kalkan bir durdurma operatörü yanıltır.
export const acikElleEksikler = <T extends { madde: string; olay: ElleOlay }>(defter: readonly T[]): Map<string, T> => acikOlaylar(defter, 'eksik');
export const ELLE_EKSIK_GEREKSIZ = 'Bu adımda gerekmeyen madde elle değiştirilmez.';
export const ELLE_EKSIK_ZATEN = 'Bu madde zaten elle "hazır değil".';
export function elleEksikReddi(hal: HazirlikHali, zatenEksik: boolean): string | null {
  if (hal === 'gerekmez') return ELLE_EKSIK_GEREKSIZ;
  return zatenEksik ? ELLE_EKSIK_ZATEN : null;
}
// Risk K5: operatör engeli kimin koyduğunu ve nereden kalkacağını tek satırda görür.
// Uyaran ve yalnız görünüm maddesinde (yayın, 3322 V3) elle değer işi durdurmaz, yalnız bildirir.
export const elleEksikNedeni = (madde: HazirlikMaddesi, kisiAdi: string | null, uyarir: UyarirMi = hazirlikUyarirMi): string =>
  uyarir(madde) || (YALNIZ_GORUNUM_MADDELERI as readonly string[]).includes(madde)
  ? `${HAZIRLIK_ADI[madde]} elle "hazır değil" yazıldı (${kisiAdi ?? 'kişi'}); Üretim Emirleri'nde adımın hazırlığından kaldırılır.`
  : `${HAZIRLIK_ADI[madde]} elle durduruldu (${kisiAdi ?? 'kişi'}); Üretim Emirleri'nde adımın hazırlığından kaldırılır.`;
// Sürümle yazılan onay yalnız aynı sürümde geçer: güncel sürüm okunamıyorsa (revizyon yayından kalktı, çizim çıkarıldı) madde değişmiş sayılır.
export const onayGecerliMi = (onaylananSurum: string | null, guncelSurum: string | null | undefined): boolean =>
  onaylananSurum === null || onaylananSurum === guncelSurum;

export const STATU_ESKIDI = 'Adımın durumu bu arada değişti. Güncel durumu görüp yeniden yazın.';
export const HAL_ESKIDI = 'Maddenin hâli bu arada değişti. Güncel hâli görüp yeniden onaylayın.';
export const GEREKCE_EN_AZ = 5;
export const GEREKCE_GEREK = 'Bu madde eksikken iş emrini durdurur; elle onay için en az 5 karakterlik gerekçe yazın.';
export const ONAY_GEREKSIZ = 'Madde tamam, muaf ya da gerekmiyor; onaya gerek yok.';
export const ONAY_YOK = 'Bu maddede elle verilmiş değer yok.';
export const ELLE_STATU_YOK = 'Bu adımda elle yazılmış statü yok.';
export const ADIM_BITTI_STATU = 'Adım bitti; bitmiş adıma elle statü yazılmaz. Daha önce yazılmış elle statüyü Otomatiğe dön ile kaldırabilirsiniz.';
export const ADIM_KAPALI_EMIR = 'Biten ya da iptal edilen emirde adım durumu yazılmaz.';
// 5656: emre elle durum. Bölünmüş işin üst kaydında durum partilerinden okunur, elle yazı onlarla çelişirdi.
export const EMIR_STATU_ESKIDI = 'Emrin durumu bu arada değişti. Güncel durumu görüp yeniden yazın.';
export const EMIR_STATU_KAPALI = 'Biten ya da iptal edilen emre elle durum yazılmaz.';
export const EMIR_STATU_UST_KAYIT = 'İş partilere bölündü; durumu partilerinden gelir. Durumu partinin satırında yazın.';
export const EMIR_STATU_BEKLEMEDE = 'Emir beklemede; durum elle yazılamaz. Bekleme kalkınca yazılır.';
export function emirElleStatuReddi(e: { durum: string; ustKayit: boolean; beklemede: boolean }): string | null {
  if (e.durum === 'bitti' || e.durum === 'iptal') return EMIR_STATU_KAPALI;
  if (e.ustKayit) return EMIR_STATU_UST_KAYIT;
  return e.beklemede ? EMIR_STATU_BEKLEMEDE : null;
}
export const IS_EMRI_EMIRDE_YOK = 'İş emri bu emirde yok.';
// 3249 b: Adım Durumu'ndan hazırlık listesi. Biten adımın listesi değişmez; aynı hâle ikinci kez geçilmez (iki sekmeden aynı tık ya da
// "Geri al" ile gelen eski istek iz bırakmasın). Liste dolu iş emrine madde eklenmez.
export const LISTE_MADDESI_YOK = 'Bu madde adımın hazırlık listesinde yok.';
export const LISTE_ZATEN = 'Madde zaten bu durumda. Güncel listeyi görüp yeniden deneyin.';
export const LISTE_ADIM_BITTI = 'Biten adımın hazırlık listesi değişmez.';
// 3494-4 a: işaretli madde hiçbir yerden (Adım Durumu, Üretim Hazırlık) kaldırılmaz; yapılmış iş sessizce silinmez, önce işaret geri alınır.
export const ISARETLI_KALDIRILMAZ = 'İşaretli madde kaldırılmaz; önce işareti geri alın.';
export const LISTE_DOLU = 'Bir adımın hazırlık listesine en çok 40 madde olur.';
// 3249-2 a: işaretli kanıtlı maddeye yeni kanıtla yeniden işaret değeri değiştirir (önce geri almak gerekmez); onay maddesinde aynı
// hâle ikinci geçiş yine reddedilir.
export function listeIsaretReddi(adimBitti: boolean, simdiTamam: boolean, istenen: boolean, kanitVar = false): string | null {
  if (adimBitti) return LISTE_ADIM_BITTI;
  if (simdiTamam && istenen && kanitVar) return null;
  return simdiTamam === istenen ? LISTE_ZATEN : null;
}
// Biten adımın listesine madde eklenmez; liste en çok AZAMI_LISTE_MADDESI maddedir (ön hazırlık ve hazırlık birlikte). Onaydan başka
// kontrol yalnız hazırlık aşamasına eklenir (ilk parça kontrolü, Risk K5); ölçüm sınırları ve seçenekler rota talimatının kuralıyla aynıdır.
export const KONTROL_ASAMASI = 'Ölçüm, fotoğraf ve seçim kontrolü yalnız hazırlık aşamasına eklenir.';
export const OLCUM_SINIRLARI = 'Ölçümün alt sınırı üst sınırdan büyük.';
export const SECENEK_TEKRAR = 'Seçenekler birbirinden farklı olmalı.';
export function listeEkleReddi(adimBitti: boolean, maddeSayisi: number, asama: 'on_hazirlik' | 'hazirlik' = 'hazirlik', kontrol: ListeKontrolu = { tur: 'onay' }): string | null {
  if (adimBitti) return LISTE_ADIM_BITTI;
  if (maddeSayisi >= AZAMI_LISTE_MADDESI) return LISTE_DOLU;
  if (kontrol.tur !== 'onay' && asama !== 'hazirlik') return KONTROL_ASAMASI;
  if (kontrol.tur === 'olcum' && kontrol.alt !== null && kontrol.ust !== null && kontrol.alt > kontrol.ust) return OLCUM_SINIRLARI;
  if (kontrol.tur === 'secim' && new Set(kontrol.secenekler.map((x) => x.toLocaleLowerCase('tr'))).size !== kontrol.secenekler.length) return SECENEK_TEKRAR;
  return null;
}
// Tablodaki kontrol (jsonb) sözleşmeden geçmezse ya da yoksa madde onaydır: eski satır ve bozuk ayar kanıt istemez.
export function listeKontrolu(ham: unknown): ListeKontrolu | null {
  if (ham === null || ham === undefined) return null;
  const k = listeKontrolSemasi.safeParse(ham);
  return k.success ? k.data : null;
}
// Rota talimatının kontrol noktası listeye kopyalanırken: 'yok' kontrolsüz maddedir (null), öteki türler aynen.
export function talimatKontrolu(k: { tur: string } | null | undefined): ListeKontrolu | null {
  return k === null || k === undefined || k.tur === 'yok' ? null : listeKontrolu(k);
}
// Sınır dışı bayrağını sunucu hesaplar (Risk K3): sınırı ya da ölçümü olmayanda null.
export function sinirDisiMi(kontrol: ListeKontrolu | null, olcum: number | null): boolean | null {
  if (kontrol?.tur !== 'olcum' || olcum === null || (kontrol.alt === null && kontrol.ust === null)) return null;
  return (kontrol.alt !== null && olcum < kontrol.alt) || (kontrol.ust !== null && olcum > kontrol.ust);
}
// Ofisten kanıt maddenin türüyle eşleşir (Risk K3): onay kanıtsız, öteki türler yalnız kendi kanıtıyla işaretlenir. Geri almada kanıt yok.
export const KANIT_GEREK = 'Bu madde kanıtla işaretlenir: ölçüm, seçim ya da fotoğraf girin.';
export const KANIT_TURU = 'Kanıt maddenin kontrol türüyle uyuşmuyor.';
export const SECIM_YOK = 'Seçim maddenin seçeneklerinde yok.';
export function listeKanitiReddi(kontrol: ListeKontrolu | null, tamam: boolean, kanit: ListeKanitiGirdisi | undefined): string | null {
  const tur = kontrol?.tur ?? 'onay';
  if (!tamam || tur === 'onay') return kanit === undefined ? null : KANIT_TURU;
  if (kanit === undefined) return KANIT_GEREK;
  const verilen = kanit.olcum !== undefined ? 'olcum' : kanit.secim !== undefined ? 'secim' : 'foto';
  if (verilen !== tur) return KANIT_TURU;
  if (kontrol?.tur === 'secim' && !kontrol.secenekler.includes(kanit.secim ?? '')) return SECIM_YOK;
  return null;
}
// Kanıtın ekrandaki kısa metni: ölçüm sayı, seçim kendisi, fotoğraf yalnız "Fotoğraf" (özet gösterilmez).
export function kanitMetni(k: { olcum: number | null; secim: string | null; foto: string | null }): string | null {
  if (k.olcum !== null) return String(k.olcum);
  if (k.secim !== null) return k.secim;
  return k.foto === null ? null : 'Fotoğraf';
}

// 3968: talimat okuması yalnız operatörün terminaldeki onayıyla yazılır; Adım Durumu'nda elle onaylanmaz ve "hazır değil" yazılmaz.
export const ELLE_DEGISMEZ = 'Bu madde elle değiştirilmez: operatör talimatı terminalde onaylar.';
// 2893-2 b: elle onay durduran maddede başlatmayı açar; bu yüzden gerekçe zorunludur. Tamam, muaf ya da gerekmeyen madde onaylanmaz.
export function hazirlikOnayiReddi(madde: HazirlikMaddesi, hal: HazirlikHali, gerekce: string | null, uyarir: UyarirMi = hazirlikUyarirMi): string | null {
  if (ELLE_DEGISMEZ_MADDELER.includes(madde)) return ELLE_DEGISMEZ;
  if (hal === 'tamam' || hal === 'gerekmez' || hal === 'muaf') return ONAY_GEREKSIZ;
  if (!uyarir(madde) && (gerekce?.trim().length ?? 0) < GEREKCE_EN_AZ) return GEREKCE_GEREK;
  return null;
}

// 3050 a: bekletme emrin durumunu değiştirmez, üstünde bir işarettir. Yalnız açık (planlı ya da başlamış) emir bekletilir; bekleyen emir
// yeniden bekletilmez, beklemeyen emirde "Devam ettir" yoktur.
export const BEKLETME_DURUMU = 'Yalnız planlı ya da üretimdeki emir bekletilir.';
export const BEKLETME_VAR = 'Emir zaten beklemede.';
export const BEKLETME_YOK = 'Emir beklemede değil.';
export const EMIR_BEKLEMEDE_STATU = 'Emir beklemede; adımın statüsü elle yazılamaz. Bekleme kalkınca yazılır.';
export const EMIR_BEKLEMEDE = 'Emir beklemede; adım başlatılamaz ve duraklamış adım devam ettirilemez. Emri düzenleyebilen kişi bekletmeyi kaldırır.';
export function bekletmeIhlali(durum: EmirDurumu, beklemede: boolean): string | null {
  if (durum !== 'planli' && durum !== 'basladi') return BEKLETME_DURUMU;
  return beklemede ? BEKLETME_VAR : null;
}
export const bekletmeKaldirmaIhlali = (beklemede: boolean): string | null => beklemede ? null : BEKLETME_YOK;
// Başlatma ve devam beklemedeki emirde reddedilir. Çevrimdışı kuyruktan gelen komut kendi anını taşır: an bekletmeden önceyse iş
// bekletilmeden önce yapılmıştır ve kabul edilir (kayıt gerçeği yazar); sonraysa reddedilir.
export function bekletmeBaslatmaIhlali(bekletmeZamani: string | null, kayitAni: string | null): string | null {
  if (bekletmeZamani === null) return null;
  if (kayitAni !== null && Date.parse(kayitAni) < Date.parse(bekletmeZamani)) return null;
  return EMIR_BEKLEMEDE;
}
// 4471 D2: gevşetilen "Emir beklemede" geçişinin izi bekletmenin nedenini ve notunu taşır; ustabaşı neyin üstünden geçildiğini görür.
export function emirBeklemedeMetni(neden: BeklemeNedeni, not: string | null): string {
  return `Emir beklemede: ${BEKLEME_NEDENI_ADLARI[neden]}${not ? ` (${not})` : ''}`;
}

// 3396 a: özel hazırlık maddesinin kodu harflidir (1 -> a, 26 -> z, 27 -> aa); proje şablon kalemi kodu rakam kabul etmez.
export function ozelMaddeKodu(n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error('Özel madde numarası geçersiz.');
  let k = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) k = String.fromCharCode(97 + ((x - 1) % 26)) + k;
  return `ozel-${k}`;
}
// Durduran madde kapatılamaz (120-122 a); kısıt da reddeder, ileti burada.
export const DURDURAN_KAPANMAZ = 'Durduran hazırlık maddesi kapatılamaz.';
export const MADDE_DEGISTI = 'Madde bu arada değişti; listeyi yenileyip yeniden dene.';

// 3430 a: hazırlık görevinin hücresinde maddenin sistemdeki hâli. İş emrine bağlı görev o iş emrinin satırından, emir geneli görev
// emrin madde hâlinden okunur; iş emri satırında olmayan madde emir geneline düşer. Özel madde ve hazırlığı okunamayan emir null döner.
export function gorevinSistemHali(h: HazirlikCevabi | undefined, madde: string, isEmriId: number | null): HazirlikHali | null {
  if (h === undefined) return null;
  if (isEmriId !== null) {
    const ie = h.isEmirleri.find((i) => i.isEmriId === isEmriId)?.maddeler.find((m) => m.madde === madde);
    if (ie !== undefined) return ie.durum;
  }
  return h.maddeler.find((m) => m.madde === madde)?.durum ?? null;
}

// 3438 a: emir kart ailesinin yürürlükteki revizyonuyla açılır; başka revizyon (müşteri eskisini isterse) gerekçeyle. Sipariş kalemine
// bağlı emir kalemin kartıyla açılır: revizyon kararı kalemde verildi (gerekçesi orada).
export interface EmirRevizyonDurumu { kod: string; etiket: string | null; yururlukte: boolean; yururluktekiKodu: string; yururluktekiEtiketi: string | null }
export const ESKI_REVIZYON_GEREKCESI_EN_COK = 300;
export function emirEskiRevizyonIhlali(r: EmirRevizyonDurumu | null, gerekce: string | null, siparisKalemli: boolean): string | null {
  if (r === null || r.yururlukte || siparisKalemli) return null;
  const g = (gerekce ?? '').trim();
  if (g.length > ESKI_REVIZYON_GEREKCESI_EN_COK) return `Gerekçe en çok ${ESKI_REVIZYON_GEREKCESI_EN_COK} karakter.`;
  if (g !== '') return null;
  const ek = (e: string | null) => (e === null ? '' : ` (${e})`);
  return `${r.kod}${ek(r.etiket)} yürürlükteki revizyon değil; yürürlükteki ${r.yururluktekiKodu}${ek(r.yururluktekiEtiketi)}. Eski revizyonla emir açmak için gerekçe yazın.`;
}

/* ---------------- parça (çizim) revizyonu (3755) ---------------- */

// Emre sabitlenebilen revizyon: kartın çizim belgesinin yayına girmiş revizyonu; kod Belge Merkezi'nin gösterdiği koddur.
export interface ParcaRevizyonuSecenegi { revizyonId: number; durum: 'yayinda' | 'eski'; revKodu: string | null; yayinlandi: string }

// Tek gösterim ve karşılaştırma kuralı: kodun başındaki "R" ya da "Rev" atılır, boşluk ve harf büyüklüğü sayılmaz ("R00" ile "00" aynıdır).
// Ataması boş kalan kod (yalnız "R") olduğu gibi kalır.
export function parcaRevizyonuMetni(kod: string | null | undefined): string | null {
  const t = kod?.trim() ?? '';
  if (t === '') return null;
  const atilmis = t.replace(/^rev\.?\s*/iu, '').replace(/^r(?=[\s\d])\s*/iu, '').trim();
  return atilmis === '' ? t : atilmis;
}
export const ayniParcaRevizyonuMu = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const x = parcaRevizyonuMetni(a);
  const y = parcaRevizyonuMetni(b);
  return x !== null && y !== null && x.toLocaleUpperCase('tr') === y.toLocaleUpperCase('tr');
};

export const varsayilanParcaRevizyonu = (s: readonly ParcaRevizyonuSecenegi[]): ParcaRevizyonuSecenegi | null => s.find((r) => r.durum === 'yayinda') ?? null;

// Rotanın çizimi kayıtlı değildir: rota revizyonu yürürlüğe alındığı anda yayında olan çizim revizyonu sayılır (yayın zamanı o andan önce olan
// en yeni revizyon). Yürürlüğe alınmamış rotada ya da o anda yayınlanmış çizim yoksa null.
export function rotaninCizimRevizyonu(s: readonly ParcaRevizyonuSecenegi[], yururlugeAlma: string | null): ParcaRevizyonuSecenegi | null {
  if (yururlugeAlma === null) return null;
  const an = Date.parse(yururlugeAlma);
  return [...s].filter((r) => Date.parse(r.yayinlandi) <= an).sort((a, b) => Date.parse(b.yayinlandi) - Date.parse(a.yayinlandi))[0] ?? null;
}

export const revMetni = (kod: string | null): string => `Rev ${parcaRevizyonuMetni(kod) ?? '—'}`;

// Açılışta uyarı, engel değil: rota başka çizim revizyonu yayındayken yürürlüğe alındı.
export function rotaCizimFarkiUyarisi(rotaHarfi: string | null, rotaCizimi: ParcaRevizyonuSecenegi | null, secilen: ParcaRevizyonuSecenegi | null): string | null {
  if (rotaCizimi === null || secilen === null || rotaCizimi.revizyonId === secilen.revizyonId) return null;
  const rota = rotaHarfi === null ? 'Rota' : `Rota ${rotaHarfi}`;
  return `${rota}, ${revMetni(rotaCizimi.revKodu)} çizimi yayındayken yürürlüğe alındı; seçilen ${revMetni(secilen.revKodu)}. Emir yine açılır; operasyonların ${revMetni(secilen.revKodu)} çizimine uyduğunu kontrol edin.`;
}

export const PARCA_REVIZYONU_YOK = 'Bu revizyon kartın çiziminde yayına girmiş revizyonlardan biri değil.';
export const PARCA_REVIZYONU_KAPALI = 'Kapalı ya da arşivdeki emirde parça revizyonu seçilmez.';
export const PARCA_REVIZYONU_SABIT = 'Emrin parça revizyonu seçilmiş; sabittir, değiştirilmez.';

// Seçim yalnız açık (taslak, planlı, başlamış) ve revizyonu boş emirde yapılır.
export const parcaRevizyonuAcikMi = (durum: EmirDurumu, arsiv: boolean): boolean => !arsiv && (durum === 'taslak' || durum === 'planli' || durum === 'basladi');
export function parcaRevizyonuSecimIhlali(durum: EmirDurumu, arsiv: boolean, sabitRevizyonId: number | null): string | null {
  if (!parcaRevizyonuAcikMi(durum, arsiv)) return PARCA_REVIZYONU_KAPALI;
  return sabitRevizyonId === null ? null : PARCA_REVIZYONU_SABIT;
}

// 4945: emir açıldıktan sonra kartın çizimi değişti mi. Aynı belgede revizyon kimliği karşılaştırılır (antette kod yoksa iki revizyon aynı kodu
// taşıyabilir). Emir başka belgeye sabitse belgeler kodla karşılaştırılır; yalnız biri kodsuzsa fark sayılır, ikisi de kodsuzsa bilinmez ve
// emrin kendi belgesindeki yeni yayına bakılır. Revizyonsuz emirde sorulmaz. geri: eski bir revizyon yeniden yayınlanmış.
export interface SabitCizim { belgeId: number; revizyonId: number; kod: string | null }
export interface KartinCizimi { belgeId: number; revizyonlar: readonly ParcaRevizyonuSecenegi[] }
export interface YeniCizim { kod: string | null; yayinlandi: string; ayniKod: boolean; geri: boolean }
export function kartinYeniCizimi(sabit: SabitCizim | null, kart: KartinCizimi | null, sabitBelge: readonly ParcaRevizyonuSecenegi[]): YeniCizim | null {
  if (sabit === null) return null;
  const sonuc = (r: ParcaRevizyonuSecenegi, geri: boolean): YeniCizim =>
    ({ kod: parcaRevizyonuMetni(r.revKodu), yayinlandi: r.yayinlandi, ayniKod: ayniParcaRevizyonuMu(r.revKodu, sabit.kod), geri });
  if (kart !== null && kart.belgeId !== sabit.belgeId) {
    const r = varsayilanParcaRevizyonu(kart.revizyonlar);
    const kodlar = [parcaRevizyonuMetni(r?.revKodu), parcaRevizyonuMetni(sabit.kod)];
    if (r !== null && kodlar.some((k) => k !== null) && !ayniParcaRevizyonuMu(kodlar[0], kodlar[1])) return sonuc(r, false);
  }
  const liste = kart?.belgeId === sabit.belgeId ? kart.revizyonlar : sabitBelge;
  const r = varsayilanParcaRevizyonu(liste);
  if (r === null || r.revizyonId === sabit.revizyonId) return null;
  const yeri = (id: number): number => liste.findIndex((x) => x.revizyonId === id);
  return sonuc(r, yeri(sabit.revizyonId) >= 0 && yeri(r.revizyonId) > yeri(sabit.revizyonId));
}

// 3983: emre sabitlenen şartnamenin terminal görünümü. Rota'nın sabit kaydı yapısal olarak alınır (rota bu modülü okur; tersi kablolamadan).
// Parametre sırası sürümdeki sıradır; değeri boş olan parametre null kalır (terminal "—" yazar).
export interface SabitSartname {
  sira: number;
  sartname: { kod: string; ad: string };
  surum: { surumNo: number; terminalNotu: string | null; istenenBelgeler: readonly string[]; parametreler: readonly { anahtar: string; ad: string; tur: string; birim: string | null }[] };
  degerler: Readonly<Record<string, unknown>>;
  sabitleyen: { ad: string | null };
  sabitlenme: string;
}
export interface TerminalSartnameGorunumu {
  sira: number; kod: string; ad: string; surumNo: number; terminalNotu: string | null; istenenBelgeler: string[];
  degerler: { ad: string; deger: string | null; birim: string | null }[]; sabitleyen: string | null; sabitlenme: string;
}
const sayiMetni = (n: number): string => String(n).replace('.', ',');
export function sartnameDegerMetni(d: unknown): string | null {
  if (d === null || d === undefined) return null;
  if (typeof d === 'boolean') return d ? 'Evet' : 'Hayır';
  if (typeof d === 'number') return sayiMetni(d);
  if (typeof d === 'string') return d.trim() === '' ? null : d;
  if (Array.isArray(d)) {
    if (d.length === 2 && typeof d[0] === 'number' && typeof d[1] === 'number') return `${sayiMetni(d[0])}–${sayiMetni(d[1])}`;
    const l = d.filter((x): x is string => typeof x === 'string' && x.trim() !== '');
    return l.length === 0 ? null : l.join(', ');
  }
  return null;
}
export function terminalSartnamesi(s: SabitSartname): TerminalSartnameGorunumu {
  return {
    sira: s.sira, kod: s.sartname.kod, ad: s.sartname.ad, surumNo: s.surum.surumNo,
    terminalNotu: s.surum.terminalNotu, istenenBelgeler: [...s.surum.istenenBelgeler],
    degerler: s.surum.parametreler.map((p) => ({ ad: p.ad, deger: sartnameDegerMetni(s.degerler[p.anahtar]), birim: p.birim })),
    sabitleyen: s.sabitleyen.ad, sabitlenme: s.sabitlenme,
  };
}

// 4270: Üreten adayları üretim yapan kişilerdir: Arkon operatör işlemini taşıyıp rol yönetmeyen kişi (bildirim BIL-2 ile aynı tanım;
// yönetici bütün işlemleri aldığı için yalnız `arkon.operator` ona bakmak yöneticiyi de sayardı). Rolü kurulmamış tesiste kimse bu
// tanıma uymazsa bütün etkin kişiler döner (giriş durmasın). islemler: kişinin rol işlemleri (giriş hesabı olmayan kişi haritada yok).
export function uretenAdaylariSec<K extends { id: number }>(kisiler: readonly K[], islemler: ReadonlyMap<number, readonly string[]>): K[] {
  const operatorler = kisiler.filter((k) => {
    const i = islemler.get(k.id);
    return i !== undefined && i.includes('arkon.operator') && !i.includes('kisiler.rol-yonet');
  });
  return operatorler.length > 0 ? operatorler : [...kisiler];
}

// Adımın Üreten listesi: istasyonun iş merkezinde çalışabilen adaylar. İş merkezi bilinmiyorsa (istasyonsuz ya da bulunamayan
// istasyon) süzülmez: liste boş kalıp girişi kapatmasın; kesin denetim kayıttadır.
export function adimUretenleri(adaylar: readonly { id: number }[], isMerkeziId: number | null, izinliMi: (kisiId: number, isMerkeziId: number) => boolean): number[] {
  return adaylar.filter((k) => isMerkeziId === null || izinliMi(k.id, isMerkeziId)).map((k) => k.id);
}

// 4370 madde 4 (kullanıcı kararı 10.12): kaleme bağlı adet (iptal, telafi, rework hariç) ile yeni emrin adedi kalem miktarını aşarsa açılış
// uyarır, reddetmez (emir adedi üst sınır değildir; fazla stokta kalır). Telafi ve rework açılışı uyarmaz (kaleme sayılmaz); miktarı
// bilinmeyen (0) kalemde uyarı yok.
const adetYazisi = (n: number): string => String(Math.round(n * 1000) / 1000).replace('.', ',');
export function fazlaAcilisUyarisi(miktar: number, acik: number, yeni: number, emirTuru: string): string | null {
  if (emirTuru === 'telafi' || emirTuru === 'rework' || !(miktar > 0)) return null;
  const fazla = Math.round((acik + yeni - miktar) * 1000) / 1000;
  return fazla > 0 ? `Kalem ${adetYazisi(miktar)}, açık emirler ${adetYazisi(acik)}; ${adetYazisi(fazla)} adet fazla açılıyor.` : null;
}

// 4612 a (Risk D3 not 2): emir siparişin kalemine bağlanır ama kalemin projesinden başka projede açılırsa açılış uyarır (Uyarıyla geç):
// maliyet emrin projesine yazılır, kalemin projesinde görünmez. Kalemi projesiz ya da emri projesizse uyarı yok.
export function kalemProjesiFarkiUyarisi(kalemProjeId: number | null, emirProjeId: number | null): string | null {
  return kalemProjeId !== null && emirProjeId !== null && kalemProjeId !== emirProjeId
    ? 'Emir sipariş kaleminin projesinden başka projede açılıyor; maliyeti emrin projesine yazılır.' : null;
}

// 4474: başlamamış emrin adedi doğrudan değişir (812 a yalnız bu alan için). Koşulların sırası kartın tablosudur: önce kapalı, sonra
// adedi başka kayda bağlı emir (parti, kol, dağıtılmış, takvim), sonra üretimin başladığını gösterenler. İleti yapılacak işi söyler.
export const ADET_KAPALI = 'Kapalı emrin adedi değişmez.';
export const ADET_PARTI = 'Ana emre geri katıp yeniden bölün.';
export const ADET_TAKVIM = 'Adet teslim takviminden gelir.';
export const ADET_BASLAMIS = 'Üretim başladı; adet değişmez. Hurda ve red için telafi, fazla için bölme kullanın.';
export const adetTerminalde = (opNo: number): string => `Op ${String(opNo)} terminalde; önce Üretim'den geri çekin.`;
export const ADET_MALZEME = 'Emre malzeme çıkmış; önce geri alın.';
export interface AdetDegisimDurumu {
  durum: EmirDurumu; arsiv: boolean;
  // Başka emrin partisi ya da kolu (üst emri var), partilere dağıtılmış ana (üst kayıt) ya da açık partisi/kolu olan.
  ustEmirId: number | null; ustKayit: boolean; acikAltVar: boolean;
  takvimli: boolean;
  // Bir adım bekliyor dışında ya da adıma sayım yazılmış.
  baslamis: boolean;
  // Paketi terminalde (yayında) duran ilk adımın OP numarası; yoksa null.
  terminaldekiOp: number | null;
  // Emre malzeme teslim edilmiş, sarf ya da zincirde malzeme var, ya da fasona gidiş yazılmış.
  malzemeCikti: boolean;
}
export function adetDegisimIhlali(d: AdetDegisimDurumu): string | null {
  if (d.arsiv || (d.durum !== 'taslak' && d.durum !== 'planli' && d.durum !== 'basladi')) return ADET_KAPALI;
  if (d.ustEmirId !== null || d.ustKayit || d.acikAltVar) return ADET_PARTI;
  if (d.takvimli) return ADET_TAKVIM;
  if (d.baslamis || d.durum === 'basladi') return ADET_BASLAMIS;
  if (d.terminaldekiOp !== null) return adetTerminalde(d.terminaldekiOp);
  if (d.malzemeCikti) return ADET_MALZEME;
  return null;
}

// Toplu okumanın satırlarını sahibine dağıtır; her sahip için bütün listeyi yeniden süzmek sahip sayısının karesiyle büyür.
export function grupla<A, T>(satirlar: Iterable<T>, anahtar: (x: T) => A): Map<A, T[]> {
  const m = new Map<A, T[]>();
  for (const x of satirlar) {
    const a = anahtar(x);
    const l = m.get(a);
    if (l === undefined) m.set(a, [x]); else l.push(x);
  }
  return m;
}

// 4620 D5c2 (karar madde 3 a, KURGU T8): üretim lotunda hurda -K lotu ve kalite kararıyla ayrılır; operatörün hurda sayımı kural geçişidir.
export const LOTTA_HURDA = 'Üretim lotunda hurda sayılmaz: hatalı parçayı Hatalı ile ayırın (-H lotu), kalite karar verir.';
export const LOTTA_HURDA_UYARISI = 'Üretim lotunda hurda yazıldı; hatalı parça normalde Hatalı ile -H lotuna ayrılır. Geçiş iş geçmişine yazıldı.';

// Hatalı markalamadan gelen hurda (operasyon başına adet ve seriler) sayım düzeltmesiyle düşürülemez. Zaten altındaysa (eski kayıt) düşürmeyen
// yazma geçer.
export interface HurdaTabani { opNo: number; adet: number; seriler: readonly string[] }
export function hurdaTabaniIhlali(
  taban: readonly HurdaTabani[], once: readonly { opNo: number; hurda: number }[], sonra: readonly { opNo: number; hurda: number }[],
): string | null {
  for (const t of taban) {
    const o = once.find((x) => x.opNo === t.opNo)?.hurda ?? 0;
    const y = sonra.find((x) => x.opNo === t.opNo)?.hurda ?? 0;
    if (y >= t.adet || y >= o) continue;
    const seriler = t.seriler.slice(0, 5).join(', ') + (t.seriler.length > 5 ? ` ve ${String(t.seriler.length - 5)} seri daha` : '');
    return `OP ${String(t.opNo)}: ${String(t.adet)} parça seri numarasıyla hurdada (${seriler}); hurda bunun altına düşürülmez.`;
  }
  return null;
}

// ---- Müşterinin malı (5459) ----
// Müşterinin gönderdiği malzeme yalnız onun işinde kullanılır: iş tek müşteriye gitmeli ve o müşteri malın sahibi olmalıdır. Siparişsiz
// stok işinin ve birden çok müşteriye giden işin sahibi yoktur.
export const sahibininIsiMi = (sahip: number, isMusterileri: readonly number[]): boolean => isMusterileri.length === 1 && isMusterileri[0] === sahip;
export const girdiMusteriMaliUyarisi = (kodlar: readonly string[], musteriSayisi: number): string => `${kodlar.join(', ')} müşterinin gönderdiği malzeme; bu işe verilemez, çünkü ${
  musteriSayisi === 0 ? 'işin müşterisi yok' : musteriSayisi > 1 ? 'iş birden çok müşteriye gidiyor' : 'iş başka müşterinin'}.`;
