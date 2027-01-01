import { z } from 'zod';
import { fasonParcaHaliSemasi } from './fason-parca-hali.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { gizli } from '../gizli.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { SEVK_FORMU_KALEM_EN_COK } from '../sevkiyat-is.ts';
import { zamanSemasi } from '../zaman.ts';
import { fazlaOzeti } from './fazla.ts';

// Gün içi saat "SS:DD"; dakika alanları gün içi dakikadır (0-1440).
const saat = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Saat SS:DD biçiminde girilir.');
const tarih = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih YYYY-AA-GG biçiminde girilir.')
  .refine((t) => !Number.isNaN(Date.parse(`${t}T00:00:00Z`)) && new Date(`${t}T00:00:00Z`).toISOString().startsWith(t), 'Geçersiz tarih.');
const kimlik = z.coerce.number<number>().int().positive();
const metinAlani = (azami: number) => z.string().trim().min(1).max(azami);
const bosOlabilir = (azami: number) => z.string().trim().max(azami).nullable().transform((x) => (x === null || x === '' ? null : x));
// Gün başından dakika; uzun elle rotada gece yarısını aşabilir (uyarı olarak gösterilir).
const dakika = z.number().min(0);
// Güncellemede formun açıldığı sürüm: arada başkası değiştirdiyse komut 409 alır.
const surumAlani = z.number().int().positive();

export const NOKTA_TURU = z.enum(['fabrika', 'musteri', 'tedarikci', 'fason', 'kargo', 'diger']);
export const ARAC_TURU = z.enum(['binek', 'kamyonet', 'kamyon']);
export const IS_TURU = z.enum(['teslimat', 'alim', 'aktarma']);
export const AMAC = z.enum(['sure', 'mesafe', 'maliyet']);
// Havuzda: araca verilmemiş (yapılamayıp dönen dahil); planlandı: taslak plandadır; yolda: onaylı plandadır; tamamlandı: teslim edildi ya da alındı.
export const IS_DURUMU = z.enum(['havuzda', 'planlandi', 'yolda', 'tamamlandi']);
export const GUN_TIPI = z.enum(['hafta-ici', 'cuma', 'cumartesi', 'pazar']);

export const idParametresi = z.object({ id: kimlik });
export const tarihParametresi = z.object({ tarih });

// ---------- noktalar ----------
// Firmanın koordinatlı adresi (1289 a): adresId null merkez adresidir.
export const firmaKonumuSemasi = z.object({
  adresId: z.number().int().nullable(), tur: z.enum(['merkez', 'fatura', 'teslim', 'sube']), ad: z.string(), adres: z.string().nullable(),
  enlem: z.number(), boylam: z.number(),
});
export const noktaSemasi = z.object({
  id: z.number().int(), ad: z.string(), tur: NOKTA_TURU, enlem: z.number(), boylam: z.number(),
  adres: z.string().nullable(), durakSuresiDakika: z.number().int(), aktif: z.boolean(),
  // Bağlı firma; bağlıysa ad firmanın güncel adıdır, adres ve konum seçilen firma adresinden (yoksa merkezden) okunur (1289 a).
  firmaId: z.number().int().nullable(), surum: z.number().int(),
  // Fabrikadan tek yön; harita paketinin dışındaki yerde tahminin yerine geçer. Sunucu her zaman yazar.
  elleKilometre: z.number().nullable().optional(), elleDakika: z.number().int().nullable().optional(),
  // Sunucu her zaman yazar; isteğe bağlı olması alandan önce yazılmış istemci örneklerini kırmamak içindir.
  adresId: z.number().int().nullable().optional(),
  konumlar: z.array(firmaKonumuSemasi).optional(),
  iz: kayitIziSemasi.optional(),
});
export const noktaGovdesi = z.object({
  ad: metinAlani(120), tur: NOKTA_TURU,
  enlem: z.number().min(-90).max(90), boylam: z.number().min(-180).max(180),
  adres: bosOlabilir(400), durakSuresiDakika: z.number().int().min(0).max(240),
  // Yalnız müşteri, tedarikçi ve fason noktası firmaya bağlanır.
  firmaId: kimlik.nullable().prefault(null),
  // Firmanın adresi; null merkez adresidir. Yalnız firmaya bağlı noktada verilir.
  adresId: kimlik.nullable().prefault(null),
  // Fabrikadan tek yön; ikisi birlikte verilir, gönderilmezse kayıttaki kalır.
  elleKilometre: z.number().min(0.1).max(3000).multipleOf(0.1).nullable().optional(), elleDakika: z.number().int().min(1).max(2880).nullable().optional(),
});
export const noktaGuncelleGovdesi = noktaGovdesi.extend({ surum: surumAlani });
// Noktaya bağlanacak firma (finansın müşteri ve tedarikçileri); nokta türü önerisi firmanın türünden.
export const FIRMA_TURU = z.enum(['musteri', 'tedarikci', 'ikisi']);
export const firmaAramaSorgusu = z.object({ metin: z.string().trim().max(80).prefault('') });
export const firmaSecenegi = z.object({
  id: z.number().int(), ad: z.string(), kod: z.string().nullable(), tur: FIRMA_TURU, fason: z.boolean(),
  adres: z.string().nullable(), ilce: z.string().nullable(), il: z.string().nullable(),
  // Firmanın aktif noktası varsa kimliği (ikinci nokta açılmaz).
  noktaId: z.number().int().nullable(),
  konumlar: z.array(firmaKonumuSemasi).optional(),
});
export const firmaAramaCevabi = z.object({ firmalar: z.array(firmaSecenegi) });
// fabrikaAyardan: fabrika noktasının konumu Sistem Ayarları'ndan geliyor (noktada yazılı konum kullanılmaz).
// konumsuzFirmalar (2133-2 a): aktif noktası ve koordinatlı adresi olmayan aktif firmalar; konum girilince nokta açılır. Sunucu her zaman
// yazar; isteğe bağlı olması alandan önce yazılmış istemci örneklerini kırmamak içindir.
export const noktalarCevabi = z.object({ noktalar: z.array(noktaSemasi), fabrikaAyardan: z.boolean(), konumsuzFirmalar: z.array(firmaSecenegi).optional() });
export const noktaCevabi = z.object({ nokta: noktaSemasi });
export type FirmaKonumu = z.infer<typeof firmaKonumuSemasi>;

// ---------- araçlar ----------
export const maliyetOranlariSemasi = z.object({ kilometre: z.number(), saat: z.number(), gunluk: z.number() });
export const aracSemasi = z.object({
  id: z.number().int(), ad: z.string(), tur: ARAC_TURU, plaka: z.string().nullable(),
  kapasiteKilogram: ondalikMetinSemasi, kapasitePalet: z.number().int(),
  musaitBaslangic: saat, musaitBitis: saat,
  // Boşsa araç türünün örnek değeri (varsayilanMaliyet) kullanılır.
  kilometreMaliyeti: ondalikMetinSemasi.nullable(), saatMaliyeti: ondalikMetinSemasi.nullable(), gunlukMaliyet: ondalikMetinSemasi.nullable(),
  // finans.maliyet-oku yoksa maliyet alanları null (180, 200 a).
  varsayilanMaliyet: maliyetOranlariSemasi.nullable(), aktif: z.boolean(), surum: z.number().int(),
  iz: kayitIziSemasi.optional(),
  // İdari İşler'deki aynı araç; boşsa bağlanmamıştır. Sunucu her zaman yazar.
  idariAracId: z.number().int().nullable().optional(),
});
export const aracGovdesi = z.object({
  ad: metinAlani(80), tur: ARAC_TURU, plaka: bosOlabilir(20),
  kapasiteKilogram: z.number().positive().max(100000), kapasitePalet: z.number().int().min(0).max(100),
  musaitBaslangic: saat, musaitBitis: saat,
  kilometreMaliyeti: z.number().min(0).max(100000).nullable(), saatMaliyeti: z.number().min(0).max(100000).nullable(), gunlukMaliyet: z.number().min(0).max(1000000).nullable(),
  // Gönderilmezse güncellemede var olan bağ kalır.
  idariAracId: z.number().int().positive().nullable().optional(),
});
export const aracGuncelleGovdesi = aracGovdesi.extend({ surum: surumAlani });
// ornekMaliyetler: araç kaydında oran girilmezse türe göre kullanılan örnek değerler.
export const araclarCevabi = z.object({
  araclar: z.array(aracSemasi),
  ornekMaliyetler: z.object({ binek: maliyetOranlariSemasi, kamyonet: maliyetOranlariSemasi, kamyon: maliyetOranlariSemasi }).nullable(),
  // Eşleme listesi; yalnız araç tanımlayabilene gelir.
  idariAraclar: z.array(z.object({ id: z.number().int(), plaka: z.string(), markaModel: z.string().nullable(), pasif: z.boolean() })).nullable().optional(),
});
export const aracCevabi = z.object({ arac: aracSemasi });

// ---------- işler ----------
// Durağa bir kez girilen palet sayısı: aynı girişin işleri aynı `grup`u taşır (geçerliliği sevk-yuku.ts).
export const durakPaletiSemasi = z.object({ grup: z.string(), toplam: z.number().int(), kalem: z.number().int() });
export type DurakPaleti = z.infer<typeof durakPaletiSemasi>;
export const isSemasi = z.object({
  id: z.number().int(), tarih, tur: IS_TURU,
  alisNoktasiId: z.number().int().nullable(), birakisNoktasiId: z.number().int().nullable(),
  // Null: bilinmiyor. Sıfır kilo da bilinmiyor sayılır ve null gelir; sıfır palet bilinen değerdir.
  agirlikKilogram: ondalikMetinSemasi.nullable(), paletSayisi: z.number().int().nullable(), durakPaleti: durakPaletiSemasi.nullable().optional(),
  durakSuresiDakika: z.number().int().nullable(),
  alisEnErken: saat.nullable(), alisEnGec: saat.nullable(), birakisEnErken: saat.nullable(), birakisEnGec: saat.nullable(),
  belgeNo: z.string().nullable(), aciklama: z.string().nullable(), sabitAracId: z.number().int().nullable(),
  // tarih: işin bulunduğu gün (geciken iş plana alınınca o güne taşınır); istenenTarih: işin istendiği gün.
  istenenTarih: tarih, durum: IS_DURUMU,
  // Kaç kez yola çıkıp yapılamadığı ve son yapılamadı notu.
  yapilamadiSayisi: z.number().int(), sonNot: z.string().nullable(), surum: z.number().int(),
  // Son yapılamadığı planın günü; irsaliye no o günden kalmış olabilir (4935). Sunucu her zaman yazar.
  sonYapilamadiTarihi: tarih.nullable().optional(),
});
export const isGovdesi = z.object({
  tarih, tur: IS_TURU,
  alisNoktasiId: z.number().int().positive().nullable(), birakisNoktasiId: z.number().int().positive().nullable(),
  agirlikKilogram: z.number().min(0).max(100000).nullable(), paletSayisi: z.number().int().min(0).max(100).nullable(),
  durakSuresiDakika: z.number().int().min(0).max(240).nullable(),
  alisEnErken: saat.nullable(), alisEnGec: saat.nullable(), birakisEnErken: saat.nullable(), birakisEnGec: saat.nullable(),
  belgeNo: bosOlabilir(60), aciklama: bosOlabilir(400), sabitAracId: z.number().int().positive().nullable(),
});
export const isGuncelleGovdesi = isGovdesi.extend({ surum: surumAlani });
// 3348 a: irsaliye no yükleme anında, yola çıkmış işe de yazılır; işin başka alanı değişmez.
export const isBelgeNoGovdesi = z.object({ belgeNo: bosOlabilir(60), surum: surumAlani });
export type IsBelgeNoGovdesi = z.infer<typeof isBelgeNoGovdesi>;
// 4935: durağın işlerine tek istekte numara; hepsi yazılır ya da hiçbiri. Aynı numara yalnız aynı firmanın aynı türdeki işlerine (sevk-duragi.ts).
export const belgeNolariGovdesi = z.object({
  isler: z.array(isBelgeNoGovdesi.extend({ id: z.number().int().positive() })).min(1).max(200)
    .refine((x) => new Set(x.map((i) => i.id)).size === x.length, 'Aynı iş bir istekte bir kez yazılır.'),
});
export type BelgeNolariGovdesi = z.infer<typeof belgeNolariGovdesi>;
export const belgeNolariCevabi = z.object({ isler: z.array(isSemasi) });
// 4935: planda bir durağın bütün işleri; palet null ise sayı silinir (bilinmiyor).
export const durakPaletiGovdesi = z.object({
  isler: z.array(z.object({ id: z.number().int().positive(), surum: surumAlani })).min(1).max(200)
    .refine((x) => new Set(x.map((i) => i.id)).size === x.length, 'Aynı iş bir istekte bir kez yazılır.'),
  palet: z.number().int().min(0).max(100).nullable(),
});
export type DurakPaletiGovdesi = z.infer<typeof durakPaletiGovdesi>;
export type BelgeNolariCevabi = z.infer<typeof belgeNolariCevabi>;
// Sevk komutunun stok uyarıları (147 b: kalite durumu red parça uyarıyla sevke çıkar); yalnız durum komutu doldurur.
const sevkUyarilari = z.array(z.string()).optional();
// kapandi: malı gelmiş alma işi havuza dönmedi, iptal oldu (5477); nedeni uyarıdadır.
export const isCevabi = z.object({ is: isSemasi, uyarilar: sevkUyarilari, kapandi: z.literal(true).optional() });

// ---------- siparişten fazla sevk (4819) ----------
// Satış kaleminin (takvimlide teslim satırının) adedini aşan sevk yazılmadan önce sorulur: 409 ONAY_GEREKLI, ayrıntı `fazlaSevkAyrintisi`.
// takvimId null: kalemin tamamı. simdiki: komutun kalemleri; onceki: işe girmiş, firmanın almış ya da almayı bekleyen öteki kalemler.
// satirdaSayilan: fazlanın teslim satırlarında gösterilen, burada yinelenmeyen kısmı (fazla = onceki + simdiki - siparis - satirdaSayilan).
export const fazlaSevkSatiri = z.object({
  satirId: z.number().int(), takvimId: z.number().int().nullable(), siparisNo: z.string(), kalemSira: z.number().int(),
  teslimSira: z.number().int().nullable(), teslimSayisi: z.number().int(), birim: z.string().nullable(),
  siparis: z.number(), onceki: z.number(), simdiki: z.number(), satirdaSayilan: z.number(), fazla: z.number(),
  // 5818: siparişin üstüne, iadenin yerine gidecek adet; ve kararı verilmemiş iade. Yoksa alan yoktur.
  iadeYerine: z.number().positive().optional(), bekleyenIade: z.number().positive().optional(),
});
export const fazlaSevkAyrintisi = z.object({ fazlaSevk: z.array(fazlaSevkSatiri).min(1) });
// Onay görülen fazlaya bağlıdır: sunucu yazarken yeniden hesaplar, fazla büyüdüyse yeniden sorar.
export const fazlaSevkOnayi = z.array(z.object({
  satirId: z.number().int().positive(), takvimId: z.number().int().positive().nullable(), fazla: z.number().positive().max(1e12),
}).strict()).max(400).optional();
export const iseCevirGovdesi = isGovdesi.extend({ fazlaOnayi: fazlaSevkOnayi });

// ---------- bekleme listesi (kart #1310) ----------
// Serbest bırakılmış, araçla taşınacak kalem işe çevrilene kadar burada durur: biten ürün, fason gidişi ve dönüşü, alım, elle iş (960);
// tarih, nokta ve yükü planlayıcı verir. Yön işin türünü belirler: gidiş teslimat, geliş alım.
// 3429-3 F4: siparis = emirsiz satış kalemi ("Stoktan" ya da "Satın al"); müşteriye gider.
export const KALEM_KAYNAGI = z.enum(['urun', 'fason', 'fason-donus', 'alim', 'elle', 'siparis']);
export const KALEM_YONU = z.enum(['gidis', 'gelis']);
export const BEKLEYEN_KAYNAGI = KALEM_KAYNAGI;
export const bekleyenSemasi = z.object({
  id: z.number().int(), kaynak: BEKLEYEN_KAYNAGI, yon: KALEM_YONU,
  uretimEmriId: z.number().int().nullable(), emirNo: z.string().nullable(), talepId: z.string().nullable(), talepNo: z.string().nullable(),
  malzemeNo: z.number().int().nullable(), malzemeAd: z.string().nullable(),
  firmaId: z.number().int().nullable(), firmaAd: z.string().nullable(),
  // Firmanın aktif sevkiyat noktası; yoksa null (işe çevirirken seçilir).
  noktaId: z.number().int().nullable(),
  adet: ondalikMetinSemasi.nullable(), istenenTarih: tarih.nullable(), hazirZamani: zamanSemasi,
  // Adedin birimi malzeme kartındandır (kg, m, adet); kartsız ya da birimsiz kayıtta null, ekran "adet" yazar.
  birim: z.string().nullable(),
  // Elle kalemin açıklaması: malzemesi olmayan kaydın tek tanımı.
  aciklama: z.string().nullable(),
});
export const bekleyenlerCevabi = z.object({ bekleyenler: z.array(bekleyenSemasi) });
export const bekleyenKaldirCevabi = z.object({ id: z.number().int() });
// Kısmi sevk (261 a): açık ürün kaydından verilen adet ayrı kayda bölünür; kalan adet eski kayıtta kalır.
export const bekleyenBolGovdesi = z.object({ adet: ondalikMetinSemasi });
export const bekleyenBolCevabi = z.object({ id: z.number().int(), yeniId: z.number().int() });
// Okutulan ürünün sevkleri (kart #96): Malzeme · Teslim panelindeki Sevk bölümü emrin ya da kartın kapanmamış ürün kayıtlarını
// görür; kayıt işe çevrilmemişse is null'dır (işe çevirmek Sevkiyat ekranındadır).
export const urunSevkleriSorgusu = z.object({ uretimEmriId: kimlik.optional(), malzemeNo: kimlik.optional() });
export const urunSevkiSemasi = z.object({
  bekleyenId: z.number().int(), uretimEmriId: z.number().int().nullable(), emirNo: z.string().nullable(), malzemeAd: z.string().nullable(),
  adet: ondalikMetinSemasi.nullable(), firmaAd: z.string().nullable(),
  is: z.object({ id: z.number().int(), tarih, durum: IS_DURUMU, belgeNo: z.string().nullable() }).nullable(),
});
export const urunSevkleriCevabi = z.object({ sevkler: z.array(urunSevkiSemasi) });
// Elle durum: tamamlandı (yoldaki iş teslim edildi ya da havuzdaki iş elle kapatıldı), yapılamadı (yoldaki iş havuza döner),
// havuzda (tamamlanan iş yeniden açılır), yolda (yanlış girilen teslim sonucu geri alınır). tarih: ekranın günü.
export const isDurumuGovdesi = z.object({ durum: z.enum(['tamamlandi', 'yapilamadi', 'havuzda', 'yolda']), tarih, not: bosOlabilir(400) });

// ---------- tüm işler (960) ----------
// Tablo kalemi yalnız serbest bırakır; plan onayı yola çıkan işin kalemini tetikler (3348 a); depo son çıkışı ya da kabulü yapar ve stok orada oynar.
// Kalem: serbest bırakılmış ya da bırakılmayı bekleyen kayıt. Aday: başka modülde duran, henüz kalemi olmayan şey (bitmemiş emir,
// sırası gelmemiş fason adımı, gelmemiş sipariş); yalnız okunur.
// biz: sevkiyat aracı götürür ya da alır. firma: firma kendisi alır ya da getirir; iş açılmaz, depo hareketi yine yapılır.
export const TASIMA = z.enum(['biz', 'firma']);
// Taşımayı son yazanın yeri (959 b): Tüm işler, satın alma siparişinin teslim yöntemi, sevkiyat ekranı; göç öncesi kayıtlar otomatik.
export const SON_YAZAN_YERI = z.enum(['tum-isler', 'satin-alma', 'sevkiyat', 'otomatik', 'depo']);
// fason (4731): üretim emri olmayan parçanın fasona gönderimi; yalnız stokun Depo işleri komutu açar, elle iş formu açmaz.
// malzeme, evrak, arac: siparişsiz malzeme alma, evrak ve araç bakımı. Depo işi doğurmaz, stok yazmaz; işin sonucu girilince kapanır.
export const ELLE_TURU = z.enum(['numune', 'tamir', 'kalibrasyon', 'iade', 'diger', 'fason', 'malzeme', 'evrak', 'arac']);
export const DEPOSUZ_ELLE_TURLERI: readonly ElleTuru[] = ['malzeme', 'evrak', 'arac'];
export const ELLE_ACILAN_TUR = ELLE_TURU.exclude(['fason']);
// hazir-degil: kaynağı bitmedi (erken serbest bırakılabilir); hazir: serbest bırakılabilir; bekliyor: önceden bırakıldı, kaynağı bitince düşer;
// havuzda, planlandi, yolda: sevkiyat işinin durumu; depoda: tetiklendi, depo çıkış ya da kabul bekliyor; tamamlandi: depo yaptı.
export const TUM_IS_ASAMASI = z.enum(['hazir-degil', 'hazir', 'bekliyor', 'havuzda', 'planlandi', 'yolda', 'depoda', 'tamamlandi']);
// Kalemin anahtarı "kalem:<id>"; adayınki kaynağın kaydıdır: "urun:<emir>", "fason:<fason iş emri>", "alim:<sipariş satırı>",
// "siparis:<satış sipariş satırı>"; teslim takvimli kalemde satır başına "takvim:<takvim satırı>" (4323 D4a).
export const TUM_IS_ANAHTARI = /^(kalem|urun|fason|alim|siparis|takvim):[1-9]\d{0,9}$/;
const anahtar = z.string().regex(TUM_IS_ANAHTARI, 'Kalem anahtarı okunamadı.');

export const tumIslerSorgusu = z.object({ baslangic: tarih, bitis: tarih });
// 5681: sevk formu istenen kalemler ("12,15"); aynı firmaya aynı gün giden kalemler tek formda.
export const sevkFormuSorgusu = z.object({
  kalemler: z.string().trim().max(1200).regex(/^[1-9]\d*(,[1-9]\d*)*$/).transform((m) => [...new Set(m.split(',').map(Number))])
    .pipe(z.array(z.number().int().positive().max(2147483647)).min(1).max(SEVK_FORMU_KALEM_EN_COK)),
});
export const tumIsSatiri = z.object({
  anahtar: z.string(), kalemId: z.number().int().nullable(), kaynak: KALEM_KAYNAGI, yon: KALEM_YONU, asama: TUM_IS_ASAMASI,
  // Hazır değilse kaynağın tahmini hazır günü (emrin teslim günü, fason termini, sipariş termini); bilinmiyorsa null.
  hazirTarihi: tarih.nullable(), istenenTarih: tarih.nullable(),
  uretimEmriId: z.number().int().nullable(), emirNo: z.string().nullable(),
  // Fason gidiş ve dönüşte rotadaki adım; ilerleme kaynağın kısa durumudur ("OP 30 bitti", "3/5 adım").
  isEmriId: z.number().int().nullable(), opNo: z.number().int().nullable(), adim: z.string().nullable(), ilerleme: z.string().nullable(),
  // 5455: fason gidiş ve dönüşünde parçanın hangi operasyondan çıktığı.
  parcaHali: fasonParcaHaliSemasi.optional(),
  siparisNo: z.string().nullable(), malzemeNo: z.number().int().nullable(), malzemeAd: z.string().nullable(), adet: ondalikMetinSemasi.nullable(),
  // Bekleyen kayıttaki gibi: kartın birimi, yoksa null.
  birim: z.string().nullable(),
  firmaId: z.number().int().nullable(), firmaAd: z.string().nullable(), noktaId: z.number().int().nullable(),
  tasima: TASIMA.nullable(), elleTuru: ELLE_TURU.nullable(), aciklama: z.string().nullable(),
  is: z.object({ id: z.number().int(), tarih, durum: IS_DURUMU, tetiklendi: zamanSemasi.nullable() }).nullable(),
  // Depo son çıkışı ya da kabulü; kısmi kabulde kabulAdet gelen toplamıdır, kalem açık kalır.
  // arac, sofor: onaylı araç planı olmadan giden "Bizim araç" gönderimde seçilenler; soforCakismasi: şoförün o gün planında olduğu öteki araçlar (5416).
  depo: z.object({ zaman: zamanSemasi.nullable(), kisiAd: z.string().nullable(), kabulAdet: ondalikMetinSemasi.nullable(), arac: z.string().nullable().optional(), sofor: z.string().nullable().optional(), soforCakismasi: z.string().optional() }).nullable(),
  erken: z.object({ zaman: zamanSemasi, kisiAd: z.string().nullable(), gerekce: z.string() }).nullable(),
  sonYazan: z.object({ zaman: zamanSemasi, kisiAd: z.string().nullable(), yer: SON_YAZAN_YERI }).nullable(),
  // Gidişin dönüşü ya da dönüşün gidişi (fason ve dönüşlü elle iş).
  bagliAnahtar: z.string().nullable(),
  // 4819: bu kalem yazılırken onaylanmış siparişten fazla sevkler, eskiden yeniye; yoksa alan gelmez.
  fazlaOnaylari: z.array(z.object({ fazla: ondalikMetinSemasi, siparisAdedi: ondalikMetinSemasi, kisiAd: z.string().nullable(), zaman: zamanSemasi, aciklama: z.string().nullable().optional() })).optional(),
  // 4827: kalem satış satırının fazlasına sayılıyorsa satırın fazlası ve kimliği; yoksa alanlar gelmez.
  fazla: fazlaOzeti.optional(), satisSatirId: z.number().int().nullable().optional(),
});
export const tumIslerCevabi = z.object({ satirlar: z.array(tumIsSatiri) });

// ---------- sevkiyat işleri (5104) ----------
// Bütün işlerin tek tablosu: Tüm işler satırı ile kalemi olmayan araç işleri ("is:<id>"); araç, yük, saat, ölçü ve yer birlikte gelir.
// arac-bekliyor: sevkiyatta, araca verilmedi; aracta: taslak planda; onayli: planı onaylandı; yuklendi: depodan çıktı, teslimi yazılmadı;
// depoda: araçsız depo hareketi bekliyor (firma taşıması ya da gelen malın kabulü). Yola çıkış ayrıca yazılmadığı için "yolda" yoktur.
export const SEVKIYAT_ISI_DURUMU = z.enum(['hazir-degil', 'hazir', 'bekliyor', 'arac-bekliyor', 'aracta', 'onayli', 'yuklendi', 'yolda', 'depoda', 'tamamlandi']);
export const sevkiyatIsiSemasi = tumIsSatiri.extend({
  durum: SEVKIYAT_ISI_DURUMU,
  // Depodan çıkmış, götürülememiş ve araçta kalmış yük; yeniden araca verilir, ikinci depo çıkışı istenmez.
  aractaKaldi: z.boolean(),
  olcu: z.string().nullable(), belgeNo: z.string().nullable(),
  // İşin gideceği ya da alınacağı yer; nokta yoksa null (haritada yeri işaretlenmemiş).
  yer: z.object({ noktaId: z.number().int(), ad: z.string(), adres: z.string().nullable() }).nullable(),
  // Null bilinmiyor demektir, sıfır değil.
  kilogram: ondalikMetinSemasi.nullable(), palet: z.number().int().nullable(),
  // Palet durağa bir kez girildi: aynı sayı durağın öteki işlerinde de yazar, toplanmaz.
  paletOrtak: z.boolean(),
  saat: z.object({ enErken: saat.nullable(), enGec: saat.nullable() }).nullable(),
  arac: z.object({ id: z.number().int(), ad: z.string(), plaka: z.string().nullable(), sira: z.number().int(), onayli: z.boolean(),
    sofor: z.string().nullable(), yolaCikis: z.string().nullable(), seferNo: z.number().int() }).nullable(),
  yapilamadi: z.object({ sayi: z.number().int(), not: z.string().nullable(), aracAd: z.string().nullable() }).nullable(),
});
export const sevkiyatIsleriCevabi = z.object({ satirlar: z.array(sevkiyatIsiSemasi) });
export type SevkiyatIsiDurumu = z.infer<typeof SEVKIYAT_ISI_DURUMU>;
export type SevkiyatIsi = z.infer<typeof sevkiyatIsiSemasi>;
export type SevkiyatIsleriCevabi = z.infer<typeof sevkiyatIsleriCevabi>;

// Serbest bırakma (941 c): kalemin sahibi modülün yazma işlemi ya da sevkiyat.is-yaz. Hazır olmayanı bırakmak erken çıkıştır (945 a, 963 a):
// sevkiyat.onayla ve gerekçe ister. firma taşımasında iş açılmaz, bırakma tetik sayılır.
export const serbestBirakGovdesi = z.object({
  anahtarlar: z.array(anahtar).min(1).max(200), tasima: TASIMA,
  erkenGerekce: z.string().trim().min(10, 'Erken çıkış gerekçesi en az 10 karakterdir.').max(400).nullable().prefault(null),
});
// 4389: üst kayıt yerine partileri bırakıldı ya da dağıtılmış emrin kalemi uyarısı; kayıt durmaz.
export const serbestBirakCevabi = z.object({ kalemIdleri: z.array(z.number().int()), uyarilar: z.array(z.string()).optional() });
// Plana al (4316 K2-K8): Sevk planı haftasındaki "Plana alınacak" kalemleri tek komutla o güne iş olur (serbest bırak + işe çevir).
// Hepsi ya da hiçbiri; yalnız noktası olmayan firmanın kalemi serbest kalır, iş açılmaz ve noktasiz listesinde döner.
export const planaAlGovdesi = z.object({
  anahtarlar: z.array(anahtar).min(1).max(200), tarih,
  erkenGerekce: z.string().trim().min(10, 'Erken çıkış gerekçesi en az 10 karakterdir.').max(400).nullable().prefault(null),
  fazlaOnayi: fazlaSevkOnayi,
});
export const planaAlCevabi = z.object({ isIdleri: z.array(z.number().int()), noktasiz: z.array(z.number().int()), uyarilar: z.array(z.string()).optional() });
// Elle iş (958 a): numune, tamir, kalibrasyon gibi gidişler dönüşlü açılabilir; dönüş bağlı geliş kalemidir. İade dönüşsüzdür.
// Yeri kayıtlı firma ya da elle yazılan adrestir (yerMetni); ikisinden biri verilir. Ağırlığın sınırı açılan işinkiyle (isGovdesi) aynıdır.
export const elleKalemGovdesi = z.object({
  tur: ELLE_ACILAN_TUR, yon: KALEM_YONU, firmaId: kimlik.nullable(), yerMetni: bosOlabilir(120).prefault(null), kilogram: z.number().positive().max(100_000).nullable().prefault(null), malzemeNo: kimlik.nullable(), adet: ondalikMetinSemasi.nullable(),
  istenenTarih: tarih, aciklama: metinAlani(400), tasima: TASIMA, donusTarihi: tarih.nullable(),
});
// Elle yazılan adresin haritada işaretlenen yeri.
export const yerGovdesi = z.object({ enlem: z.number().min(-90).max(90), boylam: z.number().min(-180).max(180) });
// Sevkiyatçının taşıma değişimi (Sevk / Al ile sevk yok arası); depo yaptıktan sonra değişmez.
export const tasimaGovdesi = z.object({ tasima: TASIMA });
export const kalemCevabi = z.object({ satir: tumIsSatiri });

// ---------- hafta (4316) ----------
// Haftanın yedi günü tek bakışta. Öğe, Sevkiyat işlerindeki satırın sevkiyatçıya göre durumu: "plana alınacak" hazır ama
// günü verilmemiş kalemdir (gün sütununda değil şeritte görünür); "hazır olunca" kaynağı hazır olmayan kalemdir.
export const HAFTA_DURUMU = z.enum(['plana-alinacak', 'hazir-olunca', 'planda', 'aracta', 'yolda', 'depoda', 'tamamlandi']);
export const haftaSorgusu = z.object({ baslangic: tarih });
export const haftaOgesi = z.object({
  // Sevk talebi satırının anahtarı; kalemsiz işte (Sevk planında elle açılan) "is:<id>".
  anahtar: z.string(), kalemId: z.number().int().nullable(), isId: z.number().int().nullable(),
  gun: tarih.nullable(), yon: KALEM_YONU, kaynak: KALEM_KAYNAGI.nullable(), durum: HAFTA_DURUMU, tasima: TASIMA.nullable(),
  firmaAd: z.string().nullable(), parca: z.string().nullable(), adet: ondalikMetinSemasi.nullable(), birim: z.string().nullable(),
  // Emir, sipariş ya da işin belge numarası.
  belge: z.string().nullable(), istenenTarih: tarih.nullable(), gecikti: z.boolean(),
});
export const HAFTA_PLANI = z.enum(['yok', 'taslak', 'onayli']);
export const haftaGunuSemasi = z.object({ tarih, plan: HAFTA_PLANI, aracSayisi: z.number().int().min(0) });
// baslangic haftanın pazartesisidir (istenen gün haftanın hangi günü olursa olsun).
export const haftaCevabi = z.object({ baslangic: tarih, bugun: tarih, gunler: z.array(haftaGunuSemasi).length(7), ogeler: z.array(haftaOgesi) });

// ---------- gün planı ----------
export const rotaOgesiSemasi = z.union([
  z.object({ isId: z.number().int().positive(), alis: z.boolean() }).strict(),
  z.object({ araDonus: z.literal(true) }).strict(),
]);
export const planRotasiGovdesi = z.object({ aracId: z.number().int().positive(), kilitli: z.boolean(), ogeler: z.array(rotaOgesiSemasi).max(200) });
// surum: ekranın gördüğü plan sürümü; plan henüz yoksa null. Başkası arada değiştirdiyse komut reddedilir.
export const dagitGovdesi = z.object({ amac: AMAC, kilitliAraclar: z.array(z.number().int().positive()).max(100), surum: z.number().int().positive().nullable() });
export const kaydetGovdesi = z.object({ amac: AMAC, rotalar: z.array(planRotasiGovdesi).max(100), surum: z.number().int().positive().nullable() });
// 5104 Araca ver: işi olmayan kalemler güne iş olur, işler araca girer; hepsi ya da hiçbiri. aracId null: işleri araçlara çözücü dağıtır,
// sığmayan iş günün havuzunda kalır ve yerlesemeyen listesinde döner.
export const aracaVerGovdesi = z.object({
  anahtarlar: z.array(anahtar).max(200), isIdleri: z.array(z.number().int().positive()).max(200), aracId: z.number().int().positive().nullable(),
  amac: AMAC, surum: z.number().int().positive().nullable(), fazlaOnayi: fazlaSevkOnayi,
}).refine((x) => x.anahtarlar.length + x.isIdleri.length > 0, 'En az bir iş seçin.');
export const onayGovdesi = z.object({ surum: z.number().int().positive() });

// Aracın o günkü şoförü ve çıkış saati; ikisi birlikte yazılır.
export const aracParametresi = z.object({ tarih, aracId: kimlik });
export const seferGovdesi = z.object({ surum: z.number().int().positive().nullable(), soforKisiId: kimlik.nullable(), cikisSaati: saat.nullable() });
export const soforlerSorgusu = z.object({ tarih });
// sonSoforler: aracın son yola çıkan seferinin şoförü, o gün çalışıyorsa; seçicide öne alınır, kendiliğinden yazılmaz (5276).
export const soforlerCevabi = z.object({
  soforler: z.array(z.object({ id: z.number().int(), ad: z.string(), yok: z.boolean() })),
  sonSoforler: z.array(z.object({ aracId: z.number().int(), kisiId: z.number().int() })),
});
// 5416: depodan araçla gönderim. engel: o gün hiçbir araç onaylanamıyor; araçtaki engel: bu araca yük verilemiyor. yeniSefer: araç dönmüş, gönderim
// yeni sefer açar. yukler: araçtaki işler; onayiDurdurur: hazır olmayan ürün, iş araçtan alınmadan onay verilemez.
export const aracSecimiCevabi = z.object({
  tarih, surum: z.number().int().nullable(), engel: z.string().nullable(), soforler: z.array(z.object({ id: z.number().int(), ad: z.string(), yok: z.boolean() })),
  araclar: z.array(z.object({
    id: z.number().int(), ad: z.string(), plaka: z.string().nullable(), durum: z.enum(['bos', 'taslak', 'onayli', 'yolda', 'dondu']), engel: z.string().nullable(), yeniSefer: z.boolean(),
    soforKisiId: z.number().int().nullable(), cikisSaati: saat.nullable(), sonSoforKisiId: z.number().int().nullable(),
    yukler: z.array(z.object({
      isId: z.number().int(), ad: z.string().nullable(), firmaAd: z.string().nullable(), adet: z.string().nullable(), birim: z.string().nullable(), hazir: z.boolean(), onayiDurdurur: z.boolean(), cikti: z.boolean(),
    })),
  })),
});

export const planDuragiSemasi = z.object({
  // null: fabrikaya ara dönüş
  isId: z.number().int().nullable(), alis: z.boolean(), noktaId: z.number().int(),
  varis: dakika, bekleme: z.number(), baslama: dakika, ayrilis: dakika,
  yukKilogram: z.number(), yukPalet: z.number(), bilinmeyenKilogram: z.number().int(), bilinmeyenPalet: z.number().int(), uyarilar: z.array(z.string()),
});
// baslangic: fabrikada yüklemenin başı; cikis: fabrikadan ayrılış. Ardışık aynı nokta tek satırdır; durakSureleri onunla hizalı.
export const seferSemasi = z.object({
  baslangic: dakika, cikis: dakika, bitis: dakika, noktaIdleri: z.array(z.number().int()), durakSureleri: z.array(z.number()),
  yukKilogram: z.number(), yukPalet: z.number(), bilinmeyenKilogram: z.number().int(), bilinmeyenPalet: z.number().int(), google: z.string(), yandex: z.string(),
});
export const rotaHesabiSemasi = z.object({
  // yaklasik: ayaklardan en az biri tahmindir (nokta harita paketindeki yolların dışında).
  cikis: dakika, donus: dakika, kilometre: z.number(), yaklasik: z.boolean(), surusDakika: z.number(), beklemeDakika: z.number(), maliyet: z.number().nullable(),
  // Yükler bilinen kısmın toplamıdır; bilinmeyen sayıları ağırlığı ve paleti yazılmamış kalemlerdir.
  enCokKilogram: z.number(), enCokPalet: z.number(), bilinmeyenKilogram: z.number().int(), bilinmeyenPalet: z.number().int(), kesin: z.boolean(), kurallaraUygun: z.boolean(), uyarilar: z.array(z.string()),
  duraklar: z.array(planDuragiSemasi), seferler: z.array(seferSemasi),
  // Ayak başına [boylam, enlem] çizgisi.
  cizgi: z.array(z.array(z.tuple([z.number(), z.number()]))),
});
export const planRotasiSemasi = z.object({
  aracId: z.number().int(), kilitli: z.boolean(), ogeler: z.array(rotaOgesiSemasi), hesap: rotaHesabiSemasi.nullable(),
  // Aracın onayı; eski düzende bütün güne verilmiş onay da burada görünür. onayEngelleri yalnız işi olan onaysız araçta dolar.
  onaylandi: z.string().nullable(), onayEngelleri: z.array(z.string()),
  // Onaylı araçta onay anında kaydedilen saatler (dakika, gün başından; gece yarısını aşabilir), ogeler ile hizalı; taslakta null.
  onaySaatleri: z.array(z.object({ varis: z.number(), ayrilis: z.number() }).nullable()).nullable(),
  // uyari 'yok': o gün izinli ya da raporlu; izin türü verilmez.
  sofor: z.object({ id: z.number().int(), ad: z.string(), uyari: z.enum(['pasif', 'yok']).nullable() }).nullable(),
  // Elle verilen fabrikadan çıkış; null ise hesaplanır.
  cikisSaati: saat.nullable(),
  yolaCikis: z.string().nullable(), yolaCikaran: z.string().nullable(),
  // Aracın o günkü son seferi; dondu: yola çıktı ve bütün işlerinin sonucu girildi, yeni sefer açılabilir.
  seferNo: z.number().int(), dondu: z.boolean(),
  // Araçta olup depo çıkışı bekleyen gidiş kalemi; sıfır olunca araç yola çıkabilir.
  depoBekleyen: z.number().int(),
  // İdari İşler'e bağlı aracın o günkü hâli: engel varsa yeni iş verilmez; onaylı araçta yalnız uyarıdır. Bağlı değilse null.
  idari: z.object({ engel: z.string().nullable(), uyarilar: z.array(z.string()) }).nullable().optional(),
});
export const planToplamiSemasi = z.object({ toplamDakika: z.number(), surusDakika: z.number(), kilometre: z.number(), maliyet: z.number().nullable(), kullanilanArac: z.number().int() });
export const gunPlaniCevabi = z.object({
  // Plan onayı ve onay kaldırmanın stok uyarıları (147 b); okumada yoktur.
  uyarilar: sevkUyarilari,
  tarih, gunTipi: GUN_TIPI, amac: AMAC,
  // Plan kaydı yoksa surum null. onaylandi yalnız eski düzende, bütün gün birlikte onaylandıysa doludur; araç onayı rotalar içindedir.
  surum: z.number().int().nullable(), onaylandi: z.string().nullable(),
  fabrika: noktaSemasi.nullable(), haritaVar: z.boolean(),
  isler: z.array(isSemasi), noktalar: z.array(noktaSemasi), araclar: z.array(aracSemasi),
  // Aktif araçların hepsi; rotası olmayanın ogeler'i boştur.
  rotalar: z.array(planRotasiSemasi),
  bekleyen: z.array(z.number().int()),
  // Planda olup noktası pasifleşen işler.
  atanamayan: z.array(z.object({ isId: z.number().int(), neden: z.string() })),
  // Yalnız dağıt ve yerleştir cevabında dolu: bekleyende kalan işler ve nedeni (kaydedilmez).
  yerlesemeyen: z.array(z.object({ isId: z.number().int(), neden: z.string() })),
  // Hesap yapılamadıysa (fabrika ya da yol ağı yok) null.
  toplam: planToplamiSemasi.nullable(),
  // Aynı araç ve sırayla öteki amaçların yol seçimi.
  karsilastirma: z.array(z.object({ amac: AMAC, kilometre: z.number(), surusDakika: z.number(), maliyet: z.number().nullable() })),
  // İşi olan onaysız araçların hepsini birden onaylamanın engelleri.
  onayEngelleri: z.array(z.string()),
  // Onaylı araçlarda durakların sonucu (araç ve iş başına); götürülemeyen iş aynı gün başka araca verilebilir.
  sonuclar: z.array(z.object({ aracId: z.number().int(), isId: z.number().int(), sonuc: z.enum(['tamamlandi', 'yapilamadi']), not: z.string().nullable() })),
  // Aynı gün dönmüş önceki seferler; rotalar ve sonuclar yalnız son seferindir. sonuc null: sonradan geri alınmış.
  oncekiSeferler: z.array(z.object({
    aracId: z.number().int(), seferNo: z.number().int(), sofor: z.string().nullable(), yolaCikis: z.string().nullable(),
    isler: z.array(z.object({ isId: z.number().int(), sonuc: z.enum(['tamamlandi', 'yapilamadi']).nullable() })),
  })),
});

// ---------- harita ve trafik ----------
// Dış veri paketinden: koordinatlar tam sayıdır, gerçek değer = deger / olcek + sinir başı (boylam, enlem).
const halka = z.array(z.number());
export const haritaSemasi = z.object({
  sinir: z.tuple([z.number(), z.number(), z.number(), z.number()]), olcek: z.number(),
  kentsel: z.array(z.array(halka)), sanayi: z.array(z.array(halka)), yesil: z.array(z.array(halka)), su: z.array(z.array(halka)), havalimani: z.array(z.array(halka)),
  demiryolu: z.array(halka), araSokaklar: z.array(halka),
  // [ad, boylam, enlem, tür, önem]
  yerler: z.array(z.tuple([z.string(), z.number(), z.number(), z.string(), z.number()])),
  // Trafik renklendirmesi için yol ağı: kenar başına sınıf ve geometri dilimi; koordinatları kendi sınır ve ölçeğiyle.
  yolSinir: z.tuple([z.number(), z.number(), z.number(), z.number()]), yolOlcek: z.number(),
  yolSiniflari: z.array(z.string()), kenarSinifi: z.array(z.number().int()),
  geometriBaslangici: z.array(z.number().int()), geometriUzunlugu: z.array(z.number().int()), geometri: z.array(z.number()),
});
export const haritaCevabi = z.object({ harita: haritaSemasi.nullable() });
// Ana sayfa kartı: bugüne kadar araca verilmemiş iş ve istenen günü geçmiş açık iş sayısı.
export const ozetCevabi = z.object({ bekleyen: z.number().int(), gecikmis: z.number().int() });
export const trafikSorgusu = z.object({ tarih, dakika: z.coerce.number<number>().int().min(0).max(1440) });
// Kenar başına 0 akıcı, 1 yoğun, 2 yavaş, 3 tıkalı; yol ağı yoksa null.
export const trafikCevabi = z.object({ gunTipi: GUN_TIPI, dakika: z.number().int(), seviyeler: z.array(z.number().int().min(0).max(3)).nullable() });

// ---------- arama ----------
export const aramaSorgusu = z.object({ metin: z.string().trim().min(1).max(200) });
export const aramaSonucuSemasi = z.object({
  ad: z.string(), boylam: z.number(), enlem: z.number(), kategori: z.string(), baglam: z.string().nullable(),
  tur: z.enum(['yer', 'koordinat', 'nokta']), noktaId: z.number().int().nullable(),
});
// kisaBaglanti: kısa harita bağlantısı ağa çıkmadan çözülemez; açık adres ya da koordinat istenir.
export const aramaCevabi = z.object({ sonuclar: z.array(aramaSonucuSemasi), kisaBaglanti: z.boolean(), dizinVar: z.boolean() });
// 2133-3 a: konumsuz firmanın adresinden çevrimdışı dizin önerisi. aramaMetni sonuç veren (yoksa ilk denenen) arama; yazmaz.
export const konumOnerisiSorgusu = z.object({ firmaId: z.coerce.number<number>().int().positive() });
export const konumOnerisiCevabi = z.object({ aramaMetni: z.string().nullable(), sonuclar: z.array(aramaSonucuSemasi), dizinVar: z.boolean() });

// ---------- tek rota ----------
// duraklar: virgülle ayrılmış "<noktaId>[s<durak dk>][a|b<çift no>]"; a alış, b bırakış (ör. "12s20a1,15,7b1").
const DURAK = /^(\d{1,9})(?:s(\d{1,3}))?(?:([ab])(\d{1,2}))?$/;
export const tekRotaSorgusu = z.object({
  tarih, cikis: saat, arac: ARAC_TURU, amac: AMAC,
  fabrikayaDon: z.enum(['0', '1']).transform((x) => x === '1'),
  siraKorunur: z.enum(['0', '1']).transform((x) => x === '1'),
  duraklar: z.string().max(400).transform((metin, baglam) => {
    const sonuc: { noktaId: number; durakSuresiDakika: number | null; rol: 'al' | 'birak' | null; cift: number | null }[] = [];
    for (const parca of metin.split(',').filter(Boolean)) {
      const eslesme = DURAK.exec(parca);
      if (!eslesme) { baglam.addIssue({ code: z.ZodIssueCode.custom, message: `Durak okunamadı: ${parca}` }); return z.NEVER; }
      sonuc.push({ noktaId: Number(eslesme[1]), durakSuresiDakika: eslesme[2] === undefined ? null : Number(eslesme[2]), rol: eslesme[3] === 'a' ? 'al' : eslesme[3] === 'b' ? 'birak' : null, cift: eslesme[4] === undefined ? null : Number(eslesme[4]) });
    }
    return sonuc;
  }),
});
// girisSirasi: durağın istekteki sırası (0'dan); sonuç sırası en iyi sıradır.
export const tekRotaDuragiSemasi = z.object({
  girisSirasi: z.number().int(), noktaId: z.number().int(), ad: z.string(), rol: z.enum(['al', 'birak']).nullable(), cift: z.number().int().nullable(),
  durakSuresiDakika: z.number().int(), varis: dakika, ayrilis: dakika,
});
export const tekRotaPlaniSemasi = z.object({
  duraklar: z.array(tekRotaDuragiSemasi), donus: dakika.nullable(),
  toplamDakika: z.number(), surusDakika: z.number(), kilometre: z.number(), maliyet: z.number().nullable(), oranlar: maliyetOranlariSemasi.nullable(),
  uyarilar: z.array(z.string()), cizgi: z.array(z.array(z.tuple([z.number(), z.number()]))),
  yolOzeti: z.array(z.object({ ad: z.string(), metre: z.number() })),
  cikisTaramasi: z.array(z.object({ cikis: z.number().int(), toplam: z.number() })),
  // Aynı duraklar, öteki amaçlarla.
  karsilastirma: z.array(z.object({ amac: AMAC, kilometre: z.number(), toplamDakika: z.number(), maliyet: z.number().nullable() })),
  google: z.string(), yandex: z.string(),
});
// plan null: durak yok, fabrika ya da yol ağı yok veya noktaya yol ağından ulaşılamadı (neden yazılır).
export const tekRotaCevabi = z.object({ plan: tekRotaPlaniSemasi.nullable(), neden: z.string().nullable() });

export type Nokta = z.output<typeof noktaSemasi>;
export type NoktaGovdesi = z.input<typeof noktaGovdesi>;
export type NoktaGuncelleGovdesi = z.input<typeof noktaGuncelleGovdesi>;
export type NoktalarCevabi = z.output<typeof noktalarCevabi>;
export type FirmaSecenegi = z.output<typeof firmaSecenegi>;
export type FirmaAramaCevabi = z.output<typeof firmaAramaCevabi>;
export type NoktaCevabi = z.output<typeof noktaCevabi>;
export type Arac = z.output<typeof aracSemasi>;
export type AracGovdesi = z.input<typeof aracGovdesi>;
export type AracGuncelleGovdesi = z.input<typeof aracGuncelleGovdesi>;
export type AraclarCevabi = z.output<typeof araclarCevabi>;
export type AracCevabi = z.output<typeof aracCevabi>;
export type Is = z.output<typeof isSemasi>;
export type IsGovdesi = z.input<typeof isGovdesi>;
export type IseCevirGovdesi = z.input<typeof iseCevirGovdesi>;
export type FazlaSevkSatiri = z.output<typeof fazlaSevkSatiri>;
export type FazlaSevkOnayi = NonNullable<z.input<typeof fazlaSevkOnayi>>;
export type IsGuncelleGovdesi = z.input<typeof isGuncelleGovdesi>;
export type IsCevabi = z.output<typeof isCevabi>;
export type Bekleyen = z.output<typeof bekleyenSemasi>;
export type BekleyenlerCevabi = z.output<typeof bekleyenlerCevabi>;
export type UrunSevki = z.output<typeof urunSevkiSemasi>;
export type UrunSevkleriCevabi = z.output<typeof urunSevkleriCevabi>;
export type BekleyenKaynagi = z.output<typeof BEKLEYEN_KAYNAGI>;
export type BekleyenBolGovdesi = z.output<typeof bekleyenBolGovdesi>;
export type BekleyenBolCevabi = z.output<typeof bekleyenBolCevabi>;
export type IsDurumuGovdesi = z.output<typeof isDurumuGovdesi>;
export type IsDurumu = z.output<typeof IS_DURUMU>;
export type KalemKaynagi = z.output<typeof KALEM_KAYNAGI>;
export type KalemYonu = z.output<typeof KALEM_YONU>;
export type Tasima = z.output<typeof TASIMA>;
export type SonYazanYeri = z.output<typeof SON_YAZAN_YERI>;
export type ElleTuru = z.output<typeof ELLE_TURU>;
export type TumIsAsamasi = z.output<typeof TUM_IS_ASAMASI>;
export type TumIslerSorgusu = z.input<typeof tumIslerSorgusu>;
export type TumIsSatiri = z.output<typeof tumIsSatiri>;
export type TumIslerCevabi = z.output<typeof tumIslerCevabi>;
export type SerbestBirakGovdesi = z.input<typeof serbestBirakGovdesi>;
export type SerbestBirakCevabi = z.output<typeof serbestBirakCevabi>;
export type PlanaAlGovdesi = z.input<typeof planaAlGovdesi>;
export type PlanaAlCevabi = z.output<typeof planaAlCevabi>;
export type ElleKalemGovdesi = z.input<typeof elleKalemGovdesi>;
export type YerGovdesi = z.output<typeof yerGovdesi>;
export type TasimaGovdesi = z.input<typeof tasimaGovdesi>;
export type KalemCevabi = z.output<typeof kalemCevabi>;
export type HaftaDurumu = z.output<typeof HAFTA_DURUMU>;
export type HaftaPlani = z.output<typeof HAFTA_PLANI>;
export type HaftaSorgusu = z.input<typeof haftaSorgusu>;
export type HaftaOgesi = z.output<typeof haftaOgesi>;
export type HaftaGunu = z.output<typeof haftaGunuSemasi>;
export type HaftaCevabi = z.output<typeof haftaCevabi>;
export type RotaOgesi = z.output<typeof rotaOgesiSemasi>;
export type DagitGovdesi = z.input<typeof dagitGovdesi>;
export type AracaVerGovdesi = z.input<typeof aracaVerGovdesi>;
export type KaydetGovdesi = z.input<typeof kaydetGovdesi>;
export type SeferGovdesi = z.input<typeof seferGovdesi>;
export type SoforlerCevabi = z.output<typeof soforlerCevabi>;
export type AracSecimiCevabi = z.output<typeof aracSecimiCevabi>;
export type OnayGovdesi = z.input<typeof onayGovdesi>;
export type PlanRotasi = z.output<typeof planRotasiSemasi>;
export type RotaHesabi = z.output<typeof rotaHesabiSemasi>;
export type GunPlaniCevabi = z.output<typeof gunPlaniCevabi>;
export type OzetCevabi = z.output<typeof ozetCevabi>;
export type Harita = z.output<typeof haritaSemasi>;
export type HaritaCevabi = z.output<typeof haritaCevabi>;
export type TrafikCevabi = z.output<typeof trafikCevabi>;
export type AramaSonucu = z.output<typeof aramaSonucuSemasi>;
export type AramaCevabi = z.output<typeof aramaCevabi>;
export type KonumOnerisiCevabi = z.output<typeof konumOnerisiCevabi>;
export type TekRotaSorgusu = z.input<typeof tekRotaSorgusu>;
export type TekRotaPlani = z.output<typeof tekRotaPlaniSemasi>;
export type TekRotaCevabi = z.output<typeof tekRotaCevabi>;
export type Amac = z.output<typeof AMAC>;
export type AracTuru = z.output<typeof ARAC_TURU>;
export type IsTuru = z.output<typeof IS_TURU>;
export type NoktaTuru = z.output<typeof NOKTA_TURU>;
export type GunTipi = z.output<typeof GUN_TIPI>;

// Şoför kimlik no'su (3694-4). Yazma gövdesindeki değer gizli işaretlidir: denetim kaydına girmez. Listede yalnız maske, tam değer yalnız okuma ucunda.
export const soforKimligiGovdesi = z.object({ kimlik: gizli(z.string().trim().regex(/^\d{11}$/, 'Kimlik no 11 haneli olmalı.')) }).strict();
export const soforKimligiDurumuCevabi = z.object({
  // Anahtar sunucuda tanımlı değilse alan kapalıdır: yazılamaz, okunamaz.
  acik: z.boolean(),
  var: z.boolean(),
  maskeli: z.string().nullable(),
  yazilma: zamanSemasi.nullable(),
});
export const soforKimligiOkuCevabi = z.object({ kimlik: z.string() });
export type SoforKimligiGovdesi = z.output<typeof soforKimligiGovdesi>;
export type SoforKimligiDurumu = z.output<typeof soforKimligiDurumuCevabi>;
