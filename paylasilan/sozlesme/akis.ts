import { z } from 'zod';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { kalemIadesiOzeti } from './siparis-iadesi.ts';
import { fazlaOzeti } from './fazla.ts';
import { emirDurumu } from './uretim-emirleri.ts';
import { KARSILAMA_YOLLARI } from './siparisler.ts';

// Akış Süresi (kart #1338): üretim emrinin hammadde kabulünden sevke kadar geçen zamanı, bekleme dahil, kaynak modüllerin
// kayıtlarından okur ve hesaplar. Yalnız okur; süreler dakikadır (takvim saati), ölçülemeyen değer null döner.

const TAM_SAYI_UST = 2147483647;
const KIMLIK = z.number().int().positive().max(TAM_SAYI_UST);
const dakika = z.number().nonnegative();

export const emirParametresi = z.object({ id: z.coerce.number<number>().pipe(KIMLIK) });

// Şeritteki bölümler: bekleme (girdisi hazır, adım başlamadı; ya da statülü stokta), hazırlık, işleme, duraklama,
// duruş (nedenli), fasonda, sevk bekleme (sevke hazır, sevk edilmedi).
export const BOLUM_TURLERI = ['bekleme', 'hazirlik', 'isleme', 'duraklama', 'durus', 'fason', 'sevk'] as const;
export type BolumTuru = (typeof BOLUM_TURLERI)[number];

export const bolumSemasi = z.object({
  tur: z.enum(BOLUM_TURLERI),
  baslangic: zamanSemasi,
  bitis: zamanSemasi,
  // Sürüyor: bitişi "şimdi"dir, kayıt kapanmamıştır.
  acik: z.boolean(),
});

export const SERIT_TURLERI = ['hammadde', 'adim', 'sevk'] as const;

export const seritSemasi = z.object({
  anahtar: z.string(),
  tur: z.enum(SERIT_TURLERI),
  baslik: z.string(),
  // Adım şeridinde istasyon ya da "Fason"; diğerlerinde null.
  altBaslik: z.string().nullable(),
  bolumler: z.array(bolumSemasi),
});

export const adimOlcusuSemasi = z.object({
  isEmriId: KIMLIK,
  opNo: z.number().int(),
  istasyon: z.string().nullable(),
  fason: z.boolean(),
  // Girdisi hazır olduktan sonra adımın başlamasını bekleme; girdi bağımlılığa göre hazırdır (bekleyende önceki adımın bitişi,
  // akışlıda devir adedi kadar sağlam, bağımsızda bekleme yok). Bitirilip yeniden açılan adımın bitir-başlat arası da eklenir.
  beklemeDk: dakika.nullable(),
  hazirlikDk: dakika.nullable(),
  islemeDk: dakika.nullable(),
  duraklamaDk: dakika.nullable(),
  durusDk: dakika.nullable(),
  fasonDk: dakika.nullable(),
  saglamAdet: z.number().int().nonnegative(),
  // Üretim Emirleri süre özetinin net birim süresi: başlatmadan bitişe (sürüyorsa şimdiye) duraklama ve duruş düşülmüş süre ÷ (sağlam + hurda); sayım yoksa null.
  cevrimBirimDk: dakika.nullable(),
  standartBirimDk: dakika.nullable(),
  standartHazirlikDk: dakika.nullable(),
  terminGun: z.number().int().nullable(),
});

export const statuKalisiSemasi = z.object({
  statuId: KIMLIK,
  ad: z.string(),
  tur: z.enum(['HM', 'YM', 'MM']).nullable(),
  girenAdet: z.number().nonnegative(),
  cikanAdet: z.number().nonnegative(),
  bekleyenAdet: z.number().nonnegative(),
  // Statüye girişten sonraki adımın tüketmesine (statü çevirme, sarf ya da sevk) kadar; adet ağırlıklı, ilk giren ilk çıkar.
  ortalamaKalisDk: dakika.nullable(),
  enUzunKalisDk: dakika.nullable(),
  enEskiBekleyenDk: dakika.nullable(),
});

export const hammaddePartisiSemasi = z.object({
  partiId: KIMLIK,
  lotNo: z.string().nullable(),
  malKabul: zamanSemasi.nullable(),
  // Partinin emirde ilk kullanılması: sarf, HM statüsünden çevirme ya da ilk adımın başlaması; hangisi önceyse.
  kullanim: zamanSemasi.nullable(),
  beklemeDk: dakika.nullable(),
  // Mal kabul kullanımdan sonra: süre yoktur, ekran "Tarihler tutmuyor" yazar.
  ters: z.boolean().optional(),
});

// ters: ölçünün bitişi başlangıcından önce (dk null); "Tarihler tutmuyor" diye okunur, veri yok sayılmaz.
export const olcuSemasi = z.object({ dk: dakika.nullable(), acik: z.boolean(), ters: z.boolean().optional() });

// Parçayı izle (2224): emrin stok hareketleri konumlarıyla, zaman sırasıyla. Konumdan konuma yolu istemci çizer; aynı konumda kalan
// statü ve kalite değişimi de listededir (kaynak ve hedef aynı). İstasyon konumunda `istasyon` istasyonun adıdır.
export const konumUcuSemasi = z.object({
  id: KIMLIK, kod: z.string(), ad: z.string().nullable(), tur: z.string(), istasyon: z.string().nullable(),
});
export const konumHareketiSemasi = z.object({
  id: KIMLIK,
  zaman: zamanSemasi,
  tur: z.enum(['giris', 'cikis', 'transfer', 'sayim_fazla', 'sayim_eksik', 'geri_alma']),
  malzemeId: KIMLIK,
  partiId: KIMLIK.nullable(),
  miktar: z.string(),
  cikisNedeni: z.string().nullable(),
  geriAlinanId: KIMLIK.nullable(),
  kaynak: konumUcuSemasi.nullable(),
  hedef: konumUcuSemasi.nullable(),
});
// Emrin süresinin aşamalara dağılımı (dakika); ölçülemeyen aşama null. Üst üste binen operasyonlarda toplamı uçtan uca süreyi aşar.
const sureDagilimiSemasi = z.object({
  hammadde: dakika.nullable(), bekleme: dakika.nullable(), hazirlik: dakika.nullable(), isleme: dakika.nullable(),
  duraklama: dakika.nullable(), durus: dakika.nullable(), fason: dakika.nullable(), sevk: dakika.nullable(),
});
export const emirAkisiCevabi = z.object({
  emir: z.object({
    id: KIMLIK,
    emirNo: z.string(),
    adet: z.number().int().nonnegative(),
    durum: emirDurumu,
    teslim: tarihSemasi.nullable(),
  }),
  simdi: zamanSemasi,
  damgalar: z.object({
    malKabul: zamanSemasi.nullable(),
    uretimBasladi: zamanSemasi.nullable(),
    uretimBitti: zamanSemasi.nullable(),
    sevkeHazir: zamanSemasi.nullable(),
    sevk: zamanSemasi.nullable(),
  }),
  olculer: z.object({
    uctanUca: olcuSemasi,
    hammaddeBekleme: olcuSemasi,
    uretimAkis: olcuSemasi,
    sevkBekleme: olcuSemasi,
    islemeToplamDk: dakika.nullable(),
    // İşleme toplamı ÷ üretim akış süresi (0-1); ölçülemezse null.
    akisVerimi: z.number().min(0).max(1).nullable(),
    // Bekleme ve akış ölçüleri vardiya saatiyle mi (1852 a); takvimi tanımlı istasyon yoksa takvim saatiyledir. Sunucu her zaman yazar;
    // isteğe bağlı olması bu sözleşmeyi kuran öteki modüllerin örnek verisini bozmamak içindir (yoksa takvim saati sayılır).
    vardiyaSaatiyle: z.boolean().optional(),
    // İşleme toplamının çalışma saatine düşen kısmı (verimin payı); vardiya saatiyle ölçülmediyse işleme toplamıyla aynıdır.
    islemeVardiyaDk: dakika.nullable().optional(),
  }),
  seritler: z.array(seritSemasi),
  adimlar: z.array(adimOlcusuSemasi),
  statuler: z.array(statuKalisiSemasi),
  hammadde: z.array(hammaddePartisiSemasi),
  // 2224: isteğe bağlı; bu sözleşmeyi kuran öteki modüllerin örnek verisi bozulmasın diye. Sunucu her zaman yazar.
  konumHareketleri: z.array(konumHareketiSemasi).optional(),
  // 5425: emir listesinin dağılımıyla aynı hesap; ekran operasyonları yeniden toplamaz. Yalnız tek emir ucunda gelir.
  toplam: sureDagilimiSemasi.optional(),
});

// Refakat kartının akışı (kart #708): emir yolculuğuyla aynı hesap, kartın kapsamıyla (kartın lotu ve kartla sayılan partilerin
// hareketleri, kartla sayılanlar). Anlar kartın her kaydıdır: hammadde kabulü, kartın açılışı, teslimler, adım olayları, kartla
// sayımlar, fason gidiş/dönüş, sevke hazır ve sevk; zamana göre.
export const kartParametresi = z.object({ id: z.coerce.number<number>().pipe(KIMLIK) });
export const KART_ANI_TURLERI = [
  'mal_kabul', 'kart_acildi', 'teslim_gonderildi', 'teslim_alindi', 'teslim_reddedildi',
  'ayar', 'baslat', 'duraklat', 'durdur', 'devam', 'bitir', 'saglam', 'hurda', 'fason_gidis', 'fason_donus', 'sevke_hazir', 'sevk',
] as const;
export type KartAniTuru = (typeof KART_ANI_TURLERI)[number];
export const kartAniSemasi = z.object({
  zaman: zamanSemasi,
  tur: z.enum(KART_ANI_TURLERI),
  // Adımın anıysa adımı; değilse null.
  isEmriId: KIMLIK.nullable(),
  opNo: z.number().int().nullable(),
  // Teslimde "kaynak → hedef", adımda istasyon ya da "Fason", hammaddede lot; yoksa null.
  yer: z.string().nullable(),
  // Teslimde gönderilen ya da alınan miktar, sayımda (kayıttaki işaretiyle) ve fasonda adet.
  miktar: z.string().nullable(),
  // Kaydı yazan kişi (teslimde gönderen ya da kapatan); bilinmiyorsa null.
  kim: z.string().nullable(),
  // Duruşta duruş nedeni, hurdada hurda nedeni; yoksa null.
  neden: z.string().nullable(),
});

// Kartın şu anki yeri, son anından: depoda (kabul ya da açılış), yolda (teslim gönderildi), bekliyor (teslim alındı, adım
// bitti ya da fasondan döndü), ayarda, üretimde, duraklatıldı, durdu, fasonda, sevke hazır, sevk edildi; kart kapandıysa kapandı.
export const KART_KONUMLARI = [
  'depoda', 'yolda', 'bekliyor', 'ayarda', 'uretimde', 'duraklatildi', 'durdu', 'fasonda', 'sevke_hazir', 'sevk_edildi', 'kapandi',
] as const;
export type KartKonumuTuru = (typeof KART_KONUMLARI)[number];
export const kartKonumuSemasi = z.object({
  durum: z.enum(KART_KONUMLARI),
  // Son an bir adımın anıysa o adım; değilse null.
  isEmriId: KIMLIK.nullable(),
  opNo: z.number().int().nullable(),
  yer: z.string().nullable(),
  // Bu duruma geçtiği an (son anın zamanı).
  beri: zamanSemasi,
});
// Rotada kartın adımları: geçti (adım bitti), şimdi (adımda anı var, bitmedi), sırada (anı yok); adımın başlama ve bitişi
// (emrin) ve kartla sayılan hurda.
export const ROTA_DURUMLARI = ['gecti', 'simdi', 'sirada'] as const;
const planAraligiSemasi = z.object({ baslangic: zamanSemasi, bitis: zamanSemasi });
export const kartRotasiSemasi = z.array(z.object({
  isEmriId: KIMLIK, opNo: z.number().int(), durum: z.enum(ROTA_DURUMLARI),
  baslama: zamanSemasi.nullable(), bitis: zamanSemasi.nullable(), hurdaAdet: z.number().int().nonnegative(),
  // 750 a: adımın güncel canlı plandaki yeri ve taban planı (ilk canlıya alınan yer); planda olmayan adımda null.
  plan: planAraligiSemasi.nullable(), taban: planAraligiSemasi.nullable(),
}));

// Üretim emirlerindeki iş emri süre özetiyle aynı ölçüler; dakika, ölçülemeyen null.
export const sureOzetiSemasi = z.object({
  saglam: z.number().int(),
  hurda: z.number().int(),
  hazirlikDk: dakika.nullable(),
  brutBirimDk: dakika.nullable(),
  netBirimDk: dakika.nullable(),
  tekliAraliklarDk: z.array(dakika),
  tekliOrtalamaDk: dakika.nullable(),
});
export const kartTeslimiSemasi = z.object({
  durum: z.enum(['yolda', 'teslim', 'red', 'iptal']),
  gonderim: zamanSemasi,
  kapanis: zamanSemasi.nullable(),
  kaynak: z.string(),
  hedef: z.string(),
  miktar: z.string(),
  alinan: z.string().nullable(),
  gonderen: z.string().nullable(),
  kapatan: z.string().nullable(),
});
export const kartAkisiCevabi = emirAkisiCevabi.extend({
  kart: z.object({
    id: KIMLIK, etiket: z.string(), durum: z.string(), lotNo: z.string().nullable(), acilis: zamanSemasi,
    // Kartın malzemesi (verilen) ve birimi; lotun tedarikçi parti, döküm ve sertifika numarası.
    malzeme: z.string().nullable(), birim: z.string().nullable(),
    tedarikciPartiNo: z.string().nullable(), dokumNo: z.string().nullable(), sertifikaNo: z.string().nullable(),
    // Kartla emre verilen ve kartın lotundan üretime sarf edilen miktar (sarf yoksa null).
    verilen: z.string(), sarf: z.string().nullable(),
  }),
  konum: kartKonumuSemasi,
  rota: kartRotasiSemasi,
  // Karta yüklemeden (kartın açılışı) sevke; sevk edilmediyse şimdiye kadar açık, kart kapandıysa son anına kadar.
  lead: olcuSemasi,
  teslimler: z.array(kartTeslimiSemasi),
  // Adım başına kartın ve emrin tamamının süre özeti (fason adımda yok).
  sureOzetleri: z.array(z.object({ isEmriId: KIMLIK, kart: sureOzetiSemasi, emir: sureOzetiSemasi })),
  // 4494 D3: adımın kartsız (kart okutulmadan başlatılan işin) sayımı; karta yazılmaz, adım satırında "kartsız N" diye gösterilir.
  kartsizSayimlar: z.array(z.object({ isEmriId: KIMLIK, saglam: z.number().int().nonnegative(), hurda: z.number().int().nonnegative() })).optional(),
  // Adım olayları emrindir (olayda kart yok): emrin başka kartı varsa anlar o kartın işini de gösterebilir.
  olaylarEmrin: z.literal(true),
  anlar: z.array(kartAniSemasi),
});

// Kart listesi için özet (en çok 50 kart): rota, son an ve lead.
export const KART_OZETI_SINIRI = 50;
export const kartOzetleriSorgusu = z.object({
  idler: z.string().trim().max(600).regex(/^\d+(,\d+)*$/).transform((m) => [...new Set(m.split(',').map(Number))])
    .pipe(z.array(KIMLIK).min(1).max(KART_OZETI_SINIRI)),
});
export const kartOzetleriCevabi = z.object({
  kartlar: z.array(z.object({ id: KIMLIK, konum: kartKonumuSemasi, rota: kartRotasiSemasi, sonAn: kartAniSemasi.nullable(), lead: olcuSemasi })),
});

// 4079: liste satırındaki akış özeti, emir yolculuğuyla aynı hesaptan. Dağılım bölüm türü başına toplam dakikadır (hammadde ve sevk
// beklemesi emrin, öteki türler adımların toplamı); hiç ölçülmeyen tür null. En uzun bekleme, beklemesi en uzun adımdır; yoksa null.
export const listeOzetiSemasi = z.object({
  uctanUca: olcuSemasi,
  uretimAkis: olcuSemasi,
  akisVerimi: z.number().min(0).max(1).nullable(),
  dagilim: sureDagilimiSemasi,
  enUzunBekleme: z.object({ opNo: z.number().int(), istasyon: z.string().nullable(), dk: dakika }).nullable(),
});
// Özet sayfadaki her emir için ayrı hesaplanır; sayfa boyu bu sınırla kısılır.
export const EMIR_LISTESI_AZAMI_SAYFA = 50;

export const EMIR_ARAMA_SINIRI = 100;
// Sayfalı emir listesi (AKS-5 a); ara emir no ve ürün metninde Türkçe harfi düz harfle eşleyerek arar.
// goster: 'baslamis' yalnız ölçülecek süresi olabilecek emirler (başlamış ve biten); verilmezse hepsi.
export const EMIR_LISTESI_SUZGECLERI = ['baslamis', 'hepsi'] as const;
export const emirListesiSorgusu = z.object({
  ...sayfaSorguAlanlari, ara: z.string().trim().max(EMIR_ARAMA_SINIRI).optional(), goster: z.enum(EMIR_LISTESI_SUZGECLERI).optional(),
});
export const emirListesiCevabi = listeCevapSemasi(z.object({
  id: KIMLIK,
  emirNo: z.string(),
  urun: z.string(),
  adet: z.number().int().nonnegative(),
  durum: emirDurumu,
  teslim: tarihSemasi.nullable(),
  ozet: listeOzetiSemasi,
  // 4388: partilere dağıtılmış ana emir (üst kayıt) 0 adetlidir, üretmez; ekran adet yerine partileri ("2 parti, 30 adet") yazar.
  // İsteğe bağlı: sunucu her zaman yazar, bu alanlardan önce yazılmış istemci verisi geçerli kalır.
  ustKayit: z.boolean().optional(),
  partiOzeti: z.object({ parti: z.number().int().nonnegative(), adet: z.number().int().nonnegative() }).nullable().optional(),
}));

export type ListeOzeti = z.output<typeof listeOzetiSemasi>;
export type Bolum = z.output<typeof bolumSemasi>;
export type Serit = z.output<typeof seritSemasi>;
export type AdimOlcusu = z.output<typeof adimOlcusuSemasi>;
export type StatuKalisi = z.output<typeof statuKalisiSemasi>;
export type HammaddePartisi = z.output<typeof hammaddePartisiSemasi>;
export type KonumHareketi = z.output<typeof konumHareketiSemasi>;
export type Olcu = z.output<typeof olcuSemasi>;
export type EmirAkisiCevabi = z.output<typeof emirAkisiCevabi>;
export type EmirListesiCevabi = z.output<typeof emirListesiCevabi>;
export type EmirListesiSorgusu = z.input<typeof emirListesiSorgusu>;
export type KartAni = z.output<typeof kartAniSemasi>;
export type KartAkisiCevabi = z.output<typeof kartAkisiCevabi>;
export type KartKonumu = z.output<typeof kartKonumuSemasi>;
export type KartRotasi = z.output<typeof kartRotasiSemasi>;
export type SureOzeti = z.output<typeof sureOzetiSemasi>;
export type KartTeslimi = z.output<typeof kartTeslimiSemasi>;
export type KartOzetleriCevabi = z.output<typeof kartOzetleriCevabi>;

// ---- Satış siparişinin akışı (3429-1) ----
// Onaydan kapanışa: kalem başına emir, plan bitişi, üretilen, sevk ve fatura. Yalnız okur; kaynak modüllerin kayıtlarından hesaplanır.
// Fiyat taşınmaz: fatura yalnız durumuyla gelir (yok, kısmi, tam). Ölçülemeyen değer null döner, sıfır uydurulmaz.
export const siparisParametresi = z.object({ id: z.coerce.number<number>().pipe(KIMLIK) });

// Sipariş durumu dört tanedir (siparisler); aşama ondan ve kaynak kayıtlardan hesaplanır, saklanmaz.
export const SIPARIS_ASAMALARI = [
  'taslak', 'onayli', 'emir-bekliyor', 'emir-acildi', 'planlandi', 'uretimde', 'uretildi', 'kismi-sevk', 'sevk-tamam', 'faturalandi', 'kapandi', 'iptal',
] as const;
export type SiparisAsamasi = (typeof SIPARIS_ASAMALARI)[number];
export const FATURA_DURUMLARI = ['yok', 'kismi', 'tam', 'karsilastirilamaz'] as const;
export type FaturaDurumu = (typeof FATURA_DURUMLARI)[number];

const miktar = z.number().nonnegative();

export const siparisAkisEmriSemasi = z.object({
  id: KIMLIK,
  no: z.string(),
  durum: emirDurumu,
  adet: z.number().int().nonnegative(),
  // Emrin planlanan bitişi (Kokpit'in hesabı); bilinmiyorsa null, nedeni yanındadır.
  planBitis: zamanSemasi.nullable(),
  planEksikAdim: z.number().int().nonnegative().optional(),
  planDonusuBilinmiyor: z.boolean().optional(),
  // Yalnız bitmiş emirde dolu (son iş emrinin sağlamı).
  saglam: z.number().int().nonnegative().nullable(),
  // 4391 madde 8: partilere dağıtılmış ana emir (üst kayıt, 4282) iş satırı değil başlıktır: "N parti, X adet" partiOzeti'nden; partileri
  // ustEmirId ile altında durur. Üst kaydın sağlamı 0'dır, kalemin toplamları değişmez.
  ustKayit: z.boolean().optional(),
  ustEmirId: KIMLIK.nullable().optional(),
  partiOzeti: z.object({ parti: z.number().int().nonnegative(), adet: z.number().int().nonnegative() }).nullable().optional(),
});

export const siparisAkisKalemiSemasi = z.object({
  id: KIMLIK,
  sira: z.number().int(),
  malzemeKodu: z.string().nullable(),
  malzemeAdi: z.string().nullable(),
  birim: z.string().nullable(),
  miktar,
  termin: tarihSemasi.nullable(),
  // Mamul ve yarı mamul, karşılama yolu "uret" ise üretilir; ticari mal ve öteki türler emirle karşılanmaz.
  uretilir: z.boolean(),
  // 3429-3 F: kalemin karşılama yolu (siparişler).
  karsilama: z.enum(KARSILAMA_YOLLARI),
  emirler: z.array(siparisAkisEmriSemasi),
  // Açık emirlerin en geç plan bitişi (açık emir kalmadıysa bitenlerin); biri bilinmiyorsa ya da emri yoksa null.
  planBitis: zamanSemasi.nullable(),
  planEksikAdim: z.number().int().nonnegative().optional(),
  planDonusuBilinmiyor: z.boolean().optional(),
  // Bitmiş emirlerin sağlamı; emri olmayan kalemde null.
  uretilen: miktar.nullable(),
  // Teslim edilen (tamamlanan) ve yoldaki teslimat işlerinin adedi; iptal edilen sayılmaz. Emirsiz sevk siparişe bağlı değildir.
  sevkEdilen: miktar,
  yolda: miktar,
  // 4827: siparişten fazla sevke alınan (yola çıkmamış iş dahil); fazla yoksa null.
  fazla: fazlaOzeti.nullable().optional(),
  // 5818: müşteriden dönen adet ve kararı; gönderilecek adet = miktar + ek. İadesi olmayan kalemde alan yoktur.
  iade: kalemIadesiOzeti.optional(),
  // 3429-2 D: planlanan bitişin (tesis günü) kalem termininden kaç gün sonra olduğu; teslimi bitmemiş üretilen kalemde, geç değilse null.
  terminRiski: z.number().int().positive().nullable(),
});

export const siparisAkisiCevabi = z.object({
  siparisId: KIMLIK,
  asama: z.enum(SIPARIS_ASAMALARI),
  fatura: z.enum(FATURA_DURUMLARI),
  // Fatura sayısı (iade hariç); tutar yoktur.
  faturaSayisi: z.number().int().nonnegative(),
  kalemler: z.array(siparisAkisKalemiSemasi),
  // Kapanış için eksikler (kalem sevk eksiği, fatura eksiği); boşsa sipariş doğrudan kapanır.
  kapanisEksikleri: z.array(z.string()),
  // Kalemlerin en büyük termin riski (gün); yalnız onaylı siparişte, yoksa null.
  terminRiski: z.number().int().positive().nullable(),
  // SIP-78: ürünü depodan çıkmış (sevk) ya da açık sevk işindeki (sevk-isi) sipariş iptal edilemez; engel yoksa null.
  iptalEngeli: z.enum(['sevk', 'sevk-isi']).nullable(),
  // 'sevk-isi' engelinde siparişin ürününü taşıyan açık işler; öteki hallerde boş.
  iptalSevkIsleri: z.array(z.object({ isId: z.number().int().positive(), tarih: z.iso.date() })),
});

export const SIPARIS_ASAMA_SINIRI = 100;
export const siparisAsamalariSorgusu = z.object({
  idler: z.string().trim().max(1200).regex(/^\d+(,\d+)*$/).transform((m) => [...new Set(m.split(',').map(Number))])
    .pipe(z.array(KIMLIK).min(1).max(SIPARIS_ASAMA_SINIRI)),
});
// Olmayan sipariş listede yoktur.
// 4457 D4a: kalemlerin teslim edilen ve yoldaki adedi (sipariş akışındaki "Teslim edilen" ile aynı hesap). Sevki ölçülmeyen kalemde
// (üretilmeyen kart, karşılama "üret") sevkEdilen null; taslakta sevk yoktur, değerler 0'dır. Alanı taşımayan eski sabit cevaplar
// (ekran testleri) kalemsiz sayılır; sunucu her zaman yazar.
export const siparisAsamalariCevabi = z.object({
  asamalar: z.array(z.object({
    siparisId: KIMLIK, asama: z.enum(SIPARIS_ASAMALARI), terminRiski: z.number().int().positive().nullable(),
    kalemler: z.array(z.object({ satirId: KIMLIK, sevkEdilen: miktar.nullable(), yolda: miktar, fazla: fazlaOzeti.nullable().optional(), iade: kalemIadesiOzeti.optional() })).optional(),
  })),
});

export type SiparisAkisEmri = z.output<typeof siparisAkisEmriSemasi>;
export type SiparisAkisKalemi = z.output<typeof siparisAkisKalemiSemasi>;
export type SiparisAkisiCevabi = z.output<typeof siparisAkisiCevabi>;
export type SiparisAsamalariCevabi = z.output<typeof siparisAsamalariCevabi>;
