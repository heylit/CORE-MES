import { z } from 'zod';
import type { PLAN_ISLEMLERI } from '../islemler/plan.ts';
import { ayarSemasi } from './ayarlar.ts';
import { IS_EMRI_TURLERI } from './uretim-emirleri.ts';
import { DUZELTME_YERLERI, KONTROL_DURUMLARI, PLANLANAMAMA_NEDENLERI } from './planlanamama-sabitleri.ts';

const KIMLIK = z.number().int().positive().max(2_147_483_647);
// Taslaktaki acil sipariş denemesinin emri ve işleri canlıya geçmez, eksi kimlik taşır (plan servisi, denemeIsleri); taslağı okuyan
// cevaplar (plan, motor yerleşimi) onları da taşır. Yazma girdileri KIMLIK kalır: deneme işine komut gönderilemez.
const PLAN_KIMLIGI = z.number().int().min(-2_147_483_648).max(2_147_483_647).refine((v) => v !== 0, 'Kimlik sıfır olamaz.');
const zaman = z.string();
const tarih = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih YYYY-AA-GG olmalı.');
export const kaynakGirdisi = z.object({ tur: z.enum(['makine', 'kisi']), id: KIMLIK });

export const PLAN_KURALLARI = ['oncelik', 'edd', 'cr', 'spt', 'fifo'] as const;
export const KURAL_ADI: Record<(typeof PLAN_KURALLARI)[number], string> = {
  oncelik: 'Öncelik, sonra teslim', edd: 'En erken teslim (EDD)', cr: 'Kritik oran (CR)', spt: 'En kısa iş (SPT)', fifo: 'İlk gelen önce (FIFO)',
};
// PL-07 ve ikinci tarama: sıralama kuralı, yön, tampon, dondurulmuş bölge, personel kısıtı, taslak emirlerin plana girmesi.
export const planAyari = z.object({
  kural: z.enum(PLAN_KURALLARI),
  yon: z.enum(['ileri', 'geri']),
  tamponGun: z.number().min(0, 'Tampon 0-30 gün olmalı.').max(30, 'Tampon 0-30 gün olmalı.')
    .refine((v) => Math.round(v * 10) === v * 10, 'Tampon en çok bir ondalık olmalı.'),
  dondurmaGun: z.number().int('Dondurma tam gün olmalı.').min(0, 'Dondurma 0-30 gün olmalı.').max(30, 'Dondurma 0-30 gün olmalı.'),
  personelKisiti: z.boolean(),
  taslakEmirler: z.boolean(),
});

export const planKaynagi = z.object({
  tur: z.enum(['makine', 'kisi']), id: KIMLIK, kod: z.string().nullable(), ad: z.string(), aktif: z.boolean(),
  istasyon: z.object({ id: KIMLIK, kod: z.string(), ad: z.string() }).nullable(),
});
const isOzeti = {
  isEmriId: PLAN_KIMLIGI, uretimEmriId: PLAN_KIMLIGI, emirNo: z.string(), urunKodu: z.string(), urunAdi: z.string(), opNo: z.number().int(),
  ad: z.string(), adet: z.number().int(), teslim: z.string().nullable(), durum: z.enum(['planli', 'basladi', 'bitti', 'iptal']),
  // Bölünmüş alt partide üst emir (kart #262); ekran alt partiyi üstün altında dal gösterir.
  ustEmirId: KIMLIK.nullable(),
  // Rotadan gelen adım 'rota'dır; kola konan rework, tamir ya da ek adım kartta türüyle etiketlenir.
  tur: z.enum(IS_EMRI_TURLERI),
};
// Elle bölme (kart #1572): bölünmüş işin parçaları; her parça kendi makinesinde ya da kişisinde ayrı yerleşir. Yerleşimin kendi kaynağı ve
// saatleri zarftır (ilk parçanın kaynağı, ilk başlangıç, son bitiş). Bölünmemiş işte alan yoktur.
export const planParcasi = z.object({
  no: z.number().int().positive(), adet: z.number().int().positive(), kaynak: kaynakGirdisi, baslangic: zaman, bitis: zaman, elleKaynak: z.boolean(),
});
// Yerleşim iş emri kimliğiyle anılır (canlıda ve taslakta aynı); eşzamanlılık taslağın sürümüyle denetlenir.
export const planYerlesimi = z.object({
  ...isOzeti, kaynak: kaynakGirdisi, baslangic: zaman, bitis: zaman, kilitli: z.boolean(), dondurulmus: z.boolean(),
  elleSira: z.number().int().nullable(), uyarilar: z.array(z.string()),
  // Makineyi planlamacı elle seçti (toptan hesap taşımaz).
  elleKaynak: z.boolean().optional(),
  parcalar: z.array(planParcasi).optional(),
});
export const planGostergeleri = z.object({
  emirSayisi: z.number().int(), isEmriSayisi: z.number().int(), yerlesen: z.number().int(), geciken: z.number().int(),
  zamanindaYuzde: z.number().nullable(), ortAtolyeGun: z.number().nullable(),
  darbogaz: z.object({ istasyonId: KIMLIK, ad: z.string(), dolulukYuzde: z.number() }).nullable(),
  enDoluKaynak: z.object({ ad: z.string(), dolulukYuzde: z.number() }).nullable(),
  // Personelin sınırladığı gün: istasyon plan ayarı (operatör ihtiyacı) gelince; o zamana dek null.
  personelGun: z.number().int().nullable(),
  // 6c, planın TL toplamı (203 a): yerleşen emirlerin gecikme, ceza, finansman ve kâr riski. Yalnız siparisler.fiyat-oku (180) görür;
  // görmeyene null. Ekranlar okumaya başlayana dek isteğe bağlı.
  maliyetTl: z.number().nullable().optional(),
  // 1397 a: kuru olmayan döviz satırlı yerleşen emir sayısı; bedeli bilinmez, maliyetTl'ye girmez (sıfır sayılmaz). Fiyatı görmeyene yok.
  bedeliBilinmeyenEmir: z.number().int().optional(),
  // 507 1 a (eski motorun suH ve wT'si, salt okuma): yerleşen işlerin ayar saati toplamı; emir başına teslim günü sonunu aşan saat x öncelik
  // ağırlığı (1: 4, 2: 2, 3: 1, diğer 1) x sipariş satırındaki adet payı. Ekranlar okumaya başlayana dek isteğe bağlı.
  ayarSaat: z.number().optional(),
  agirlikliGecikmeSaat: z.number().optional(),
});
// Taslak (P6): planlamacının kendi senaryosu; bütün planlama işlemleri buna yazılır.
export const taslakOzeti = z.object({
  id: KIMLIK, ad: z.string(), surum: z.number().int(), tabanPlanSurumu: z.number().int(), canliDegisti: z.boolean(), degisiklikSayisi: z.number().int(),
  benim: z.boolean(),
});
export const planEmri = z.object({
  uretimEmriId: PLAN_KIMLIGI, emirNo: z.string(), urunKodu: z.string(), urunAdi: z.string(), adet: z.number().int(), teslim: z.string().nullable(),
  ustEmirId: KIMLIK.nullable(),
  // Emir önceliği (1 acil - 4 düşük); yalnız hızlı denemenin benzettiği emirde null olabilir.
  oncelik: z.number().int().nullable(), baslangic: zaman.nullable(), bitis: zaman.nullable(), tamponGun: z.number().nullable(), engelli: z.boolean(), isSayisi: z.number().int(),
  yerlesen: z.number().int(),
});
// 507 2 a: taslağın (canlıda canlının) ek vardiyaları ve haftalık bütçesi. Hafta pazartesi başlar; sınır plan ayarındadır, boşsa haftada
// 8 saat, 0 ise sınır yok (haftaSiniriSaat 0, hiçbir hafta aşmaz). saat, satır yazıldığı andaki vardiya süresidir (molalar düşülmez). 512 1 a:
// satırlar kabul edilmiş ek vardiyalardır, makinenin kapasitesine girer.
export const planEkMesai = z.object({
  // 3282 2a-2: personelId tezgâhı çalıştıracak kişi; boşsa operatör seçilmemiştir.
  satirlar: z.array(z.object({ makineId: KIMLIK, gun: tarih, vardiyaId: KIMLIK, saat: z.number(), personelId: KIMLIK.nullable().optional() })),
  toplamSaat: z.number(),
  haftaSiniriSaat: z.number(),
  haftalar: z.array(z.object({ hafta: tarih, saat: z.number() })),
  asanHaftalar: z.array(z.object({ hafta: tarih, saat: z.number() })),
  asildi: z.boolean(),
});
// Hedef: nedenin bağlı olduğu istasyon, makine, kişi ya da iş merkezi (kimliği kendi tablosundandır); neden bir kaynağa bağlı değilse null.
export const planlanamamaHedefi = z.object({ tur: z.enum(['istasyon', 'makine', 'kisi', 'is-merkezi']), id: KIMLIK, ad: z.string() });
export const planCevabi = z.object({
  surum: z.number().int(),
  simdi: zaman,
  ayar: planAyari,
  taslak: taslakOzeti.nullable(),
  // Canlıdayken yapılan değişiklik yeni taslağa alındıysa true (ekran "Değişikliğin bir taslağa alındı" der).
  taslakAcildi: z.boolean(),
  gunler: z.array(tarih),
  kaynaklar: z.array(planKaynagi),
  yerlesimler: z.array(planYerlesimi),
  yerlesmemis: z.array(z.object({
    ...isOzeti, kaynak: kaynakGirdisi.nullable(), neden: z.string(), nedenKodu: z.enum(PLANLANAMAMA_NEDENLERI).optional(), hedef: planlanamamaHedefi.nullable().optional(),
    // Bölünmüş ama motorun yerleştiremediği iş (kart #1572): bölme planlamacı kaldırana dek durur.
    bolme: z.array(z.object({ no: z.number().int().positive(), adet: z.number().int().positive() })).optional(),
  })),
  emirler: z.array(planEmri),
  // Matris: istasyon x gün dolu dakika ve kapasite (takvim gelene kadar kaynak sayısı x 24 saat).
  istasyonYuku: z.array(z.object({ istasyonId: KIMLIK, kod: z.string(), ad: z.string(), dolu: z.array(z.number()), kapasite: z.array(z.number()) })),
  // PL-09: iş merkezi x gün kişi-dakika ihtiyacı ve kapasitesi; kısıtla bağlı kişisi olan iş merkezleri.
  personelYuku: z.array(z.object({ isMerkeziId: KIMLIK, kod: z.string(), ad: z.string(), ihtiyac: z.array(z.number()), kapasite: z.array(z.number()) })),
  gostergeler: planGostergeleri,
  uyarilar: z.array(z.string()),
  // Düşen elle sıralar (kullanıcı kararı 16.10.2026): adımın rota istasyonu değişti, adım fasona alındı ya da rotadan kalktı. Aynı
  // istasyonda yalnız makine değişince elle sıra korunur. İstasyon adı kod ya da ad; fason ve kalkan adımda yeni istasyon null. Sunucu
  // her okumada doldurur; isteğe bağlılık yalnız eski ekran örnekleri içindir.
  elleSiraDusenler: z.array(z.object({
    // Rotadan kalkan adımın iş emri silindiği için emir no ve op no bilinmez (null).
    isEmriId: KIMLIK, emirNo: z.string().nullable(), opNo: z.number().int().nullable(), neden: z.enum(['istasyon', 'fason', 'rotadan-kalkti']),
    eskiIstasyon: z.string().nullable(), yeniIstasyon: z.string().nullable(),
  })).optional(),
  // Sunucu her okumada doldurur; ekranlar okumaya başlayana dek isteğe bağlı.
  ekMesai: planEkMesai.optional(),
  // 4672 (karar 21.12 madde 2 a): canlı plan gerçeğin ne kadar gerisinde. saat: en çok kayan adımın tahmini bitişi ile planlanan bitişi
  // arası; baslamayan: planlanan başlangıcı geçtiği hâlde çalışmayan adım sayısı. Taslakta ve geride değilken null. Göstergeler bu tahminle.
  geride: z.object({ saat: z.number().min(0), baslamayan: z.number().int().min(0) }).nullable().optional(),
});

const tarihZaman = z.string().datetime({ offset: true, message: 'Başlangıç ISO tarih-saat olmalı.' });
// Taslak verilmezse kullanıcıya yeni taslak açılır (P6); verilirse okunan sürüm denetlenir.
const taslakGirdisi = z.object({ id: KIMLIK, surum: KIMLIK }).nullable();
export const taslakGovdesi = z.object({ taslak: taslakGirdisi });
// Ekranın okuduğu canlı plan sürümü (GET /plan/surum): verilirse ve plan arada canlıya alındıysa yazma eski sürüm diye reddedilir. Eski
// ekranlar göndermediği için isteğe bağlıdır.
const okunanPlanSurumu = z.number().int().nonnegative().optional();
export const yerlestirGovdesi = taslakGovdesi.extend({
  planSurumu: okunanPlanSurumu, isEmriId: KIMLIK, kaynak: kaynakGirdisi, baslangic: tarihZaman, sureDk: z.number().positive().max(1_000_000).optional(),
});
export const tasiGovdesi = taslakGovdesi.extend({ kaynak: kaynakGirdisi, baslangic: tarihZaman, planSurumu: okunanPlanSurumu });
export const siralaGovdesi = taslakGovdesi.extend({ kaynak: kaynakGirdisi, isEmriIdleri: z.array(KIMLIK).min(1).max(500) });
export const ayarGovdesi = taslakGovdesi.extend({ ayar: planAyari });
export const kuyrukGovdesi = taslakGovdesi.extend({ kaynak: kaynakGirdisi });
export const isEmriParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const planSorgusu = z.object({ taslak: z.coerce.number<number>().int().positive().optional() });
// Başka ekran (Üretim Emirleri) iş emirlerinin canlı plandaki yerini okur (kart #522); boş liste boş cevap, taslak görünmez.
export const canliYerlesimSorgusu = z.object({
  isEmirleri: z.string().regex(/^(\d{1,10}(,\d{1,10}){0,499})?$/, 'İş emri kimlikleri virgülle ayrılmış sayılar olmalı (en çok 500).')
    .transform((t) => [...new Set(t.split(',').filter(Boolean).map(Number))]).pipe(z.array(KIMLIK)),
});
export const canliYerlesimCevabi = z.object({
  planSurumu: z.number().int(),
  yerlesimler: z.array(z.object({
    isEmriId: KIMLIK, kaynak: kaynakGirdisi, baslangic: zaman, bitis: zaman, kilitli: z.boolean(), dondurulmus: z.boolean(), elleSira: z.number().int().nullable(),
    // Bölünmüş iş (kart #1572): Terminal her parçayı ayrı iş gösterir.
    parcalar: z.array(planParcasi).optional(),
  })),
});

// 933 a: projenin plan ve gerçekleşeni, salt okunur (Projeler'de sekme). Taban ilk canlıya almadaki, canlı bugünkü plandır; kaymalar
// net çalışma dakikasıdır (artı geç). Bilinmeyen değer null; özetteki beklenen bitiş, bir işin bitişi bilinmiyorsa null.
export const projePlaniParametresi = z.object({ projeId: z.coerce.number<number>().int().positive() });
const planAraligi = z.object({ baslangic: zaman, bitis: zaman }).nullable();
export const projePlaniCevabi = z.object({
  ozet: z.object({
    isSayisi: z.number().int(), bitenSayisi: z.number().int(), plansizSayisi: z.number().int(),
    tabanBitis: zaman.nullable(), canliBitis: zaman.nullable(), beklenenBitis: zaman.nullable(),
    // Tesis günü farkı: beklenen bitiş günü - taban bitiş günü (artı geç).
    beklenenKaymaGun: z.number().int().nullable(),
  }),
  isler: z.array(z.object({
    isEmriId: KIMLIK, uretimEmriId: KIMLIK, emirNo: z.string(), opNo: z.number().int(), istasyonAd: z.string().nullable(),
    durum: z.enum(['bekliyor', 'calisiyor', 'tamam', 'iptal']), taban: planAraligi, canli: planAraligi,
    gercekBaslama: zaman.nullable(), gercekBitis: zaman.nullable(), tahminiBitis: zaman.nullable(),
    bitisKaymasiDk: z.number().nullable(), tabanBitisKaymasiDk: z.number().nullable(),
  })),
});

export { DUZELTME_YERLERI, KONTROL_DURUMLARI, NEDEN_DUZELTME_YERI, PLANLANAMAMA_NEDENLERI } from './planlanamama-sabitleri.ts';
export type { DuzeltmeYeri, KontrolDurumu, PlanlanamamaNedeni } from './planlanamama-sabitleri.ts';
export const duzeltmeYeri = z.enum(DUZELTME_YERLERI);
// Yerleşmeyen işin neden alanları: motor yerleşimi, kuyruk yazma ve planlanabilirlik (2779) cevapları aynı parçayı kullanır.
export const planlanamama = { neden: z.string(), nedenKodu: z.enum(PLANLANAMAMA_NEDENLERI), hedef: planlanamamaHedefi.nullable() };
// 2779: planlanabilirlik sayfası. Adımın kontrolleri sırayla döner; kök, ilk 'eksik' kontrolün kodudur (ileti de ondan yazılır).
// yaklasik: ölçü motorun son çalışmasına ya da kapasite tahminine dayanır (ufuk). Rota sekmesi emre bağlı kontrolleri hiç döndürmez.
export const planlanabilirlikKontrolu = z.object({
  kod: z.enum(PLANLANAMAMA_NEDENLERI), durum: z.enum(KONTROL_DURUMLARI), metin: z.string(), hedef: planlanamamaHedefi.nullable(), yaklasik: z.boolean(),
});
export const planlanabilirlikAdimi = z.object({
  opNo: z.number().int(), ad: z.string(), istasyon: z.string().nullable(), kok: z.enum(PLANLANAMAMA_NEDENLERI).nullable(),
  // Kök 'oncul' ya da 'bagli-parti' ise zincirin kök adımı (ara adım değil): emri (aynı emirde emrin kendisi, bağlı partide öteki emir) ve OP
  // numarası birlikte dolu; rota sekmesinde ikisi de null.
  bekledigiEmirNo: z.string().nullable(), bekledigiOp: z.number().int().nullable(), kontroller: z.array(planlanabilirlikKontrolu),
});
// GET /plan/planlanabilirlik: plana giren açık emirlerden yerleşmeyen adımı olanlar, yalnız yerleşmeyen adımlarıyla.
export const planlanabilirlikCevabi = z.object({
  motorZamani: zaman.nullable(), acikEmir: z.number().int(),
  emirler: z.array(z.object({
    uretimEmriId: PLAN_KIMLIGI, emirNo: z.string(), urunId: KIMLIK, urunKodu: z.string(), urunAdi: z.string(), adet: z.number().int(), termin: tarih.nullable(),
    adimlar: z.array(planlanabilirlikAdimi),
  })),
});
// GET /plan/adim-nedenleri: kendi eksiği (süre, istasyon, kaynak, vardiya) yüzünden plana giremeyen açık adımlar. Motor çalışmaz; önceki
// adım, malzeme ya da dolu tezgâh yüzünden bekleyen adım burada yoktur. kaynakTuru: adımı kişi mi makine mi yapar. motorOpNo: adımın Kokpit
// planındaki op numarası (rota yeniden numaralandıysa emirdekinden ayrıdır); planda karşılığı yoksa null.
export const adimNedenleriCevabi = z.object({
  adimlar: z.array(z.object({ uretimEmriId: KIMLIK, emirNo: z.string(), opNo: z.number().int(), motorOpNo: z.number().int().nullable(), kaynakTuru: z.enum(['kisi', 'makine']), ...planlanamama })),
});
export type AdimNedenleriCevabi = z.infer<typeof adimNedenleriCevabi>;
// GET /plan/planlanabilirlik/rotalar: yürürlükteki rotası olan ürünlerin bütün adımları, emre bağlı kontroller olmadan.
export const rotaPlanlanabilirlikCevabi = z.object({
  urunler: z.array(z.object({ urunId: KIMLIK, urunKodu: z.string(), urunAdi: z.string(), acikEmir: z.number().int(), adimlar: z.array(planlanabilirlikAdimi) })),
});
export type PlanlanabilirlikCevabi = z.infer<typeof planlanabilirlikCevabi>;
export type RotaPlanlanabilirlikCevabi = z.infer<typeof rotaPlanlanabilirlikCevabi>;

// 220 a: motorun yerleşimi, yazılmadan (Reçete ve Rota > Plan ekranı bunu çizer). Sabit (kilitli, dondurulmuş, başlamış) işler yerinde,
// öteki işler motorun bugünkü ayarıyla; vardiya takvimi ve elle sıra dahil. Okuma kaynağıdır: plan sayfasını açan herkes aynı yerleşimi görür.
export const motorYerlesimiCevabi = z.object({
  hesaplanma: zaman,
  ayar: z.object({ kural: z.enum(PLAN_KURALLARI), yon: z.enum(['ileri', 'geri']), tamponGun: z.number() }),
  yerlesimler: z.array(z.object({
    isEmriId: PLAN_KIMLIGI, uretimEmriId: PLAN_KIMLIGI, emirNo: z.string(), opNo: z.number().int(), kaynak: kaynakGirdisi, kaynakAdi: z.string().nullable(),
    baslangic: zaman, bitis: zaman, sabit: z.boolean(),
    // 493 1 a: adet parçanın canlıya yazılacak tam sayı adedidir (kayıtlı bölmenin oranı adım adedine dağıtılmış); bölme yazılamıyorsa null.
    parcalar: z.array(z.object({ no: z.number().int().positive(), kaynak: kaynakGirdisi, baslangic: zaman, bitis: zaman, adet: z.number().int().positive().nullable() })).optional(),
  })),
  yerlesmeyen: z.array(z.object({ isEmriId: PLAN_KIMLIGI, emirNo: z.string(), opNo: z.number().int(), ...planlanamama })),
  // Ekranın planRun opts.yerlesim girişi (Reçete ve Rota, #1860): anahtar canlı kuyruktaki gibi `emirNo|opNo`, bölünmüş işte parça başına
  // `emirNo|opNo~parçaNo`; değer makine (kişi kaynağında null) ve ISO başlangıç.
  // kisiId (4476): kişiye yerleşen adımın kişisi; makineId null iken adımın kişide mi yoksa yersiz mi olduğunu söyler. Eski sunucu göndermez.
  ekranYerlesimi: z.record(z.string(), z.array(z.object({ makineId: KIMLIK.nullable(), kisiId: KIMLIK.optional(), baslangic: zaman }))),
  // 481 a: emir başına teslime kalan bolluk, vardiya kapasitesi günüyle (eski Reçete ve Rota motorunun R.slack'i): teslim günü sonu eksi
  // adımların bitişinin o gün başlayan vardiyalardaki dolan payı. Ekranın tampon rozeti bunu gösterir. Teslimsiz ya da yerleşmemiş işi olan
  // emirde bitis ve bollukGun null. 493 2 a: rotaEski, emir açıldıktan sonra ürünün yürürlükteki rotası değişti (emir açıldığı rotada kaldı);
  // bolmeYazilamaz, bölmesi canlıya yazılamayan adımların OP numaraları (adım adedi tam sayı değil ya da parça bir tam adetten az kalıyor).
  emirler: z.array(z.object({
    uretimEmriId: PLAN_KIMLIGI, emirNo: z.string(), teslim: z.string().nullable(), bitis: zaman.nullable(), bollukGun: z.number().nullable(),
    rotaEski: z.boolean(), bolmeYazilamaz: z.array(z.number().int()),
  })),
  // 307 a: motorun kullanıcıya söylemesi gereken genel durumlar (ör. personel kısıtı açık ama personel tanımsız); yoksa boş dizi.
  uyarilar: z.array(z.string()),
});

// Planlama çerçevesi motorun yerleşimini çizmez, yalnız uyarısını gösterir: motor koşulmadan aynı uyarılar (motorYerlesimiCevabi.uyarilar ile eşit).
export const motorUyarilariCevabi = z.object({ uyarilar: z.array(z.string()) });

// Veri sağlığı raporu (782): plana giden verinin kaynağında boş olan, motorun ise bir varsayımla doldurduğu yerler. Yalnız okur.
// Sayı null: o dilim okunamadı (örn. maliyet ya da planlama çalışması yok); 0 değildir. Örnekler en çok VERI_SAGLIGI_ORNEK tanedir.
export const VERI_SAGLIGI_ORNEK = 20;
export const VERI_SAGLIGI_KATEGORILERI = [
  'stok-bos', 'sure-bos', 'istasyon-plan-ayari-yok', 'vardiyasiz-istasyon', 'istasyon-maliyet-yok', 'maliyet-doviz', 'terminsiz-emir',
  'arizali-makine', 'elle-tezgah-ucreti', 'ayarcisiz-tezgah', 'kisi-vardiyasi-merkezde-yok',
] as const;
export const veriSagligiCevabi = z.object({
  calismaVar: z.boolean(),
  malzemeKesildi: z.boolean(),
  kategoriler: z.array(z.object({
    anahtar: z.enum(VERI_SAGLIGI_KATEGORILERI),
    baslik: z.string(),
    etki: z.string(),
    sayi: z.number().int().nonnegative().nullable(),
    toplam: z.number().int().nonnegative().nullable(),
    ornekler: z.array(z.object({ kod: z.string(), ad: z.string() })).max(VERI_SAGLIGI_ORNEK),
  })),
});


// Emir önizlemesi (prototip previewNewOrder): yeni emir yazılmadan önce plana etkisi; hiçbir şey kaydedilmez.
// Okuma kaynağıdır (GET): girdiler sorgu dizgesinde; boş tarih verilmez.
export const onizleSorgusu = z.object({
  taslak: z.coerce.number<number>().int().positive().optional(), revizyonId: z.coerce.number<number>().int().positive(),
  adet: z.coerce.number<number>().int().positive('Adet sıfırdan büyük olmalı.').max(1_000_000),
  oncelik: z.coerce.number<number>().int().min(1, 'Öncelik 1-4 olmalı.').max(4, 'Öncelik 1-4 olmalı.'), baslangic: tarih.optional(), teslim: tarih.optional(),
});
const onizlemeOzeti = z.object({
  zamanindaYuzde: z.number().nullable(), geciken: z.number().int(), ortAtolyeGun: z.number().nullable(), sonBitis: zaman.nullable(),
  darbogaz: z.object({ ad: z.string(), dolulukYuzde: z.number() }).nullable(),
});
export const onizlemeCevabi = z.object({
  // Önerilen teslim: plan bitişi artı tampon (takvim gelene kadar takvim günü).
  odak: z.object({ baslangic: zaman.nullable(), bitis: zaman.nullable(), teslim: tarih.nullable(), onerilenTeslim: tarih.nullable(), isSayisi: z.number().int(), yerlesen: z.number().int() }),
  once: onizlemeOzeti,
  sonra: onizlemeOzeti,
  etkilenenEmirler: z.array(z.object({ emirNo: z.string(), once: zaman.nullable(), sonra: zaman.nullable(), teslim: tarih.nullable(), gecikiyor: z.boolean(), yeni: z.boolean() })),
  istasyonYuku: z.array(z.object({ ad: z.string(), onceYuzde: z.number().nullable(), sonraYuzde: z.number().nullable() })),
  yeniUyarilar: z.array(z.string()),
});

export const HIZLI_DENEMELER = ['acil', 'ariza', 'gun', 'oncelik'] as const;

// Plan onay akışı: canlı plana tek kapı. Planı etkileyen her yazma kişinin taslağına (senaryo) gider; taslak onaya gönderilir, onaylayan
// canlıya alır ya da gerekçeyle geri gönderir. onayda senaryo donmuştur: plan yazmaları ona yazılmaz (açık olmayan taslak reddedilir), sahibin
// yeni yazması yeni taslak açar; sahibi değiştirmek isterse önce onaydan çeker.
export const SENARYO_DURUMLARI = ['acik', 'onayda', 'canliya_alindi', 'vazgecildi'] as const;
export type SenaryoDurumu = (typeof SENARYO_DURUMLARI)[number];

// Onaylayan (146): gönderen de onaylayabilir; `plan.dort-goz` ayarı açıksa onaylayan gönderenden başkası olmalıdır (varsayılan kapalı).
export const PLAN_ONAY_SECIMLERI: Readonly<{ arkonSirasiOnayaGider: boolean; bedelTaslagaGirer: boolean }> = {
  // 147 a: Arkon kuyruk sırası taslağa düşer, onayla canlıya geçer.
  arkonSirasiOnayaGider: true,
  // 148 a: bedel ayarı taslağa girer (bedelAyariTaslakGovdesi).
  bedelTaslagaGirer: true,
};

// Senaryo durum geçişleri: her biri ayrı uç ve ayrı işlem; gövdede okunan senaryo sürümü denetlenir. Kişi yetkisi (sahip mi, onaylayabilir mi)
// sunucuda denetlenir; ekran yalnız cevaptaki `yapabilir` bayraklarına bakar. Yeni işlem adı yoktur: gönderen stüdyo işlemini, onaylayan canlıya
// alma işlemini taşır.
export const PLAN_ONAY_KOMUTLARI = {
  'onaya-gonder': { yol: '/plan/senaryolar/:id/onaya-gonder', islem: 'plan.studyo', durumdan: 'acik', duruma: 'onayda', kim: 'sahip' },
  'onaydan-cek': { yol: '/plan/senaryolar/:id/onaydan-cek', islem: 'plan.studyo', durumdan: 'onayda', duruma: 'acik', kim: 'sahip' },
  'geri-gonder': { yol: '/plan/senaryolar/:id/geri-gonder', islem: 'plan.canliya-al', durumdan: 'onayda', duruma: 'acik', kim: 'onaylayan' },
  'canliya-al': { yol: '/plan/senaryolar/:id/canliya-al', islem: 'plan.canliya-al', durumdan: 'onayda', duruma: 'canliya_alindi', kim: 'onaylayan' },
} as const satisfies Record<string, { yol: string; islem: (typeof PLAN_ISLEMLERI)[number]; durumdan: SenaryoDurumu; duruma: SenaryoDurumu; kim: 'sahip' | 'onaylayan' }>;
export type PlanOnayKomutu = keyof typeof PLAN_ONAY_KOMUTLARI;

// Son gönderme ve son geri gönderme; hiç gönderilmemiş senaryoda null. Geri gönderilen senaryo açıktır, neden sahibine görünür.
export const senaryoOnayi = z.object({
  gonderen: z.string().nullable(), gonderme: zaman, not: z.string().nullable(),
  geriGonderen: z.string().nullable(), geriGonderme: zaman.nullable(), geriNeden: z.string().nullable(),
});
// Okuyan kişinin bu senaryoda yapabileceği geçişler (durum, sahiplik, işlem ve dört göz ayarı birlikte); ekran düğmeyi buna göre gösterir.
export const senaryoYapabilir = z.object({ onayaGonder: z.boolean(), onaydanCek: z.boolean(), geriGonder: z.boolean(), canliyaAl: z.boolean() });
export const senaryoDegisikligi = z.object({ id: KIMLIK, tur: z.string(), ozet: z.string(), yazma: zaman });
export const senaryolarCevabi = z.object({
  canli: planGostergeleri, canliSurum: z.number().int(),
  senaryolar: z.array(z.object({
    id: KIMLIK, ad: z.string(), aciklama: z.string().nullable(), durum: z.enum(SENARYO_DURUMLARI), acan: z.string().nullable(),
    benim: z.boolean(), acilma: zaman, surum: z.number().int(), tabanPlanSurumu: z.number().int(), canliDegisti: z.boolean(),
    gostergeler: planGostergeleri.nullable(), degisiklikler: z.array(senaryoDegisikligi),
    // Canlıya göre etkisi: tarihi değişen emirler, yükü değişen istasyonlar, senaryoda yeni uyarılar.
    etki: z.object({
      tarihiDegisenEmirler: z.array(z.object({ emirNo: z.string(), canli: zaman.nullable(), senaryo: zaman.nullable() })),
      yukuDegisenIstasyonlar: z.array(z.object({ ad: z.string(), canliYuzde: z.number().nullable(), senaryoYuzde: z.number().nullable() })),
      yeniUyarilar: z.array(z.string()),
    }).nullable(),
    // Canlıya alınamayan (sahibi modülün komutu bağlanınca yazılacak) değişiklikler.
    bekleyenler: z.array(z.string()),
    // 3334 a: plan hazırlandıktan sonra açılan, planda da canlıda da yeri olmayan işler (adet ve ilk beşi "emir OP n"); canlıya alınınca
    // plansız kalırlar. Yoksa alan gelmez.
    plansizYeniIsler: z.object({ adet: z.number().int().positive(), isler: z.array(z.string()) }).optional(),
    // Onay akışı alanları sunucu onay adımını kurana dek gelmez; gelmeyen `yapabilir` hiçbir geçişe izin vermez.
    onay: senaryoOnayi.nullable().optional(),
    yapabilir: senaryoYapabilir.optional(),
  })),
});
export const senaryoGovdesi = z.object({ ad: z.string().trim().min(1, 'Senaryoya ad ver.').max(80), aciklama: z.string().trim().max(500).nullish() });
export const senaryoBilgiGovdesi = senaryoGovdesi.extend({ surum: KIMLIK });
export const senaryoSurumGovdesi = z.object({ surum: KIMLIK });
export const hizliGovdesi = senaryoSurumGovdesi.extend({ tur: z.enum(HIZLI_DENEMELER) });
export const onayaGonderGovdesi = senaryoSurumGovdesi.extend({ not: z.string().trim().max(500).nullish() });
export const geriGonderGovdesi = senaryoSurumGovdesi.extend({ neden: z.string().trim().min(1, 'Geri gönderme nedenini yaz.').max(500) });
export const onaydanCekGovdesi = senaryoSurumGovdesi;
// 507 2 a: taslağın ek vardiyaları baştan yazılır (liste eskisinin yerine geçer). Aynı makine, gün ve vardiya bir kez. 512 1 a: yazılan
// ek vardiya kabul edilmiştir, kapasiteye girer.
// 3282 2a-2: personelId verilmezse taslaktaki aynı satırın operatörü korunur; null operatörü kaldırır.
const ekMesaiSatirlari = z.array(z.object({ makineId: KIMLIK, gun: tarih, vardiyaId: KIMLIK, personelId: KIMLIK.nullable().optional() })).max(500, 'En çok 500 ek vardiya yazılır.')
  .refine((l) => new Set(l.map((x) => `${x.makineId}|${x.gun}|${x.vardiyaId}`)).size === l.length, 'Aynı makine, gün ve vardiya bir kez yazılır.');
export const ekMesaiGovdesi = senaryoSurumGovdesi.extend({ satirlar: ekMesaiSatirlari });
// Taslakta acil sipariş denemesi varsa her biri için müşteri seçilir; canlıya alınca taslak sipariş açılır (286 b, 287 b).
// 984 a: taslak açıldıktan sonra başlayan işle taslakta aynı makinede çakışan iş varsa canlıya alma 409 döner (ayrıntı neden
// SONRADAN_BASLAYAN, isler). `baslayanlar: 'sabitle'`: çalışan iş şimdiye sabitlenir, o makinelerin taslak kuyruğu yeniden dizilir.
// 990 a: 4 saat kuralına takılan canlıya alma zorunlu durumda gerekçeyle geçer (gerekçe ve kişi onay kaydına yazılır).
export const SONRADAN_BASLAYAN = 'sonradan-baslayan';
export interface SonradanBaslayanAyrintisi { neden: typeof SONRADAN_BASLAYAN; isler: { emirNo: string; opNo: number }[] }
// 2311 S1: taslak açıldıktan sonra canlı plan değiştiyse ve cakismalariKabul false ise canlıya alma 409 döner (ayrıntı neden CANLI_DEGISTI,
// taslağın taban sürümü ve canlı sürüm). Ekran kişiye sorar, onaylarsa cakismalariKabul true ile yeniden gönderir.
export const CANLI_DEGISTI = 'canli-degisti';
export interface CanliDegistiAyrintisi { neden: typeof CANLI_DEGISTI; tabanSurumu: number; canliSurumu: number }
// 3805: kilitli adım canlıda yerinde kalan işle üst üste gelince taslak yazımı 409 döner; ayrıntının kilitCakismasi alanı çakışmayı yapılı
// verir (saatler tesis saatiyle "YYYY-MM-DD HH:MM", iletideki gibi). İstemci çareyi bundan kurar; iletinin metni yalnız okunur.
export const kilitCakismasiAyrintisi = z.object({
  emirNo: z.string(), opNo: z.number().int(), kaynak: z.string(), engelEmirNo: z.string(), engelOpNo: z.number().int(),
  neden: z.enum(['sahada çalışıyor', 'kilitli', 'dondurulmuş', 'bu yazımda taşınmıyor']),
  baslangic: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), bitis: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/),
});
export type KilitCakismasiAyrintisi = z.infer<typeof kilitCakismasiAyrintisi>;
// 4931: canlıya geçen işin yeri, taslak kurulduktan sonra değişen vardiya düzeniyle kapalı saate düştüyse canlıya alma 409 döner (ayrıntı neden
// KAPALI_SAAT, isler). Kişi planı yeniden kurar ya da gördüğü işleri `kapaliSaatKabul` ile gönderip saatleri aynen yayınlar (762 b); listede
// olmayan iş de kapalı saate düşmüşse yeniden sorulur.
export const KAPALI_SAAT = 'kapali-saat';
export const kapaliSaatIsi = z.object({ isEmriId: KIMLIK, emirNo: z.string(), opNo: z.number().int(), kaynak: z.string(), baslangic: zaman, bitis: zaman });
export type KapaliSaatIsi = z.output<typeof kapaliSaatIsi>;
export interface KapaliSaatAyrintisi { neden: typeof KAPALI_SAAT; isler: KapaliSaatIsi[] }
export const kapaliSaatKabul = z.array(KIMLIK).max(5000);
export const canliyaAlGovdesi = z.object({
  surum: KIMLIK, cakismalariKabul: z.boolean().prefault(false),
  acilMusteriler: z.array(z.object({ degisiklikId: KIMLIK, firmaId: KIMLIK })).max(50).prefault([]),
  baslayanlar: z.enum(['sabitle']).optional(),
  dortSaatGerekcesi: z.string().max(500).nullable().prefault(null),
  kapaliSaatKabul: kapaliSaatKabul.optional(),
});
// 248 a: 4 saat kuralı reddinin ayrıntısı; gerekceIle canlıya almada gerekçeyle aşılabildiğini söyler.
export const DORT_SAAT_RED_NEDENI = 'dort-saat';
export interface DortSaatAyrintisi { neden: typeof DORT_SAAT_RED_NEDENI; gerekceIle: boolean }
export const musteriSecenekleriSorgusu = z.object({ ara: z.string().max(100).prefault('') });
export const musteriSecenekleriCevabi = z.object({ firmalar: z.array(z.object({ id: z.number().int(), ad: z.string(), kod: z.string().nullable() })) });
export type MusteriSecenekleriCevabi = z.output<typeof musteriSecenekleriCevabi>;
// Reçete ve Rota'nın tarayıcıdaki motorunun hesapladığı kuyruk sırası, atama ve dondurma plana yazılır (kart #1186). İş emri (emirNo, opNo) ile
// anılır; süreleri ve saatleri plan modülü kaynağın verimi ve takvimiyle kendisi kurar (kuyruk `baslangic`ten arka arkaya dizilir).
// Yalnız kişinin taslağına yazılır; ayar `/plan/ayar` ile, yayın taslağın "canlıya al"ı ile olur (plan değiştiren yollar teke iner, Y1-Y3).
// `elle`: planlamacı bu işi kuyrukta elle yerine koydu; yalnız o iş elle sıra alır, ötekiler toptan hesapta kurala göre yeniden dizilir.
// Göndermeyen eski ekranın bütün işleri eskisi gibi elle sayılır.
// `elleKaynak`: planlamacı bu işin makinesini elle seçti; toptan hesap işi başka makineye taşımaz, yalnız saatini ayarlar.
// `parca`: elle bölünen işin parçası (kart #1572); bütün parçaları aynı yazımda, adetleri toplamı adım adedi. Parçasız yazılan iş birleşir.
// `parca.motorBolmesi`: parça motorun paralel bölmesindendir (B-2482-13); motor sonraki öneride bölmeyi yeniden kurar, elle bölme sayılmaz.
export const kuyrukYazIsi = z.object({
  emirNo: z.string().trim().min(1).max(60), opNo: z.number().int().positive().max(100_000), dondurulmus: z.boolean(), elle: z.boolean().prefault(true),
  elleKaynak: z.boolean().prefault(false),
  parca: z.object({ no: z.number().int().positive().max(100), adet: z.number().int().positive().max(1_000_000), motorBolmesi: z.boolean().optional() }).optional(),
  // ADR 0018: tarayıcının önizlediği saat; sunucu motoru kayıtlıyken cevabın motorFarki'si bununla karşılaştırır.
  onizleme: z.object({ baslangic: tarihZaman, bitis: tarihZaman }).optional(),
});
export const kuyrukYazKuyrugu = z.object({ kaynak: kaynakGirdisi, baslangic: tarihZaman, isler: z.array(kuyrukYazIsi).min(1).max(500) });
export const kuyrukYazGovdesi = z.object({
  kuyruklar: z.array(kuyrukYazKuyrugu).min(1, 'Yazılacak kuyruk yok.').max(200),
  planSurumu: okunanPlanSurumu,
  // Verilirse kişinin açık taslağına (okunan sürümde) yazılır; verilmezse yeni taslak açılır (stüdyo aynı taslakta kalır).
  taslak: taslakGirdisi.optional(),
  // 512 1 a: kabul edilen ek vardiyalar ("Uygula", "Plana işle") kuyruklarla aynı işlemde taslağa yazılır ve kapasiteye girer; liste
  // taslağınkinin yerine geçer. Verilmezse taslağın ek vardiyası değişmez. Önerilen ek vardiya burada yoktur (motorun önizlemesidir).
  ekMesai: ekMesaiSatirlari.optional(),
});
// ADR 0018 (son söz sunucuda): sunucu motoru önizlemeden 1 dakikadan çok ayrılan işler; anahtar `emirNo|opNo`. Önizleme yoksa null.
export const motorFarki = z.array(z.object({
  anahtar: z.string(), onizleme: z.object({ baslangic: zaman, bitis: zaman }).nullable(), sunucu: z.object({ baslangic: zaman, bitis: zaman }),
}));
// 3793: önizlemedeki saati öncülün sunucudaki sınırından önce olduğu için öncülün arkasına itilen paylar; onizleme Kokpit'in saati, yeni yazılan saat.
// parca: bölünmüş işin payı; bölünmemiş iş (kişi tezgâhı) için null.
export const itilenPay = z.object({ emirNo: z.string(), opNo: z.number().int(), parca: z.number().int().nullable(), onizleme: zaman, yeni: zaman });
// 5525: canlıya yazılmayan işler, emir ve kök başına tek satır. Kök yerleşmesini kendi nedeni engelleyen adımdır; bekleyenOplar satırın emrinde
// onu bekleyen adımlardır. kokEmirNo: kök başka emirdeyse o emir (kullanıcının göremediği iş merkezindeyse alan yok). Emirde karşılığı olmayan
// Kokpit işinde (is-emri-yok) isEmriId, emirId ve kokTur null; emri de bilinmiyorsa emirNo ve kokOp da null.
export const yazilmayanSatiri = z.object({
  emirNo: z.string().nullable(), emirId: z.number().int().nullable(), kokOp: z.number().int().nullable(), isEmriId: KIMLIK.nullable(),
  kokEmirNo: z.string().optional(), kokTur: z.string().nullable(), ...planlanamama, bekleyenOplar: z.array(z.number().int()),
});
export const kuyrukYazCevabi = z.object({
  taslak: KIMLIK, canli: z.boolean(),
  // Yazılan iş sayısı; atlanan: başlamış ya da bitmiş, kilitli ya da dondurulmuş iş (plan modülünün durumu geçerlidir).
  yazilan: z.number().int(), atlanan: z.number().int(),
  // Yalnız sunucu motoru kayıtlıyken (ADR 0018).
  motorFarki: motorFarki.optional(),
  // 981 a-1: sunucu motorunun yerleştiremediği işler, nedeniyle (öncülü yerleşmeyen ardılı dahil); öteki işler yazılmıştır. Yoksa alan yok.
  yerlesmeyen: z.array(z.object({ emirNo: z.string(), opNo: z.number().int(), ...planlanamama })).optional(),
  // 3793: öncülünün arkasına itilen paylar. Yoksa alan yok.
  itilen: z.array(itilenPay).optional(),
  // 3803 N2, 4821: motorsuz yazılan iş (parça, kişi tezgâhı) yazımın üst sınırında hâlâ öncülünden önce; son yazım kaldı. Oturduysa alan yok.
  yakinsamadi: z.object({ emirNo: z.string(), opNo: z.number().int(), parca: z.number().int().nullable() }).optional(),
});
// uyarilar: canlıya geçmeyen çıkarma (arada başlayan iş, canlıya alanın kaldıramadığı kilit; 5388).
export const canliyaAlCevabi = senaryolarCevabi.extend({ motorFarki: motorFarki.optional(), uyarilar: z.array(z.string()).optional() });
const canliKuyrukIsi = z.object({
  anahtar: z.string(), dondurulmus: z.boolean(), sabit: z.boolean(), elle: z.boolean().optional(), elleKaynak: z.boolean().optional(), baslangic: zaman.optional(), bitis: zaman.optional(),
  // Bölünmüş işin parçası (kart #1572): aynı anahtar her parçası için kendi makinesinin kuyruğunda ayrı görünür.
  parca: z.object({ no: z.number().int().positive(), adet: z.number().int().positive() }).optional(),
});
// Canlı planın özeti: son canlıya alma, makine ve kişi kuyrukları. Reçete ve Rota bunu kendi hesapladığı kuyrukla karşılaştırıp canlıya
// alınmamış değişikliği gösterir. Kuyruk yalnız planlanacak iş emirlerinindir, başlangıç sırasıyla; anahtar `emirNo|opNo`. sabit: kilitli ya da
// dondurulmuş (Reçete ve Rota'nın yazması onu taşımaz).
export const planCanliOzeti = z.object({
  planSurumu: z.number().int(),
  sonCanliyaAlma: z.object({ zaman, kisi: z.string().nullable() }).nullable(),
  // elle: iş canlıda elle sıralı ve elle sıra düşmemiş (rota istasyonu aynı); ekran qorder'ını açılışta buradan kurar (plan ekranı verisi kararı, 16.10.2026).
  // baslangic, bitis: işin canlı plandaki saati (K1, kullanıcı kararı 16.10.2026: canlı planın saatini sunucu kurar; ekran "PLAN CANLI"
  // durumunda çubukları bu saatlerle çizer). Sunucu her zaman doldurur; isteğe bağlılık yalnız eski ekran örnekleri içindir.
  kuyruklar: z.array(z.object({ makineId: KIMLIK, isler: z.array(canliKuyrukIsi) })),
  // 4476: kişiye yerleşen işler kişinin kuyruğunda (insanlı istasyon, rotada kişi). Ayrı alandır: kuyruklar'ı makine kuyruğu diye okuyan
  // ekranlar değişmez. Alanı göndermeyen eski sunucuyla şerit kişi işini karşılaştırmaz.
  kisiKuyruklari: z.array(z.object({ kisiId: KIMLIK, isler: z.array(canliKuyrukIsi) })).optional(),
  // Planlanacak bütün iş emirlerinin anahtarı: ekran, sunucuda karşılığı olmayan adımı (emir açıldıktan sonra rotaya eklenen) yazmaz.
  planlanacak: z.array(z.string()),
  // Planlanacak işlerin adım adedi (anahtar -> adet): elle bölmede parça adetlerinin toplamı buna eşit olmalı (kart #1572).
  adetler: z.record(z.string(), z.number().int().nonnegative()).optional(),
  // Canlıda bölmesi duran ama motorun yerleştiremediği işler (kart #1572): ekran bölmeyi ve "yerleştirilemedi" uyarısını gösterir.
  yersizBolmeler: z.array(z.object({
    anahtar: z.string(), parcalar: z.array(z.object({ no: z.number().int().positive(), adet: z.number().int().positive() })),
  })).optional(),
});
// Açık plan ekranlarının kısa aralıkla sorduğu hafif okuma: canlı plan sürümü değiştiyse ekran "plan değişti" der.
// 2319 (2311 S7, 2327-1 a, 2732): canlı plan son canlıya almadan sonra eskidiyse (emir erken bitti, makine durdu, fason döndü, emrin adımı değişti, emir iptal) işaret. Yalnız işarettir,
// plan değişmez. İsteğe bağlı: alanı göndermeyen sunucuyla ekran eskisi gibi çalışır.
// adim-bitti (B-2499-12): emir bitmeden adımı canlıdaki yerinden erken bitti.
// satin-alma-termini (3256-1): açık siparişin gelişi ya da elle tedarik termini değişti, malzemeyi kullanan adım canlıda bitmedi.
// fason-termini (3349): fason hizmet siparişindeki firma tarihi girildi ya da değişti, fason adımı canlıda bitmedi.
// vardiya-duzeni (4931): vardiya düzeni değişti (ileri tarihli olan dahil), emrin o günden sonraki işi değişen merkezde ya da kişide.
const bayatNedeni = z.enum(['emir-bitti', 'fason-donusu', 'durus', 'rota-degisti', 'adim-bitti', 'emir-iptal', 'satin-alma-termini', 'fason-termini', 'vardiya-duzeni']);
export const planBayatligi = z.object({
  bayat: z.boolean(),
  sonCanliyaAlma: zaman.nullable(),
  // 2508 b: sayılar ve olay listesi yalnız plan.planlama-oku taşıyana gelir; öteki oturum yalnız bayat mı değil mi görür.
  sayilar: z.record(bayatNedeni, z.number().int().nonnegative()).optional(),
  // Yeniden eskiye, en çok 20.
  olaylar: z.array(z.object({
    neden: bayatNedeni,
    zaman,
    uretimEmriId: z.number().int().positive().nullable(),
    emirNo: z.string().nullable(),
    makineId: z.number().int().positive().nullable(),
    makineKod: z.string().nullable(),
  })).optional(),
});
export const planSurumCevabi = planCanliOzeti.pick({ planSurumu: true, sonCanliyaAlma: true }).extend({ bayat: planBayatligi.optional() });
// 510 a: eski "Plan değişikliği" kutusu. Taban planın ilk yazılışından (ilk canlıya alma) sonraki canlıya almalar: toplam, kişi başına sayı
// (kutunun alt satırı) ve en son 20'si (yeniden eskiye). Taban yoksa tabanZamani null, sayılar boş. Kişi adı okunamazsa null.
export const canliyaAlmaGecmisiCevabi = z.object({
  tabanZamani: zaman.nullable(),
  toplam: z.number().int(),
  kisiler: z.array(z.object({ kisi: z.string().nullable(), sayi: z.number().int() })),
  // 3669: canlıya alındığı andaki kapalı kısıtlar; null: bilinmiyor (kayıt bu özellikten önce yazıldı).
  son: z.array(z.object({ senaryoId: KIMLIK, ad: z.string(), kisi: z.string().nullable(), zaman, kapaliKisitlar: z.array(z.string()).nullable() })),
});
// 3669: canlıya almadan önce sunucunun yazacağı yerleşimin sıra denetimi (yazmaz). kapali çalışmanın kapalı kısıtlarıdır; ihlaller sıraya aykırı
// adımlardır (yoksa boş): adımın taslaktaki başlangıcı, sınırı koyan öncülün bitişi ve aradaki fark. Sayı bilinmiyorsa null (sıfır uydurulmaz).
// k: Kokpit'teki işin kimliği (yalnız çalışma planının önizlemesinde, eşleşen iş varsa); taslak önizlemesinde null.
export const kaydirmaOnerisiCevabi = z.object({
  adimlar: z.array(z.object({ isEmriId: KIMLIK, emirNo: z.string(), opNo: z.number().int(), k: z.string().nullable(), eskiBaslangic: zaman, yeniBaslangic: zaman, yeniBitis: zaman })),
  emirler: z.array(z.object({ emirNo: z.string(), once: zaman.nullable(), sonra: zaman.nullable(), termin: z.string().nullable() })),
  // Kaydırınca öncülünden önce kalan (kilitsiz, yeniden dizilmesi gereken) adım sayısı.
  kalanIhlal: z.number().int(),
});
// oneri yoksa oneriNedeni neden olduğunu söyler (yetki, başkasının taslağı, kilitsiz çakışma); ihlal kilitli değilse ikisi de null.
const aralik = z.object({ baslangic: zaman, bitis: zaman });
export const canliyaAlOnizlemesiCevabi = z.object({
  kapali: z.array(z.string()),
  kilitYetkisi: z.boolean(),
  oneri: kaydirmaOnerisiCevabi.nullable(),
  oneriNedeni: z.string().nullable(),
  ihlaller: z.array(z.object({
    isEmriId: KIMLIK, emirNo: z.string(), opNo: z.number().int(), k: z.string().nullable(), kilitli: z.boolean(), baslangic: zaman,
    oncul: z.object({ emirNo: z.string(), opNo: z.number().int(), k: z.string().nullable(), bitis: zaman }).nullable(),
    farkDk: z.number().int().nullable(),
    // 3793 3a: ihlalin kaynağı. Emrin önceki adımları canlıda Kokpit'tekinden geç başlıyorsa ilk kayan adım, kayma ve o adımın kaynağında
    // yerinde kalan iş (sahada süren, kilitli, dondurulmuş). Kayma yoksa ihlal Kokpit planındadır (null; yeniden çözmek değiştirir).
    neden: z.object({
      ilkOp: z.number().int(), sonOp: z.number().int(), kaymaDk: z.number().int(),
      engel: z.object({ emirNo: z.string(), opNo: z.number().int(), kaynak: z.string(), baslangic: zaman, bitis: zaman, neden: z.enum(['sahada', 'kilitli', 'dondurulmus']).nullable() }).nullable(),
    }).nullable().optional(),
  })),
  // 4931: vardiya düzenine göre kapalı saate düşen işler; canlıya alma bunları kabul ister. Yoksa alan yok.
  kapaliSaat: z.array(kapaliSaatIsi).optional(),
  // 3793: yazımda öncülünün arkasına itilen paylar (k: Kokpit'teki iş); yoksa alan yok.
  itilen: z.array(itilenPay.extend({ k: z.string().nullable() })).optional(),
  // 5184: canlıya yazılacak saati Kokpit'tekinden 15 dakikadan çok ayrılan işler ve bu yüzden gecikme hükmü değişen emirler; ayrılan yoksa alan yok.
  saatFarki: z.object({
    isler: z.array(z.object({ emirNo: z.string(), opNo: z.number().int(), k: z.string().nullable(), kokpit: aralik, canli: aralik })),
    emirler: z.array(z.object({ emirNo: z.string(), termin: z.string(), gecikir: z.boolean(), kokpit: zaman, canli: zaman })),
  }).optional(),
  // 3803 N2, N3: taslak yazımının uyarıları (gönderme sonucunda da çıkar); planlamacı canlıya almadan görür. Yoksa alan yok.
  uyarilar: z.array(z.string()).optional(),
  // 5525: yazılmayan işler, kökleriyle; uyarilar'daki yazılmayan iş satırlarının yerine okunur. Hepsi yazılıyorsa alan yok.
  yazilmayanlar: z.array(yazilmayanSatiri).optional(),
  // 4857: başlama saati geçmiş, başlamamış iş sayısı ve en eskisi; varken plan gönderilmez, önce güncellenir. Taslak önizlemesinde alan yok.
  planEskidi: z.object({ adet: z.number().int(), baslangic: zaman, dakika: z.number().int() }).nullable().optional(),
});
export const kilitliKaydirGovdesi = taslakGovdesi.extend({
  adimlar: z.array(z.object({ isEmriId: KIMLIK, baslangic: tarihZaman })).min(1).max(50),
  geriAl: z.boolean().default(false), planSurumu: okunanPlanSurumu,
});
export const senaryoParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const degisiklikParametresi = z.object({ id: z.coerce.number<number>().int().positive(), degisiklikId: z.coerce.number<number>().int().positive() });

// Bedel ayarı (209 a): gecikme bedelinin tabanı (TL/saat), finansman ve kâr riski oranları (%/gün, finansman boşsa bedele girmez) ve öncelik
// sınıfı eşikleri (ortanca bedelin katı).
// Öncelik çarpanları (195 a: Yüksek, Normal, Düşük) da buradadır (denetim #21); müşteri sınıfı çarpanları 955 b ile kalktı. Yazarken
// verilmeyen çarpan değişmez: çarpanları göstermeyen ekran eski gövdeyle yazabilsin.
const carpan = z.number().gt(0).max(5);
export const bedelAyari = z.object({
  tabanBedelSaat: z.number().positive(), finansmanOraniGun: z.number().min(0).max(5).nullable(), karRiskiOraniGun: z.number().min(0).max(5),
  yuksekEsigi: z.number().gt(1), dusukEsigi: z.number().gt(0).lt(1),
  yuksekCarpani: carpan, normalCarpani: carpan, dusukCarpani: carpan,
});
// 3401-1 a: okuma cevabında para alanları (taban bedel, finansman ve kâr riski oranları) maliyet göremeyene null gelir; eşikler ve çarpanlar
// öncelik sınıfının kuralıdır, planı yazan da görür. Yazma gövdesi (bedelAyariGovdesi) dolu değer ister.
export const bedelAyariCevabi = bedelAyari.extend({
  tabanBedelSaat: bedelAyari.shape.tabanBedelSaat.nullable(), finansmanOraniGun: bedelAyari.shape.finansmanOraniGun,
  karRiskiOraniGun: bedelAyari.shape.karRiskiOraniGun.nullable(),
});
// 1448 a: finansman oranı salt okunurdur (finansın tek oranı); gövdede gelirse yazılmaz.
export const bedelAyariGovdesi = bedelAyari.partial({
  yuksekCarpani: true, normalCarpani: true, dusukCarpani: true, finansmanOraniGun: true,
});

// Plan motoru ayarları (kart 811; 771 a, 772 a, 776 b): amaç (sıralı ya da TL), stoku bilinmeyen malzemede davranış (dur ya da varsay) ve
// sıralama kuralı (776 b: ATCS ve plan ayarındaki kurallar; varsayılan ATCS). Her değişiklik yeni sürümdür; taslak kendi sürümünde kalır (774 a). Değiştirmek
// plan.motor-ayari (775 b).
export const MOTOR_AMACLARI = ['sirali', 'tl'] as const;
export const EKSIK_STOK_DAVRANISLARI = ['dur', 'varsay'] as const;
export const MOTOR_KURALLARI = ['atcs', ...PLAN_KURALLARI] as const;
// 1714 (1684 b): gerçek sürelerden öğrenme motorun tamponuna girer mi; varsayılan kapalı (gölge dönemde yalnız plan sağlığında görünür).
export const MOTOR_OGRENME = ['kapali', 'acik'] as const;
// 2509-1 c: acil iş payı (işleme süresine eklenen pay, oran 0-0,3) yalnız buradadır; planlama çalışmasındaki alan bunun kopyasıdır.
export const ACIL_PAY_SINIRI = 0.3;
// 2523 a: rotada "paralel böl" işaretli adımı motor boşta duran kardeş tezgâhlara böler mi ve en çok kaç paya; ikinci tezgâh her zaman boş
// değilse atölye kapatır. Varsayılan bugünkü davranıştır (açık, 3 pay).
export const MOTOR_BOLME = ['otomatik', 'kapali'] as const;
export const BOLME_PAY_SINIRI = { en: 2, cok: 5 } as const;
// 3355 a: firması belirlenmemiş ya da süresi ve sipariş tarihi olmayan fason adımın dönüş süresi (gün); adım bu süreyle yerleşir.
// Varsayılan bugünkü değerdir (uretim-emirleri FASON_VARSAYILAN_GUN).
export const FASON_GUN_SINIRI = { en: 1, cok: 90 } as const;
export const motorAyarlari = z.object({
  amac: z.enum(MOTOR_AMACLARI), eksikStok: z.enum(EKSIK_STOK_DAVRANISLARI), kural: z.enum(MOTOR_KURALLARI), ogrenme: z.enum(MOTOR_OGRENME),
  acilPay: z.number().min(0).max(ACIL_PAY_SINIRI),
  bolmeKip: z.enum(MOTOR_BOLME), bolmeMaks: z.number().int().min(BOLME_PAY_SINIRI.en).max(BOLME_PAY_SINIRI.cok),
  fasonGun: z.number().int().min(FASON_GUN_SINIRI.en).max(FASON_GUN_SINIRI.cok),
});
export const MOTOR_AYARI_VARSAYILAN: MotorAyarlari = {
  amac: 'sirali', eksikStok: 'varsay', kural: 'atcs', ogrenme: 'kapali', acilPay: 0.05, bolmeKip: 'otomatik', bolmeMaks: 3, fasonGun: 7,
};
// Yazarken verilmeyen alan güncel sürümdekinden kalır. 1786 (PLN-9): surumId okunan güncel sürümün kimliğidir (hiç sürüm yoksa null);
// arada başkası yazdıysa yazma eski sürüm diye reddedilir, iki yazar birbirini habersiz ezmez.
export const motorAyariGovdesi = motorAyarlari.partial().extend({ surumId: KIMLIK.nullable() });
// Sürüm kimliği boşsa koddaki varsayılandır (henüz sürüm yazılmamış).
const motorAyarSurumu = z.object({ surumId: KIMLIK.nullable(), degerler: motorAyarlari, yazan: z.string().nullable(), zaman: zaman.nullable() });
// Taslak verilirse taslağın sürümü ve güncelden farklı mı; verilmezse taslak boş.
export const motorAyarlariCevabi = z.object({
  guncel: motorAyarSurumu,
  // kural: taslağa özel sıralama kuralı (830 a); boşsa sürümdeki geçer.
  taslak: z.object({ id: KIMLIK, surum: motorAyarSurumu, farkli: z.boolean(), kural: z.enum(MOTOR_KURALLARI).nullable() }).nullable(),
});
// 776 b, 830 a: Planlama atölyesinde taslağa özel kural; boş verilirse motor ayarı sürümündeki kurala döner.
export const motorKuraliGovdesi = z.object({ surum: KIMLIK, kural: z.enum(MOTOR_KURALLARI).nullable() });

// 3557 c, 3560: Planlama ayarları sayfasının sistem bölümü yalnız bu plan. ayarlarını okur ve yazar (ayarlar modülünün kayıtları, plan modülünün
// kapısı). Ufuk ve dilimi plan.sistem-ayari değiştirir; dördüncü göz, tipli girdi, bakım girdisi ve hesap süresi (4299 a) ayarlar.yaz'da kalır.
export const PLAN_SISTEM_AYARLARI = ['plan.dort-goz', 'plan.motor-ufuk-gun', 'plan.motor-dilim-dk', 'plan.tipli-girdi', 'plan.bakim-girdisi', 'plan.hesap-suresi-sn', 'plan.zamaninda-tolerans-saat'] as const;
export type PlanSistemAyari = (typeof PLAN_SISTEM_AYARLARI)[number];
export const PLAN_SISTEM_AYARI_KAPISI: Record<PlanSistemAyari, 'plan.sistem-ayari' | 'ayarlar.yaz'> = {
  'plan.dort-goz': 'ayarlar.yaz', 'plan.motor-ufuk-gun': 'plan.sistem-ayari', 'plan.motor-dilim-dk': 'plan.sistem-ayari',
  'plan.tipli-girdi': 'ayarlar.yaz', 'plan.bakim-girdisi': 'ayarlar.yaz', 'plan.hesap-suresi-sn': 'ayarlar.yaz',
  'plan.zamaninda-tolerans-saat': 'plan.sistem-ayari',
};
export const planSistemAyariParametresi = z.object({ anahtar: z.enum(PLAN_SISTEM_AYARLARI) });
// Ekranın gördüğü değer `beklenen`dir: arada başkası değiştirdiyse 409 (ayarlar modülünün aynı kuralı).
export const planSistemAyariGovdesi = z.object({ deger: z.union([z.boolean(), z.number().finite(), z.string().max(40)]), beklenen: z.union([z.boolean(), z.number().finite(), z.string().max(40)]) });
export const planSistemAyariSatiri = z.object({ ayar: ayarSemasi, guncelleyen: z.string().nullable(), zaman: zaman.nullable() });
export const planSistemAyarlariCevabi = z.object({ ayarlar: z.array(planSistemAyariSatiri) });
export type PlanSistemAyariSatiri = z.output<typeof planSistemAyariSatiri>;
export type PlanSistemAyarlariCevabi = z.output<typeof planSistemAyarlariCevabi>;

export const siparisParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2_147_483_647) });
// 148 a: bedel ayarı taslağa yazılır; taslak null ise kişiye yeni taslak açılır (taslakGovdesi gibi). Alanı göndermeyen
// eski ekran 400 almasın diye isteğe bağlıdır; gönderilmeyen alanın nereye yazılacağını sunucu belirler.
export const bedelAyariTaslakGovdesi = bedelAyariGovdesi.extend({ taslak: taslakGirdisi.optional() });
const siparisCarpani = z.object({ carpan: z.number(), gerekce: z.string(), kisiId: KIMLIK, kisiAdi: z.string().nullable(), zaman });
// Elle çarpan geçmişi (195 a), yeniden eskiye; geçerli çarpan ilk satırdır, kayıt yoksa null. 815 (699/3 a): çarpan artık verilmez ve
// plana girmez; eski kayıtlar yalnız okunur.
export const siparisCarpaniCevabi = z.object({ siparisId: KIMLIK, gecerli: siparisCarpani.nullable(), gecmis: z.array(siparisCarpani) });

export type PlanCanliOzeti = z.output<typeof planCanliOzeti>;
export type PlanSurumCevabi = z.output<typeof planSurumCevabi>;
export type KuyrukYazGovdesi = z.output<typeof kuyrukYazGovdesi>;
export type KuyrukYazCevabi = z.output<typeof kuyrukYazCevabi>;
export type MotorFarki = z.output<typeof motorFarki>;
export type CanliyaAlCevabi = z.output<typeof canliyaAlCevabi>;
export type PlanAyari = z.output<typeof planAyari>;
export type PlanCevabi = z.output<typeof planCevabi>;
export type PlanEkMesai = z.output<typeof planEkMesai>;
export type KaydirmaOnerisiCevabi = z.output<typeof kaydirmaOnerisiCevabi>;
export type CanliyaAlOnizlemesiCevabi = z.output<typeof canliyaAlOnizlemesiCevabi>;
export type CanliyaAlmaGecmisiCevabi = z.output<typeof canliyaAlmaGecmisiCevabi>;
export type EkMesaiGovdesi = z.output<typeof ekMesaiGovdesi>;
export type PlanYerlesimi = z.output<typeof planYerlesimi>;
export type PlanParcasi = z.output<typeof planParcasi>;
export type PlanKaynagi = z.output<typeof planKaynagi>;
export type PlanEmri = z.output<typeof planEmri>;
export type PlanGostergeleri = z.output<typeof planGostergeleri>;
export type SenaryolarCevabi = z.output<typeof senaryolarCevabi>;
export type MotorYerlesimiCevabi = z.output<typeof motorYerlesimiCevabi>;
export type MotorUyarilariCevabi = z.output<typeof motorUyarilariCevabi>;
export type VeriSagligiCevabi = z.output<typeof veriSagligiCevabi>;
export type KaynakGirdisi = z.input<typeof kaynakGirdisi>;
export type TaslakGirdisi = z.input<typeof taslakGirdisi>;
export type OnizlemeCevabi = z.output<typeof onizlemeCevabi>;
export type OnizleSorgusu = z.input<typeof onizleSorgusu>;
export type CanliYerlesimCevabi = z.output<typeof canliYerlesimCevabi>;
export type ProjePlaniCevabi = z.output<typeof projePlaniCevabi>;
export type BedelAyari = z.output<typeof bedelAyari>;
export type BedelAyariCevabi = z.output<typeof bedelAyariCevabi>;
export type BedelAyariGovdesi = z.output<typeof bedelAyariGovdesi>;
export type MotorAyarlari = z.output<typeof motorAyarlari>;
export type MotorAyariGovdesi = z.output<typeof motorAyariGovdesi>;
export type MotorAyarlariCevabi = z.output<typeof motorAyarlariCevabi>;
export type MotorKuraliGovdesi = z.output<typeof motorKuraliGovdesi>;
export type SiparisCarpaniCevabi = z.output<typeof siparisCarpaniCevabi>;
export type HizliDeneme = (typeof HIZLI_DENEMELER)[number];
export type SenaryoOnayi = z.output<typeof senaryoOnayi>;
export type SenaryoYapabilir = z.output<typeof senaryoYapabilir>;
export type OnayaGonderGovdesi = z.output<typeof onayaGonderGovdesi>;
export type GeriGonderGovdesi = z.output<typeof geriGonderGovdesi>;

// Plan sağlığı (1478): planın ne kadar tuttuğu ve ne kadar oynadığı; yalnız okur. Eğilim dizileri `haftalar` sırasıyladır (en eski önce);
// ölçülemeyen hafta boştur, sıfır uydurulmaz. Kayma geçmişi ve plan tutarlılığı canlıya almada yazılan ölçüm kaydından (1470) gelir.
export const PLAN_SAGLIGI_HAFTA = 8;
export const PLAN_SAGLIGI_SATIR = 10;
const yuzde = z.number().min(0).max(100).nullable();
const egilim = z.array(z.number().nullable()).length(PLAN_SAGLIGI_HAFTA);
const SAYI = z.number().int().nonnegative();
export const planSagligiCevabi = z.object({
  hesaplanan: zaman,
  haftalar: z.array(z.object({ baslangic: tarih, bitis: tarih })).length(PLAN_SAGLIGI_HAFTA),
  termin: z.object({ yuzde, emir: SAYI, gecKalan: SAYI, ortancaGecikmeGun: z.number().nullable(), egilim }),
  soz: z.object({ ortancaKaymaSaat: z.number().nullable(), kayanEmir: SAYI, izlenenEmir: SAYI, egilim }),
  tutarlilik: z.object({ yuzde, yakinDegisen: SAYI.nullable(), canliyaAlma: SAYI, egilim }),
  uyum: z.object({ yuzde, olculenAdim: SAYI, tezgahDisi: SAYI, siraDisi: SAYI, kaymaDisi: SAYI, egilim }),
  veri: z.object({
    eksikKonu: SAYI, okunamayanKonu: SAYI,
    sonOlcum: zaman.nullable(), yerlesmeyenIs: SAYI.nullable(), vardiyasizIs: SAYI.nullable(), gelirsizEmir: SAYI.nullable(),
  }),
  kayanEmirler: z.array(z.object({
    uretimEmriId: KIMLIK, emirNo: z.string(), termin: tarih.nullable(), ilkTahmin: zaman.nullable(), sonTahmin: zaman.nullable(),
    kaymaSaat: z.number().nullable(), degisim: SAYI,
    gecmis: z.array(z.object({ zaman, tahminiBitis: zaman.nullable() })),
  })).max(PLAN_SAGLIGI_SATIR),
  sapanSureler: z.array(z.object({
    istasyonId: KIMLIK.nullable(), istasyonAdi: z.string(), ornek: SAYI, ortancaOran: z.number(),
    enCok: z.object({ emirNo: z.string(), opNo: z.number().int(), oran: z.number() }),
  })).max(PLAN_SAGLIGI_SATIR),
  // 1714 (1684 b): gerçek sürelerden öğrenme. Anahtar kapalıyken de hesaplanır ki planlamacı açmadan önce görsün (gölge dönem); motor
  // yalnız açıkken kullanır. Satırlar bire en uzak ortalama orandan başlar; dagilim oranın standart sapmasıdır.
  ogrenme: z.object({
    durum: z.enum(MOTOR_OGRENME), ogrenilenAdim: SAYI,
    satirlar: z.array(z.object({
      malzemeId: KIMLIK, malzemeKodu: z.string().nullable(), opNo: z.number().int(), ornek: SAYI, oran: z.number(), dagilim: z.number(),
    })).max(PLAN_SAGLIGI_SATIR),
  }),
});
export type PlanSagligiCevabi = z.output<typeof planSagligiCevabi>;

// 1472 M1 (1522 a): açık emirlerin malzeme ihtiyacı, brüt ve net; yalnız okur. Miktarlar kartın stok biriminde, dört haneye yuvarlanmış.
// serbest ve net stok kaydı olmayan malzemede null (sıfır uydurulmaz); günler tesis günüdür. 1545 a: stok ya da satın alma okuma yetkisi
// olmayana o alanlar ve net null gelir. 1543 a: emniyet payı stoğun kritik seviyesinden, net ihtiyaca eklenmiştir.
export const mrpIhtiyaciCevabi = z.object({
  hesaplanan: zaman,
  stokGorunur: z.boolean(),
  satinAlmaGorunur: z.boolean(),
  // Malzeme ihtiyacı hesaplanamayan açık emir sayısı: ürünü olmayan (iş emirsiz) ya da adımlarında hiç bileşen olmayan emir (B-2499-5).
  urunsuzEmir: z.number().int().nonnegative(),
  satirlar: z.array(z.object({
    malzeme: z.object({ id: KIMLIK, kod: z.string().nullable(), ad: z.string().nullable(), tur: z.string().nullable(), birim: z.string().nullable() }),
    brut: z.number(),
    serbest: z.number().nullable(),
    // 4889: açık işlerin adıyla fasonda (fasona yolda, dönüşte karantinada) duran miktar; serbestte sayılmaz, net bununla düşer.
    disarida: z.number().nullable(),
    // 5459: serbest ve dışarıdakinin içinden müşterilerin gönderdiği; yalnız kendi işlerinin ihtiyacını karşılar. Yoksa alan gelmez.
    musterinin: z.number().positive().optional(),
    acikSiparis: z.number().nullable(),
    net: z.number().nullable(),
    emniyetPayi: z.number().nullable(),
    // 5221: ihtiyaçtan düşen, açık emrin fasondan dönecek çıktısı; günü belirsizdir, ekran uyarır. Stok ya da satın alma görünmüyorsa null.
    fasondan: z.number().nullable(),
    ihtiyacTarihi: tarih.nullable(),
    eksikTarihi: tarih.nullable(),
    emirler: z.array(z.string()),
    acilanlar: z.array(z.object({ id: KIMLIK, kod: z.string().nullable() })),
    acildi: z.boolean(),
    // 4620 D7d1 (8 a): mamul ve yarı mamulde serbest stoğun revizyon kırılımı. serbest yürürlükteki ve revizyonu bilinmeyen stoktur;
    // farklı revizyon sayılmaz. Stok görünmeyende ve öteki türlerde null; yürürlükte revizyonu olmayan kartta yururlukte null (ayrım yok).
    revizyon: z.object({
      yururlukte: z.string().nullable(), farkli: z.number(), farkliRevizyonlar: z.array(z.string()), bilinmiyor: z.number(),
    }).strict().nullable(),
    // 4620 D7d2a (9 a): bu satırın emirlerine atanan sahipsiz üretim lotları. dusulen: brütten düşen lot adedi (opNo'ya kadar olan
    // adımların payı); neden 'sartli' (kalite şartlı), 'belirsiz' (son adım bilinmiyor) ya da 'dalda' (dallı rotada bir dalın içinde) ise yalnız görünür, düşmez (dusulen 0).
    // D7d2b: emri olmayan, ağaçta düşen lotta emirId, emirNo, emirAdet null; dugum lotun ürünü (açılan ürün ya da ara YM). Emirli lotta
    // dugum null. Stok görünmeyende boş.
    hazirLotlar: z.array(z.object({
      lotNo: z.string(), emirId: KIMLIK.nullable(), emirNo: z.string().nullable(), emirAdet: z.number().nullable(), opNo: z.number().int().nullable(),
      adet: z.number(), dusulen: z.number(), neden: z.enum(['sartli', 'belirsiz', 'dalda']).nullable(),
      dugum: z.object({ id: KIMLIK, kod: z.string().nullable() }).strict().nullable(),
    }).strict()),
  })),
});
export type MrpIhtiyaciCevabi = z.output<typeof mrpIhtiyaciCevabi>;

// 2618 (2602-a, 2603 a, 2626 1/2 b): son tam ayın departman grup saat maliyeti (TRY/saat). Kişi alanı yoktur; küçük grupta değer null.
export const grupSaatMaliyetleriCevabi = z.object({
  ay: z.string(),
  gruplar: z.array(z.object({
    departmanNo: z.number().int(), departmanAd: z.string(), saatMaliyeti: z.number().nullable(), kucuk: z.boolean(),
  }).strict()),
}).strict();
export type GrupSaatMaliyetleriCevabi = z.output<typeof grupSaatMaliyetleriCevabi>;
// 2653 (2644 b): taslağın ek mesai tutarı; yalnız toplam. Grup, saat, kişi alanı yok (fark alma ile küçük grubun değeri çıkmasın).
export const mesaiMaliyetiSorgusu = z.object({ taslak: z.coerce.number<number>().int().positive() }).strict();
export const mesaiMaliyetiCevabi = z.object({ ay: z.string(), toplam: z.number().nullable(), bilinmeyen: z.boolean() }).strict();
export type MesaiMaliyetiCevabi = z.output<typeof mesaiMaliyetiCevabi>;
// 2742 (2745 a): yıllık planın grup başına ek mesai saat değeri (TL/sa, çarpan ve kişi başı ek dahil). Parametresiz; kişi ve departman
// alanı yok. Bilinmeyen grup null: yıllık plan o grupta ek mesai önermez. Cevapta olmayan grup da bilinmiyor sayılır.
export const mesaiSaatDegerleriSorgusu = z.object({}).strict();
export const mesaiSaatDegerleriCevabi = z.object({
  ay: z.string(),
  gruplar: z.array(z.object({ grup: z.string(), saatTL: z.number().nullable() }).strict()),
}).strict();
export type MesaiSaatDegerleriCevabi = z.output<typeof mesaiSaatDegerleriCevabi>;
// 2752 (2750 b): TL'siz grup bedel sırası (planlama okuma yetkisiyle). Yoğun ve ölçeksiz (1 en ucuz, eşit değer aynı sıra); bilinmeyen grup null.
export const mesaiGrupSirasiSorgusu = z.object({}).strict();
export const mesaiGrupSirasiCevabi = z.object({
  ay: z.string(),
  gruplar: z.array(z.object({ grup: z.string(), sira: z.number().int().positive().nullable() }).strict()),
}).strict();
export type MesaiGrupSirasiCevabi = z.output<typeof mesaiGrupSirasiCevabi>;

// Plana göre zamanında biten iş emri (4625): son 7 günde biten iş emirlerinden taban plandaki (ilk canlı yer) bitişinden en çok
// tolerans kadar net dakika sonra bitenlerin oranı. Tabanı olmayan iş "plansız", takvimi okunamayan "ölçülemeyen"; ikisi de orana girmez.
export const zamanindaCevabi = z.object({
  gun: z.number().int().positive(),
  toleransDk: z.number().int().nonnegative(),
  oran: z.number().min(0).max(1).nullable(),
  zamaninda: z.number().int().nonnegative(),
  toplam: z.number().int().nonnegative(),
  plansiz: z.number().int().nonnegative(),
  olculemeyen: z.number().int().nonnegative(),
}).strict();
export type ZamanindaCevabi = z.output<typeof zamanindaCevabi>;
