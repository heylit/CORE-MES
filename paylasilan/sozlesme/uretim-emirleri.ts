import { z } from 'zod';
import { KARAR_OLAYLARI } from './emir-durumu.ts';
import {
  GECIS_DEFTERI_KURALLARI, type GecisDefteriKurali, ISTEMCI_GECIS_KURALLARI, KURAL_GECISI_GEREKCE_EN_AZ, KURAL_GECISI_GEREKCE_EN_COK, KURAL_GECISI_KURALLARI,
  TERMINAL_ETKILERI, type TerminalEtkiAyari, type TerminalEtkisi, type ElleEngelAyari, type HataliSayilmayan,
} from './kural-gecisi-sabitleri.ts';
import { DONUS_KONTROLLERI, FASON_TURLERI } from '../fason-kontrol.ts';
import { muayeneTanimiSemasi } from './muayene-tanimi.ts';
import { ADIMLI_OKUMA_ISLEMLERI, EMRIN_HATALILARI_OKUMA, HATALI_OKUMA_ISLEMLERI } from '../islemler.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { listeCevapSemasi, listeSorguAlanlari, sayfaSorguAlanlari } from '../liste.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { surumSemasi } from '../surum.ts';
import { TOPLU_EN_COK_SATIR } from '../toplu.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { reworkOnerisi } from './rework-onerisi.ts';
import { TALIMAT_ASAMALARI } from './talimat-asamasi.ts';
import { type GondermeAyari, gondermeMaddesiMi } from './gonderme-kurallari.ts';
import type { OperatorUyariAyari } from './operator-uyarilari.ts';
import { SON_DURUM_EN_COK, TOPLU_EN_COK_KALEM } from './adim-matrisi-kurali.ts';
import { KOD_DESENI as NEDEN_KODU } from './durus-nedenleri.ts';
import { ayarSemasi } from './ayarlar.ts';
import { ELLE_SECILEN_TURLER, EMIR_TURLERI, EMIR_TURU_ADLARI } from './emir-turleri.ts';
import { bagliDosyaSemasi } from './dosya.ts';
import { fasonGidisFazlasi, fazlaOzeti } from './fazla.ts';
import { hataliSonrakiYeri, hataliYeri } from './hatali-yeri.ts';

// Taslak planlanmamış emirdir ("Plana al" planlı yapar). Ekrandaki adlar: taslak, serbest (planlı), üretimde (başladı), tamamlanan (bitti).
export const EMIR_DURUMLARI = ['taslak', 'planli', 'basladi', 'bitti', 'iptal'] as const;
// Defterde görünen olaylar. Sağlam +1 dokunuşları tek tek listelenmez; sağlam sayacı elle değişince (eksiltme,
// tuş takımıyla ayarlama, bitişte farklı adet) `duzeltme` yazılır.
export const KAYIT_OLAYLARI = ['ayar', 'baslat', 'bitir', 'duraklat', 'durdur', 'devam', 'hurda', 'duzeltme'] as const;
export const DEFTER_OLAYLARI = [...KAYIT_OLAYLARI, ...KARAR_OLAYLARI] as const;
export const CALISMA_DURUMLARI = ['calisiyor', 'durakli', 'durdu'] as const;
// karar_bekliyor: ilk parça kararı beklenirken sayılan parça; red: reddedilen kararın zincirinde kalan parça. İkisi de sağlama katılmaz.
export const SAYIM_TURLERI = ['saglam', 'hurda', 'karar_bekliyor', 'red'] as const;
export const KALITE_KARARLARI = ['onay', 'ret'] as const;
export const AZAMI_ADIM = 30;
// Tek sayım isteğinin taşıyabileceği en büyük adet (mutlak değer). Toplamın sınırını sunucu korur.
export const AZAMI_SAYIM = 1_000_000;
// Terminalin gösterdiği işler: bitmiş ve iptal edilmiş emir terminale gelmez.
export const ACIK_EMIR_DURUMLARI = ['planli', 'basladi'] as const satisfies readonly (typeof EMIR_DURUMLARI)[number][];

// Veritabanı tam sayısının üst sınırı; iş kuralı değildir.
const TAM_SAYI_UST = 2147483647;
const KIMLIK = z.number().int().positive().max(TAM_SAYI_UST);
const yolKimligi = z.coerce.number<number>().pipe(KIMLIK);
// Zaman ISO 8601 metnidir (timestamptz); istemci yerel saate kendisi çevirir.
const zaman = z.string();
const metin = (azami: number, bosIleti: string) => z.string().trim().min(1, bosIleti).max(azami);

export const emirDurumu = z.enum(EMIR_DURUMLARI);
export const kayitOlayi = z.enum(DEFTER_OLAYLARI);
export const calismaDurumu = z.enum(CALISMA_DURUMLARI);

export const emirParametresi = z.object({ id: yolKimligi });
export const adimParametresi = z.object({ id: yolKimligi, adimId: yolKimligi });
// Süzgeç verilmezse bütün durumlar gelir.
// istasyonsuz=1: adımları henüz bir istasyona düşmemiş ya da bitmiş emirler de gelir (salt okunur izleme); verilmezse yalnız istasyonlu emirler.
// Liste kapsamı (kart #1323): varsayılan açık emirler (bitmiş ve iptal hariç); bitenler ayrı, sayfalı uçtan gelir.
// 'hepsi' biten emirleri de isteyen ekranlar içindir (hangi makinede üretildi, parti ağacı).
export const LISTE_KAPSAMLARI = ['acik', 'hepsi'] as const;
export const BITEN_EMIR_DURUMLARI = ['bitti', 'iptal'] as const satisfies readonly (typeof EMIR_DURUMLARI)[number][];
const listeKapsami = z.enum(LISTE_KAPSAMLARI).prefault('acik');
// Emir no, parça no ya da parça adında geçen metin; büyük küçük harf ayrılmaz.
const aramaMetni = z.string().trim().max(60).optional().transform((m) => (m === '' ? undefined : m));
// bitenGun=N: yalnız son N günde kapanan (biten ya da iptal) emirler; durum ve kapsam o zaman bakılmaz.
export const emirlerSorgusu = z.object({
  durum: emirDurumu.optional(), istasyonsuz: z.literal('1').optional(), kapsam: listeKapsami,
  bitenGun: z.coerce.number<number>().int().min(1).max(31).optional(),
});
export const bitenEmirlerSorgusu = z.object({
  ...listeSorguAlanlari(['emirNo', 'parca', 'termin', 'adet', 'saglam']),
  durum: z.enum(BITEN_EMIR_DURUMLARI).optional(), istasyonsuz: z.literal('1').optional(), ara: aramaMetni,
});

// Parça serbest metindir: parça modülü gelince bağlanır.
export const emirGovdesi = z.object({
  parcaNo: metin(60, 'Parça no zorunlu.'),
  parcaAd: metin(120, 'Parça adı zorunlu.'),
  adet: z.number().int('Adet tam sayı olmalı.').positive('Adet sıfırdan büyük olmalı.').max(TAM_SAYI_UST),
  istasyonId: KIMLIK,
  // 224 (denetim #27): emir projeyle açılır.
  projeId: KIMLIK,
  // Talimat kontrol listesi: sıra dizideki yerdir. Verilmezse emrin adımı yoktur.
  adimlar: z.array(z.object({
    ad: metin(120, 'Adım adı zorunlu.'),
    // Boş açıklama yok sayılır: çıktıda ya dolu metin ya null vardır.
    aciklama: z.string().trim().max(300).nullish().transform((d) => (d ? d : null)),
  })).max(AZAMI_ADIM, `Bir emirde en çok ${AZAMI_ADIM} adım olur.`).optional(),
});

// Sayılan parçanın refakat partisi (kartı okutulan emir + hammadde lotu; kart #125). Verilmezse sayım partisiz yazılır.
const refakatPartisiId = KIMLIK.optional();

const SAYIM_ASIMI = `Tek seferde en çok ${AZAMI_SAYIM} adet girilir.`;
const sayimAdedi = z.number().int('Adet tam sayı olmalı.').min(-AZAMI_SAYIM, SAYIM_ASIMI).max(AZAMI_SAYIM, SAYIM_ASIMI);
// Her dokunuş bir olaydır. Sağlam ve hurda eksi olabilir (düzeltme, kart #1194); artan hurda nedensiz yazılmaz, eksi hurdada neden
// verilmezse son hurdanın nedeni yazılır. Kollar katıdır: sağlam sayımda hurda nedeni sessizce atılmaz, reddedilir.
export const sayimGovdesi = z.discriminatedUnion('tur', [
  z.object({
    tur: z.literal('saglam'),
    adet: sayimAdedi.refine((a) => a !== 0, 'Adet sıfır olamaz.'),
    refakatPartisiId,
    // 2009 b: birden çok makinenin açık olduğu adımda sayımın makinesi; verilmezse sunucu seçer.
    makineId: KIMLIK.optional(),
  }).strict(),
  z.object({
    tur: z.literal('hurda'),
    adet: sayimAdedi.refine((a) => a !== 0, 'Adet sıfır olamaz.'),
    hurdaNedeniId: KIMLIK.optional(),
    refakatPartisiId,
    makineId: KIMLIK.optional(),
  }).strict(),
]).superRefine((g, ctx) => {
  if (g.tur === 'hurda' && g.adet > 0 && g.hurdaNedeniId === undefined) ctx.addIssue({ code: 'custom', path: ['hurdaNedeniId'], message: 'Hurda nedeni seçin.' });
});
// Bir başlatmada seçilebilecek en çok makine; Arkon kaydı bu sınırla okunur.
export const AZAMI_MAKINE_SECIMI = 20;
// Makine (ya da makinesiz işin istasyon yeri) doluyken dönen 409'un ayrıntısı: kimin hangi işi başlattığı. Devralma bu
// kullanımı kimliğiyle kapatır; arada orada başka iş açılmışsa devralma reddedilir. `makine` null: istasyon yeri.
export const makineDoluAyrintisi = z.object({
  kullanimId: KIMLIK,
  makine: z.object({ id: KIMLIK, ad: z.string() }).nullable(),
  emir: z.object({ id: KIMLIK, emirNo: z.string() }),
  // Yeri tutan adım (paralel adım); adımsız kullanımda null.
  isEmriId: KIMLIK.nullable().optional(),
  kisi: z.object({ id: KIMLIK, ad: z.string() }),
  baslama: z.string(),
  // 4851: yeri SmartES'in başlattığı iş tutuyor. Devralma ona duruş yazmaz, yalnız tezgâhtan ayırır.
  smartes: z.object({ opNo: z.number().int() }).optional(),
});
// 4213-2: kipli sunucu engelleri. Kip Durdur iken bugünkü 409 döner; Sorarak geç'te gerekçesiz başlatma 409 ve `kuralGecisi`
// ayrıntısıyla döner (bütün sorulan engeller tek listede), terminal gerekçeyle onaylar; Direkt geç'te sorulmadan geçer. Gerekçe kartsız
// başlatma gerekçesinden ayrıdır; biri ötekinin yerine geçmez.
export {
  KURAL_GECISI_KURALLARI, KURAL_GECISI_GEREKCE_EN_AZ, KURAL_GECISI_GEREKCE_EN_COK, type KuralGecisiKurali, TERMINAL_ETKILERI, TERMINAL_ETKI_ADI, ETKI_SIKILIGI,
  type TerminalEtkisi, ISTEMCI_GECIS_KURALLARI, type IstemciGecisKurali, GECIS_DEFTERI_KURALLARI, type GecisDefteriKurali,
  TERMINAL_ETKI_KURULUMU, type TerminalEtkiAyari, ALISMA_ON_AYARI, TERMINAL_URETIM_SIRASINDA, GECIS_KURALI_ADI,
} from './kural-gecisi-sabitleri.ts';
export const kuralGecisiGerekcesi = z.string().max(KURAL_GECISI_GEREKCE_EN_COK)
  .refine((g) => g.trim().length >= KURAL_GECISI_GEREKCE_EN_AZ, `Gerekçe en az ${KURAL_GECISI_GEREKCE_EN_AZ} karakter olmalı.`);
export const kuralGecisiSemasi = z.object({
  kurallar: z.array(z.enum(KURAL_GECISI_KURALLARI)).min(1).max(KURAL_GECISI_KURALLARI.length),
  gerekce: kuralGecisiGerekcesi,
}).strict();
export type KuralGecisi = z.output<typeof kuralGecisiSemasi>;
export const kuralGecisiEngeli = z.object({ kural: z.enum(KURAL_GECISI_KURALLARI), metin: z.string() });
export const kuralGecisiAyrintisi = z.object({ kuralGecisi: z.array(kuralGecisiEngeli).min(1) });
export type KuralGecisiEngeli = z.output<typeof kuralGecisiEngeli>;
// 3337-2 a: devralma işi başlatıyorsa okutulan refakat kartı ya da yetkilinin kartsız gerekçesi (en çok 500 karakter).
export const baslatmaKartiAlanlari = { refakatPartisiId: KIMLIK.optional(), kartsizGerekce: z.string().max(500).optional() };
export const makineDevralGovdesi = z.object({ kullanimId: KIMLIK, ...baslatmaKartiAlanlari, kuralGecisi: kuralGecisiSemasi.optional() }).strict();
// 1979 (2003 c): çalışan adıma planda payı olan makine eklenir.
export const makineEkleGovdesi = z.object({ makineId: KIMLIK }).strict();
// Adımın plandaki payları: kaynak makine ya da kişi; sayilan kişinin bu adımda saydığı (sağlam ve karar bekleyen),
// makine payında null. fazla payı aşan adettir. Bölünmemiş adımda liste boştur.
export const adimPaylariCevabi = z.object({
  paylar: z.array(z.object({
    no: KIMLIK, adet: z.number().int().positive(), makine: z.object({ id: KIMLIK, ad: z.string() }).nullable(), kisi: z.object({ id: KIMLIK, ad: z.string() }).nullable(),
    sayilan: z.number().int().nullable(), fazla: z.number().int().nonnegative().nullable(),
  })),
});
// Aynı işe katılım (kart #1144): kişinin o işte kesintisiz çalıştığı aralık. Kapanış: kişi duraklattı, kişi ayrıldı ya da
// emir duraklatıldı/durduruldu/bitti ("emir"). Açık aralık kapanış taşımaz.
export const KATILIM_KAPANISLARI = ['duraklat', 'ayril', 'emir'] as const;
export const katilimSemasi = z.object({
  id: KIMLIK,
  kisi: z.object({ id: KIMLIK, ad: z.string() }),
  isEmriId: KIMLIK.nullable(),
  giris: z.string(),
  cikis: z.string().nullable(),
  kapanis: z.enum(KATILIM_KAPANISLARI).nullable(),
});
// Katılınca başka çalışan varsa uyarı döner; işlem reddedilmez.
export const katilimCevabi = z.object({ katilimlar: z.array(katilimSemasi), uyari: z.string().nullable() });
export const durdurGovdesi = z.object({ durusNedeniId: KIMLIK }).strict();
// Hazırlık talimatı kanıtı (2098d): ölçülen değer, seçilen seçenek ya da çekilen fotoğrafın dosya özeti; en az biri.
// Sınır denetimi terminalde yapılır (zorunlu adımda Tamam kanıtsız açılmaz); sunucu kaydeder.
export const AZAMI_KANIT_SECIMI = 60;
export const AZAMI_ADIM_NOTU = 300;
export const adimKanitiGirdisi = z.object({
  olcum: z.number().finite().optional(),
  secim: z.string().trim().min(1).max(AZAMI_KANIT_SECIMI).optional(),
  foto: z.string().regex(/^[0-9a-f]{64}$/).optional(),
}).strict().refine((k) => k.olcum !== undefined || k.secim !== undefined || k.foto !== undefined, { message: 'Kanıt boş olamaz.' });
// İş emri terminalde açık olan operasyondur; göndermeyen eski ekranda emrin sıradaki operasyonu kullanılır.
export const adimTamamlaGovdesi = z.object({ tamam: z.boolean(), kanit: adimKanitiGirdisi.optional(), isEmriId: KIMLIK.optional() }).strict();
export const emirAyrintiSorgusu = z.object({ isEmriId: z.coerce.number<number>().int().positive().max(TAM_SAYI_UST).optional() });
export const adimNotuGovdesi = z.object({ metin: z.string().trim().min(1).max(AZAMI_ADIM_NOTU) }).strict();
// 3338-4 a: zorunlu talimat eksikken "Yine de başlat / bitir" (sapma kartı a). Atlanan maddeler bu emrin adım kimlikleridir; adları sunucu okur.
export const TALIMAT_ATLAMA_EYLEMLERI = ['baslat', 'bitir'] as const;
export const talimatAtlamaGovdesi = z.object({
  eylem: z.enum(TALIMAT_ATLAMA_EYLEMLERI),
  adimIdler: z.array(KIMLIK).min(1).max(50),
  isEmriId: KIMLIK.optional(),
}).strict();
export const talimatAtlamaCevabi = z.object({ kayitId: KIMLIK });
// 3968 a: terminaldeki "Okudum, anladım"; talimat sürümü iş emrinden okunur (istemci göndermez).
export const talimatOkunduGovdesi = z.object({ isEmriId: KIMLIK }).strict();
export const talimatOkunduCevabi = z.object({ isEmriId: KIMLIK, surum: z.number().int().positive() });
export type TalimatOkunduCevabi = z.infer<typeof talimatOkunduCevabi>;
// 3983: emre sabitlenen işlem şartnamesi terminalde salt okunur görünür. Değerler sunucuda okunur metne çevrilir (terminal parametre
// türlerini bilmez); boş değer null kalır.
export const terminalSartnamesi = z.object({
  sira: KIMLIK, kod: z.string(), ad: z.string(), surumNo: KIMLIK,
  terminalNotu: z.string().nullable(), istenenBelgeler: z.array(z.string()),
  degerler: z.array(z.object({ ad: z.string(), deger: z.string().nullable(), birim: z.string().nullable() })),
  sabitleyen: z.string().nullable(), sabitlenme: zamanSemasi,
});
export const terminalSartnameleriCevabi = z.object({ isEmriId: KIMLIK, sartnameler: z.array(terminalSartnamesi) });
export type TerminalSartnamesi = z.infer<typeof terminalSartnamesi>;
export type TerminalSartnameleriCevabi = z.infer<typeof terminalSartnameleriCevabi>;

const adliKayit = z.object({ id: KIMLIK, ad: z.string() });
const adimNotuSemasi = z.object({ metin: z.string(), yazan: adliKayit, zaman, emirId: KIMLIK });

// Başlamış emrin anlık hali. Sayaç sıfırı gerçek sıfırdır ("henüz sayılmadı"); sayacın olmaması `canli: null` ile söylenir.
export const canliSemasi = z.object({
  // null: emir bitti; sayaçlar son değerlerinde kalır, çalışma durumu artık yoktur.
  calisma: calismaDurumu.nullable(),
  saglam: z.number().int().nonnegative(),
  hurda: z.number().int().nonnegative(),
  // Yalnız durmuşken dolu: duraklatma neden taşımaz.
  durusNedeni: adliKayit.nullable(),
  // Duraklamanın ya da duruşun başladığı an; çalışırken ve bitince null.
  durusBaslangic: zaman.nullable(),
  // Yalnız çalışan (başlatılmış, bitmemiş) iş emri; iş emirsiz emirde, adımlar arasında ve bitince null. Makine fason ya da kişi
  // kaynaklı işte null. İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
  isEmri: z.object({ id: KIMLIK, opNo: z.number().int().positive(), ad: z.string(), makineId: KIMLIK.nullable() }).nullable().optional(),
});

// Paralel adım (kart 639): emrin açık adımları, her biri kendi istasyonunda ve çalışma hâlinde. Bekleyen adımlı emirde en çok biri
// çalışır; akışlı ve bağımsız adımlar aynı anda açık olabilir. calisma yalnız çalışan adımda doludur.
export const acikAdimSemasi = z.object({
  isEmriId: KIMLIK,
  opNo: z.number().int().positive(),
  ad: z.string(),
  istasyon: adliKayit.nullable(),
  durum: z.lazy(() => isEmriDurumu),
  calisma: calismaDurumu.nullable(),
  makineId: KIMLIK.nullable(),
  // Önceki adımın sağlamı eksi bu adımın sağlam, karar bekleyen, hurda ve kol açmadan girilmiş hatalı toplamı (kola ayrılan hatalı adıma
  // girenden zaten düşer, 1188). Artı: adıma gelmiş, henüz işlenmemiş parça.
  // Eksi: bu adım önceki adımın teslim etmediği parçayı saydı (647 a); önceki adımda o kadar eksi bakiye vardır, önceki adım saydıkça kapanır.
  // Önceki adımı olmayan ya da bağımsız adımda null.
  eksik: z.number().int().nullable(),
  // 1188: bu adımda girilmiş hatalı parça kayıtlarının adet toplamı (kol açılsa da, karar verilse de); hatalı giriş adımda üretimdir.
  // Kaydı yoksa 0 (gerçek sıfır). İsteğe bağlı: sunucu her zaman yazar, alanı olmayan eski veride sayı bilinmiyor demektir.
  hataliAdet: z.number().int().nonnegative().optional(),
});

// Onaylı kapanışın sonucu (1082 a); emir okumaları da taşıdığı için burada.
// Emrin sonucu belli olmamış hatalı parçaları. bitti: emrin ve bitmiş hatalı kollarının sağlamı.
export const bekleyenHataliSemasi = z.object({ bitti: z.number().int().nonnegative(), karar: z.number().int().nonnegative(), islenen: z.number().int().nonnegative() });
export type BekleyenHatali = z.infer<typeof bekleyenHataliSemasi>;
export const KAPANIS_SONUCLARI = ['tamamlandi', 'saglamsiz'] as const;

// 3050 a: emri bekletmenin nedenleri. Bekletme emrin durumu değildir, üstünde bir işarettir (emrin durumu ve sayıları değişmez).
// Mühendislik ve teslim edilmedi (3416-1 a): teslim edilmedi, parçanın içeride olup sonraki birime geçmediği beklemedir; kalite
// beklemesinden ayrı sayılır ki üretimin beklemesi kaliteye yazılmasın.
export const ELLE_BEKLEME_NEDENLERI = ['malzeme', 'musteri', 'fason', 'kalite', 'takim', 'muhendislik', 'teslim', 'diger'] as const;
// 'degisiklik' seçilmez ve yazılmaz (4943): değişiklik emrinin (ECO) emir kararından okunur, karar verilince kendiliğinden kalkar.
export const BEKLEME_NEDENLERI = [...ELLE_BEKLEME_NEDENLERI, 'degisiklik'] as const;
export type BeklemeNedeni = (typeof BEKLEME_NEDENLERI)[number];
export const BEKLEME_NEDENI_ADLARI: Record<BeklemeNedeni, string> = {
  malzeme: 'Malzeme bekleniyor', musteri: 'Müşteri onayı bekleniyor', fason: 'Fason dönüşü bekleniyor', kalite: 'Kalite kararı bekleniyor',
  takim: 'Tezgah, takım ya da aparat bekleniyor', muhendislik: 'Mühendislik bilgisi ya da kararı bekleniyor',
  teslim: 'Teslim edilmedi (parça içeride, sonraki birime geçmedi)', diger: 'Diğer', degisiklik: 'Değişiklik emri kararı',
};
// isGunu: aynı nedenle süren beklemenin (3416-1 a: yeniden bekletme sayacı sıfırlamaz) başından bugüne iş günü; tarih yoksa null.
// ad: nedenin tam yazılışı, yalnız 'degisiklik'te dolu (kararın hâli ve ECO numarası).
export const bekletmeSemasi = z.object({ neden: z.enum(BEKLEME_NEDENLERI), ad: z.string().optional(), not: z.string().nullable(), kisi: adliKayit, zaman, isGunu: z.number().int().nullable().optional() });
export const bekletGovdesi = z.object({ neden: z.enum(ELLE_BEKLEME_NEDENLERI), not: z.string().trim().max(500).optional() }).strict();
// Kayıt defterinde bekletme olayları ("Bekletildi", "Devam etti"); emrin kendi olay defterinden ayrıdır (istasyonsuz yazılır).
export const bekletmeOlaySemasi = z.object({
  id: KIMLIK, olay: z.enum(['beklet', 'devam']), neden: z.enum(BEKLEME_NEDENLERI).nullable(), not: z.string().nullable(), kisi: adliKayit, zaman,
});

export const emirSemasi = z.object({
  id: KIMLIK,
  emirNo: z.string(),
  parcaNo: z.string(),
  parcaAd: z.string(),
  // 4282: partilere dağıtılmış ana emir (üst kayıt) 0 adetli olabilir.
  adet: z.number().int().nonnegative(),
  istasyon: adliKayit,
  durum: emirDurumu,
  acan: adliKayit,
  acilma: zaman,
  baslama: zaman.nullable(),
  bitis: zaman.nullable(),
  iptal: zaman.nullable(),
  // null: emir bitmedi. Sıfır "bitti, sağlam parça çıkmadı" demektir.
  saglamAdet: z.number().int().nonnegative().nullable(),
  // null: emir hiç başlamadı (planlı ya da iptal).
  canli: canliSemasi.nullable().optional(),
  // Ürünün malzeme kartı; istasyonlu (iş emirsiz) emirde null. İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
  malzemeNo: KIMLIK.nullable().optional(),
  // İptal sürümle yazılır: başka ekranın arada yaptığı değişiklik ezilmez. İsteğe bağlı: önceki istemci verisi geçerli kalır.
  surum: surumSemasi.optional(),
  // İş emirli emirde açık adımlar; iş emirsiz emirde boş. İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
  acikAdimlar: z.array(acikAdimSemasi).optional(),
  // Şu an başlatılabilecek adımlar (bekleyen adım sırası, akışlı ve bağımsız adımlar); sıra dışı olanı uyarıyla başlar (626 a).
  baslatilabilirAdimlar: z.array(KIMLIK).optional(),
  // Kapanış iki onayla tamamlandıysa dolu; açık kapanışta ve kapanışa girmeyen emirde null. İsteğe bağlı: yalnız izleme ve biten listeleri doldurur.
  kapanisSonucu: z.enum(KAPANIS_SONUCLARI).nullable().optional(),
  // 5439: bitmiş emrin sonucu belli olmamış hatalı parçaları; yoksa alan gelmez. Emir hepsi sonuçlanana kadar açık listededir.
  bekleyenHatali: bekleyenHataliSemasi.optional(),
  // 3050 a: emir beklemedeyse neden, not, kim, ne zaman; değilse null. İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
  bekletme: bekletmeSemasi.nullable().optional(),
  // Önceki adımlarda parçaların hepsi hurda ya da red olduğu için sıradaki adıma sağlam parça kalmadı: 'hepsi' emrin yapacağı iş yok, 'dal'
  // yalnız bir dalda (öteki dal sürüyor); değilse null. İsteğe bağlı: yalnız izleme listeleri ve emir sayfası doldurur.
  parcaKalmadi: z.enum(['hepsi', 'dal']).nullable().optional(),
  // 3272-2 a: siparişten rotasız açılmış emir rotasını bekler; adımı yoktur, planlanmaz. İsteğe bağlı: önceki istemci verisi geçerli kalır.
  rotaBekliyor: z.boolean().optional(),
  // 3755: emrin parça (çizim) revizyonu, gösterim kuralıyla ("R00" -> "00"); seçilmemişte null. Seçim gerekli: açık, boş ve kartın çizimi var.
  // İsteğe bağlı: yalnız izleme listeleri (GET /uretim-emirleri, bitenler, ayrıntı) yazar; iş emirsiz emirde yok, bu alandan önce yazılmış istemci verisi geçerli kalır.
  parcaRevizyonu: z.string().nullable().optional(),
  // 4945: emre sabit çizim revizyonu. Kod boşken doluysa emir kodu yazılmamış bir çizimle açılmıştır; seçilmemiş sayılmaz. Emir sayfasının resmi de bundan gelir.
  parcaCizimRevizyonId: KIMLIK.nullable().optional(),
  parcaRevizyonuSecimGerekli: z.boolean().optional(),
  // 4282: partilere dağıtılmış ana emir (üst kayıt); üretmez, adımları partilerde yürür. Ayrıntıda durumu partilerinden türer.
  // İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
  ustKayit: z.boolean().optional(),
  // 5656: emrin son durum notu ve elle yazılan durumu. İsteğe bağlı: yalnız emir listeleri, yalnız Adım Durumu okuyana yazar; terminal ve stok görmez.
  sonDurum: z.lazy(() => sonDurumSemasi).nullable().optional(),
  emirElle: z.lazy(() => emirElleSemasi).nullable().optional(),
});

export const adimSemasi = z.object({
  id: KIMLIK,
  sira: z.number().int().positive(),
  ad: z.string(),
  aciklama: z.string().nullable(),
  // Rotadaki talimat adımının aşaması (2098-1 a); talimatsız ya da eski emirde üretimdir.
  asama: z.enum(TALIMAT_ASAMALARI),
  // 3338-4 a: rota talimatındaki zorunluluk ve kontrol (ölçüm, seçim, fotoğraf) emir açılırken kopyalanır; eski adımda false ve null.
  // İsteğe bağlı: bu alanlardan önce yazılmış istemci verisi geçerli kalır.
  zorunlu: z.boolean().optional(),
  kontrol: z.lazy(() => listeKontrolSemasi).nullable().optional(),
  tamam: z.boolean(),
  // İkisi birlikte dolu ya da birlikte null: işaret geri alınınca kim ve ne zaman da silinir.
  tamamlayan: adliKayit.nullable(),
  tamamlanma: zaman.nullable(),
  // Son tamamlamanın kanıtı; kanıtsız tamamlanmış ya da işaretsiz adımda null.
  kanit: z.object({ olcum: z.number().nullable(), secim: z.string().nullable(), foto: z.string().nullable() }).nullable(),
  // 2098-9 a: aynı ürün, OP ve adım sırasında başka emirde bırakılan son not (geçen sefer) ve bu emirde bırakılan son not.
  gecenNot: adimNotuSemasi.nullable(),
  buNot: adimNotuSemasi.nullable(),
  // Adımın kopyalandığı rota talimatı (ürün, OP, sürüm; adım sırası talimattaki sıradır). Talimatsız ya da rotasız emirde null.
  talimat: z.object({ urunId: KIMLIK, opNo: z.number().int().positive(), surum: z.number().int().positive() }).nullable(),
});

// Yalnız eklenen defterin satırı.
export const kayitSemasi = z.object({
  id: KIMLIK,
  emirId: KIMLIK,
  kisi: adliKayit,
  istasyon: adliKayit,
  olay: kayitOlayi,
  // Yalnız bitişte dolu: emrin kapanış sağlam adedi.
  saglamAdet: z.number().int().nonnegative().nullable(),
  // Hurdada eklenen adet (artı), düzeltmede sağlam sayacındaki değişim (artı ya da eksi), kalite kararında karara giren adet; öbür olaylarda null.
  adet: z.number().int().nullable().optional(),
  durusNedeni: adliKayit.nullable().optional(),
  hurdaNedeni: adliKayit.nullable().optional(),
  // Yalnız kalite kararında: kararı veren (kisi parçayı sayandır). Karar veren tutulmadan önce yazılmış satırda null (bilinmez).
  kararVeren: adliKayit.nullable().optional(),
  zaman,
});

// Salt okunur izleme (kart #1191): adımları henüz bir istasyona düşmemiş ya da bitmiş emir de görünür; istasyon yoksa null (uydurulmaz).
// Birleşen parti (kart #262): kapanışı "iptal" olarak yazılır ama iptal değildir; adedi birleştiği emre geçmiştir. Ekran onu "Birleşti" gösterir.
// İsteğe bağlı: sunucu her zaman yazar; birleşmemiş emirde null.
export const emirRotasiSemasi = z.object({
  ad: z.string(), standart: z.boolean(), harf: z.string(), yururlugeAlma: zaman.nullable(), yururlukteHarf: z.string().nullable(),
});
export type EmirRotasi = z.output<typeof emirRotasiSemasi>;
export const izlemeEmirSemasi = emirSemasi.extend({
  istasyon: adliKayit.nullable(),
  // hurda: kolun kendi adımlarında sayılan hurdası. ayrilan: kolun bütün adedi ayrıldı, ana emre parça dönmedi (4924); yoksa null.
  birlestigiEmir: z.object({
    id: KIMLIK, emirNo: z.string(), hurda: z.number().int().optional(), ayrilan: z.enum(['hurda', 'red']).nullable().optional(),
  }).nullable().optional(),
  // 4081: listenin planlanan ve kapanış alanları. Hepsi isteğe bağlı: izleme okumaları yazar, bu alanlardan önce yazılmış istemci verisi geçerli kalır.
  // Planlanan: emrin adımlarının güncel canlı plandaki ilk başlangıcı ve Kokpit'in hesabıyla emrin bitişi; bilinmiyorsa null.
  planBaslangic: zaman.nullable().optional(),
  planBitis: zaman.nullable().optional(),
  // 5657: bitiş null ise nedeni: planda yeri olmayan adım sayısı, sondaki dış işin dönüşünün bilinmemesi.
  planEksikAdim: z.number().int().nonnegative().optional(),
  planDonusuBilinmiyor: z.boolean().optional(),
  // Emrin teslim (termin) günü; girilmemişse null.
  termin: tarihSemasi.nullable().optional(),
  // 4702: bağlı sipariş kaleminin güncel termini, siparişten okunur (emre yazılmaz); siparişsiz emirde ve iptal siparişte null.
  musteriTermini: tarihSemasi.nullable().optional(),
  // Kapanışın iki onayla tamamlandığı an; kapanışı tamamlanmamış emirde null.
  kapanis: zaman.nullable().optional(),
  // Adımlarda girilmiş hatalı parça kayıtlarının adet toplamı (kol açılsa da, karar verilse de); kaydı yoksa 0. İş emirsiz emirde null.
  hataliAdet: z.number().int().nonnegative().nullable().optional(),
  // 4710, 4922: biten ürün: emrin kendi (dalsız) son adımından çıkan sağlam ve o adımın OP'si; liste ve emir sayfası aynı alanı gösterir. Biten
  // emirde kapanış adedi, iş emri olmayan emirde sayaçtır (opNo null); adedi bilinmeyende adet null. İsteğe bağlı: önceki istemci verisi geçerli kalır.
  bitenUrun: z.object({ adet: z.number().int().nullable(), opNo: z.number().int().nullable() }).optional(),
  // 4484: emrin açıldığı rota (ad, Standart mı), revizyon harfi, revizyonun yürürlüğe alındığı an ve aynı rotanın şimdi yürürlükteki
  // revizyonunun harfi (yoksa null). Rotasız ya da iş emirsiz emirde null. İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
  rota: emirRotasiSemasi.nullable().optional(),
  // 5047: emri açan ve son düzenleyen. İsteğe bağlı: önceki istemci verisi geçerli kalır.
  iz: kayitIziSemasi.optional(),
});
export const emirlerCevabi = z.object({ emirler: z.array(emirSemasi) });
export const izlemeListeCevabi = z.object({ emirler: z.array(izlemeEmirSemasi) });
export const bitenEmirlerCevabi = listeCevapSemasi(izlemeEmirSemasi);
// 4474: emrin adet değişimleri (eski, yeni, neden, kişi, an), eskiden yeniye.
export const adetDegisimiOlaySemasi = z.object({ id: KIMLIK, eski: z.number().int().positive(), yeni: z.number().int().positive(), neden: z.string(), kisi: adliKayit, zaman });
export type AdetDegisimiOlayi = z.output<typeof adetDegisimiOlaySemasi>;
export const emirAyrintiCevabi = z.object({
  emir: izlemeEmirSemasi,
  kayitlar: z.array(kayitSemasi),
  // Sıraya göre; adımı olmayan emirde boş dizi.
  adimlar: z.array(adimSemasi).optional(),
  // 283 a: emirden ayrılan kolların (torunlar, katılmış kollar dahil) hurda toplamı; emrin kendi hurdasına karışmaz. Kolu yoksa null.
  // İsteğe bağlı: sunucu her zaman yazar, bu alandan önce yazılmış istemci verisi geçerli kalır.
  kolHurdasi: z.number().int().nullable().optional(),
  // 4282: üst kaydın partileri (iptal ve başka partiye birleşip kapananlar sayılmaz) ve adetleri toplamı; üst kayıt değilse null.
  // İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
  partiOzeti: z.object({ parti: z.number().int().nonnegative(), adet: z.number().int().nonnegative() }).nullable().optional(),
  // 1944: rota ve adım ilerlemesi (yüzde, tam sayı, aşağı yuvarlanır; 100 yalnız adım bitince). esas rota yüzdesinin hesabıdır (1945):
  // sure planlı süreyle ağırlıklı, adet adım yüzdelerinin ortalaması, adim biten adım oranı. İş emri olmayan emirde null.
  // İsteğe bağlı: sunucu her zaman yazar, bu alandan önce yazılmış istemci verisi geçerli kalır.
  ilerleme: z.lazy(() => emirIlerlemesiSemasi).nullable().optional(),
  // 3050 a: bekletme olayları, eskiden yeniye. İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
  bekletmeler: z.array(bekletmeOlaySemasi).optional(),
  // 4474: adet değişimleri, eskiden yeniye. İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
  adetDegisimleri: z.array(adetDegisimiOlaySemasi).optional(),
  // 4943: emre katılmış kollardan değişiklik emrinin hurdaya ayırdığı parçalar, değişiklik emri başına. İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
  katilanHurda: z.array(z.object({ no: z.string(), adet: z.number().int().positive() })).optional(),
  // 4952: müşteri onayı beklerken yürürlüğe girmiş revizyonların talepleri; onay gelince boşalır. Yalnız bilgidir, emri durdurmaz.
  musteriOnayiBekleyen: z.array(z.object({ talepNo: z.string(), ad: z.string() })).optional(),
});
export const ILERLEME_ESASLARI = ['sure', 'adet', 'adim'] as const;
const yuzdeSemasi = z.number().int().min(0).max(100);
// 5439: aynı operasyonda sonradan bitirilen hatalı parçalar (kabul edilen ya da tekrar işlenen); adımın kendi sayımına girmez. Yoksa gelmez.
const sonradanSemasi = z.number().int().positive().optional();
// hedef: adımın işleyeceği adet (önceki biten adımın kaybı düşülmüş); yapilan: biten adımda kapanış sağlamı, çalışanda canlı sağlam sayacı.
// dal: çok katmanlı emirde alt parçanın dal adı ("K1"); kök adımında null. rotaOpNo: alt parçanın kendi rotasındaki OP; kök adımında ve elle eklenen adımda yok.
// id: iş emri kimliği; dallı rotada OP numarası tekrarlanır. İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
export const emirIlerlemesiSemasi = z.object({
  esas: z.enum(ILERLEME_ESASLARI),
  rota: yuzdeSemasi,
  adimlar: z.array(z.object({
    id: KIMLIK.optional(), opNo: z.number().int(), ad: z.string(), dal: z.string().nullable(), rotaOpNo: z.number().int().optional(), durum: z.lazy(() => isEmriDurumu),
    hedef: z.number().int().nonnegative(), yapilan: z.number().int().nonnegative(), yuzde: yuzdeSemasi, sonradan: sonradanSemasi,
  })),
});
export type EmirIlerlemesi = z.output<typeof emirIlerlemesiSemasi>;
export type IlerlemeEsasi = (typeof ILERLEME_ESASLARI)[number];
// Emir komutları emrin son halini döner.
export const emirCevabi = z.object({ emir: emirSemasi });
// 4695: bitişi geri alma; uyarı, sonraki adım bitmişse söylenir.
export const bitisiGeriAlCevabi = z.object({ emir: emirSemasi, uyari: z.string().nullable() });
export type BitisiGeriAlCevabi = z.output<typeof bitisiGeriAlCevabi>;
// 4695 D5: terminalin sayımdan önce okuduğu sınır. giren bilinmiyorsa null (soru sorulmaz); kesin değilse giren daha artabilir.
// ilkAdim: giren teslim alınan hammaddedir. Ötekilerde hatalıyı ayırmanın nedenini sunucu kendisi sorar (4988), terminal önceden sormaz.
export const girenSiniriCevabi = z.object({ giren: z.number().int().nullable(), sayilan: z.number().int(), kesin: z.boolean(), ilkAdim: z.literal(true).optional() });
export type GirenSiniriCevabi = z.output<typeof girenSiniriCevabi>;
export const adimCevabi = z.object({ emir: emirSemasi, adimlar: z.array(adimSemasi) });
// Ana sayfa sayıları. Sayım sıfır olabilir, gerçektir. null: planlanacak ve açık için kişinin iş emirli listeyi okuma yetkisi
// yok; bugün için kişinin bugün sağlam sayımı yok (sıfır uydurulmaz). Gün tesis günüdür.
export const ozetCevabi = z.object({
  planlanacak: z.number().int().nonnegative().nullable(),
  acik: z.number().int().nonnegative().nullable(),
  kuyrugum: z.number().int().nonnegative(),
  bugunSaglam: z.number().int().nullable(),
  // İş emirli emirlerin aşama sayıları (liste okuyamayan kişiye null). Kalite bekleyen: modülde kalite durumu tutulmuyor, null.
  // İsteğe bağlı: sunucu her zaman yazar, bu alandan önce yazılmış istemci verisi geçerli kalır.
  asamalar: z.object({
    planlanacak: z.number().int().nonnegative(),
    planda: z.number().int().nonnegative(),
    uretimde: z.number().int().nonnegative(),
    duraklatilmis: z.number().int().nonnegative(),
    kaliteBekleyen: z.number().int().nonnegative().nullable(),
    buHaftaBiten: z.number().int().nonnegative(),
  }).nullable().optional(),
});

// Panel serileri: son N gün (tesis günü, bugün dahil). Kaydı olmayan gün listede yer almaz.
export const AZAMI_PANEL_GUNU = 366;
export const panelSorgusu = (varsayilan: number) => z.object({
  gun: z.coerce.number<number>().int().min(1).max(AZAMI_PANEL_GUNU).prefault(varsayilan),
});
// biten: emrin son adımından geçen sağlam parça; islenen: her adımın sağlamı (aynı parça her operasyonda sayılır).
export const gunlukUretimCevabi = z.object({
  gunler: z.array(z.object({ gun: tarihSemasi, biten: z.number().int(), islenen: z.number().int(), hurda: z.number().int() })),
});
// Duruş süresi, başlangıcı pencere içinde kalan durdurmalardan; süren duruş şimdiye kadar sayılır.
export const durusDagilimiCevabi = z.object({
  nedenler: z.array(z.object({ neden: z.object({ id: KIMLIK, ad: z.string() }), adet: z.number().int().positive(), dakika: z.number().nonnegative() })),
});

// Son terminal olayları, bütün emirlerde, yeniden eskiye. `sonra` verilirse yalnız o andan sonrakiler (yoklama için).
// Defterdeki olaylara ek olarak sağlam sayım dokunuşu `saglam` olarak gelir; `adet` sayımda dolu (eksiltmede eksi).
export const SON_OLAY_TURLERI = [...DEFTER_OLAYLARI, 'saglam'] as const;
export const AZAMI_SON_OLAY = 200;
export const sonOlaylarSorgusu = z.object({
  sonra: zamanSemasi.optional(),
  sayi: z.coerce.number<number>().int().min(1).max(AZAMI_SON_OLAY).prefault(50),
});
export const sonOlaylarCevabi = z.object({
  olaylar: z.array(z.object({
    id: z.string(),
    olay: z.enum(SON_OLAY_TURLERI),
    emir: z.object({ id: KIMLIK, emirNo: z.string(), parcaNo: z.string() }),
    isEmri: z.object({ id: KIMLIK, opNo: z.number().int().positive(), ad: z.string() }).nullable(),
    makine: adliKayit.nullable(),
    istasyon: adliKayit,
    kisi: adliKayit,
    adet: z.number().int().nullable(),
    durusNedeni: adliKayit.nullable(),
    // Yalnız kalite kararında: kararı veren (kisi parçayı sayandır); bilinmiyorsa null.
    kararVeren: adliKayit.nullable().optional(),
    zaman,
  })),
});

export type EmirDurumu = z.output<typeof emirDurumu>;
export type OzetCevabi = z.output<typeof ozetCevabi>;
export type GunlukUretimCevabi = z.output<typeof gunlukUretimCevabi>;
export type DurusDagilimiCevabi = z.output<typeof durusDagilimiCevabi>;
export type SonOlaylarCevabi = z.output<typeof sonOlaylarCevabi>;
export type SonOlayTuru = (typeof SON_OLAY_TURLERI)[number];
export type KayitOlayi = z.output<typeof kayitOlayi>;
export type CalismaDurumu = z.output<typeof calismaDurumu>;
export type SayimTuru = (typeof SAYIM_TURLERI)[number];
export type KaliteKarari = (typeof KALITE_KARARLARI)[number];
export type Canli = z.output<typeof canliSemasi>;
export type EmirAdimi = z.output<typeof adimSemasi>;
export type Emir = z.output<typeof emirSemasi>;
export type IzlemeEmri = z.output<typeof izlemeEmirSemasi>;
export type UretimKaydi = z.output<typeof kayitSemasi>;
export type EmirKaydi = z.output<typeof emirGovdesi>;
export type EmirGovdesi = z.input<typeof emirGovdesi>;
export type SayimKaydi = z.output<typeof sayimGovdesi>;
export type SayimGovdesi = z.input<typeof sayimGovdesi>;
export type MakineDoluAyrintisi = z.output<typeof makineDoluAyrintisi>;
export type MakineDevralGovdesi = z.input<typeof makineDevralGovdesi>;
export type MakineEkleGovdesi = z.input<typeof makineEkleGovdesi>;
export type AdimPaylariCevabi = z.output<typeof adimPaylariCevabi>;
export type Katilim = z.output<typeof katilimSemasi>;
export type KatilimCevabi = z.output<typeof katilimCevabi>;
export type KatilimKapanisi = (typeof KATILIM_KAPANISLARI)[number];
export type AdimTamamlaGovdesi = z.input<typeof adimTamamlaGovdesi>;
export type AdimKanitiGirdisi = z.output<typeof adimKanitiGirdisi>;
export type AdimNotuGovdesi = z.input<typeof adimNotuGovdesi>;
export type EmirlerSorgusu = z.input<typeof emirlerSorgusu>;
export type EmirlerCevabi = z.output<typeof emirlerCevabi>;
export type IzlemeListeCevabi = z.output<typeof izlemeListeCevabi>;
export type BitenEmirlerCevabi = z.output<typeof bitenEmirlerCevabi>;
export type BitenEmirlerSorgusu = z.input<typeof bitenEmirlerSorgusu>;
export type EmirAyrintiCevabi = z.output<typeof emirAyrintiCevabi>;
export type Bekletme = z.output<typeof bekletmeSemasi>;
export type BekletmeOlayi = z.output<typeof bekletmeOlaySemasi>;
export type BekletGovdesi = z.output<typeof bekletGovdesi>;
export type EmirCevabi = z.output<typeof emirCevabi>;
export type AdimCevabi = z.output<typeof adimCevabi>;

/* ---------------- iş emirli üretim emri (K1, K3; kart #262) ---------------- */

export const ONCELIKLER = [1, 2, 3, 4] as const;
export const IS_EMRI_DURUMLARI = ['bekliyor', 'calisiyor', 'tamam', 'iptal'] as const;
// 4704: okutulan kartın emri ve adımları. Emir okuma yetkisi olmayan okutana da gider; bu yüzden fiyat, müşteri ve sipariş alanı eklenmez.
// biten sağlam adettir; hedef önceki biten adımın ve kola ayrılan hatalının kaybı düşülmüş adet (ilerleme çubuklarıyla aynı). kalan daha
// işlenecek adettir ve sunucudan gelir: hatali hedeften düşülmüş payı da içerdiğinden ekranda hedef, biten ve hataliden hesaplanamaz.
export const kartEmriSemasi = z.object({
  uretimEmriId: z.number().int(), parcaNo: z.string(), parcaAd: z.string(), revizyon: z.string().nullable(), adet: z.number().int(), durum: z.enum(EMIR_DURUMLARI),
  adimlar: z.array(z.object({
    isEmriId: z.number().int(), opNo: z.number().int(), ad: z.string(), istasyon: z.object({ id: z.number().int(), ad: z.string() }).nullable(), fason: z.boolean(),
    durum: z.enum(IS_EMRI_DURUMLARI), hedef: z.number().int(), biten: z.number().int(), hatali: z.number().int(), kalan: z.number().int().nonnegative(),
    baslatilabilir: z.boolean(),
    // Yalnız başlamış adımda: şimdiki hâli ve ne zamandan beri (son olay; yoksa adımın başlaması).
    calisma: z.object({ durum: z.enum(CALISMA_DURUMLARI), an: zamanSemasi.nullable() }).nullable(),
  })),
});
export type KartEmri = z.output<typeof kartEmriSemasi>;
// Kaynak bir makine, bir kişi ya da fason firmadır (firma kimliği finansındır); plan ve ekran yalnız makine ya da kişi atar.
export const IS_EMRI_KAYNAK_TURLERI = ['makine', 'kisi', 'fason'] as const;
export const ATANABILIR_KAYNAK_TURLERI = ['makine', 'kisi'] as const;
export const BAGIMLILIKLAR = ['bekleyen', 'akisli', 'bagimsiz'] as const;
export const FASON_YONLERI = ['gidis', 'donus'] as const;
// Rotadan gelen adım 'rota'dır; kola sonradan konan adım rework, tamir ya da ek adımdır (PB-K1).
export const IS_EMRI_TURLERI = ['rota', 'rework', 'tamir', 'ek'] as const;
export const EK_ADIM_TURLERI = ['rework', 'tamir', 'ek'] as const;
export { ELLE_SECILEN_TURLER, EMIR_TURLERI, EMIR_TURU_ADLARI };

export const isEmriDurumu = z.enum(IS_EMRI_DURUMLARI);
export const atanabilirKaynak = z.object({ tur: z.enum(ATANABILIR_KAYNAK_TURLERI), id: KIMLIK });

export const adimliListeSorgusu = z.object({
  // Arşivdeki eski (adımsız) emirler ayrı listedir, salt okunur.
  arsiv: z.enum(['true', 'false']).optional().transform((a) => a === 'true'),
  // Verilince yalnız o projeye bağlı, arşiv dışı emirler (projeler sayfasındaki liste); kapsam uygulanmaz.
  projeId: z.coerce.number<number>().int().positive().optional(),
  // 3855: malzeme sayfasının Üretim sekmesi; verilince yalnız bu ürünün (kart no) arşiv dışı emirleri, kapsamla birlikte.
  malzemeNo: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  kapsam: listeKapsami,
});
export const adimliBitenlerSorgusu = z.object({ ...sayfaSorguAlanlari, durum: z.enum(BITEN_EMIR_DURUMLARI).optional(), ara: aramaMetni });
export const isEmriParametresi = z.object({ id: yolKimligi, isEmriId: yolKimligi });
// 3708: kaynağında muayene adımının belgeleri (sertifika, test raporu); zorunlu adlar operasyon tipi ayarından gelir, eksikler onay kapısıdır.
const OZET_DESENI = /^[0-9a-f]{64}$/;
export const muayeneBelgeBaglaGovdesi = z.object({
  ozet: z.string().regex(OZET_DESENI),
  dosyaAdi: z.string().trim().min(1, 'Dosya adı zorunlu.').max(200),
  belgeTuru: z.string().trim().min(1, 'Belge türü zorunlu.').max(60),
});
export const muayeneBelgeParametresi = z.object({ id: yolKimligi, isEmriId: yolKimligi, ozet: z.string().regex(OZET_DESENI) });
export const muayeneBelgeleriCevabi = z.object({ zorunlu: z.array(z.string()), eksik: z.array(z.string()), belgeler: z.array(bagliDosyaSemasi) });
export type MuayeneBelgeBaglaGovdesi = z.input<typeof muayeneBelgeBaglaGovdesi>;
export type MuayeneBelgeleriCevabi = z.output<typeof muayeneBelgeleriCevabi>;
// 4000: gidişte istasyondan stoğa taşınamayan adet (istasyonda parça ya da önceki adımın stok konumu yoktu); gönderim yine yazılır, ekran
// uyarır. İlk adım fason olduğunda (önceki adım yok) null.
export const fasonHareketiCevabi = z.object({ emir: z.lazy(() => adimliEmirAyrintisi), hareketId: KIMLIK, tasinamayan: z.number().int().nonnegative().nullable().optional(), uyari: z.string().optional() });
// 3296-2 a: ayriEmir true ise parti, türünün rotasıyla ayrı emir olarak açıldı (altEmirId o emirdir).
export const partiBolCevabi = z.object({ emir: z.lazy(() => adimliEmirAyrintisi), altEmirId: KIMLIK, ayriEmir: z.boolean() });
// 4282: açılan alt partiler, rotası farklı olduğu için ayrı açılan emirler; bütün partiler ayrıysa ana emir iptal olur.
export const partilereDagitCevabi = z.object({
  emir: z.lazy(() => adimliEmirAyrintisi), altEmirIdleri: z.array(KIMLIK), ayriEmirIdleri: z.array(KIMLIK), anaIptal: z.boolean(),
});

// 5500: bölünen işin aynı malzeme ve hâldeki parçası birden çok üretim lotundaysa hangi partinin hangi lottan alacağı. oneri, lotlarla aynı
// sıradadır. statuId ve hal hammaddede null.
export const bolmeLotGrubu = z.object({
  malzemeId: KIMLIK, statuId: KIMLIK.nullable(), kod: z.string(), hal: z.string().nullable(), birim: z.string().nullable(),
  lotlar: z.array(z.object({ lotId: KIMLIK, lotNo: z.string(), yer: z.string(), bosta: ondalikMetinSemasi })),
  partiler: z.array(z.object({ emirId: KIMLIK, emirNo: z.string().nullable(), pay: ondalikMetinSemasi, oneri: z.array(ondalikMetinSemasi) })),
});
export type BolmeLotGrubu = z.output<typeof bolmeLotGrubu>;
// Bölme penceresinin önerisi: istenen bölme denenir ve geri alınır, bu yüzden partilerin kimliği yoktur; sıra istektekidir.
export const bolmeLotOnerisiCevabi = z.object({
  gruplar: z.array(bolmeLotGrubu.extend({ partiler: z.array(z.object({ sira: z.number().int().nonnegative(), pay: ondalikMetinSemasi, oneri: z.array(ondalikMetinSemasi) })) })),
});
export type BolmeLotOnerisiCevabi = z.output<typeof bolmeLotOnerisiCevabi>;

// 4323 D3b: Bölme penceresinin varsayılan partileri: emrin sipariş kaleminin teslim takvimi (2+ satır, açık emre bağlı satır yok, tam adet).
export const takvimPartileriCevabi = z.object({
  partiler: z.array(z.object({ takvimId: KIMLIK, adet: z.number().int().positive(), termin: tarihSemasi })),
});
export type TakvimPartileriCevabi = z.output<typeof takvimPartileriCevabi>;

export const planaAlGovdesi = z.object({ surum: surumSemasi }).strict();
// 3576: `altlariyla` alt emirleriyle tek seferde iptaldir. Pencerede görülen açık alt emirler (`altEmirIdleri`, bütün ağaç) sunucudaki
// ağaçla eşit olmalıdır; bayraksız çağrı bugünkü gibidir (açık kollu emir reddedilir).
export const adimliIptalGovdesi = z.object({
  surum: surumSemasi,
  altlariyla: z.literal(true).optional(),
  altEmirIdleri: z.array(KIMLIK).max(500).optional(),
  // 4898: emirle birlikte kapatılacak satın alma talepleri, pencerede görülen sürümleriyle. Gönderilmeyen talep açık kalır.
  kapatilacakTalepler: z.array(z.object({ id: z.uuid(), surum: surumSemasi }).strict()).max(100).optional(),
}).strict().superRefine((g, ctx) => {
  const talepler = g.kapatilacakTalepler ?? [];
  if (new Set(talepler.map((t) => t.id)).size !== talepler.length) ctx.addIssue({ code: 'custom', path: ['kapatilacakTalepler'], message: 'Aynı talep iki kez gönderilemez.' });
  if (g.altlariyla === true && g.altEmirIdleri === undefined) ctx.addIssue({ code: 'custom', path: ['altEmirIdleri'], message: 'Alt emirleriyle iptalde pencerede görülen alt emirler gönderilir.' });
  if (g.altlariyla === undefined && g.altEmirIdleri !== undefined) ctx.addIssue({ code: 'custom', path: ['altlariyla'], message: 'Alt emir listesi yalnız alt emirleriyle iptalde gönderilir.' });
});
export const iptalOnizlemeCevabi = z.object({
  surum: surumSemasi,
  // Açık alt emirler (torunlar dahil, kimlik sırasıyla). `ustEmirNo` kökün doğrudan alt emirinde null.
  altEmirler: z.array(z.object({
    id: KIMLIK, emirNo: z.string(), ustEmirNo: z.string().nullable(), tur: z.enum(['parti', 'kol']),
    baslangicOpNo: z.number().int().nullable(), birlesmeOpNo: z.number().int().nullable(), adet: z.number().int().nonnegative(),
    durum: z.enum(['taslak', 'planli', 'basladi']), baslamis: z.boolean(),
  })),
  // Kapanacak açık hazırlık görevleri (kök ve alt emirler).
  hazirlikGorevi: z.number().int().nonnegative(),
  // Emre bağlı açık, siparişe dönmemiş satın alma talepleri. `kapatmaSurumu` doluysa talep emirle birlikte kapatılabilir ve komuta bu
  // sürüm gider (4898); boşsa yalnız uyarıdır.
  // `id` satın alma talebinin kimliği (ekran bağlantı kurar); çözücü vermediyse null.
  satinAlmaTalepleri: z.array(z.object({ id: z.string().nullable(), no: z.string(), kapatmaSurumu: surumSemasi.optional() })),
  // Dolu ise iptal verilemez; metin komutun reddiyle aynı kuraldan.
  engel: z.string().nullable(),
});
export type IptalOnizlemeCevabi = z.output<typeof iptalOnizlemeCevabi>;
export type AdimliIptalGovdesi = z.input<typeof adimliIptalGovdesi>;
// 3099: bölünmüş alt emrin (parti ya da kol) türü sonradan değişir; ana emrin türü açılıştaki kalır.
// 3244 b: teslim satırın güncel terminine yeniden bağlanır.
export const teslimBaglaGovdesi = z.object({ surum: surumSemasi }).strict();
export const emirTuruGovdesi = z.object({ emirTuru: z.enum(ELLE_SECILEN_TURLER), surum: surumSemasi }).strict();
export const oncelikGovdesi = z.object({ oncelik: z.number().int().min(1, 'Öncelik 1-4 olmalı.').max(4, 'Öncelik 1-4 olmalı.'), surum: surumSemasi }).strict();
// 4474: başlamamış emrin adedi doğrudan değişir; neden zorunludur. Ön izleme aynı kuralla engeli ve sonucu söyler (kayıt yazmaz).
export const EMIR_ADEDI_EN_COK = 1_000_000;
const emirAdediSemasi = z.number({ error: 'Adet tam sayı olmalı.' }).int('Adet tam sayı olmalı.').min(1, 'Adet en az 1 olmalı.').max(EMIR_ADEDI_EN_COK, `Adet en çok ${String(EMIR_ADEDI_EN_COK)} olur.`);
export const adetGovdesi = z.object({
  adet: emirAdediSemasi,
  neden: z.string().trim().min(1, 'Neden yazın.').max(500, 'Neden en çok 500 karakter olur.'),
  surum: surumSemasi,
}).strict();
export const adetOnizlemeSorgusu = z.object({ adet: z.coerce.number().pipe(emirAdediSemasi) }).strict();
export const adetOnizlemeCevabi = z.object({
  surum: surumSemasi,
  adet: z.number().int().positive(),
  // Dolu ise adet değişmez; metin komutun reddiyle aynı kuraldan.
  engel: z.string().nullable(),
  // Hammadde ihtiyacı bugünkü ve yeni adetle (brüt, dört haneli ondalık metin). Malzeme kartı olmayan emirde boş.
  ihtiyac: z.array(z.object({ malzemeNo: KIMLIK, kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(), eski: ondalikMetinSemasi, yeni: ondalikMetinSemasi })),
  // Kaydı durdurmayan uyarılar (sipariş kalemi aşımı, bağlı talep ve sipariş, refakat kartı, plan payları).
  uyarilar: z.array(z.string()),
  // Emir canlı plandaysa kayıtta plan "güncel değil" işareti alır.
  planBayat: z.boolean(),
  // Adet azalınca yeni ihtiyacı aşan ayırma çözülür: malzeme başına serbest kalacak miktar.
  serbestKalan: z.array(z.object({ malzemeNo: KIMLIK, kod: z.string().nullable(), miktar: ondalikMetinSemasi })),
});
export type AdetGovdesi = z.input<typeof adetGovdesi>;
export type AdetOnizlemeCevabi = z.output<typeof adetOnizlemeCevabi>;
// Bekleyen iş emrine kaynak atanır ya da kaldırılır (null: atanmamış, ilk sistemdeki "Tezgahsız").
export const adimKaynagiGovdesi = z.object({ opNo: KIMLIK, kaynak: atanabilirKaynak.nullable(), surum: surumSemasi }).strict();
// 4549: iş emrinin aday kaynakları bütün liste olarak yazılır (boş liste: aday yok); birincil kaynak adim-kaynagi ile.
export const AZAMI_ADAY = 10;
export const adimAdaylariGovdesi = z.object({
  opNo: KIMLIK,
  adaylar: z.array(atanabilirKaynak).max(AZAMI_ADAY)
    .refine((l) => new Set(l.map((a) => `${a.tur}:${String(a.id)}`)).size === l.length, 'Aynı kaynak iki kez seçilmiş.'),
  surum: surumSemasi,
}).strict();
// 4549 D4: başlamamış iş emrinin içeriği (rotalı emirde de; rota değişmez, yalnız emrin kopyası). Verilmeyen alan değişmez.
export const isEmriDuzenleGovdesi = z.object({
  opNo: KIMLIK,
  ad: metin(80, 'Adım adı zorunlu.').optional(),
  operasyonTipiId: KIMLIK.optional(),
  ayarSuresiDk: ondalikMetinSemasi.nullable().optional(),
  birimSureDk: ondalikMetinSemasi.nullable().optional(),
  surum: surumSemasi,
}).strict().refine((g) => g.ad !== undefined || g.operasyonTipiId !== undefined || g.ayarSuresiDk !== undefined || g.birimSureDk !== undefined, 'Değişecek alan yok.');
// 4549 D4: üretim emrinin başlangıç, teslim ve açıklaması; 4710: önceliği de (yalnız başlamamış emirde, oncelikGovdesi ucunun kuralıyla).
// Verilmeyen alan değişmez; null alanı boşaltır.
export const emirDuzenleGovdesi = z.object({
  baslangic: tarihSemasi.nullable().optional(),
  teslim: tarihSemasi.nullable().optional(),
  aciklama: z.string().trim().max(500, 'Açıklama en çok 500 karakter olur.').nullable().optional(),
  oncelik: oncelikGovdesi.shape.oncelik.optional(),
  surum: surumSemasi,
}).strict().refine((g) => g.baslangic !== undefined || g.teslim !== undefined || g.aciklama !== undefined || g.oncelik !== undefined, 'Değişecek alan yok.');
// Açılmış emirde başlamamış adım içeriye ya da fasona alınır; rota değişmez. Fasonda firma zorunlu; termin günü isteğe bağlıdır (boşsa plan
// geçmiş teslimattan ya da varsayılan günden alır). İçeride ikisi de verilmez.
export const URETIM_YERLERI = ['ic', 'fason'] as const;
export const uretimYeriGovdesi = z.object({
  opNo: KIMLIK, yer: z.enum(URETIM_YERLERI), firmaId: KIMLIK.nullable(), terminGun: z.number().int().min(1).max(365).nullable(), surum: surumSemasi,
  // 4668: işaretsiz etkin tedarikçi seçildiyse aynı işlemde fason işaretlenir (müşteri-tedarikçi yetkisiyle).
  fasonIsaretle: z.boolean().optional(),
}).strict();
// Adımı fasona alırken seçilecek aktif fason firmalar (emir ekranı müşteri ve tedarikçi yetkisi istemeden seçer).
// 4668 D1: ara verilirse adla ya da kodla eşleşen, fason işaretli olmayan etkin tedarikçiler de gelir (fason: false); seçilirse gidişte işaretlenir.
export const fasonFirmalariSorgusu = z.object({ ara: z.string().trim().max(100).optional() }).strict();
export const fasonFirmalariCevabi = z.object({ firmalar: z.array(z.object({ id: KIMLIK, kod: z.string().nullable(), ad: z.string(), fason: z.boolean() })) });

// Kola konan adım: rotada yoktur; operasyon tipi, kaynak ve süre elle verilir. Op numarası emirde tekildir ve komşularının arasındadır.
// oncekiOpNo: hangi adımdan sonra girdiği (null: kolun başı).
export const ekAdimSemasi = z.object({
  oncekiOpNo: KIMLIK.nullable(),
  opNo: KIMLIK,
  tur: z.enum(EK_ADIM_TURLERI),
  ad: metin(80, 'Adım adı zorunlu.'),
  operasyonTipiId: KIMLIK,
  kaynak: z.object({ tur: z.enum(IS_EMRI_KAYNAK_TURLERI), id: KIMLIK }).nullable(),
  ayarSuresiDk: ondalikMetinSemasi.nullable(),
  birimSureDk: ondalikMetinSemasi.nullable(),
  terminGun: z.number().int().min(1).max(365).nullable(),
  aciklama: z.string().trim().max(300).nullish().transform((d) => (d ? d : null)),
}).strict();

// 5500: partinin her lottan alacağı; verilmezse en eski lottan başlanır.
const partiLotlari = z.array(z.object({
  lotId: KIMLIK, malzemeId: KIMLIK, statuId: KIMLIK.nullable(), adet: ondalikMetinSemasi,
}).strict()).max(200, 'Bir parti için en çok 200 lot satırı girilir.').optional();
// Parti bölme (kullanıcı kararları A, PB-K2..K4): bölünen adım ve sonrakiler başlamamışsa önceki adımlar bitmeden de bölünür.
// birlesmeOpNo verilirse kol o adıma kadar yürür, o adım ve sonrası üstte yapılır; ekAdimlar kola rework, tamir ya da ek adım koyar.
export const partiBolGovdesi = z.object({
  adimSira: z.number().int().positive(), adet: z.number().int('Adet tam sayı olmalı.').positive('Adet sıfırdan büyük olmalı.'), surum: surumSemasi,
  birlesmeOpNo: KIMLIK.nullable().optional(),
  // Verilmezse kol üstün türünü alır.
  emirTuru: z.enum(ELLE_SECILEN_TURLER).optional(),
  // 3578: partinin elle seçilen rotası (ürünün, yürürlükte revizyonu olan). Verilmezse parti türün rotasını alır; rotası emrinkinden
  // farklıysa ayrı emir olarak açılır.
  rotaId: KIMLIK.optional(),
  ekAdimlar: z.array(ekAdimSemasi).max(AZAMI_ADIM, `Bir kola en çok ${AZAMI_ADIM} adım eklenir.`).optional(),
  lotlar: partiLotlari,
}).strict();
// 4282: partilere bölmede emrin bütün (üretilmemiş) adedi tek istekte 2-20 partiye dağıtılır; toplamı sahibi denetler.
export const AZAMI_DAGITIM_PARTISI = 20;
export const partilereDagitGovdesi = z.object({
  surum: surumSemasi,
  partiler: z.array(z.object({
    adet: z.number().int('Adet tam sayı olmalı.').positive('Adet sıfırdan büyük olmalı.').max(TAM_SAYI_UST),
    // Verilmezse parti ana emrin türünü alır.
    emirTuru: z.enum(ELLE_SECILEN_TURLER).optional(),
    // 3578: partinin elle seçilen rotası; rotası emrinkinden farklıysa parti ayrı emir olarak açılır.
    rotaId: KIMLIK.optional(),
    // 4323 D3b: partinin teslimi; boşsa ana emrin teslimi (takvim satırına bağlıysa satırın termini).
    teslim: tarihSemasi.nullable().optional(),
    // 4323 D3b: siparişin teslim takvimi satırı; parti o satırın adedi kadardır, satıra ve terminine bağlanır.
    takvimId: KIMLIK.optional(),
    lotlar: partiLotlari,
  }).strict()).min(2, 'En az 2 parti girin.').max(AZAMI_DAGITIM_PARTISI, `En çok ${String(AZAMI_DAGITIM_PARTISI)} parti girilir.`),
}).strict();
export const bolmeLotOnerisiGovdesi = z.union([z.object({ dagit: partilereDagitGovdesi }).strict(), z.object({ bol: partiBolGovdesi }).strict()]);
export type BolmeLotOnerisiGovdesi = z.input<typeof bolmeLotOnerisiGovdesi>;
export const ekAdimGovdesi = ekAdimSemasi.extend({ surum: surumSemasi }).strict();

// Rotasız emir (B13, kullanıcı kararı 14.10.2026): malzemeli emir rota seçmeden açılır, adımları sonradan Reçete ve Rota'da eklenir.
// Açılış "Rotasız üretim emri" ayarına bağlıdır.
// Takvimde olmayan gün (ör. 2026-13-45) alan adıyla 400 döner; veritabanının genel tarih hatasına düşmez.
const gunMetni = (ad: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${ad} YYYY-AA-GG olmalı.`)
  .refine((d) => tarihSemasi.safeParse(d).success, `${ad} takvimde olmayan bir gün.`);
export const rotasizEmirGovdesi = z.object({
  malzemeNo: KIMLIK,
  adet: z.number().int('Adet tam sayı olmalı.').positive('Adet sıfırdan büyük olmalı.').max(TAM_SAYI_UST),
  teslim: gunMetni('Teslim').nullable(),
  oncelik: z.number().int().min(1, 'Öncelik 1-4 olmalı.').max(4, 'Öncelik 1-4 olmalı.').optional(),
  baslangic: gunMetni('Başlangıç').nullish(),
  aciklama: z.string().trim().max(300, 'Açıklama en çok 300 karakter.').nullish(),
  taslak: z.boolean().optional(),
  emirTuru: z.enum(ELLE_SECILEN_TURLER).optional(),
  projeId: KIMLIK.nullish(),
  // Projenin siparişindeki onaylı, aynı malzemeli satır (176 a); verilirse proje zorunludur.
  siparisSatiriId: KIMLIK.nullish(),
  // 3244 b: satırın üretim çeşidi partisi; verilirse emrin türü partinin türüdür. Teslim boşsa satırın termini olur ve ona bağlanır.
  siparisPartiId: KIMLIK.nullish(),
  // 3438 a: kart yürürlükteki revizyon değilse ve emir sipariş kalemine bağlı değilse zorunlu (sunucu denetler).
  eskiRevizyonGerekcesi: z.string().trim().max(300, 'Gerekçe en çok 300 karakter.').nullish(),
  // 3755: emre sabitlenecek parça (çizim) revizyonu; verilmezse kartın yayındaki çizimi.
  parcaCizimRevizyonId: KIMLIK.nullish(),
}).strict();
export const rotasizEmirCevabi = z.object({ uretimEmriId: KIMLIK, uyarilar: z.array(z.string()).optional() });

// E-1, 224: emir açma ekranlarının (rotasız emir, Emre kopyala) proje ve sipariş satırı seçenekleri. Satırlar sunucunun bağlayacağı
// satırlardır (projenin onaylı siparişi, aynı malzeme). Tek satırlı projede seçim gerekmez, sunucu bağlar; birden çoksa seçilir. Fiyat yok.
export const acilisSecenekleriSorgusu = z.object({ malzemeNo: z.coerce.number<number>().int().positive(), emirTuru: z.enum(ELLE_SECILEN_TURLER).optional() });
// 3438 a: açılacak kartın revizyonu ve ailenin yürürlükteki kartı; kart revizyon ailesinde değilse null.
export const emirRevizyonuSemasi = z.object({
  etiket: z.string().nullable(), yururlukte: z.boolean(), yururluktekiNo: KIMLIK, yururluktekiKodu: z.string(), yururluktekiEtiketi: z.string().nullable(),
});
export type EmirRevizyonu = z.output<typeof emirRevizyonuSemasi>;
export const acilisSecenekleriCevabi = z.object({
  projeZorunlu: z.boolean(),
  // İsteğe bağlı: sunucu her zaman yazar (eski istemci ve testler alanı bilmez).
  revizyon: emirRevizyonuSemasi.nullable().optional(),
  // "Rotasız üretim emri" ayarı (B13, B-2500-6): kapalıyken ekran rotasız emir yolunu sunmaz; açma ucu yine kendisi denetler.
  rotasizAcik: z.boolean(),
  projeler: z.array(z.object({
    id: KIMLIK, kod: z.string(), ad: z.string(),
    // 4483: seçim özetinde ve aramada görünür; projenin ilk siparişinin firması, siparişi yoksa null. İsteğe bağlı: sunucu her zaman yazar.
    firmaAd: z.string().nullable().optional(),
    satirlar: z.array(z.object({
      id: KIMLIK, siparisNo: z.string(), satirNo: z.number().int(), adet: z.string(), termin: z.string().nullable(),
      // 4483: müşterinin kendi sipariş numarası; girilmediyse null. İsteğe bağlı: sunucu her zaman yazar.
      musteriSiparisNo: z.string().nullable().optional(),
      // Satır için açık (iptal olmayan) emirlerin adet toplamı; öneri kalan adedi bundan hesaplar. İsteğe bağlı: sunucu her zaman yazar.
      acikEmirAdedi: z.string().optional(),
      // 3244 b: satırın üretim çeşidi partileri; boşsa satır tek seri partidir. İsteğe bağlı: sunucu her zaman yazar.
      partiler: z.array(z.object({ id: KIMLIK, emirTuru: z.enum(EMIR_TURLERI), adet: z.string() })).optional(),
    })),
  })),
});
export type AcilisSecenekleri = z.output<typeof acilisSecenekleriCevabi>;

const adimBileseni = z.object({
  malzemeId: KIMLIK,
  miktar: z.number().min(0.0001, 'Miktar en az 0,0001 olmalı.').max(1_000_000),
  fireYuzde: z.number().min(0, 'Fire yüzde 0-100 olmalı.').max(100, 'Fire yüzde 0-100 olmalı.'),
}).strict();
const rotasizAdimAlanlari = {
  ad: metin(80, 'Adım adı zorunlu.'),
  operasyonTipiId: KIMLIK,
  kaynak: z.object({ tur: z.enum(IS_EMRI_KAYNAK_TURLERI), id: KIMLIK }).nullable(),
  ayarSuresiDk: ondalikMetinSemasi.nullable(),
  birimSureDk: ondalikMetinSemasi.nullable(),
  terminGun: z.number().int().min(1).max(365).nullable(),
  aciklama: z.string().trim().max(300).nullish().transform((d) => (d ? d : null)),
  bilesenler: z.array(adimBileseni).max(50, 'Bir adımda en çok 50 bileşen olur.').optional(),
};
// oncekiOpNo: hangi adımdan sonra girdiği (null: emrin başı). Yer ve op numarası kuralı kola konan adımınkiyle aynıdır.
export const rotasizAdimEkleGovdesi = z.object({ oncekiOpNo: KIMLIK.nullable(), opNo: KIMLIK, ...rotasizAdimAlanlari, surum: surumSemasi }).strict();
// Verilmeyen alan kalır; bilesenler verilirse listenin tamamının yerine geçer.
export const rotasizAdimDuzenleGovdesi = z.object({
  opNo: KIMLIK,
  ad: rotasizAdimAlanlari.ad.optional(),
  operasyonTipiId: KIMLIK.optional(),
  kaynak: rotasizAdimAlanlari.kaynak.optional(),
  ayarSuresiDk: rotasizAdimAlanlari.ayarSuresiDk.optional(),
  birimSureDk: rotasizAdimAlanlari.birimSureDk.optional(),
  terminGun: rotasizAdimAlanlari.terminGun.optional(),
  aciklama: z.string().trim().max(300).nullable().optional(),
  bilesenler: rotasizAdimAlanlari.bilesenler,
  surum: surumSemasi,
}).strict();
export const rotasizAdimSilGovdesi = z.object({ opNo: KIMLIK, surum: surumSemasi }).strict();
export const ekAdimKaldirGovdesi = z.object({ opNo: KIMLIK, surum: surumSemasi }).strict();
// null: birleşme planı kalkar, kol üstün kalan adımlarını yeniden taşır.
export const birlesmePlaniGovdesi = z.object({ birlesmeOpNo: KIMLIK.nullable(), surum: surumSemasi }).strict();
// Kaynak parti kapanır (iptal), adedi bu emre eklenir; iki sürüm de denetlenir.
export const partiBirlestirGovdesi = z.object({ kaynakEmirId: KIMLIK, surum: surumSemasi, kaynakSurum: surumSemasi }).strict();

const fasonAdedi = (ad: string) => z.number().int(`${ad} tam sayı olmalı.`).nonnegative(`${ad} eksi olamaz.`).max(AZAMI_SAYIM);
// Malzeme · Teslim panelindeki "Fasona gönder" bölümü (kart #97): okutulan emrin sıradaki fason iş emri; sırada fason yoksa null.
// gonderilebilir: adıma giren adet (ilk adımda emrin adedi); toplam gönderim bunu aşamaz.
export const siradakiFasonCevabi = z.object({
  fason: z.object({
    uretimEmriId: KIMLIK, emirNo: z.string(), isEmriId: KIMLIK, opNo: z.number().int(), ad: z.string(), firma: z.string().nullable(),
    // 2874: sıradaki fason adımın firması seçilmedi; gönderim satın alma firmayı seçince açılır. İsteğe bağlı: sunucu her zaman yazar.
    firmaBekleniyor: z.boolean().optional(),
    gonderilen: z.number().int().nonnegative(), donenSaglam: z.number().int().nonnegative(), donenHurda: z.number().int().nonnegative(),
    gonderilebilir: z.number().int(),
    // 4657: gidiş açılmıyorsa nedeni (öncül başlamadı, sayılmış sağlam yok, firma bekleniyor); açıksa null. İsteğe bağlı: eski sunucu yazmaz.
    engel: z.string().nullable().optional(),
  }).nullable(),
});
// 4560: engelOnayi taşıyan gidiş (Üretim akışı fason satırı) gönderilebilir adedi Uyarıyla geç'te aşabilir: false'ta 409 `elleEngelleri`,
// true'da yazılır. Alanı taşımayan istek (Fasona gönder penceresi) bugünkü gibi aşımda durur.
export const fasonGidisGovdesi = z.object({
  adet: fasonAdedi('Gönderilen adet').positive('Gönderilen adet sıfırdan büyük olmalı.'), engelOnayi: z.boolean().optional(),
  // 4668 D1: Üretim akışında firması seçilmemiş adımın firması gidişle aynı işlemde yazılır; işaretsiz tedarikçi fasonIsaretle ile işaretlenir.
  firmaId: KIMLIK.optional(), fasonIsaretle: z.boolean().optional(),
}).strict();
// 4669: adımın bir kısmı fasona: aynı işlemde bu adımdan kol ayrılır (sonraki adımda ana emre katılır) ve kolun bu adımı firmaya alınır.
export const kismiFasonGovdesi = z.object({
  adet: z.number().int().positive('Fasona gidecek adet sıfırdan büyük olmalı.'), firmaId: KIMLIK,
  terminGun: z.number().int().min(1).max(365).nullable().optional(), fasonIsaretle: z.boolean().optional(), surum: surumSemasi,
}).strict();
export const kismiFasonCevabi = z.object({ emir: z.lazy(() => adimliEmirAyrintisi), altEmirId: KIMLIK });
// 4410: fazla yazılmış fason gidişinin ters kaydı. dogruAdet kayıtlı (net) adetten küçüktür (0 = gidişin tamamı); fark ters satırdır.
// hedefKonumId fazla parçanın döneceği stok konumu; verilmezse önceki adımın istasyonu. eksiOnay firmada parça yoksa stok eksi onayıdır.
export const fasonGidisDuzeltParametresi = isEmriParametresi.extend({ hareketId: yolKimligi });
export const fasonGidisDuzeltGovdesi = z.object({
  dogruAdet: fasonAdedi('Doğru adet'),
  hedefKonumId: KIMLIK.nullable().optional(),
  gerekce: z.string().trim().min(3, 'Düzeltme nedeni en az 3 harf olmalı.').max(200, 'Düzeltme nedeni en çok 200 harf olur.'),
  eksiOnay: z.boolean().optional(),
}).strict();
// uyarilar: yazıldı ama bakılması gereken (çıkmış sevkiyat kalemi gibi); boş liste uyarı yok demektir.
export const fasonGidisDuzeltCevabi = z.object({ emir: z.lazy(() => adimliEmirAyrintisi), tersHareketId: KIMLIK, net: z.number().int().nonnegative(), uyarilar: z.array(z.string()) });

const kodluKayit = z.object({ id: KIMLIK, kod: z.string().nullable(), ad: z.string() });
export const isEmriKaynagi = z.object({
  tur: z.enum(IS_EMRI_KAYNAK_TURLERI), id: KIMLIK, kod: z.string().nullable(), ad: z.string(),
});

export const parcaRevizyonuSemasi = z.object({ kod: z.string().nullable(), belgeId: KIMLIK, revizyonId: KIMLIK });
export type ParcaRevizyonu = z.output<typeof parcaRevizyonuSemasi>;
// 3755: ayrıntıdaki uyarılar. yeniRevizyon: kartta emirdekinden başka revizyon yayında ("Rev 01"); secimGerekli: açık emirde revizyon boş ve
// kartın seçilebilir çizim revizyonu var.
export const parcaRevizyonuDurumuSemasi = z.object({ yeniRevizyon: z.string().nullable(), secimGerekli: z.boolean() });
export type ParcaRevizyonuDurumu = z.output<typeof parcaRevizyonuDurumuSemasi>;
// Emir açma ve seçim penceresinin listesi: kartın çiziminin yayına girmiş revizyonları (en yenisi önde); çizimsiz kartta boş.
// Kod gösterim kuralıyladır ("R01" -> "01"). rotaCizimRevizyonId: rota yürürlüğe alındığı anda yayında olan çizim revizyonu (sorguda rota
// verildiyse); rotaUyarisi: bu revizyon seçilirse açılışta dönecek uyarı (engel değil), yoksa null.
export const parcaRevizyonlariSorgusu = z.object({ malzemeNo: z.coerce.number<number>().int().positive(), rotaRevizyonId: z.coerce.number<number>().int().positive().optional(), emirId: z.coerce.number<number>().int().positive().optional() });
// 4945: emrin sabit çiziminden sonra kartta yayınlanan çizim. ayniKod: iki çizimin revizyon kodu aynı (antette kod yok); geri: eski revizyon
// yeniden yayınlandı. Yalnız sorguda emir verildiyse yazılır; değişiklik yoksa null.
export const yeniCizimSemasi = z.object({ kod: z.string().nullable(), yayinlandi: zamanSemasi, ayniKod: z.boolean(), geri: z.boolean() });
export type YeniCizim = z.output<typeof yeniCizimSemasi>;
export const parcaRevizyonlariCevabi = z.object({
  cizim: z.object({ belgeId: KIMLIK, ad: z.string() }).nullable(),
  revizyonlar: z.array(z.object({ revizyonId: KIMLIK, kod: z.string().nullable(), durum: z.enum(['yayinda', 'eski']), yayinlandi: zamanSemasi, rotaUyarisi: z.string().nullable() })),
  varsayilanRevizyonId: KIMLIK.nullable(),
  rotaCizimRevizyonId: KIMLIK.nullable(),
  rotaHarfi: z.string().nullable(),
  yeniCizim: yeniCizimSemasi.nullable().optional(),
});
export type ParcaRevizyonlariCevabi = z.output<typeof parcaRevizyonlariCevabi>;
export const parcaRevizyonuSecGovdesi = z.object({ revizyonId: KIMLIK, surum: surumSemasi }).strict();

export const adimliEmirOzeti = z.object({
  id: KIMLIK,
  emirNo: z.string(),
  // İş emirli emirde ürün malzeme kartıdır (no); arşivdeki eski emirde null, kod ve ad emrin metnidir.
  urun: z.object({ id: KIMLIK.nullable(), kod: z.string(), ad: z.string() }),
  // 4282: partilere dağıtılmış ana emir (üst kayıt) 0 adetli olabilir.
  adet: z.number().int().nonnegative(),
  oncelik: z.number().int().min(1).max(4),
  baslangic: tarihSemasi.nullable(),
  teslim: tarihSemasi.nullable(),
  durum: emirDurumu,
  arsiv: z.boolean(),
  // Bölme ağacı: bölünmemiş emirde üst ve sıra boştur; alt partiler iptal (birleşmiş) olmayan doğrudan alt emirlerdir.
  // birlestigiEmirId: birleştirilip kapanan (iptal) partinin katıldığı emir; diğerlerinde boş.
  // Alan isteğe bağlıdır: sunucu her zaman yazar, bölmeden önce yazılmış istemci verisi de geçerli kalır.
  parti: z.object({
    ustEmirId: KIMLIK.nullable(), bolunmeSira: z.number().int().positive().nullable(), altEmirIdleri: z.array(KIMLIK), birlestigiEmirId: KIMLIK.nullable(),
    // Kolun üste katıldığı ya da katılacağı adımın op numarası; kol olmayan emirde ve planı olmayan açık kolda null.
    birlesmeOpNo: KIMLIK.nullable().optional(),
  }).optional(),
  kaynakRotaRevizyonId: KIMLIK.nullable(),
  // 3755: emre sabitlenen parça (çizim) revizyonu; seçilmemiş emirde null ("Rev —"). Kod Belge Merkezi'nin koduyla kopyalanır (antetsiz ve
  // kart revizyonsuz çizimde null olabilir). İsteğe bağlı: sunucu her zaman yazar.
  parcaRevizyonu: parcaRevizyonuSemasi.nullable().optional(),
  // İsteğe bağlı: sunucu her zaman yazar; arşivdeki eski emir 'seri'dir.
  emirTuru: z.enum(EMIR_TURLERI).optional(),
  // İsteğe bağlı: sunucu her zaman yazar; projesiz emirde null.
  projeId: KIMLIK.nullable().optional(),
  // İsteğe bağlı: sunucu her zaman yazar; sipariş satırına bağlı olmayan emirde null.
  siparisSatiriId: KIMLIK.nullable().optional(),
  // 4549 D4: SmartES'in yönettiği emir; içeriği yalnız senkron değiştirir, ekran düzenlemeyi göstermez. CORE'a devralınan emirde false. İsteğe bağlı: sunucu her zaman yazar.
  smartesKaynakli: z.boolean().optional(),
  // 3244 b: teslim satırın terminine bağlı mı (bağlı ve başlamamış emirde termin kayınca teslim de kayar); emrin açıldığı parti.
  // İsteğe bağlı: sunucu her zaman yazar.
  teslimBagli: z.boolean().optional(),
  siparisPartiId: KIMLIK.nullable().optional(),
  // 4323 D4b: partinin bağlı olduğu sipariş teslim takvimi satırı (proje "Siparişler" kartı partiyi satırın altında gösterir). İsteğe bağlı.
  siparisTakvimId: KIMLIK.nullable().optional(),
  // 3272-2 a: siparişten rotasız açılmış emir rotasının yürürlüğe girmesini bekler; adımı yoktur, planlanmaz. İsteğe bağlı: sunucu her zaman yazar.
  rotaBekliyor: z.boolean().optional(),
  // 4384: partilere dağıtılmış ana emir (üst kayıt) üretmez, adımları partilerde yürür; listeler onu "0 adetli" emir gibi değil, partileriyle
  // gösterir (partiler parti.ustEmirId ile bağlanır). partiOzeti: partileri (iptal ve birleşip kapananlar sayılmaz) ve adetleri toplamı; üst
  // kayıt değilse null. İsteğe bağlı: sunucu her zaman yazar, bu alanlardan önce yazılmış istemci verisi geçerli kalır.
  ustKayit: z.boolean().optional(),
  partiOzeti: z.object({ parti: z.number().int().nonnegative(), adet: z.number().int().nonnegative() }).nullable().optional(),
  adimSayisi: z.number().int().nonnegative(),
  tamamAdim: z.number().int().nonnegative(),
  // Bitmemiş ilk iş emri; hepsi bitmişse ya da emir iş emirsizse null.
  siradaki: z.object({
    id: KIMLIK, opNo: z.number().int(), ad: z.string(), durum: isEmriDurumu,
    kaynak: isEmriKaynagi.nullable(), istasyon: kodluKayit.nullable(),
  }).nullable(),
  aciklama: z.string().nullable(),
  acilma: zamanSemasi,
  surum: surumSemasi,
});

export const isEmriSemasi = z.object({
  id: KIMLIK,
  opNo: z.number().int(),
  sira: z.number().int(),
  tip: z.object({ id: KIMLIK, ad: z.string(), kod: z.string() }),
  ad: z.string(),
  // İsteğe bağlı: sunucu her zaman yazar, bu alandan önce yazılmış istemci verisi geçerli kalır.
  tur: z.enum(IS_EMRI_TURLERI).optional(),
  ekAciklama: z.string().nullable().optional(),
  // 2874: fason adım, firması henüz seçilmedi (kaynak boş). İsteğe bağlı: sunucu her zaman yazar.
  fasonFirmasiz: z.boolean().optional(),
  // 4298: rotadan gelen dış kontrol adımı (GKK ya da kaynağında muayene; kaynaksız, Kalite kararıyla kapanır). İsteğe bağlı: sunucu her zaman yazar.
  kontrolDisi: z.boolean().optional(),
  // 4360: rotadaki fason türü (dış üretim ya da dış muayene); boş = dış üretim, yalnız fasonda okunur. İsteğe bağlı: sunucu her zaman yazar.
  fasonTuru: z.enum(FASON_TURLERI).nullable().optional(),
  // 4477: rotadan kopyalanan dönüş kontrolü (boş = GKK) ve kontrol beklemesi (gün); 'karantina' emirde GKK kararının kabul toplamı. İsteğe bağlı.
  donusKontrolu: z.enum(DONUS_KONTROLLERI).nullable().optional(),
  kontrolBeklemeGun: z.number().int().nullable().optional(),
  // 5526: rotadan kopyalanan kaynağında muayene tanımı; yoksa adım eski düzendedir. İsteğe bağlı: sunucu her zaman yazar.
  muayene: muayeneTanimiSemasi.nullable().optional(),
  gkkKabulAdet: z.number().int().nullable().optional(),
  // 4477: fasonun dönüşü karantinaya girer ve GKK kararıyla ilerler ('karantina' emir, dış kontrol ardılı yok). İsteğe bağlı: sunucu her zaman yazar.
  karantinaGkk: z.boolean().optional(),
  kaynak: isEmriKaynagi.nullable(),
  istasyon: kodluKayit.nullable(),
  ayarSuresiDk: ondalikMetinSemasi.nullable(),
  birimSureDk: ondalikMetinSemasi.nullable(),
  // Yalnız fasonda: takvim günü.
  terminGun: z.number().int().nullable(),
  // 4366 a: adımdan sonraki bekleme (dk; rotadan kopya); ardıl adım bekler, tezgâh boştur. İsteğe bağlı: sunucu her zaman yazar.
  beklemeDk: ondalikMetinSemasi.nullable().optional(),
  // 4366 a: bekleyen adımın öncül beklemesi sürüyorsa bitiş anı; bitti ya da yoksa null. İsteğe bağlı: sunucu her zaman yazar.
  beklemeBitisi: zamanSemasi.nullable().optional(),
  bagimlilik: z.enum(BAGIMLILIKLAR),
  devirAdedi: z.number().int().nullable(),
  talimatSurumu: z.number().int().nullable(),
  durum: isEmriDurumu,
  baslama: zamanSemasi.nullable(),
  bitis: zamanSemasi.nullable(),
  saglamAdet: z.number().int().nonnegative().nullable(),
  bilesenler: z.array(z.object({ malzeme: kodluKayit, miktar: ondalikMetinSemasi, fireYuzde: ondalikMetinSemasi })),
  adaylar: z.array(z.object({ kaynak: isEmriKaynagi, ayarSuresiDk: ondalikMetinSemasi.nullable(), birimSureDk: ondalikMetinSemasi.nullable() })),
  // 4659: canlı plandaki yerleşimin makinesi ya da kişisi (salt okunur); null plana yerleşmemiş. Alan yoksa plan okunamadı.
  planlanan: isEmriKaynagi.nullable().optional(),
  // 4669: planda bölünmüş işin payları (en az iki; salt okunur, düzenleme planda). Alan yoksa iş bölünmemiş ya da plan okunamadı.
  // 5657: payların kendi saatleri; bu alanlardan önce yazılmış cevapta yoktur.
  planPaylari: z.array(z.object({
    kaynak: isEmriKaynagi, adet: z.number().int().positive(), baslangic: zamanSemasi.optional(), bitis: zamanSemasi.optional(),
  })).min(2).optional(),
  // 5657: canlı plandaki başlangıç ve bitiş (salt okunur; bölünmüş işte payların ilki ve sonu); null plana yerleşmemiş, alan yoksa plan okunamadı.
  // Plana yazılmayan dış işte (fason, dış kontrol) başlangıç planlanan gidiş, bitiş yalnız emrin sonundaki dış işin dönüşüdür; bilinmiyorsa null.
  planBaslangic: zamanSemasi.nullable().optional(),
  planBitis: zamanSemasi.nullable().optional(),
  // Yalnız fason iş emrinde; gidiş ve dönüşler sırayla.
  fason: z.object({
    gonderilen: z.number().int().nonnegative(),
    donenSaglam: z.number().int().nonnegative(),
    donenHurda: z.number().int().nonnegative(),
    hareketler: z.array(z.object({
      // 4410: ters satırın adedi eksidir; tersHareketId düzelttiği gidiş, gerekce nedeni. İsteğe bağlı: sunucu her zaman yazar.
      id: KIMLIK, kaynak: z.enum(['hareket', 'aktarim']).optional(), yon: z.enum(FASON_YONLERI), adet: z.number().int(), hurdaAdet: z.number().int().nonnegative().nullable(),
      kisi: adliKayit, zaman: zamanSemasi, tersHareketId: KIMLIK.nullable().optional(), gerekce: z.string().nullable().optional(),
    })),
    // 4827: gönderilebilenden fazla giden ve dönüşte fazla bildirilen parça; yalnız varken gelir.
    gidisFazlasi: fasonGidisFazlasi.optional(), donusFazlasi: fazlaOzeti.optional(),
  }).nullable(),
  // Önceki adıma göre işlenmemiş (artı) ya da önceki adımda eksi kalan (eksi) adet; anlamı acikAdimSemasi.eksik ile aynı. İsteğe bağlı: sunucu her zaman yazar.
  eksik: z.number().int().nullable().optional(),
  // 4695 D5: adımın sayılanı (sağlam, karar bekleyen, hurda, hatalı) adıma gireni aşıyorsa ikisi; aşmıyorsa ya da giren bilinmiyorsa null.
  // İlk adımda giren, emre teslim alınan hammaddedir. Sayımdan hesaplanır, düzeltilince kalkar. İsteğe bağlı: sunucu her zaman yazar.
  girenAsimi: z.object({ giren: z.number().int(), sayilan: z.number().int() }).nullable().optional(),
  // Emirde üretim yerinin son değişimi (kim, ne zaman, hangi yere); hiç değişmediyse null. İsteğe bağlı: sunucu her zaman yazar.
  uretimYeriDegisimi: z.object({ yer: z.enum(URETIM_YERLERI), kisi: adliKayit, zaman: zamanSemasi }).nullable().optional(),
  // İlk parça kararı beklenen sağlam sayım (327 a, 744 a); sağlama girmez, ayrı gösterilir. İsteğe bağlı: sunucu her zaman yazar.
  kararBekliyor: z.number().int().nonnegative().optional(),
  // 4626: adımın net sayımı (düzeltme dahil) ve girilmiş hatalı kaydı toplamı; liste açılımı adım başına sağlam, hurda ve hatalı yazar.
  // Sayımı ve hatalı kaydı olmayan adımda null (sıfır uydurulmaz). İsteğe bağlı: sunucu her zaman yazar.
  // 4694: kalitede, hatalının kararı verilmemiş kısmıdır; sonraki adımların hedefinde yoktur, kararla katılır ya da düşer.
  sayim: z.object({
    saglam: z.number().int(), hurda: z.number().int(), red: z.number().int(), hatali: z.number().int().nonnegative(), kalitede: z.number().int().nonnegative().optional(),
  }).nullable().optional(),
  // Çok katmanlı emirde alt parçanın adımı (1476): dal adı ("K1"), alt parça ve kendi rotasındaki op no; kök adımında ya da tek
  // katmanlı emirde null. İsteğe bağlı: sunucu her zaman yazar.
  dal: z.object({ ad: z.string(), malzeme: kodluKayit, kaynakOpNo: z.number().int().nullable() }).nullable().optional(),
  // 4669: bu adımın bir kısmı fasona ayrılırsa kolun ana emre katıldığı adım (adımdan adet alan ilk adım; dallı rotada sıradaki adım
  // olmayabilir). Son adımda null. İsteğe bağlı: sunucu her zaman yazar.
  kismiKatilimOpNo: z.number().int().nullable().optional(),
  // K21 a: adım alt parça bitmeden de başlar (626 a); bu adıma giren ve son adımı bitmemiş alt parça dalları uyarı olarak gösterilir.
  // Bitmiş adımda boştur. İsteğe bağlı: sunucu her zaman yazar.
  eksikAltParcalar: z.array(z.object({ ad: z.string(), malzeme: kodluKayit })).optional(),
  // 4219 D2: adımın sayımı SmartES'ten gelir (anahtar açık, makinesi SmartES'te); geçmiş giriş bu adımda durur. Yalnız bekleyen adımda
  // hesaplanır. İsteğe bağlı: sunucu her zaman yazar.
  smartesSahibi: z.boolean().optional(),
  // 4607 a: SmartES emrinde adım SmartES satırına bağlı (sayımı SmartES'ten gelir, CORE'da salt okunur); bağsız adım CORE'da sayılır.
  // İsteğe bağlı: sunucu her zaman yazar.
  smartesBagli: z.boolean().optional(),
  // 3455-1: adım terminalde değil geçmiş girişle bitti. Girilmeyen tarih ve operatör null (iş emrinin zamanı emrin genel aralığından
  // dolmuştur); geri alınan giriş görünmez. İsteğe bağlı: sunucu her zaman yazar.
  gecmisGiris: z.object({
    giren: adliKayit, zaman: zamanSemasi, stokYazildi: z.boolean(), operator: adliKayit.nullable(), baslama: tarihSemasi.nullable(), bitis: tarihSemasi.nullable(),
    hurda: z.number().int().nonnegative().optional(), hurdaNedeni: adliKayit.nullable().optional(),
  }).nullable().optional(),
});

export const dagitilmamisTakvimSemasi = z.object({ ilkTermin: tarihSemasi, ilkAdet: z.number().positive(), satirSayisi: z.number().int().min(2) });
export type DagitilmamisTakvimBilgisi = z.output<typeof dagitilmamisTakvimSemasi>;

// 4710: düzenleme alanlarının kilit nedeni; null alan açıktır. Gösterge içindir, asıl denetim yazma uçlarındadır. "hepsi" bütün alanları kilitler.
const kilitNedeni = z.string().nullable();
export const emirKilitleriSemasi = z.object({
  hepsi: kilitNedeni, teslim: kilitNedeni, oncelik: kilitNedeni,
  isEmirleri: z.array(z.object({ opNo: z.number().int(), is: kilitNedeni, tur: kilitNedeni, makine: kilitNedeni, adaylar: kilitNedeni })),
});

export const adimliEmirAyrintisi = adimliEmirOzeti.extend({
  isEmirleri: z.array(isEmriSemasi),
  // Arşivdeki eski emrin özgün bilgisi; iş emirli emirde null.
  eski: z.object({
    durum: z.string(), istasyon: kodluKayit.nullable(), baslama: zamanSemasi.nullable(), bitis: zamanSemasi.nullable(),
    saglamAdet: z.number().int().nullable(),
  }).nullable(),
  // 1045 b, 1064: bütün parçası hurda ya da red olan emir durur, yeniden başlamaz; eksik adet için planlama yeni emir açar. Sunucu her
  // ayrıntıda doldurur; isteğe bağlılığı yalnız bu alanı bilmeyen öteki modüllerin test verisi içindir.
  hataliDurdu: z.boolean().optional(),
  // 5326: duran emirde, bitmiş adımdan çıkıp sıradaki (parçası gelmeyecek) adımı bekleyen yarı mamul; dallı rotada öteki dalın parçasıdır.
  birlesmeBekleyen: z.array(z.object({ opNo: z.number().int(), ad: z.string(), adet: z.number().int().positive() })).optional(),
  // 3755: isteğe bağlı; sunucu her ayrıntıda doldurur.
  parcaRevizyonuDurumu: parcaRevizyonuDurumuSemasi.optional(),
  // 3809: fason adımının kontrol adımı (GKK ya da kaynağında muayene) tip eksikliğinden konamadıysa uyarı cümleleri; isteğe bağlı.
  kontrolUyarilari: z.array(z.string()).optional(),
  // 4309 D2: seviyede patlatılan emrin kesilen parçası için açılan emir hangi emri, hangi düğümde besliyor (beslenen emir silindiyse emir
  // null, düğüm iz olarak kalır; bağsız emirde null) ve bu emri besleyen alt parça emirleri. İsteğe bağlı; sunucu her ayrıntıda doldurur.
  besleme: z.object({ emir: z.object({ id: z.number().int(), emirNo: z.string() }).nullable(), dugum: z.string() }).nullable().optional(),
  altParcaEmirleri: z.array(z.object({ id: z.number().int(), emirNo: z.string(), durum: z.string(), dugum: z.string() })).optional(),
  // 4371 madde 1: kalemin 2+ satırlı teslim takvimi bu emirde dağıtılmadıysa ilk teslim satırı (en erken termin) ve satır sayısı; dağıtılmış,
  // takvimsiz, iptal ya da bitmiş emirde null. İsteğe bağlı; sunucu her ayrıntıda doldurur.
  dagitilmamisTakvim: dagitilmamisTakvimSemasi.nullable().optional(),
  // 5819: emrin bağlı olduğu müşteri siparişi ve bugünkü durumu; bağsız emirde null. İsteğe bağlı: yalnız emir sayfasının okuması doldurur.
  // iadeKalemi: emir, siparişin bu kaleminden müşteriden dönenin yerine açılmıştır (5818).
  bagliSiparis: z.object({ no: z.string(), durum: z.enum(['taslak', 'onayli', 'kapandi', 'iptal']), iadeKalemi: z.number().int().optional() }).nullable().optional(),
  // İsteğe bağlı; sunucu her ayrıntıda doldurur.
  kilitler: emirKilitleriSemasi.optional(),
});

export const adimliListeCevabi = z.object({ emirler: z.array(adimliEmirOzeti) });
// Ana sayfa kartları: arşiv dışı iş emirli emirlerin görünen duruma göre sayısı, listeyi taşımadan. Açık: taslak, planlı ya da başladı.
// Geciken: açık ve teslimi bugünden (tesis günü) önce; teslimsiz emir gecikmiş sayılmaz.
export const adimliOzetCevabi = z.object({
  taslak: z.number().int(), planli: z.number().int(), basladi: z.number().int(), acik: z.number().int(), geciken: z.number().int(), biten: z.number().int(),
});
export const adimliBitenlerCevabi = listeCevapSemasi(adimliEmirOzeti);
export const adimliEmirCevabi = z.object({ emir: adimliEmirAyrintisi });

// 3455-1: geçmiş giriş. Adımlar, emrin bitmiş adımlarından sonra gelen ardışık bekleyen adımlardır, sırayla; son adım girilmez.
// Emrin genel aralığı (baslama, bitis) girilmeyen adım tarihini doldurur. Hurda varsa nedeni zorunludur, yoksa boştur.
// stokaYaz (3455-S1 c): kişi her girişte seçer; yazılmazsa sayım stoğa hareket yazmaz.
export const gecmisGirisAdimi = z.object({
  opNo: z.number().int().positive(),
  baslama: tarihSemasi.nullable(),
  bitis: tarihSemasi.nullable(),
  saglam: z.number().int('Adet tam sayı olmalı.').nonnegative('Adet eksi olamaz.').max(TAM_SAYI_UST),
  hurda: z.number().int('Adet tam sayı olmalı.').nonnegative('Adet eksi olamaz.').max(TAM_SAYI_UST),
  hurdaNedeniId: KIMLIK.nullable(),
  operatorId: KIMLIK.nullable(),
}).strict();
// 4322 a: telafi emri. Kaynak kök emirdir (Risk x4); önerilen = hurda + red - fazla - iptal olmayan önceki telafiler, eksiye inmez.
// 4923: hurda ve red net sayımdan ve fason dönüşünden gelir; fazla, hurdanın yerine zaten üretilmiş adettir (yalnız biten emirde, süren emirde 0).
// Önerilenden fazla adet "Uyarıyla geç"tir: fazlaOnay olmadan 409, onayla geçer ve denetimde iz kalır.
export const telafiDurumuCevabi = z.object({
  kaynak: z.object({ id: z.number().int(), emirNo: z.string() }),
  hurda: z.number().int(), red: z.number().int(), fazla: z.number().int(), onceki: z.number().int(), onerilen: z.number().int(),
  // 4877: hurda ya da red kararı kurul imzasında bekleyen adet; öneriye girmez, imzalar tamamlanınca hurda ya da redde sayılır.
  kuruldaki: z.number().int(),
  teslim: tarihSemasi.nullable(),
  // Açılamıyorsa (kaynak iptal, arşiv ya da rotasız) neden; açılabilir emirde null.
  engel: z.string().nullable(),
  telafiler: z.array(z.object({ id: z.number().int(), emirNo: z.string(), adet: z.number().int(), durum: z.string() })),
  // Kaynak kendisi telafi emriyse onun kaynağı (emir sayfasında "Telafi emri, kaynağı X"); değilse null.
  telafiKaynagi: z.object({ id: z.number().int(), emirNo: z.string() }).nullable(),
});
export const telafiAcGovdesi = z.object({
  adet: z.number().int().min(1, 'Adet en az 1 olmalı.').max(1_000_000),
  teslim: tarihSemasi.nullable(),
  fazlaOnay: z.boolean().prefault(false),
}).strict();
export const telafiAcCevabi = z.object({ uretimEmriId: z.number().int(), emirNo: z.string() });
export type TelafiDurumuCevabi = z.output<typeof telafiDurumuCevabi>;
export type TelafiAcYazimi = z.input<typeof telafiAcGovdesi>;
export type TelafiAcCevabi = z.output<typeof telafiAcCevabi>;

export const gecmisGirisGovdesi = z.object({
  surum: surumSemasi,
  baslama: tarihSemasi,
  bitis: tarihSemasi,
  stokaYaz: z.boolean(),
  adimlar: z.array(gecmisGirisAdimi).min(1, 'En az bir adım girin.').max(AZAMI_ADIM),
}).strict();
// Son girilen adımın girişi geri alınır; ondan sonraki adımlar hiç başlamamış olmalıdır.
export const gecmisGeriAlGovdesi = z.object({ surum: surumSemasi }).strict();
export const gecmisGirisCevabi = z.object({ emir: adimliEmirAyrintisi, uyari: z.string().nullable() });
export type GecmisGirisGirdisi = z.output<typeof gecmisGirisGovdesi>;
export type GecmisGirisAdimi = z.output<typeof gecmisGirisAdimi>;
export type GecmisGirisCevabi = z.output<typeof gecmisGirisCevabi>;

// 3429-3 G: sipariş kaleminin termini emrin tesliminden farklıysa öneri (kendiliğinden kaymayan emir: başlamış ya da elle teslimli).
// Planlayıcı Uygula (teslim termine yazılır) ya da Yoksay der; karar o termin ve o anki teslim için bir kez verilir.
export const terminOnerisi = z.object({
  emirId: z.number().int(), emirNo: z.string(), siparisSatiriId: z.number().int(), kalemSira: z.number().int(),
  teslim: tarihSemasi.nullable(), termin: tarihSemasi, baslamis: z.boolean(), surum: z.number().int(),
});
export type TerminOnerisi = z.output<typeof terminOnerisi>;
export const terminOnerisiCevabi = z.object({ oneri: terminOnerisi.nullable() });
export type TerminOnerisiCevabi = z.output<typeof terminOnerisiCevabi>;
export const terminOnerileriSorgusu = z.object({ siparisId: z.coerce.number().int().positive() }).strict();
export const terminOnerileriCevabi = z.object({ oneriler: z.array(terminOnerisi) });
export type TerminOnerileriCevabi = z.output<typeof terminOnerileriCevabi>;
export const terminKarariGovdesi = z.object({ surum: surumSemasi, termin: tarihSemasi }).strict();

// Sayım sınırı aşımı (647 a): adımın sayımı, önceki adımın o anki sağlamını aştığında yazılır ama iz bırakır. Satır, aşımı yapan
// sayımdır; adet sınırı geçen kısım, oncekiSaglam aşım anında önceki adımın sağlamıdır. Aşım yoksa liste boştur.
export const asimSemasi = z.object({
  sayimId: KIMLIK,
  isEmriId: KIMLIK,
  opNo: z.number().int().positive(),
  kisi: adliKayit,
  adet: z.number().int().positive(),
  oncekiSaglam: z.number().int().nonnegative(),
  zaman: zamanSemasi,
});
export const asimlarCevabi = z.object({ asimlar: z.array(asimSemasi) });

// Süreler dakikadır; ölçülemeyen değer (sayım yok, başlamamış, ayar yok) null döner.
export const sureOzetiCevabi = z.object({
  isEmriId: KIMLIK,
  baslama: zaman.nullable(),
  bitis: zaman.nullable(),
  saglam: z.number().int(),
  hurda: z.number().int(),
  hazirlikDk: z.number().nullable(),
  brutBirimDk: z.number().nullable(),
  netBirimDk: z.number().nullable(),
  tekliAraliklarDk: z.array(z.number()),
  tekliOrtalamaDk: z.number().nullable(),
});

// İş emirli emri (ayrıntı, refakat kartı) okuyabilen işlemlerden biri yeter; istemci düğmeyi buna göre gösterir.
export { ADIMLI_OKUMA_ISLEMLERI, EMRIN_HATALILARI_OKUMA, HATALI_OKUMA_ISLEMLERI };

// 100x150 refakat kartı: emir başına tek kart, tek QR. Adımda istasyon yoksa fason firmanın adı yazılır.
export const refakatKartiCevabi = z.object({
  emirId: KIMLIK,
  qr: z.string(),
  emirNo: z.string(),
  urun: z.object({ kod: z.string(), ad: z.string() }),
  // 2907 (2887 a): ürün kartının basım anındaki revizyon kodu (Çizim Merkezi'nin eşlediği değer); kodsuz kartta null. Ürünün yanında
  // değil ayrı alandır: stokun refakat listesi `urun` şeklini paylaşır, revizyonu taşımaz.
  revizyon: z.string().nullable(),
  adet: z.number().int().nonnegative(),
  teslim: tarihSemasi.nullable(),
  // Ana emirde üst emir ve sıra boştur.
  parti: z.object({ ustEmirNo: z.string().nullable(), bolunmeSira: z.number().int().positive().nullable() }),
  adimlar: z.array(z.object({ opNo: z.number().int(), ad: z.string(), yer: z.string().nullable(), fason: z.boolean() })),
});

// Hazırlık durdurucuları (120-122 a, denetim #14): eksik madde iş emrinin başlamasını durdurur. Çizim muaf tutulamaz (121 a);
// CNC kurulumu ve özel proses müdürün gerekçesiyle geçilir (264 a). Maddenin durumunu sahibi modül verir; vermeyen madde emirde aranmaz.
// Kalibrasyon başlatmada sorulmaz, yalnız ölçüm anında denetlenir (2131-1 c). Özel prosesin sahibi yok; matristen çıktı (2146-1 a).
// Uyaran maddeler (2146-1 a) eksikken de iş emri başlar; matris ve terminal yalnız uyarır.
// Paket yayını (2227, 2189-1 a): iş emri Üretim Hazırlık'ta yayınlanmadan terminalde başlamaz; reddi Arkon verir, matris yalnız gösterir.
export const DURDURAN_HAZIRLIK_MADDELERI = ['cnc', 'cizim', 'yayin'] as const;
// aparat ve olcu-aleti (2893-4 a): liste rota adımında, emir kopyalar; aparat Stok'tan, ölçü aleti Kalibrasyon'dan okunur.
// takim-hazirla (3199 D): plan işin içine özel takım değişimi koyduysa uyarır; durumu plan verir.
// 3948: operasyona özgü maddeler elle işaretlenir (çözücü "hazır değil" der, elle onay geçer) ve yalnız tanımdaki operasyon gruplarında gerekli sayılır.
export const OPERASYONA_OZGU_MADDELER = [
  'ayna', 'sifir-noktasi', 'kaynak-sarf', 'wps', 'banyo', 'kontrol-plani', 'sertifika', 'irsaliye',
  'markalama-icerik', 'markalama-program', 'kenar-sarti', 'el-aleti', 'depo-yeri', 'ambalaj', 'paket-etiketi',
] as const;
// Göçteki ad ve kısa adla aynıdır; ekranlar adı tanımdan (veriden) okur, bu liste yalnız tip gereği kodla tutulan adlar içindir.
export const OPERASYONA_OZGU_MADDE_ADI: Readonly<Record<(typeof OPERASYONA_OZGU_MADDELER)[number], { ad: string; kisa: string }>> = {
  ayna: { ad: 'Ayna / pens / bağlama hazır', kisa: 'Bağlama' },
  'sifir-noktasi': { ad: 'Sıfır noktası alındı', kisa: 'Sıfır' },
  'kaynak-sarf': { ad: 'Kaynak teli ve gazı hazır', kisa: 'Tel / gaz' },
  wps: { ad: 'Kaynak talimatı (WPS) geçerli', kisa: 'WPS' },
  banyo: { ad: 'Banyo / kabin hazır', kisa: 'Banyo' },
  'kontrol-plani': { ad: 'Kontrol planı hazır', kisa: 'Kontrol planı' },
  sertifika: { ad: 'Malzeme sertifikası / tedarikçi belgesi geldi', kisa: 'Sertifika' },
  irsaliye: { ad: 'Sevk irsaliyesi hazır', kisa: 'İrsaliye' },
  'markalama-icerik': { ad: 'Markalama içeriği (yazı, kod, logo) onaylı', kisa: 'Markalama içeriği' },
  'markalama-program': { ad: 'Markalama programı / şablonu hazır', kisa: 'Markalama prog.' },
  'kenar-sarti': { ad: 'Kenar şartı belli (çapak, pah, yüzey)', kisa: 'Kenar şartı' },
  'el-aleti': { ad: 'El aletleri ve aşındırıcılar hazır', kisa: 'El aleti' },
  'depo-yeri': { ad: 'Depo yeri / raf ayrıldı', kisa: 'Depo yeri' },
  ambalaj: { ad: 'Ambalaj malzemesi hazır', kisa: 'Ambalaj' },
  'paket-etiketi': { ad: 'Etiket ve paketleme talimatı hazır', kisa: 'Paket etiketi' },
};
// 3968 a: "Talimat okundu" ayarla açılan durduran maddedir (varsayılan kapalı): iş emrinin sabitlenen talimat sürümünü başlatan operatör
// terminalde "Okudum, anladım" demeden iş başlamaz. Durumu Reçete ve Rota'nın okuma defterinden gelir; elle onaylanmaz, emirde kapatılmaz.
export const TALIMAT_OKUNDU = 'talimat-okundu';
export const ACILIR_DURDURAN_MADDELER = [TALIMAT_OKUNDU] as const;
export const ELLE_DEGISMEZ_MADDELER: readonly string[] = ACILIR_DURDURAN_MADDELER;
export const UYARAN_HAZIRLIK_MADDELERI = ['rota', 'malzeme', 'takim-omru', 'takim-hazirla', 'makine', 'talimat', 'ek-madde', 'aparat', 'olcu-aleti', ...OPERASYONA_OZGU_MADDELER] as const;
export const HAZIRLIK_MADDELERI = [...DURDURAN_HAZIRLIK_MADDELERI, ...UYARAN_HAZIRLIK_MADDELERI, ...ACILIR_DURDURAN_MADDELER] as const;
export const hazirlikUyarirMi = (m: string): boolean => (UYARAN_HAZIRLIK_MADDELERI as readonly string[]).includes(m);
// Başlatma kancasında sorulmayan durduran madde: kuralı sahibi kendi uygular (yayın: Arkon kayıt kapısı); emirden başka yoldan başlatma değişmez.
export const YALNIZ_GORUNUM_MADDELERI = ['yayin'] as const;
// Özel proses muafiyeti eski kayıtlarda kalabilir; değer listeden çıkarılmaz ki okunabilsin.
export const MUAF_TUTULABILEN_MADDELER = ['cnc', 'ozel-proses'] as const;
export const hazirlikMaddesi = z.enum(HAZIRLIK_MADDELERI);
// 3396 a: madde listesi veridedir (ad, kısa ad, sıra, açık/kapalı; özel madde). Sistem maddesinin kodu yukarıdaki listedir, hâlini sahibi
// modül verir; özel maddenin kodu `ozel-<harf>` olur, hâlini hazırlık görevi verir ve yalnız uyarır. Durduran üç madde kapatılamaz.
export const OZEL_MADDE_DESENI = /^ozel-[a-z]{1,8}$/;
export const hazirlikMaddeKodu = z.string().refine((k) => (HAZIRLIK_MADDELERI as readonly string[]).includes(k) || OZEL_MADDE_DESENI.test(k), 'Hazırlık maddesi bulunamadı.');
// 4471: şablon satırı gönderirken eksik bilgi maddesini de alır (madde tablosunda değil).
const sablonMaddeKodu = z.string().refine((k) => (HAZIRLIK_MADDELERI as readonly string[]).includes(k) || OZEL_MADDE_DESENI.test(k) || gondermeMaddesiMi(k), 'Hazırlık maddesi bulunamadı.');
export const hazirlikMaddeTanimi = z.object({
  kod: z.string(), ad: z.string(), kisa: z.string(), sira: z.number().int(), acik: z.boolean(), sistem: z.boolean(), durduran: z.boolean(),
  // 4273: başlatmadaki etki (Terminal kuralları'nda seçilir). İsteğe bağlı: sunucu her zaman yazar.
  etki: z.enum(TERMINAL_ETKILERI).optional(),
  // Durumu veren: sistem maddesinde sahibi modül (çözücüsünün yeri), özel maddede hazırlık görevi.
  sahip: z.string(), isEmriDuzeyi: z.boolean(), surum: z.number().int().positive(),
  // 3948: madde yalnız bu operasyon gruplarında gerekli (grup dışında ve türü olmayan adımda "Gerekmez"); null her türde gerekli demektir.
  // İsteğe bağlı: sunucu her zaman yazar; yokluğu null sayılır.
  operasyonGruplari: z.array(z.string()).nullable().optional(),
  // 3968: false ise madde Adım Durumu'nda elle onaylanmaz ya da "hazır değil" yazılmaz (durumu yalnız kaynağı verir). Yokluğu true sayılır.
  elle: z.boolean().optional(),
});
export type HazirlikMaddeTanimi = z.infer<typeof hazirlikMaddeTanimi>;
export const hazirlikMaddeleriCevabi = z.object({ maddeler: z.array(hazirlikMaddeTanimi), yazabilir: z.boolean() });
export type HazirlikMaddeleriCevabi = z.infer<typeof hazirlikMaddeleriCevabi>;
const MADDE_ALANLARI = {
  ad: metin(60, 'Madde adı zorunlu.'),
  kisa: metin(20, 'Kısa ad zorunlu.'),
  sira: z.number().int().min(1, 'Sıra 1-999 arasında olur.').max(999, 'Sıra 1-999 arasında olur.'),
  acik: z.boolean(),
};
export const hazirlikMaddesiDegistirGovdesi = z.object({ ...MADDE_ALANLARI, surum: surumSemasi }).strict();
export type HazirlikMaddesiDegistirGovdesi = z.infer<typeof hazirlikMaddesiDegistirGovdesi>;
export const hazirlikMaddesiEkleGovdesi = z.object(MADDE_ALANLARI).strict();
export type HazirlikMaddesiEkleGovdesi = z.infer<typeof hazirlikMaddesiEkleGovdesi>;
export const hazirlikMaddeParametresi = z.object({ kod: hazirlikMaddeKodu });
// 3396 a: emir için hazırlık projesi. Proje emrin projesi ya da başka aktif proje; şablon verilirse projeye (uygulanmadıysa) uygulanır.
export const hazirlikProjesiGovdesi = z.object({ projeId: z.number().int().positive(), sablonId: z.number().int().positive().nullable() }).strict();
export type HazirlikProjesiGovdesi = z.infer<typeof hazirlikProjesiGovdesi>;
export const hazirlikProjesiCevabi = z.object({ eklenen: z.number().int() });
export type HazirlikProjesiCevabi = z.infer<typeof hazirlikProjesiCevabi>;
// Pencere seçenekleri: aktif projeler, etkin şablonlar ve her şablonla kaç görev doğacağı (açık madde, iş emri sayısıyla).
export const hazirlikProjesiSecenekleri = z.object({
  emirNo: z.string(),
  emirProjeId: z.number().int().nullable(),
  baslangic: z.string().nullable(),
  teslim: z.string().nullable(),
  acikGorev: z.number().int(),
  projeler: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })),
  sablonlar: z.array(z.object({ id: z.number().int(), ad: z.string(), varsayilan: z.boolean(), dogacak: z.number().int(), ozet: z.string() })),
});
export type HazirlikProjesiSecenekleri = z.infer<typeof hazirlikProjesiSecenekleri>;

// 3396 a (A): Proje > Hazırlık matrisi. Satır emir ve iş emri, sütun görevi olan madde; hücrenin hâlini görev verir.
const hazirlikAtanan = z.object({ tur: z.enum(['kisi', 'rol']), id: z.number().int(), ad: z.string(), kisiSayisi: z.number().int() });
export const hazirlikMatrisiSorgusu = z.object({ projeId: z.coerce.number<number>().int().positive().max(2147483647) });
const hazirlikHaliSemasi = z.enum(['tamam', 'eksik', 'muaf', 'gerekmez', 'bilinmiyor']);
// 3642: "Bu emirde gerekmez" işareti. Gerekçe en çok 450 karakter (görev geçmişine önekle yazılır). Durduran madde işaretlenmez (sunucu reddeder).
export const hazirlikGerekmezGovdesi = z.object({ madde: hazirlikMaddeKodu, gerekce: metin(450, 'Gerekçe yaz.') }).strict();
export type HazirlikGerekmezGovdesi = z.infer<typeof hazirlikGerekmezGovdesi>;
export const hazirlikGerekmezKaldirGovdesi = z.object({ madde: hazirlikMaddeKodu }).strict();
export type HazirlikGerekmezKaldirGovdesi = z.infer<typeof hazirlikGerekmezKaldirGovdesi>;
export const hazirlikGerekmezCevabi = z.object({ iptalEdilen: z.number().int() });
export type HazirlikGerekmezCevabi = z.infer<typeof hazirlikGerekmezCevabi>;

// 3688: hazırlık şablonu operasyon türüne göre (Faz 1). Tür null: varsayılan şablon (tipi olmayan adım). Kaydet yeni sürüm yazar;
// beklenenSurum şablonun ekranın gördüğü sürümüdür (ilk kayıtta null), eskiyse sunucu 409 verir. Rol ve gün Faz 1'de yalnız saklanır.
export const hazirlikSablonSatiri = z.object({
  madde: sablonMaddeKodu,
  gerekli: z.boolean(),
  rolId: z.number().int().positive().nullable(),
  gun: z.number().int().min(0).max(60),
}).strict();
export type HazirlikSablonSatiri = z.infer<typeof hazirlikSablonSatiri>;
export const hazirlikSablonuYazGovdesi = z.object({
  satirlar: z.array(hazirlikSablonSatiri).min(1).max(60),
  gerekce: z.string().trim().min(1).max(450).nullable(),
  beklenenSurum: z.number().int().positive().nullable(),
}).strict();
export type HazirlikSablonuYazGovdesi = z.infer<typeof hazirlikSablonuYazGovdesi>;
export const hazirlikSablonTuruParametresi = z.object({ tur: z.string().regex(/^(varsayilan|[1-9][0-9]{0,9})$/) });
export const hazirlikSablonuCevabi = z.object({
  turler: z.array(z.object({
    operasyonTipiId: z.number().int().nullable(),
    ad: z.string(),
    // 3948: türün operasyon grubu (varsayılanda null); grubu dışındaki operasyona özgü madde şablon satırı yoksa gerekmez sayılır.
    grup: z.string().nullable(),
    surum: z.number().int().nullable(),
    kisiAdi: z.string().nullable(),
    an: z.string().nullable(),
    gerekce: z.string().nullable(),
    satirlar: z.array(hazirlikSablonSatiri.extend({ rolAdi: z.string().nullable() })),
    // 3948: türün önerilen listesi (yalnız gerekmez maddeler); varsayılan ve grubu bilinmeyen türde null. Kendiliğinden yazılmaz.
    oneri: z.object({ anahtar: z.string(), ad: z.string(), gerekmez: z.array(hazirlikMaddeKodu) }).nullable(),
  })),
  yazar: z.boolean(),
  durduranAcabilir: z.boolean(),
});
export type HazirlikSablonuCevabi = z.infer<typeof hazirlikSablonuCevabi>;
export const hazirlikSablonuYazCevabi = z.object({ surum: z.number().int() });
export type HazirlikSablonuYazCevabi = z.infer<typeof hazirlikSablonuYazCevabi>;
// 3948: aynı öneriyi alan ve şablonu olmayan türlere öneriyi ilk sürüm olarak yazar (kişinin adıyla); şablonu olan türe dokunmaz.
export const hazirlikOneriUygulaGovdesi = z.object({
  anahtar: z.string().regex(/^[a-z][a-z-]{0,39}$/),
  gerekce: z.string().trim().min(1).max(450),
}).strict();
export type HazirlikOneriUygulaGovdesi = z.infer<typeof hazirlikOneriUygulaGovdesi>;
export const hazirlikOneriUygulaCevabi = z.object({ yazilan: z.number().int(), atlanan: z.number().int(), durduranKaldi: z.boolean() });
export type HazirlikOneriUygulaCevabi = z.infer<typeof hazirlikOneriUygulaCevabi>;
export const hazirlikMatrisiCevabi = z.object({
  proje: z.object({ id: z.number().int(), kod: z.string(), ad: z.string(), durum: z.string() }),
  dagitir: z.boolean(),
  // 3642: işareti koyma ve kaldırma yetkisi (dağıtma yetkisiyle aynı kaynaktan; sunucu uçta ayrıca denetler).
  gerekmezYazar: z.boolean(),
  maddeler: z.array(z.object({ kod: z.string(), ad: z.string(), kisa: z.string(), durduran: z.boolean(), isEmriDuzeyi: z.boolean() })),
  emirler: z.array(z.object({
    id: z.number().int(), emirNo: z.string(), parcaNo: z.string(), adet: z.number().int(), acik: z.boolean(),
    isEmirleri: z.array(z.object({ id: z.number().int(), opNo: z.number().int(), ad: z.string() })),
  })),
  gorevler: z.array(z.object({
    id: z.number().int(), madde: z.string(), emriId: z.number().int(), isEmriId: z.number().int().nullable(), ad: z.string(),
    durum: z.string(), onaylandi: z.boolean(), planBitis: z.string(), gecikmeGun: z.number().int().nullable(),
    yapan: hazirlikAtanan.nullable(), kontrol: hazirlikAtanan.nullable(), surum: z.number().int(), kademe: z.number().int().nullable(),
    // 3430 a: maddenin sistemdeki hâli (emrin Hazırlık durumu ile aynı kaynak). Görev bitse de madde eksik olabilir; özel maddede ya da
    // malzemesiz emirde sistem hâli yoktur.
    sistem: hazirlikHaliSemasi.nullable(),
  })),
  // 3642: emirde gerekmez diye işaretli maddeler; işaretleyince görev iptal olduğundan hücre buradan okunur.
  gerekmezler: z.array(z.object({ emriId: z.number().int(), madde: z.string(), gerekce: z.string(), kisiAdi: z.string().nullable(), an: zamanSemasi })),
});
export type HazirlikMatrisiCevabi = z.infer<typeof hazirlikMatrisiCevabi>;
// Dağıt: projenin açık emirlerine şablonun hazırlık görevleri. Deneme yalnız kime kaç görev gideceğini döner, hiçbir şey yazmaz.
export const hazirlikDagitGovdesi = z.object({
  projeId: z.number().int().positive(), sablonId: z.number().int().positive().nullable(), deneme: z.boolean(),
}).strict();
export type HazirlikDagitGovdesi = z.infer<typeof hazirlikDagitGovdesi>;
export const hazirlikDagitCevabi = z.object({
  eklenen: z.number().int(),
  gorevSayisi: z.number().int(),
  toplamKisi: z.number().int(),
  alicilar: z.array(hazirlikAtanan.extend({ gorevler: z.array(z.object({ madde: z.string(), ad: z.string(), sayi: z.number().int() })) })),
  atanmamis: z.number().int(),
});
export type HazirlikDagitCevabi = z.infer<typeof hazirlikDagitCevabi>;

export const hazirlikMuafiyetiGovdesi = z.object({
  madde: z.enum(MUAF_TUTULABILEN_MADDELER),
  // Boşsa muafiyet emrin bütün iş emirlerinedir.
  isEmriId: KIMLIK.nullable(),
  gerekce: metin(500, 'Gerekçe yaz.'),
});
const hazirlikMuafiyeti = z.object({
  madde: z.enum(MUAF_TUTULABILEN_MADDELER), isEmriId: KIMLIK.nullable(), kisiId: KIMLIK, kisiAdi: z.string().nullable(), gerekce: z.string(), zaman: zamanSemasi,
});
export const hazirlikCevabi = z.object({
  // Madde başına: sahibi bağlı değilse 'bilinmiyor'; emirde aranmıyorsa 'gerekmez'; eksikse 'eksik', muafsa 'muaf'. Uyaran maddenin
  // 'eksik' hâli başlatmayı durdurmaz (hazirlikUyarirMi).
  // 4273: etki maddenin başlatmadaki etkisidir (Durdurur, Gerekçeyle geç, Uyarır); yokluğu kod listesiyle aynı sayılır.
  // 4960: elle "hazır değil" yazılan durduran madde ayar ne olursa olsun Durdurur gelir; ekranlar etkiyi yalnız buradan okur.
  maddeler: z.array(z.object({ madde: hazirlikMaddesi, durum: hazirlikHaliSemasi, muafTutulur: z.boolean(), isEmriDuzeyi: z.boolean(), etki: z.enum(TERMINAL_ETKILERI).optional() })),
  muafiyetler: z.array(hazirlikMuafiyeti),
  // Matris (2060 a): emrin bütün iş emirleri sırasıyla; yalnız iş emri düzeyindeki maddeler (CNC, malzeme, takım ömrü, makine) satırda, ötekiler emir genelidir.
  // Biten iş emri de listelenir; emir görünümündeki madde hâli onu saymaz.
  isEmirleri: z.array(z.object({
    isEmriId: KIMLIK, opNo: z.number().int(), ad: z.string(), bitti: z.boolean(),
    maddeler: z.array(z.object({ madde: hazirlikMaddesi, durum: hazirlikHaliSemasi, etki: z.enum(TERMINAL_ETKILERI).optional() })),
    // 4960: emir geneli maddenin (çizim, rota) bu iş emrindeki hâli. Üstteki emir satırı en kötü iş emrini söyler; elle "hazır değil" ise iş emri
    // başınadır ve yalnız onu durdurur.
    emirMaddeleri: z.array(z.object({ madde: hazirlikMaddesi, durum: hazirlikHaliSemasi, etki: z.enum(TERMINAL_ETKILERI) })).optional(),
  })),
});
// Üretim Hazırlık listesi (2227) birçok emrin hazırlığını tek okumada alır. Bulunamayan ya da malzemesiz emir cevapta yoktur.
export const AZAMI_HAZIRLIK_EMRI = 100;
export const hazirlikOzetiSorgusu = z.object({
  emirler: z.string().regex(new RegExp(`^[1-9]\\d{0,9}(,[1-9]\\d{0,9}){0,${String(AZAMI_HAZIRLIK_EMRI - 1)}}$`), `Emirler virgülle ayrılmış kimlikler olmalı (en çok ${String(AZAMI_HAZIRLIK_EMRI)}).`)
    .transform((m) => [...new Set(m.split(',').map(Number))])
    .refine((l) => l.every((id) => id <= TAM_SAYI_UST), 'Emir kimliği geçersiz.'),
});
export const hazirlikOzetiCevabi = z.object({ emirler: z.array(z.object({ emirId: KIMLIK, hazirlik: hazirlikCevabi })) });

export type RefakatKartiCevabi = z.output<typeof refakatKartiCevabi>;
export type HazirlikMaddesi = (typeof HAZIRLIK_MADDELERI)[number];
export type HazirlikMuafiyetiGovdesi = z.output<typeof hazirlikMuafiyetiGovdesi>;
export type HazirlikCevabi = z.output<typeof hazirlikCevabi>;
export type HazirlikOzetiCevabi = z.output<typeof hazirlikOzetiCevabi>;
export type SureOzetiCevabi = z.output<typeof sureOzetiCevabi>;
export type AcikAdim = z.output<typeof acikAdimSemasi>;
export type Asim = z.output<typeof asimSemasi>;
export type AsimlarCevabi = z.output<typeof asimlarCevabi>;
export type IsEmriDurumu = z.output<typeof isEmriDurumu>;
export type AtanabilirKaynak = z.output<typeof atanabilirKaynak>;
export type IsEmriKaynagi = z.output<typeof isEmriKaynagi>;
export type AdimliEmirOzeti = z.output<typeof adimliEmirOzeti>;
export type AdimliEmirAyrintisi = z.output<typeof adimliEmirAyrintisi>;
export type IsEmri = z.output<typeof isEmriSemasi>;
export type AdimliListeSorgusu = z.input<typeof adimliListeSorgusu>;
export type AdimliListeCevabi = z.output<typeof adimliListeCevabi>;
export type AdimliOzetCevabi = z.output<typeof adimliOzetCevabi>;
export type AdimliBitenlerCevabi = z.output<typeof adimliBitenlerCevabi>;
export type AdimliEmirCevabi = z.output<typeof adimliEmirCevabi>;
export type FasonHareketiCevabi = z.output<typeof fasonHareketiCevabi>;
export type PartiBolCevabi = z.output<typeof partiBolCevabi>;
export type PartiBolGovdesi = z.input<typeof partiBolGovdesi>;
export type PartilereDagitGovdesi = z.input<typeof partilereDagitGovdesi>;
export type PartilereDagitCevabi = z.output<typeof partilereDagitCevabi>;
export type PartiBirlestirGovdesi = z.input<typeof partiBirlestirGovdesi>;
export type IsEmriTuru = (typeof IS_EMRI_TURLERI)[number];
export type EmirTuru = (typeof EMIR_TURLERI)[number];
export type EkAdim = z.output<typeof ekAdimSemasi>;
export type EkAdimGovdesi = z.input<typeof ekAdimGovdesi>;
export type EkAdimKaldirGovdesi = z.input<typeof ekAdimKaldirGovdesi>;
export type RotasizEmirGovdesi = z.input<typeof rotasizEmirGovdesi>;
export type RotasizAdimEkleGovdesi = z.input<typeof rotasizAdimEkleGovdesi>;
export type RotasizAdimEkle = z.output<typeof rotasizAdimEkleGovdesi>;
export type RotasizAdimDuzenleGovdesi = z.input<typeof rotasizAdimDuzenleGovdesi>;
export type RotasizAdimDuzenle = z.output<typeof rotasizAdimDuzenleGovdesi>;
export type RotasizAdimSilGovdesi = z.input<typeof rotasizAdimSilGovdesi>;
export type BirlesmePlaniGovdesi = z.input<typeof birlesmePlaniGovdesi>;
export type PlanaAlGovdesi = z.input<typeof planaAlGovdesi>;
export type OncelikGovdesi = z.input<typeof oncelikGovdesi>;
export type AdimKaynagiGovdesi = z.input<typeof adimKaynagiGovdesi>;
export type AdimAdaylariGovdesi = z.input<typeof adimAdaylariGovdesi>;
export type IsEmriDuzenleGovdesi = z.input<typeof isEmriDuzenleGovdesi>;
export type EmirDuzenleGovdesi = z.input<typeof emirDuzenleGovdesi>;
// Hatalı parça (1033 a, 1034, 1036 a): operatör nedeni ve adedi verir, sonucu seçmez. Parça kola geçer (bölünemeyen emirde emrin kendi
// adımlarına, 4 a); kolun ilk adımı kalite kararı, ikincisi kalite kararıyla planlamanın dolduracağı rework adımıdır.
// Neden terminalin bildiği hurda nedeni kodudur; iş emri verilmezse emrin terminaldeki çalışan adımıdır.
// 4019: payNo bölünmüş adımda operatörün payıdır; kayıt payın makinesini taşır. Verilmezse adımın saha makinesi yazılır.
// 1211: kabul ve şartlı kabulde parça olduğu gibi ana partiye katılır; şartlı kabulde stok şartlı olur, not (şart) zorunludur.
export const HATALI_KARARLARI = ['rework', 'hurda', 'red', 'kabul', 'sartli_kabul'] as const;
export const hataliGovdesi = z.object({
  isEmriId: KIMLIK.optional(),
  payNo: KIMLIK.optional(),
  hurdaNedeniKodu: z.string().regex(NEDEN_KODU, 'Hatalı nedeni seçin.'),
  adet: z.number().int('Adet tam sayı olmalı.').min(1, 'Adet sıfırdan büyük olmalı.').max(AZAMI_SAYIM, `Tek seferde en çok ${AZAMI_SAYIM} adet girilir.`),
  aciklama: z.string().trim().max(300, 'Not en çok 300 karakter olur.').nullish().transform((d) => (d ? d : null)),
  // 4620 D5c: hatalı parçanın üretim lotu kartı (terminalin etkin kartı); verilmezse adımın tek açık lot kartı aranır.
  refakatPartisiId: KIMLIK.optional(),
  // 4694: gönderen lotu sorabilir (terminal). Lot belli değilse kayıt yazılmaz, adaylar HataliLotSecimi ile döner; verilmezse kayıt lotsuz yazılır.
  lotSorulur: z.boolean().optional(),
  // 4870: ayrılan parça bu adımda sayılmıştır; adet önce sayımdan düşer, sonra hatalıya ayrılır (tek işlem). Verilmezse parça sayılmamıştır.
  saglamdan: z.boolean().optional(),
  // 4988: önceki operasyonun saydığından fazlası ayrılırken yazılır; sunucu gerekince HataliSayilmayanSorusu ile sorar, gerekmezse yok sayar.
  sayilmayanNedeni: kuralGecisiGerekcesi.optional(),
}).strict();
export interface HataliSayilmayanSorusu extends HataliSayilmayan { neden: 'onceki-operasyonda-sayilmadi' }
export interface HataliLotSecimi { neden: 'lot-secilmeli'; lotlar: { id: number; lotNo: string; kalan: number | null }[] }
// karantinaLotu (4620 D5c): yeni akışta hatalı parçanın ayrıldığı lot (-H, -H02; 4694 öncesi -K1); eski akışta ya da lot bilinmezse null.
// saglamLotu (4694): kalan sağlamların yeni numarası (0001-A) ve kartı; numara değişmediyse null. İsteğe bağlı: sunucu her zaman yazar.
// uyari: emrin kendisine adım girdiğinde hatalı adımın bitişinden gelen uyarı (adım sağlamsız biter).
export const hataliCevabi = z.object({
  kayitId: KIMLIK, hedefEmir: z.object({ id: KIMLIK, emirNo: z.string() }), kolAcildi: z.boolean(), uyari: z.string().nullable(),
  karantinaLotu: z.object({ id: KIMLIK, lotNo: z.string() }).nullable(), saglamLotu: z.object({ id: KIMLIK, lotNo: z.string() }).nullable().optional(),
});
export const hataliKaydiSemasi = z.object({
  id: KIMLIK,
  uretimEmri: z.object({ id: KIMLIK, emirNo: z.string(), parcaNo: z.string(), parcaAd: z.string() }),
  isEmri: z.object({ id: KIMLIK, opNo: z.number().int(), ad: z.string() }),
  hedefEmir: z.object({ id: KIMLIK, emirNo: z.string() }),
  kaliteIsEmriId: KIMLIK,
  reworkIsEmriId: KIMLIK.nullable(),
  hurdaNedeni: z.object({ id: KIMLIK, kod: z.string(), ad: z.string() }),
  adet: z.number().int().positive(),
  aciklama: z.string().nullable(),
  kisi: z.object({ id: KIMLIK, ad: z.string().nullable() }),
  // 4019: parçanın çıktığı makine; 4019 öncesi kayıtta ve makinesi bilinmeyen adımda null.
  makine: z.object({ id: KIMLIK, kod: z.string(), ad: z.string() }).nullable(),
  zaman,
  karar: z.enum(HATALI_KARARLARI).nullable(),
  kararKisi: z.object({ id: KIMLIK, ad: z.string().nullable() }).nullable(),
  kararZamani: zaman.nullable(),
  kararNotu: z.string().nullable(),
  ncrKimlik: z.string().nullable(),
  // 2731 b: hedef emir arşivde (iptal, kapanışı açık); kararda rework kapalıdır, hurda, red ve kabul açıktır.
  arsivde: z.boolean(),
  // 4620 D8: hatalı parçanın kendi lotu (-H; 4694 öncesi -K) ve kararla doğan -W (eski -K'de -H) lotu; eski akışta ya da lot bilinmezse null (uydurulmaz).
  // kaynak (4694): hatalı parçanın ayrıldığı lot.
  lot: z.object({ karantina: z.string().nullable(), dogan: z.string().nullable(), kaynak: z.string().nullable().optional() }).optional(),
  // 5682: kalite operasyonu kontrol lotlarına bölünmüşse parçanın ayrıldığı lotun sırası.
  kontrolLotu: z.object({ sira: z.number().int(), toplam: z.number().int() }).nullable().optional(),
  // 4988: bu kaydın önceki operasyonda hâlâ sayılmamış adedi; sonradan sayılırsa null. nedenYok: kayıt nedensizse neden (SmartES'ten gelmiş ya da bu
  // bilgi yazılmaya başlamadan önceki kayıt).
  sayilmayan: z.object({
    adet: z.number().int().positive(), opNo: z.number().int(), gelmedi: z.boolean(), neden: z.string().nullable(), nedenYok: z.enum(['smartes', 'eski']).nullable(),
  }).nullable().optional(),
  // 4877: kısmi kararla ayrılan kaydın geldiği kayıt; bölünmüş kayıtta bölünmeden önceki adet.
  bolunenKayitId: KIMLIK.nullable().optional(),
  ilkAdet: z.number().int().positive().nullable().optional(),
  // 4877: kararı yazılmış, uygulanması kurul imzasını bekleyen kayıt (karar boştur). Sahibi kalite merkezidir; beklemeyende null.
  kurul: z.object({ karar: z.enum(HATALI_KARARLARI), ciddiyet: z.string() }).nullable().optional(),
  // 5453: kararsız kaydın son rework önerisi: planlama onayını bekleyen ya da neden yazılarak geri dönen. Önerisi olmayanda null.
  oneri: reworkOnerisi.nullable().optional(),
  // 5349: kararı bekleyen parçanın yeri; lotsuz işte ve yeri bilinmeyende null.
  yer: hataliYeri.nullable().optional(),
  // 5349: kararı verilmiş parçanın sonraki yeri; hurdada ve bilinmeyende null.
  sonraki: hataliSonrakiYeri.nullable().optional(),
});
// 4637 D6 (Hatalı −1, 20.12 a): operatör kendi son hatalı kaydını kalite karar vermeden iptal eder (kol üst emre döner, -K iptal olur).
// Aday okuması terminal tuşunu açar ya da "kaliteden düzeltilir" diye kapatır; kayıt yoksa null. bitis: iptalin son anı (engel yoksa);
// tuş o anda kendiliğinden kapanır.
export const hataliIptalParametresi = z.object({ id: yolKimligi, kayitId: yolKimligi });
export const hataliIptalAdayiSorgusu = z.object({ isEmriId: yolKimligi }).strict();
export const hataliIptalAdayiCevabi = z.object({
  kayit: z.object({ id: KIMLIK, adet: z.number().int().positive(), hurdaNedeni: z.object({ kod: z.string(), ad: z.string() }), zaman }).nullable(),
  engel: z.string().nullable(),
  bitis: zaman.nullable(),
});
export const hataliIptalCevabi = z.object({ kayitId: KIMLIK, karantinaLotu: z.object({ id: KIMLIK, lotNo: z.string() }).nullable() });
// Kalite "rework" dedikten sonra planlama ikinci adımı doldurur: ad, operasyon tipi, kaynak (iç ya da fason) ve süre. Fasonda süre yok,
// termin günü vardır (tablo kısıtı); kaynak boş kalırsa adım atanmamış bekler.
export const reworkAdimiGovdesi = z.object({
  ad: metin(80, 'Adım adı zorunlu.'),
  operasyonTipiId: KIMLIK,
  kaynak: z.object({ tur: z.enum(IS_EMRI_KAYNAK_TURLERI), id: KIMLIK }).nullable(),
  ayarSuresiDk: ondalikMetinSemasi.nullable(),
  birimSureDk: ondalikMetinSemasi.nullable(),
  terminGun: z.number().int().min(1).max(365).nullable(),
  aciklama: z.string().trim().max(300).nullish().transform((d) => (d ? d : null)),
  surum: surumSemasi,
}).strict();
// Açık (kararsız) kayıtlar eskiden yeniye, ötekiler yeniden eskiye; emir verilirse o emrin ve kolunun kayıtları.
export const hataliListeSorgusu = z.object({ acik: z.enum(['0', '1']).optional(), emirId: yolKimligi.optional() }).strict();
export const hataliListeCevabi = z.object({ kayitlar: z.array(hataliKaydiSemasi) });

export type UretimYeriGovdesi = z.input<typeof uretimYeriGovdesi>;
export type UretimYeri = (typeof URETIM_YERLERI)[number];
export type FasonFirmalariCevabi = z.output<typeof fasonFirmalariCevabi>;
export type FasonGidisGovdesi = z.input<typeof fasonGidisGovdesi>;
export type KismiFasonGovdesi = z.input<typeof kismiFasonGovdesi>;
export type KismiFasonCevabi = z.output<typeof kismiFasonCevabi>;
export type FasonGidisDuzeltGovdesi = z.input<typeof fasonGidisDuzeltGovdesi>;
export type FasonGidisDuzeltCevabi = z.output<typeof fasonGidisDuzeltCevabi>;
export type SiradakiFasonCevabi = z.output<typeof siradakiFasonCevabi>;
export type HataliGovdesi = z.input<typeof hataliGovdesi>;
export type HataliKaydi = z.output<typeof hataliGovdesi>;
export type HataliCevabi = z.output<typeof hataliCevabi>;
export type HataliKarari = (typeof HATALI_KARARLARI)[number];
export type HataliKaydiOzeti = z.output<typeof hataliKaydiSemasi>;
export type ReworkAdimiGovdesi = z.input<typeof reworkAdimiGovdesi>;
export type HataliListeCevabi = z.output<typeof hataliListeCevabi>;
export type HataliIptalAdayiCevabi = z.output<typeof hataliIptalAdayiCevabi>;
export type HataliIptalCevabi = z.output<typeof hataliIptalCevabi>;

// 4876: terminalin vardiya sayıları. `hatali` istasyonda vardiya başından beri ayrılan, geri alınmamış adet; `is` istenen adımın bu
// vardiyadaki başı ve ondan önceki sağlam adet (adım başlamadıysa null).
export const terminalVardiyaSorgusu = z.object({ istasyon: z.string().min(1).max(40), baslangic: z.iso.datetime({ offset: true }), isEmriId: yolKimligi.optional() }).strict();
export const terminalVardiyaCevabi = z.object({
  hatali: z.number().int().nonnegative(), is: z.object({ baslama: zaman, iyi: z.number().int() }).nullable(),
});
// 4870: istasyonda son 30 günde seçilen duruş ve hata nedenlerinin kayıt sayısı; terminal en sık olanları öne alır.
export const sikNedenlerSorgusu = terminalVardiyaSorgusu.pick({ istasyon: true });
const nedenSayisi = z.object({ kod: z.string(), kayit: z.number().int().positive() });
export const sikNedenlerCevabi = z.object({ durus: z.array(nedenSayisi), hatali: z.array(nedenSayisi) });
export type SikNedenlerCevabi = z.output<typeof sikNedenlerCevabi>;
export type TerminalVardiyaSorgusu = z.output<typeof terminalVardiyaSorgusu>;
export type TerminalVardiyaCevabi = z.output<typeof terminalVardiyaCevabi>;

// Onaylı kapanış (1072 a, 1073 a, 1074 a, 1075 a, 1076 a, 1077 b, 1079 a, 1080 a, 1082 a). Emir son adımda "bitti" olur (ekranda
// "Üretimi bitti"); kapanış bunun üstünde ayrı kayıttır. Maddeler canlı okunur: kendi maddeleri bu modülün, ötekileri sahibi modülün
// çözücüsünden (kablolama.ts) gelir; bağlı olmayan madde 'bilinmiyor' döner ve kapanışı durdurmaz. Eksik madde durdurur; yalnız müdür
// gerekçeyle muaf tutar. Kalite ve müdür onayı sırasızdır, ikisi de gerekir; iki rolü olan kişi ikisini de verebilir (1077 teyit).
export const KAPANIS_MADDELERI = ['is-emirleri', 'ilk-parca', 'hatali', 'olcum', 'izlenebilirlik', 'fason', 'stok', 'sevkiyat', 'ncr'] as const;
// Sahibi başka modül olan maddeler: olcum ve ncr Kalite Merkezi, izlenebilirlik ve stok Stok, sevkiyat Sevkiyat, fason belgesi Satın Alma.
export const DIS_KAPANIS_MADDELERI = ['olcum', 'izlenebilirlik', 'fason', 'stok', 'sevkiyat', 'ncr'] as const satisfies readonly (typeof KAPANIS_MADDELERI)[number][];
export const KAPANIS_MADDE_HALLERI = ['tamam', 'eksik', 'muaf', 'gerekmez', 'bilinmiyor'] as const;
// Görünen aşama: belge (eksik madde var), onay (eksik yok, onay bekliyor), tamam (iki onay verildi; emir kilitli).
export const KAPANIS_ASAMALARI = ['belge', 'onay', 'tamam'] as const;
// Sağlamsız emir (1079 a: bütün parça hurda ya da red) "Kapandı (sağlamsız)" olur; sevkiyat ve stok maddeleri aranmaz.
export const KAPANIS_ONAYLARI = ['kalite', 'mudur'] as const;
export const KAPANIS_OLAYLARI = ['kalite_onay', 'mudur_onay', 'kalite_ret', 'mudur_ret', 'muaf', 'tamamlandi', 'geri_acildi'] as const;

export const kapanisMaddesi = z.enum(KAPANIS_MADDELERI);
const kapanisNotu = z.string().trim().max(500, 'Not en çok 500 karakter.').nullish().transform((d) => (d ? d : null));
const kapanisGerekcesi = metin(500, 'Gerekçe yaz.');
// İlk kayıt emir bitince açılır (sürüm 1); her komut sürümü bir artırır.
export const kapanisOnayGovdesi = z.object({ not: kapanisNotu, surum: surumSemasi }).strict();
// Ret verilmiş onayları düşürür; kapanış açık kalır.
export const kapanisRetGovdesi = z.object({ gerekce: kapanisGerekcesi, surum: surumSemasi }).strict();
export const kapanisMuafGovdesi = z.object({ madde: kapanisMaddesi, gerekce: kapanisGerekcesi, surum: surumSemasi }).strict();
// 1080 a: tamamlanan emri yalnız müdür gerekçeyle geri açar; iki onay yeniden gerekir.
export const kapanisGeriAcGovdesi = z.object({ gerekce: kapanisGerekcesi, surum: surumSemasi }).strict();
// 1064 ve 1079 a: duran (bütün parçası hurda ya da red olmuş) emrin bekleyen adımları kalkar, emir sağlamsız biter ve kapanışa düşer.
// Sürüm emrin sürümüdür.
export const emirKapatGovdesi = z.object({ surum: surumSemasi }).strict();

const kisiZamani = z.object({ kisiId: KIMLIK, kisiAdi: z.string().nullable(), zaman: zamanSemasi });
export const kapanisMaddeSemasi = z.object({
  madde: kapanisMaddesi,
  durum: z.enum(KAPANIS_MADDE_HALLERI),
  // Sahibi modülün tek satırlık açıklaması (ör. "80 / 120 depodan çıktı"); yoksa null.
  ayrinti: z.string().nullable(),
});
export const kapanisMuafiyeti = kisiZamani.extend({ madde: kapanisMaddesi, gerekce: z.string() });
export const kapanisDefterSatiri = kisiZamani.extend({
  olay: z.enum(KAPANIS_OLAYLARI), gerekce: z.string().nullable(), madde: kapanisMaddesi.nullable(),
});
export const kapanisCevabi = z.object({
  uretimEmriId: KIMLIK,
  emirNo: z.string(),
  urun: z.object({ kod: z.string(), ad: z.string() }),
  emirTuru: z.enum(EMIR_TURLERI),
  // 4282: partilere dağıtılmış ana emir (üst kayıt) 0 adetli olabilir.
  adet: z.number().int().nonnegative(),
  saglamAdet: z.number().int().nonnegative(),
  bitis: zamanSemasi,
  asama: z.enum(KAPANIS_ASAMALARI),
  // Yalnız tamamda dolu.
  sonuc: z.enum(KAPANIS_SONUCLARI).nullable(),
  // Göçten önce bitmiş emir: onaysız tamam sayıldı (1072 a varsayımı); maddeleri ve onayları yoktur.
  eski: z.boolean(),
  maddeler: z.array(kapanisMaddeSemasi),
  onaylar: z.object({ kalite: kisiZamani.nullable(), mudur: kisiZamani.nullable() }),
  muafiyetler: z.array(kapanisMuafiyeti),
  defter: z.array(kapanisDefterSatiri),
  surum: surumSemasi,
});
// Varsayılan: tamamlanmamış kapanışlar (belge ve onay), en eski biten önce. asama=tamam son tamamlananlar önce.
// onay: yalnız bu onayı verilmemiş, onaya açık kapanışlar.
export const kapanislarSorgusu = z.object({
  ...listeSorguAlanlari(['emir', 'parca', 'adet', 'asama', 'bekleme']), asama: z.enum(KAPANIS_ASAMALARI).optional(), onay: z.enum(KAPANIS_ONAYLARI).optional(), ara: aramaMetni,
});
export const kapanisListeSatiri = z.object({
  uretimEmriId: KIMLIK, emirNo: z.string(), urun: z.object({ kod: z.string(), ad: z.string() }),
  adet: z.number().int().nonnegative(), saglamAdet: z.number().int().nonnegative(), bitis: zamanSemasi,
  asama: z.enum(KAPANIS_ASAMALARI), sonuc: z.enum(KAPANIS_SONUCLARI).nullable(),
  // Onaya açık kapanışta verilmemiş onaylar; belge ve tamamda boş.
  bekleyenOnaylar: z.array(z.enum(KAPANIS_ONAYLARI)),
  eksikMadde: z.number().int().nonnegative(),
});
export const kapanisListeCevabi = listeCevapSemasi(kapanisListeSatiri);

export type KapanisMaddesi = (typeof KAPANIS_MADDELERI)[number];
export type DisKapanisMaddesi = (typeof DIS_KAPANIS_MADDELERI)[number];
export type KapanisMaddeHali = (typeof KAPANIS_MADDE_HALLERI)[number];
export type KapanisAsamasi = (typeof KAPANIS_ASAMALARI)[number];
export type KapanisOnayi = (typeof KAPANIS_ONAYLARI)[number];
export type KapanisOlayi = (typeof KAPANIS_OLAYLARI)[number];
export type KapanisSonucu = (typeof KAPANIS_SONUCLARI)[number];
export type KapanisOnayGovdesi = z.input<typeof kapanisOnayGovdesi>;
export type KapanisRetGovdesi = z.input<typeof kapanisRetGovdesi>;
export type KapanisMuafGovdesi = z.input<typeof kapanisMuafGovdesi>;
export type KapanisGeriAcGovdesi = z.input<typeof kapanisGeriAcGovdesi>;
export type EmirKapatGovdesi = z.input<typeof emirKapatGovdesi>;
export type KapanisCevabi = z.output<typeof kapanisCevabi>;
export type KapanislarSorgusu = z.output<typeof kapanislarSorgusu>;
export type KapanisListeSatiri = z.output<typeof kapanisListeSatiri>;
export type KapanisListeCevabi = z.output<typeof kapanisListeCevabi>;
// Sahibi modülün çözücüsünün emir başına verdiği bilgi.
// Sunucu imzası: (db, uretimEmriId) => Promise<KapanisMaddeBilgisi | null>; null ya da kayıtsız madde "bilinmiyor" olur ve durdurmaz.
export interface KapanisMaddeBilgisi { durum: 'tamam' | 'eksik' | 'gerekmez'; ayrinti: string | null }

/* ---------------- dış işlem emri (DIE, 2428) ---------------- */
// Her dış işlem (fason) tek belgedir: emre bağlı fason adımda iş emriyle 1:1, stoktaki partide parti kimliğiyle. Durum türetilir.
// dondu: gönderilenin hepsi döndü, tamamlama bekleniyor.
export const DIS_ISLEM_EMRI_DURUMLARI = ['acik', 'disarida', 'kismi_dondu', 'dondu', 'tamamlandi', 'iptal'] as const;
export type DisIslemEmriDurumu = (typeof DIS_ISLEM_EMRI_DURUMLARI)[number];
// plan: plandaki fason adımdan kendiliğinden; talep: Fason türündeki satın alma talebinden; elle: kişi açtı; goc: canlıya geçişte açık işe.
export const DIS_ISLEM_EMRI_ACILISLARI = ['plan', 'talep', 'elle', 'goc'] as const;
const DIE_ACIKLAMA = 500;

export const disIslemEmriParametresi = z.object({ id: yolKimligi });
const dieKaynagi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('emir'), uretimEmriId: KIMLIK, emirNo: z.string(), isEmriId: KIMLIK, opNo: z.number().int(), adim: z.string().nullable() }),
  z.object({ tur: z.literal('parti'), partiId: KIMLIK, konumId: KIMLIK.nullable() }),
]);
const dieHareketi = z.object({
  id: KIMLIK, yon: z.enum(['gidis', 'donus']), adet: z.number().int(), hurda: z.number().int().nullable(),
  kisi: z.object({ id: KIMLIK, ad: z.string() }), zaman: zamanSemasi,
});
export const disIslemEmriSemasi = z.object({
  id: KIMLIK, no: z.string(), kaynak: dieKaynagi, durum: z.enum(DIS_ISLEM_EMRI_DURUMLARI), acilis: z.enum(DIS_ISLEM_EMRI_ACILISLARI),
  malzeme: z.object({ no: KIMLIK, kod: z.string(), ad: z.string() }).nullable(),
  operasyonTipi: z.object({ id: KIMLIK, kod: z.string(), ad: z.string() }).nullable(),
  hizmet: z.object({ no: KIMLIK, kod: z.string(), ad: z.string() }).nullable(),
  firmaId: KIMLIK.nullable(), adet: z.number().int().nullable(), planlananGidis: tarihSemasi.nullable(), termin: tarihSemasi.nullable(),
  aciklama: z.string().nullable(), gonderilen: z.number().int(), donen: z.number().int(), hurda: z.number().int(),
  olusturan: z.object({ id: KIMLIK, ad: z.string() }).nullable(), olusturmaZamani: zamanSemasi, surum: z.number().int(),
  hareketler: z.array(dieHareketi),
});
export const disIslemEmriCevabi = z.object({ disIslemEmri: disIslemEmriSemasi });

// Elle açma (2428-1): emrin fason adımına; stoktaki partinin belgesi partiyi denetleyen stok ucundan açılır.
export const disIslemEmriAcGovdesi = z.object({
  isEmriId: KIMLIK,
  aciklama: z.string().trim().max(DIE_ACIKLAMA, `Açıklama en çok ${DIE_ACIKLAMA} karakterdir.`).nullable().prefault(null),
}).strict();
export const disIslemEmriIptalGovdesi = z.object({ surum: surumSemasi }).strict();

export type DisIslemEmri = z.output<typeof disIslemEmriSemasi>;
export type DisIslemEmriCevabi = z.output<typeof disIslemEmriCevabi>;
export type DisIslemEmriAcGovdesi = z.input<typeof disIslemEmriAcGovdesi>;
export type DisIslemEmriIptalGovdesi = z.input<typeof disIslemEmriIptalGovdesi>;

// Excel ile var olan emirleri güncelleme (2627 2/2 c, kart 2704): satır bir emirdir ve yalnız sayfada da değişen alanları taşır
// (öncelik, taslağı plana alma). Her satır emrin önizlemedeki sürümüyle gelir; hepsi tek işlemde, biri reddedilirse hiçbiri yazılmaz.
// Satır yalnız emrin kendi satırını yazar (iş emri açmaz); sınır öteki toplu girişlerinki gibi ortak toplu sınırdır.
export const EMIR_TOPLU_GUNCELLE_EN_COK = TOPLU_EN_COK_SATIR;
// Emir önceliği (1 acil ... 4 düşük). Öteki öncelik alanları kilit kalkınca bu sabite taşınır (Mimar notu, 2704).
export const emirOncelikSemasi = z.number().int().min(1, 'Öncelik 1-4 olmalı.').max(4, 'Öncelik 1-4 olmalı.');
export const emirTopluGuncelleSatiri = z.object({
  satir: z.number().int().min(1).max(1_048_576),
  id: KIMLIK,
  surum: surumSemasi,
  oncelik: emirOncelikSemasi.optional(),
  planaAl: z.literal(true).optional(),
}).strict().refine((x) => x.oncelik !== undefined || x.planaAl !== undefined, 'Satırda değişecek alan yok.');
export const emirTopluGuncelleGovdesi = z.object({
  satirlar: z.array(emirTopluGuncelleSatiri).min(1).max(EMIR_TOPLU_GUNCELLE_EN_COK)
    .refine((x) => new Set(x.map((y) => y.satir)).size === x.length, 'Satır numarası iki kez var.')
    .refine((x) => new Set(x.map((y) => y.id)).size === x.length, 'Aynı emir dosyada iki kez var.'),
}).strict();
export const emirTopluGuncelleCevabi = z.object({ eklenen: z.literal(0), guncellenen: z.number().int().min(0) });
export type EmirTopluGuncelleGirdisi = z.output<typeof emirTopluGuncelleGovdesi>;
export type EmirTopluGuncelleSatiri = z.input<typeof emirTopluGuncelleSatiri>;
export type EmirTopluGuncelleCevabi = z.output<typeof emirTopluGuncelleCevabi>;

// 2721: başlamış emri arşive alma. Önizleme ekranın uyarısını kurar (cümleler sunucunun); `engel` doluysa komut reddedilir.
export const arsivOnizlemeCevabi = z.object({
  surum: surumSemasi,
  calisan: z.array(z.object({ opNo: z.number().int().nullable(), ad: z.string().nullable(), operator: z.string().nullable() })),
  saglam: z.number().int().nullable(),
  hurda: z.number().int().nullable(),
  kararBekleyen: z.number().int().nullable(),
  fasonda: z.array(z.object({ opNo: z.number().int(), adet: z.number().int() })),
  hataliAcik: z.number().int(),
  engel: z.string().nullable(),
  uyarilar: z.array(z.string()),
});
export const arsiveAlGovdesi = z.object({ surum: surumSemasi, onay: z.literal(true) }).strict();
// İptal ve öteki emir komutlarıyla aynı cevap: emrin son hâli.
export const arsiveAlCevabi = adimliEmirCevabi;
export type ArsivOnizlemeCevabi = z.output<typeof arsivOnizlemeCevabi>;
export type ArsiveAlGovdesi = z.input<typeof arsiveAlGovdesi>;
export type ArsiveAlCevabi = z.output<typeof arsiveAlCevabi>;

// Adım Durumu (2893): her iş emrinin son durumu tek statüyle. Statüyü sunucu emrin, hazırlığın ve çalışmanın hâlinden türetir;
// yetkili kişi statüyü elle yazabilir (sistem statüsü değişince elle statü düşer) ve hazırlık maddesini elle onaylayabilir
// (2893-2 b: elle onay durduran maddede de başlatmayı açar; gerekçe zorunludur). Yazma `uretim-emirleri.adim-durumu-yaz` (2893-1 a).
// Sıra öncelik sırasıdır: bir adımda birden çok neden varsa görünen statü listede önce gelenidir (bitti en sonda değil, ilk denetlenir).
export const ADIM_STATULERI = [
  'bitti', 'iptal', 'uretimde', 'duraklatildi', 'durdu', 'fasonda', 'beklemede', 'program', 'cizim', 'yayin', 'makine', 'talep', 'siparis', 'malzeme',
  'firma', 'bekleme', 'baslayabilir', 'onceki', 'diger',
] as const;
export const adimStatusu = z.enum(ADIM_STATULERI);
// Elle yazılabilen statüler: çalışma, bitiş ve "Başlayabilir" sistemden gelir; yanlış "Bitti" ya da "Üretimde" planı yanıltır.
// "Terminale gönderilmedi" (yayin) da sistemden gelir (3299 a): gönderimi Arkon bilir, elle kayıt onunla çelişebilir. Eski elle kayıt okunur.
export const ELLE_YAZILAN_STATULER = [
  'program', 'cizim', 'makine', 'talep', 'siparis', 'malzeme', 'firma', 'fasonda', 'onceki', 'diger',
] as const satisfies readonly (typeof ADIM_STATULERI)[number][];
// 3322: 'eksik' elle "hazır değil"; 'onay-kaldir' elle değerin (hazır ya da hazır değil) kaldırılmasıdır.
// talimat-atlama: değer eylem (baslat, bitir), not atlanan madde adları (3338-4 a).
export const ADIM_DURUMU_OLAYLARI = ['statu', 'statu-kaldir', 'onay', 'onay-kaldir', 'eksik', 'talimat-atlama'] as const;
// Durduran maddede gerekçe zorunlu; uyaran maddede boş olabilir (sunucu kuralı, kurallar.ts).
const kisaNot = z.string().trim().max(500).nullable();
export const elleStatuGovdesi = z.object({
  statu: z.enum(ELLE_YAZILAN_STATULER),
  not: kisaNot,
  // İstemcinin gördüğü sistem statüsü; sunucudakiyle aynı değilse yazılmaz (409), kişi güncel durumu görüp yeniden karar verir.
  sistemStatusu: adimStatusu,
}).strict();
export const elleStatuKaldirGovdesi = z.object({}).strict();
// 5656: emrin kendisine elle yazılan durum. Adımların statüsünü, sayımı ve stoğu değiştirmez; emrin durumu değişince düşer.
export const emirElleSemasi = z.object({
  id: KIMLIK, statu: adimStatusu, not: z.string().nullable(), kisiAdi: z.string().nullable(), zaman: zamanSemasi,
});
export const emirStatuGovdesi = z.object({
  statu: z.enum(ELLE_YAZILAN_STATULER),
  not: kisaNot,
  // İstemcinin gördüğü emir durumu ve açık elle durum (yoksa null); sunucudakiyle aynı değilse yazılmaz (409).
  emirDurumu,
  oncekiId: KIMLIK.nullable(),
}).strict();
export const emirStatuKaldirGovdesi = z.object({ oncekiId: KIMLIK }).strict();
export const EMIR_STATU_OLAYLARI = ['yaz', 'kaldir', 'dustu'] as const;
export const emirStatuCevabi = z.object({
  emirDurumu,
  elle: emirElleSemasi.nullable(),
  // En yeni başta; dustu: emrin durumu değiştiği için kendiliğinden kalktı (kişisi yoktur).
  gecmis: z.array(z.object({
    id: KIMLIK, olay: z.enum(EMIR_STATU_OLAYLARI), statu: adimStatusu.nullable(), not: z.string().nullable(), kisiAdi: z.string().nullable(), zaman: zamanSemasi,
  })),
});
export const hazirlikOnayiGovdesi = z.object({
  madde: hazirlikMaddesi,
  gerekce: kisaNot,
  // İstemcinin gördüğü madde hâli; değişmişse yazılmaz (409).
  sistemHali: hazirlikHaliSemasi,
}).strict();
export const hazirlikOnayiKaldirGovdesi = z.object({ madde: hazirlikMaddesi }).strict();
// 3322: elle "hazır değil". Gerekçe isteğe bağlıdır; istemcinin gördüğü hâl sunucudakiyle aynı değilse yazılmaz (409).
export const hazirlikElleEksikGovdesi = hazirlikOnayiGovdesi;
// 3249 b: Adım Durumu'ndan hazırlık listesi. Yalnız ön hazırlık ve hazırlık aşaması yazılır; üretim aşamasının kontrolleri operatörün
// parça başında yaptığıdır ve matristen yazılmaz (Risk K5). İşaret kaynağıyla saklanır (K4): 'terminal' operatör, 'adim-durumu' ofis.
export const LISTE_ASAMALARI = ['on_hazirlik', 'hazirlik'] as const satisfies readonly (typeof TALIMAT_ASAMALARI)[number][];
export const AZAMI_LISTE_MADDESI = 40;
// 3249-2 a: listenin kontrol noktası; rota talimatının kontrol şemasıyla aynı biçim ('yok' listede onay sayılır). Sözleşme rota.ts'i
// ithal edemez (rota.ts bu dosyayı ithal eder); sınırlar rota KONTROL şemasındakiyle aynıdır.
export const LISTE_KONTROL_TURLERI = ['onay', 'olcum', 'foto', 'secim'] as const;
export const AZAMI_LISTE_SECENEGI = 10;
export const listeKontrolSemasi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('onay') }).strict(),
  z.object({
    tur: z.literal('olcum'), ad: metin(60, 'Ölçümün adı zorunlu.'), alt: z.number().finite().nullable(), ust: z.number().finite().nullable(),
    birim: z.string().trim().max(12),
  }).strict(),
  z.object({ tur: z.literal('foto'), aciklama: z.string().trim().max(120).nullable() }).strict(),
  z.object({
    tur: z.literal('secim'),
    secenekler: z.array(metin(60, 'Seçenek boş olamaz.')).min(2, 'Seçimde en az iki seçenek olur.').max(AZAMI_LISTE_SECENEGI, `Seçimde en çok ${String(AZAMI_LISTE_SECENEGI)} seçenek olur.`),
  }).strict(),
]);
// Ofisten girilen kanıt (3249-2 a, Risk K3): ölçüm, seçim ya da yüklenmiş fotoğrafın özeti ve adı; en çok biri. Türü maddenin
// kontrolüyle sunucu eşler. Fotoğraf önce dosya modülüne yüklenir, bağ bu komutta kurulur.
export const listeKanitiGirdisi = z.object({
  olcum: z.number().finite().optional(),
  secim: z.string().trim().min(1).max(AZAMI_KANIT_SECIMI).optional(),
  foto: z.object({ ozet: z.string().regex(/^[0-9a-f]{64}$/, 'Geçersiz dosya özeti.'), ad: metin(120, 'Dosya adı zorunlu.') }).strict().optional(),
}).strict().refine((k) => [k.olcum, k.secim, k.foto].filter((x) => x !== undefined).length === 1, { message: 'Kanıt tek değer olur.' });
export const listeIsaretleGovdesi = z.object({
  adimId: KIMLIK,
  tamam: z.boolean(),
  // Ölçüm, seçim ya da fotoğraf maddesi kanıtla işaretlenir; işaretli maddeye yeni kanıt değeri değiştirir. Onay maddesinde verilmez.
  kanit: listeKanitiGirdisi.optional(),
}).strict();
export const listeEkleGovdesi = z.object({
  ad: metin(120, 'Madde adı zorunlu.'),
  asama: z.enum(LISTE_ASAMALARI),
  // Gönderilmeyen kontrol onaydır (ilk dilimin istemcisi). Onaydan başka tür yalnız hazırlık aşamasında eklenir (Risk K5).
  kontrol: listeKontrolSemasi.prefault({ tur: 'onay' }),
  // "Şablona da ekle" (3249-2 a, Risk K2): adımın operasyon tipinin emre gelen şablonuna da yeni sürümle eklenir; varsayılan kapalı.
  sablonaEkle: z.boolean().prefault(false),
}).strict();
// 3494-3 a: elle eklenen madde kaldırılır (iz kalır, geri alınmaz); rota talimatından gelen madde kaldırılmaz.
export const listeKaldirGovdesi = z.object({ adimId: KIMLIK }).strict();
export const listeFotografiParametresi = z.object({
  id: z.coerce.number().int().positive().max(TAM_SAYI_UST), adimId: z.coerce.number().int().positive().max(TAM_SAYI_UST),
  ozet: z.string().regex(/^[0-9a-f]{64}$/),
});
const listeMaddesiSemasi = z.object({
  adimId: KIMLIK, ad: z.string(), aciklama: z.string().nullable(), asama: z.enum(LISTE_ASAMALARI), tamam: z.boolean(),
  kisiAdi: z.string().nullable(), zaman: zamanSemasi.nullable(), kaynak: z.enum(['terminal', 'adim-durumu']).nullable(),
  // Ölçüm, seçim ya da fotoğraf kanıtının kısa metni; yoksa null.
  kanit: z.string().nullable(),
  // 3249-2 a: maddenin kontrolü (eski ve talimatsız maddede null: onay sayılır), kanıtın kendisi ve sınır dışı bayrağı (sunucu hesaplar;
  // sınırı ya da ölçümü olmayanda null). Fotoğraf özeti liste fotoğrafı ucundan okunur.
  kontrol: listeKontrolSemasi.nullable(),
  olcum: z.number().nullable(), secim: z.string().nullable(), fotoOzet: z.string().nullable(), sinirDisi: z.boolean().nullable(),
  // Adım Durumu'ndan eklenen maddede ekleyen ve zaman; talimattan ya da şablondan gelende null.
  ekleyenAdi: z.string().nullable(), eklenme: zamanSemasi.nullable(),
});
// 2893 D2: adımı bekleten açık tedarik satırı (hammadde talebi ya da siparişi, fason talebi). Yalnız numara, aşama ve beklenen teslim;
// fiyat ve tedarikçi yok (operatör terminali de okur, 2893-3 b). Sipariş no ve termin yalnız sipariş aşamasında dolu.
export const adimTedarikSemasi = z.object({
  asama: z.enum(['talep', 'siparis']), fason: z.boolean(), talepNo: z.string(), siparisNo: z.string().nullable(), termin: tarihSemasi.nullable(),
});
// 3741: operasyona (iş emrine) özel şablon farkı. Yazma yetkisi emre özel farkla aynıdır; "Şablona dön" farkı kaldırır (defter yalnız eklenir).
export const opSablonFarkiSemasi = z.object({ madde: hazirlikMaddeKodu, gerekli: z.boolean(), kisiAdi: z.string().nullable(), an: zamanSemasi, gerekce: z.string().nullable() });
export const opSablonFarkiGovdesi = z.object({ madde: hazirlikMaddeKodu, gerekli: z.boolean(), gerekce: metin(450, 'Gerekçe yaz.') }).strict();
export const opSablonFarkiKaldirGovdesi = z.object({ madde: hazirlikMaddeKodu }).strict();
// Yazma uçlarının cevabı yalnız o OP'nin farklarıdır: ucun yetkisi şablon yazmadır, Adım Durumu okuma yetkisi aranmaz; ekran Adım Durumu'nu ayrı okur.
export const opSablonFarklariCevabi = z.object({ isEmriId: z.number().int(), farklar: z.array(opSablonFarkiSemasi) });
export type OpSablonFarklariCevabi = z.output<typeof opSablonFarklariCevabi>;
export type OpSablonFarki = z.output<typeof opSablonFarkiSemasi>;
export type OpSablonFarkiGovdesi = z.output<typeof opSablonFarkiGovdesi>;
export type OpSablonFarkiKaldirGovdesi = z.output<typeof opSablonFarkiKaldirGovdesi>;
// 5363: iş terminalde açılıyor mu; "Terminale gönderildi" maddesi şablonda kapalıyken de doludur. null: adım terminale gitmez (fason,
// kaynağında muayene, kararı bekleyen kalite adımı). Alan isteğe bağlıdır: olmayan cevap bugünkü gibi okunur.
const terminalHaliSemasi = z.enum(['gonderildi', 'gonderilmedi']);
export const adimDurumuCevabi = z.object({
  emirId: KIMLIK,
  emirNo: z.string(),
  urun: z.object({ kod: z.string(), ad: z.string() }),
  adet: z.number().int().nonnegative(),
  teslim: tarihSemasi.nullable(),
  durum: emirDurumu,
  // Rota ilerlemesi (1944); iş emri olmayan emirde null.
  rotaYuzde: yuzdeSemasi.nullable(),
  // Emir geneli matris (2060 a); elle onaylı madde hâli 'muaf'tır, onay ayrıntısı adımın `onaylar` listesindedir.
  hazirlik: hazirlikCevabi,
  adimlar: z.array(z.object({
    isEmriId: KIMLIK,
    opNo: z.number().int(),
    ad: z.string(),
    durum: isEmriDurumu,
    calisma: calismaDurumu.nullable(),
    bagimlilik: z.enum(BAGIMLILIKLAR),
    fason: z.boolean(),
    hedef: z.number().int().nonnegative(),
    yapilan: z.number().int().nonnegative(),
    yuzde: yuzdeSemasi,
    sonradan: sonradanSemasi,
    sistemStatusu: adimStatusu,
    // Sistem statüsünün nedenleri, önce gelen önce; boş olabilir.
    nedenler: z.array(z.string()),
    // Adımın madde hâlleri (emir düzeyindeki madde emrin bilgisi, onay adımın); ham onaysız hâldir: elle onayın neyi açtığını gösterir.
    maddeler: z.array(z.object({ madde: hazirlikMaddesi, hal: hazirlikHaliSemasi, ham: hazirlikHaliSemasi })),
    tedarik: z.array(adimTedarikSemasi),
    elle: z.object({ statu: adimStatusu, not: z.string().nullable(), kisiAdi: z.string().nullable(), zaman: zamanSemasi }).nullable(),
    onaylar: z.array(z.object({
      madde: hazirlikMaddesi, gerekce: z.string().nullable(), sistemHali: hazirlikHaliSemasi, kisiAdi: z.string().nullable(), zaman: zamanSemasi,
    })),
    // 3322: açık elle "hazır değil" maddeler; yalnız elle kaldırılır. Onaylarla aynı maddede birlikte olmaz (son kayıt geçerlidir).
    elleEksikler: z.array(z.object({
      madde: hazirlikMaddesi, gerekce: z.string().nullable(), sistemHali: hazirlikHaliSemasi, kisiAdi: z.string().nullable(), zaman: zamanSemasi,
    })),
    gecmis: z.array(z.object({
      olay: z.enum(ADIM_DURUMU_OLAYLARI), deger: z.string(), not: z.string().nullable(), kisiAdi: z.string().nullable(), zaman: zamanSemasi,
    })),
    // 3249 b: adımın ön hazırlık ve hazırlık listesi, sırasıyla.
    liste: z.array(listeMaddesiSemasi),
    // Adımın operasyon tipinin emre gelen şablonu ("Şablona da ekle" hedefi); yoksa null.
    sablon: z.object({ id: KIMLIK, kod: z.string(), ad: z.string() }).nullable(),
    // 3741: bu operasyona özel şablon farkı (geçerli hal); emir düzeyindeki fark buraya girmez.
    sablonFarklari: z.array(opSablonFarkiSemasi),
    // 3708: kaynağında muayene adımı (belgeleri açılımda yüklenir). İsteğe bağlı: sunucu her zaman yazar.
    muayene: z.boolean().optional(),
    // 5363: matristeki `terminal` ile aynı.
    terminal: terminalHaliSemasi.nullable().optional(),
    // 5656: adımın elle yazılan son durum notu (matristekiyle aynı). İsteğe bağlı: sunucu her zaman yazar.
    sonDurum: z.lazy(() => sonDurumSemasi).nullable().optional(),
  })),
  // 5656: emrin kendi notu ve elle yazılan durumu.
  sonDurum: z.lazy(() => sonDurumSemasi).nullable().optional(),
  emirElle: emirElleSemasi.nullable().optional(),
  // 3249-2 a: okuyanın ek yetkileri; yazma uçları aynısını sunucuda arar. sablon: talimat yazma. 3494-3 a: ek madde listededir.
  yetki: z.object({ sablon: z.boolean() }),
});
// Terminal okuması (2893-3 b): operatör yalnız statüyü, nedeni ve elle yazılmış statünün kendisini görür; kişi adı, gerekçe ve geçmiş yok.
// 3322 (Risk K5): elle "hazır değil" maddenin nedeni koyanın adıyla gelir (engeli kim kaldırır); gerekçe ve geçmiş yine yok.
export const adimDurumuTerminalCevabi = z.object({
  emirId: KIMLIK,
  adimlar: z.array(z.object({
    isEmriId: KIMLIK, opNo: z.number().int(), ad: z.string(), statu: adimStatusu, elle: z.boolean(), yuzde: yuzdeSemasi,
    nedenler: z.array(z.string()),
    tedarik: z.array(adimTedarikSemasi),
    // 4240 D4: adımın yeri ve adedi (İş ayrıntısı Rota sekmesi). Fason adımda firma adı gitmez (terminalde tedarikçi yok), yalnız fason işareti.
    // İsteğe bağlı: alanı bilmeyen eski cevap ve sahte veri geçerli kalır; ekran yoksa "—" yazar.
    istasyon: z.string().nullable().optional(),
    // 4646: adımın istasyon kimliği (Rota sekmesinde adımın giren ve çıkan malzemesini okumak için). İsteğe bağlı: eski cevap geçerli kalır.
    istasyonId: z.number().int().nullable().optional(),
    makine: z.string().nullable().optional(),
    fason: z.boolean().optional(),
    hedef: z.number().int().nonnegative().optional(),
    yapilan: z.number().int().nonnegative().optional(),
    // 4366 a: bekleyen adımın öncül beklemesi (kuruma, soğuma) sürüyorsa bitiş anı; yoksa null. İsteğe bağlı: eski cevap geçerli kalır.
    beklemeBitisi: zamanSemasi.nullable().optional(),
    // 4877 D3c: sınır dışı ölçüm yüzünden kalite kararına ayrılmış parça. İsteğe bağlı: eski cevap geçerli kalır.
    ayrilan: z.number().int().nonnegative().optional(),
  })),
  // 3050 a: emir beklemedeyse nedenin adı; terminal adım başlatmayı ve devamı kapatır. İsteğe bağlı: eski istemci verisi geçerli kalır.
  bekletme: z.string().nullable().optional(),
});
// Adım Durumu matrisi (3604): açık emirlerin adımları tek okumada, hafif (hazırlık ayrıntısı ve liste yok). Elle statü ve yazılabilirlik adım başınadır;
// "yazilabilir" yalnız göstergedir, yazımda karar sunucudadır (kalem başına, adim-matrisi-kurali.ts).
export const ADIM_MATRISI_EN_COK_EMIR = 500;
export const adimMatrisiSorgusu = z.object({
  // Verilirse yalnız bu emirler gelir, bitmiş ve iptal olanlar dahil (biten liste sayfa sayfa sorar); verilmezse bütün açık emirler.
  emirler: z.string().max(6000).regex(/^\d{1,9}(,\d{1,9})*$/).transform((m) => [...new Set(m.split(',').map(Number))]).pipe(z.array(KIMLIK).max(ADIM_MATRISI_EN_COK_EMIR)).optional(),
});
export const adimMatrisiCevabi = z.object({
  emirler: z.array(z.object({
    emirId: KIMLIK,
    emirNo: z.string(),
    urun: z.object({ kod: z.string(), ad: z.string() }),
    durum: emirDurumu,
    teslim: tarihSemasi.nullable(),
    // 4293: emir sütunları (adet, rota revizyonu, emrin son hareketi) ve emir başına son durum notu (adımları değiştirmez).
    adet: z.number().int().nonnegative().optional(),
    revizyon: z.string().nullable().optional(),
    sonGuncelleme: zamanSemasi.nullable().optional(),
    sonDurum: z.lazy(() => sonDurumSemasi).nullable().optional(),
    // 5656: emre elle yazılan durum; yoksa null.
    emirElle: emirElleSemasi.nullable().optional(),
    // 4711: emir beklemede (3050). İsteğe bağlı: eski istemci verisi geçerli kalır.
    beklemede: z.boolean().optional(),
    // 4711: emrin üretim lotlarının malzeme kartı (4706). basilacak null: basıldı; doluysa Etiket Merkezi'nde basılacak kayıt.
    malzemeKartlari: z.array(z.object({
      lotNo: z.string(), basilacak: z.object({ tur: z.enum(['malzeme-karti', 'teslim']), id: KIMLIK }).nullable(),
    })).optional(),
    adimlar: z.array(z.object({
      isEmriId: KIMLIK,
      opNo: z.number().int(),
      ad: z.string(),
      // 4627: Hazırlık listesinin "Operasyona göre" görünümü adımı şablonun türüyle gruplar. İsteğe bağlı: eski istemci verisi geçerli kalır.
      operasyonTipiId: KIMLIK.nullable().optional(),
      // 5765: çok katmanlı emirde alt parçanın dal adı ("K1") ve kendi rotasındaki OP; emrin kendi adımında null.
      dal: z.object({ ad: z.string(), kaynakOpNo: z.number().int().nullable() }).nullable().optional(),
      durum: isEmriDurumu,
      hedef: z.number().int().nonnegative(),
      yapilan: z.number().int().nonnegative(),
      yuzde: yuzdeSemasi,
      sonradan: sonradanSemasi,
      sistemStatusu: adimStatusu,
      elle: z.object({ statu: adimStatusu, not: z.string().nullable(), kisiAdi: z.string().nullable(), zaman: zamanSemasi }).nullable(),
      // 5656: adımın son durum notu; yoksa null, temizlenmişse metni null.
      sonDurum: z.lazy(() => sonDurumSemasi).nullable().optional(),
      // 3741: hücrede "şablondan N fark": bu operasyona özel şablon farkları ile elle eklenen (şablon dışı) hazırlık maddelerinin toplamı.
      sablondanFark: z.number().int().nonnegative(),
      // 4711: Hazırlık listesi adımın yerini, canlı plandaki başlangıcını, beklediği önceki adımları (iş emri) ve açık tedariğini gösterir.
      // Yer ya da plan yoksa null; fason adımın makinesi ve firması yazılmaz. İsteğe bağlı: eski istemci verisi geçerli kalır.
      istasyon: z.string().nullable().optional(),
      makine: z.string().nullable().optional(),
      fason: z.boolean().optional(),
      terminal: terminalHaliSemasi.nullable().optional(),
      planBaslangic: zamanSemasi.nullable().optional(),
      beklenen: z.array(KIMLIK).optional(),
      tedarik: z.array(adimTedarikSemasi).optional(),
      // 3738: adımın hazırlık maddeleri (hâl elle değeri içerir, ham içermez); elle: açık elle onay ('hazir') ya da elle "hazır değil" ('eksik').
      maddeler: z.array(z.object({
        madde: hazirlikMaddesi, hal: hazirlikHaliSemasi, ham: hazirlikHaliSemasi,
        elle: z.object({ tur: z.enum(['hazir', 'eksik']), gerekce: z.string().nullable(), kisiAdi: z.string().nullable(), zaman: zamanSemasi }).nullable(),
      })),
    })),
  })),
  // Okuyanın yazma yetkisi (ekran seçimi kapatır; yazma ucu aynı yetkiyi sunucuda arar).
  yazabilir: z.boolean(),
});
// 4293: emir başına son durum notu (yalnız ekleme defteri; güncel = emrin son satırı). Temizle metinsiz satırdır. Etiket isteğe bağlı,
// elle statü listesinden ("neden bekliyor"); adım statüsünü değiştirmez.
export const sonDurumSemasi = z.object({
  id: KIMLIK,
  metin: z.string().nullable(),
  etiket: z.enum(ELLE_YAZILAN_STATULER).nullable(),
  kisiAdi: z.string().nullable(),
  zaman: zamanSemasi,
});
export const sonDurumGovdesi = z.object({
  // null: temizle (son durum boşalır, geçmiş kalır).
  metin: z.string().trim().min(1, 'Not boş olamaz.').max(SON_DURUM_EN_COK).nullable(),
  etiket: z.enum(ELLE_YAZILAN_STATULER).nullable(),
  // İstemcinin gördüğü son kaydın kimliği; sunucudakiyle aynı değilse yazılmaz (409, araya başka yazım girdi).
  oncekiId: KIMLIK.nullable(),
}).strict();
// 5656: adımın notu. Neden seçilmez: adımın kendi durumu vardır.
export const adimSonDurumGovdesi = sonDurumGovdesi.omit({ etiket: true });
export const sonDurumGecmisiCevabi = z.object({ kayitlar: z.array(sonDurumSemasi) });
export type SonDurum = z.output<typeof sonDurumSemasi>;
export type AdimSonDurumGovdesi = z.input<typeof adimSonDurumGovdesi>;
export type EmirElle = z.output<typeof emirElleSemasi>;
export type EmirStatuGovdesi = z.input<typeof emirStatuGovdesi>;
export type EmirStatuKaldirGovdesi = z.input<typeof emirStatuKaldirGovdesi>;
export type EmirStatuCevabi = z.output<typeof emirStatuCevabi>;
export type SonDurumGovdesi = z.input<typeof sonDurumGovdesi>;
export type SonDurumGecmisiCevabi = z.output<typeof sonDurumGecmisiCevabi>;
// Toplu elle statü: kalem başına bağımsız işlem (bayat kalem ötekileri bozmaz). statu null = otomatiğe dön.
export const statuTopluGovdesi = z.object({
  kalemler: z.array(z.object({
    emirId: KIMLIK,
    isEmriId: KIMLIK,
    statu: z.enum(ELLE_YAZILAN_STATULER).nullable(),
    not: kisaNot,
    // İstemcinin gördüğü sistem statüsü; sunucudakiyle aynı değilse kalem yazılmaz ('eski').
    sistemStatusu: adimStatusu,
  }).strict()).min(1, 'En az bir adım seçin.').max(TOPLU_EN_COK_KALEM, `Tek seferde en çok ${String(TOPLU_EN_COK_KALEM)} adım yazılır.`),
  // Tek hücreden uyarıyla yazım: sistem statüsü Üretimde, Duraklatıldı ya da Durdu olan adım yalnız bu açıkken yazılır.
  calisanOnay: z.boolean().prefault(false),
}).strict();
export const STATU_TOPLU_SONUCLARI = ['yazildi', 'kaldirildi', 'atlandi', 'eski', 'ret'] as const;
export const statuTopluCevabi = z.object({
  kalemler: z.array(z.object({
    emirId: KIMLIK,
    isEmriId: KIMLIK,
    sonuc: z.enum(STATU_TOPLU_SONUCLARI),
    // atlandi, eski ve ret'te sebebin düz metni; başarıda null.
    neden: z.string().nullable(),
  })),
});
// 3738 dilim 2: bir hazırlık maddesinin birçok adımda elle onayı, elle "hazır değil" işareti ya da elle değerin kaldırılması. Her kalem tek adımdaki
// uçla (hazirlik-onayla, hazirlik-elle-eksik, hazirlik-onay-kaldir) aynı kuralla ve birbirinden bağımsız karara girer; sonuç statu-toplu ile aynı biçimdedir.
export const HAZIRLIK_TOPLU_ISLEMLERI = ['onayla', 'eksik', 'kaldir'] as const;
export const hazirlikTopluGovdesi = z.object({
  madde: hazirlikMaddesi,
  kalemler: z.array(z.object({
    emirId: KIMLIK,
    isEmriId: KIMLIK,
    islem: z.enum(HAZIRLIK_TOPLU_ISLEMLERI),
    // Elle onay ve elle eksikte kalemin gerekçesi (durduran maddede onay için zorunlu); kaldırmada yok sayılır.
    gerekce: kisaNot,
    // İstemcinin gördüğü madde hâli; değişmişse kalem yazılmaz ('eski').
    sistemHali: hazirlikHaliSemasi,
  }).strict()).min(1, 'En az bir adım seçin.').max(TOPLU_EN_COK_KALEM, `Tek seferde en çok ${String(TOPLU_EN_COK_KALEM)} adım yazılır.`),
}).strict();
export type HazirlikTopluGovdesi = z.input<typeof hazirlikTopluGovdesi>;
export type HazirlikTopluIslemi = (typeof HAZIRLIK_TOPLU_ISLEMLERI)[number];

export type AdimTedariki = z.output<typeof adimTedarikSemasi>;
export type AdimStatusu = z.output<typeof adimStatusu>;
export type ElleYazilanStatu = (typeof ELLE_YAZILAN_STATULER)[number];
export type ElleStatuGovdesi = z.output<typeof elleStatuGovdesi>;
export type HazirlikOnayiGovdesi = z.output<typeof hazirlikOnayiGovdesi>;
export type ListeIsaretleGovdesi = z.output<typeof listeIsaretleGovdesi>;
export type TalimatAtlamaGovdesi = z.output<typeof talimatAtlamaGovdesi>;
export type TalimatAtlamaCevabi = z.output<typeof talimatAtlamaCevabi>;
export type ListeEkleGovdesi = z.output<typeof listeEkleGovdesi>;
export type ListeKontrolu = z.output<typeof listeKontrolSemasi>;
export type ListeKanitiGirdisi = z.output<typeof listeKanitiGirdisi>;
export type ListeKaldirGovdesi = z.output<typeof listeKaldirGovdesi>;
export type HazirlikOnayiKaldirGovdesi = z.output<typeof hazirlikOnayiKaldirGovdesi>;
export type HazirlikElleEksikGovdesi = z.output<typeof hazirlikElleEksikGovdesi>;
export type AdimDurumuCevabi = z.output<typeof adimDurumuCevabi>;
export type AdimDurumuTerminalCevabi = z.output<typeof adimDurumuTerminalCevabi>;
export type AdimMatrisiCevabi = z.output<typeof adimMatrisiCevabi>;
export type StatuTopluGovdesi = z.input<typeof statuTopluGovdesi>;
export type StatuTopluCevabi = z.output<typeof statuTopluCevabi>;
export type StatuTopluSonucu = (typeof STATU_TOPLU_SONUCLARI)[number];

// 3688: emre özel fark. Tür şablonu bir maddeyi kapatmış ya da açmışsa bu emirde tersi yazılabilir; "Şablona dön" farkı kaldırır (defter yalnız eklenir).
export const hazirlikSablonuOzelYazGovdesi = z.object({ gerekli: z.boolean(), gerekce: metin(450, 'Gerekçe yaz.') }).strict();
export type HazirlikSablonuOzelYazGovdesi = z.infer<typeof hazirlikSablonuOzelYazGovdesi>;
export const hazirlikSablonuOzelParametresi = z.object({ id: z.coerce.number().int().positive(), madde: hazirlikMaddeKodu });
export const hazirlikSablonuOzelCevabi = z.object({
  farklar: z.array(z.object({ madde: hazirlikMaddeKodu, gerekli: z.boolean(), kisiAdi: z.string().nullable(), an: z.string(), gerekce: z.string().nullable() })),
});
export type HazirlikSablonuOzelCevabi = z.infer<typeof hazirlikSablonuOzelCevabi>;

// 4213: Üretim Terminali başlatma ve bitirme kuralları (Arkon Ayarlar › Üretim). Okuma oturumla (terminal kipini bilir); yazma
// `uretim-emirleri.terminal-kural` ile ve 4273 madde 4'ten beri yalnız yönetici (üretim müdürü yalnız görür). Değer ayarlar modülünün
// kaydıdır; `beklenen` ekranın gördüğü değerdir.
export const TERMINAL_KURALI_AYARLARI = [
  'uretim-emirleri.terminal-kartsiz-baslatma', 'uretim-emirleri.terminal-makine-ayrimi', 'uretim-emirleri.terminal-atama-disi',
  'uretim-emirleri.terminal-kapsam-disi', 'uretim-emirleri.terminal-yetkinlik', 'uretim-emirleri.terminal-makine-yetkinligi',
  'uretim-emirleri.terminal-makine-secilmeli', 'uretim-emirleri.terminal-hedef-asimi', 'uretim-emirleri.terminal-eksik-bitirme',
  'uretim-emirleri.terminal-talimat-eksigi', 'uretim-emirleri.terminal-durusta-sayim', 'uretim-emirleri.terminal-muayene-belgesi',
  'uretim-emirleri.terminal-kisi-karti', 'uretim-emirleri.terminal-otomatik-malzeme-istegi', 'uretim-emirleri.terminal-bekleme-bitmedi',
  'uretim-emirleri.terminal-malzeme-yok', 'uretim-emirleri.terminal-emir-beklemede', 'uretim-emirleri.terminal-ilk-parca-bitirme',
  'uretim-emirleri.terminal-smartes-calisiyor', 'uretim-emirleri.terminal-lotta-hurda', 'uretim-emirleri.terminal-emir-makinesi-disi',
  // 4697: önceki adımın hatalı/rework'teki ya da teslim alınmamış parçası varken sonraki adımın başlaması.
  'uretim-emirleri.onceki-hatali-gecisi', 'uretim-emirleri.onceki-teslim-gecisi',
  // 4514 b: fazla sağlam sayımın stoğa girişi (sunucu kuralı; terminal ve elle girişte aynı).
  'uretim-emirleri.fazla-sayim-stogu',
  // 4275 D2b: elle üretim girişinin engelleri aynı Arkon Ayarlar › Üretim bölümünde, aynı yazma kuralıyla (yalnız yönetici).
  'uretim-emirleri.elle-engel-ilk-parca', 'uretim-emirleri.elle-engel-makine-dolu', 'uretim-emirleri.elle-engel-istasyon-dolu',
  'uretim-emirleri.elle-engel-yetkinlik', 'uretim-emirleri.elle-engel-kapsam', 'uretim-emirleri.elle-engel-smartes-makinesi',
  'uretim-emirleri.elle-engel-hazirlik', 'uretim-emirleri.elle-engel-cizim', 'uretim-emirleri.elle-engel-malzeme-yok',
  'uretim-emirleri.elle-engel-atama-disi', 'uretim-emirleri.elle-engel-makine-ayrimi', 'uretim-emirleri.elle-engel-fason-gidis-asimi', 'uretim-emirleri.elle-engel-fason-sira',
  'uretim-emirleri.elle-engel-hammadde-once',
  // 4471: gönderirken eksik bilgi satırları aynı tek kartta, aynı yazma kuralıyla (yalnız yönetici).
  'uretim-emirleri.gonderme-adim', 'uretim-emirleri.gonderme-bilgi', 'uretim-emirleri.gonderme-resim', 'uretim-emirleri.gonderme-plan',
  'uretim-emirleri.gonderme-liste', 'uretim-emirleri.gonderme-seri',
  // 4672: operatöre gösterilen bilgi uyarıları (OPERATOR_UYARILARI), aynı kartta, aynı yazma kuralıyla.
  'uretim-emirleri.uyari-girdi-teslim', 'uretim-emirleri.uyari-girdi-stokta-yok', 'uretim-emirleri.uyari-parca-teslim',
  'uretim-emirleri.uyari-rotada-girdi-yok', 'uretim-emirleri.uyari-istasyonda-red', 'uretim-emirleri.uyari-girenden-fazla',
  'uretim-emirleri.uyari-parca-baska-kart', 'uretim-emirleri.uyari-baslatma-malzeme-eksik', 'uretim-emirleri.uyari-sira-disi-baslatma',
  'uretim-emirleri.uyari-eksi-bakiye', 'uretim-emirleri.uyari-sayim-bekliyor', 'uretim-emirleri.uyari-uygunsuz-malzeme', 'uretim-emirleri.uyari-tezgah-okuma-yok',
] as const;
export type TerminalKuraliAyari = (typeof TERMINAL_KURALI_AYARLARI)[number];
// 4273: etki satırlarının kurulum varsayılanı ve bölümleri istemci de okur diye sabitler dosyasındadır.
// Her etki satırı bir terminal kuralı ayarıdır: değilse derleme kırılır.
type AyarKuralda<T extends TerminalKuraliAyari> = T;
export type TerminalEtkiAyariKuralda = AyarKuralda<TerminalEtkiAyari>;
export type ElleEngelAyariKuralda = AyarKuralda<ElleEngelAyari>;
export type GondermeAyariKuralda = AyarKuralda<GondermeAyari>;
export type OperatorUyariAyariKuralda = AyarKuralda<OperatorUyariAyari>;
// 4273 (FARK 4, G1): hazırlık maddesinin etkisi madde tablosundadır. Çizim ve yayın hep Durdurur (121 a; kilitli). Kurulum varsayılanı
// 4271 öncesi davranıştır: çizim, yayın, talimat okundu Durdurur; CNC Uyarır (4213-2 Direkt geç); öteki ve özel maddeler Uyarır.
export const KILITLI_HAZIRLIK_ETKISI: readonly string[] = ['cizim', 'yayin'];
export const hazirlikKurulumEtkisi = (kod: string): TerminalEtkisi => (kod === 'cizim' || kod === 'yayin' || kod === TALIMAT_OKUNDU ? 'durdur' : 'gec');
export const terminalEtkisi = z.enum(TERMINAL_ETKILERI);
export const terminalKuraliParametresi = z.object({ anahtar: z.enum(TERMINAL_KURALI_AYARLARI) });
const terminalKuraliDegeri = z.union([z.boolean(), z.string().max(40)]);
export const terminalKuraliGovdesi = z.object({ deger: terminalKuraliDegeri, beklenen: terminalKuraliDegeri });
export const terminalKuraliSatiri = z.object({ ayar: ayarSemasi, guncelleyen: z.string().nullable(), zaman: zamanSemasi.nullable() });
export const terminalMaddeSatiri = z.object({
  kod: z.string(), ad: z.string(), kisa: z.string(), sistem: z.boolean(), acik: z.boolean(), etki: terminalEtkisi, kurulum: terminalEtkisi,
  kilitli: z.boolean(), surum: z.number().int().positive(),
});
export const terminalKurallariCevabi = z.object({
  ayarlar: z.array(terminalKuraliSatiri), maddeler: z.array(terminalMaddeSatiri), yazabilir: z.boolean(),
  // Risk y: kurulum varsayılanından gevşek satır sayısı ve son 7 gündeki geçiş sayısı (terminal şeridi ve Ayarlar özeti).
  gevsek: z.number().int().nonnegative(), sonYediGunGecis: z.number().int().nonnegative(),
});
export type TerminalKuraliSatiri = z.output<typeof terminalKuraliSatiri>;
export type TerminalMaddeSatiri = z.output<typeof terminalMaddeSatiri>;
export type TerminalKurallariCevabi = z.output<typeof terminalKurallariCevabi>;
export const terminalMaddeParametresi = z.object({ kod: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/) });
export const terminalMaddeEtkiGovdesi = z.object({ etki: terminalEtkisi, surum: z.number().int().positive() }).strict();
export const TERMINAL_ON_AYARLARI = ['alisma', 'kurulum'] as const;
export const terminalOnAyarGovdesi = z.object({ on: z.enum(TERMINAL_ON_AYARLARI) }).strict();
export const terminalOnAyarCevabi = z.object({ degisen: z.array(z.string()) });
export type TerminalOnAyari = (typeof TERMINAL_ON_AYARLARI)[number];

// 4271 (karar 07.12 madde 1) ve 4273 madde 6: terminalin kendi denetlediği engellerin izi. Ortak cihazda kişi kartı Uyarır'da kartsız
// geçişi; hedef aşımı, eksik bitirme ve talimat eksiği Gerekçeyle geç'te gerekçeyi yazar. Etki uymuyorsa 409 (terminal geçmez).
export const ALISMA_KISI_KARTI_EYLEMLERI = ['baslat', 'devam', 'bitir', 'durus', 'hurda'] as const;
export const alismaKisiKartiGovdesi = z.object({ isEmriId: KIMLIK.nullable(), eylem: z.enum(ALISMA_KISI_KARTI_EYLEMLERI) }).strict();
export const alismaKisiKartiCevabi = z.object({ yazildi: z.literal(true) });
export const terminalGecisGovdesi = z.object({
  isEmriId: KIMLIK, kural: z.enum(ISTEMCI_GECIS_KURALLARI), eylem: z.enum(['baslat', 'sayim', 'bitir']), gerekce: kuralGecisiGerekcesi,
  ayrinti: z.string().max(1000),
  // 4695 D5: adıma gireni aşan sayım; hedef satırı Durdurur iken de gerekçeyle geçer.
  girenAsimi: z.boolean().optional(),
  // 5479: sonraki operasyonun aldığı parça eklenmeden bitirilir; nedeni satır yalnız uyarırken de yazılır.
  eklenmedi: z.boolean().optional(),
}).strict();
export type TerminalGecisGovdesi = z.input<typeof terminalGecisGovdesi>;
// Geçilen kurallar listesi (4271-1 "Alışma kipinde geçilenler"in genişi): bütün kipler, kural ve kişiyle; yeni kayıt önce gelir.
export const alismaGecisleriSorgusu = z.object({ onceki: z.coerce.number().int().positive().max(TAM_SAYI_UST).optional() });
export const alismaGecisiSatiri = z.object({
  id: KIMLIK, uretimEmriId: KIMLIK, emirNo: z.string().nullable(), isEmriId: KIMLIK.nullable(), opNo: z.number().int().nullable(),
  kisi: z.string().nullable(), kural: z.enum(GECIS_DEFTERI_KURALLARI as unknown as [GecisDefteriKurali, ...GecisDefteriKurali[]]),
  kip: z.enum(['sor', 'gec', 'alisma']), hazirlikMaddesi: z.string().nullable(), gerekce: z.string().nullable(),
  eylem: z.string(), ayrinti: z.string(), zaman: zamanSemasi,
});
export const alismaGecisleriCevabi = z.object({ satirlar: z.array(alismaGecisiSatiri), onceki: KIMLIK.nullable() });
export type AlismaKisiKartiGovdesi = z.input<typeof alismaKisiKartiGovdesi>;
export type AlismaGecisiSatiri = z.output<typeof alismaGecisiSatiri>;
export type AlismaGecisleriCevabi = z.output<typeof alismaGecisleriCevabi>;
