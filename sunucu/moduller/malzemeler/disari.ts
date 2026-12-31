import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, gecersiz } from '#cekirdek/hata.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import type { KatalogKartDurumu } from '#paylasilan/sozlesme/malzemeler.ts';
import { malzemeAramaKaynagi } from './arama/kaynak.ts';
import { cncKimligiYaz, cncKimlikliKartlar, kartlariKilitle, katalogMalzemeOzeti } from './sorgular.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { katalogKartiIptal } from './servis.ts';

// malzemeAdlari: adı olmayan kart koduyla yer alır; olmayan kimlik haritada yok. malzemeOzeti: `birim` kartta yoksa null.
export { malzemeAdlari, malzemeOzeti, malzemeKullanilabilirMi } from './servis.ts';
// 3215 c: hammadde biçimi ve ölçüsü (mal kabulde kesit); yetki denetlemez, çağıran uç kendi kapısını uygular. Yoksa null.
export { malzemeKesiti } from './servis.ts';
// Bağlama tur 1 (kart #163): toplu özet (olmayan kimlik haritada yok), metinle sayfalı arama (stok ve rota için tek imza),
// ölçü birimi listesi (SH4 a; pasif birim eski kartta durur, yeni kayıtta seçilemez).
export { aktifMalzemelerSinirli, aktifMalzemeTurleri, malzemeOzetleri, malzemeAra, malzemeYerlilikOranlari, olcuBirimleri, satisBirimleri } from './servis.ts';
// 4854: kart numaraları stok koduna göre sıralı (başka modülün listesini malzemeye göre dizmek için). Yetki denetlemez.
export { malzemeKodSirasi } from './sorgular.ts';
// 5784: aktif yarı mamul kartlarının parça tipi (kart no → tip; tipi boş kart yok). Yetki denetlemez.
export { yariMamulTipleri } from './sorgular.ts';
// 5361: bağlı kartını yazan listede arama; iptal ve deneme kartı dahil, kart numarası hariç. Yetki denetlemez.
export { kodVeAdlaKartlar } from './sorgular.ts';
// 4515 (2 a): Logo'dan alınmış onay bekleyen kartlar (satış kalemine uyarıyla girer) ve aramaları. Yetki denetlemez.
export { logoTaslakKartAra, logoTaslakKartDurumlari } from './servis.ts';
// 4701 a: satın alma talebine giren onaysız kartlar (Logo taslağı ve onaydaki hizmet kartı) ve aramaları. Yetki denetlemez.
export { onayBekleyenKartAra, onaysizKartDurumlari, tamKodluKartlar, type OnaysizKartDurumu } from './servis.ts';
// Genel arama (Ctrl K, 1233): çekirdek bu listeyi ad kuralıyla bulur; yetkiyi çekirdek denetler.
export const kayitAramaKaynaklari: readonly KayitAramaKaynagi<Db>[] = [malzemeAramaKaynagi];
// 1247 d: satın alma kabulünde giriş kalite kontrolü isteyen kartlar.
export { gkkGerekenKartlar } from './servis.ts';
// 5459: bütün miktarı müşterinin olan kartlar; satın alma, maliyet, stok değeri, ayırma ve Logo fişleri aynı kuralı buradan okur.
export { birlikteKartlar, kartSahibiEngeliCozucusuKaydet as kartSahibiEngeliCozucusu, kartSahiplikleri, lotSahibiYazicisiKaydet as lotSahibiYazicisi, musteriKartlari, musterininKartlari, type KartSahibiEngeli, type KartSahipligi } from './servis.ts';
// 2099: Stok Merkezi'nin tür listeleri ve son kullanma takibi. SKT işareti kartın kaydındadır (2099-3 b); kategori süzgeci ve türe özel
// alanlar yalnız okunur, stok kopyalamaz.
export { kartAlanDegerleri, kategoriKartlari, sktTakipliKartlar } from './servis.ts';
export type { KartAlanDegeri } from './servis.ts';
// 2465 (2459 a, 2461-4 a): kategori ağacı [{ tur, kod, ad, ustAd, aktif }]; hammaddede kod kartın aile anahtarı. Pasifler aktif: false ile
// döner. Düzenleme yeri istemci disari.ts kategoriAgaciDuzenleYolu. Yetki denetlemez.
export { kategoriAgaci } from './servis.ts';
export type { KategoriAgaciDugumu, KategoriAgaciTuru } from '#paylasilan/sozlesme/kategori-agaci-sabitleri.ts';
// 2478: kart başına kategori { tur, kod } (hammaddede aile); kategorisiz kart null, olmayan kart haritada yok. Yetki denetlemez.
export { malzemeKategorileri } from './servis.ts';
// Logo bağlantısı (kart #232): kuyruğu okur, her kartın sonucunu bildirir. Yetki denetlemez; nasıl kullanılacağı NOTLAR.md "Logo bağlantısı".
export { logoyaGidecekMalzemeler, malzemeLogoSonucu } from './servis.ts';
// 3313: Logo'ya giden belgenin satır kartları Logo'da var mı, hizmet mi (logo belgeyi kart gitmeden göndermez).
export { koddanKartKimlikleri, logoKartDurumlari } from './servis.ts';
// 3344: kartın Logo kayıt numarası (rozet); yalnız kayıtlı kartlar haritadadır.
export { logoKayitNolari } from './servis.ts';
// Logo modülü birim setini kaldırmadan önce: set bir birim karşılığında kullanılıyor mu (kart #207 isteği madde 4).
export { logoBirimSetiKullaniliyorMu } from './servis.ts';
export type { LogoyaGidecekMalzeme, MalzemeLogoSonucu } from './servis.ts';
// Logo'da ad güncellemesi (kart #783, S4 b): Logo'ya gitmiş kartın adı değişince kuyruğa girer; sonuçta gönderilen ad verilir,
// ad bu arada yine değiştiyse güncelleme bekliyor kalır. Yetki denetlemez.
export { logoyaGuncellemeGidecekMalzemeler, malzemeLogoGuncellemeSonucu } from './servis.ts';
export type { LogoyaGuncellemeGidecekMalzeme } from './servis.ts';
// 2114b: Logo'da pasife alınması istenen kartlar ve sonucu (Logo işi okur ve yazar).
export { logoyaPasifGidecekMalzemeler, malzemeLogoPasifSonucu } from './servis.ts';
export type { LogoyaPasifGidecekMalzeme, LogoPasifSonucu } from './servis.ts';
export type { LogoGuncellemeSonucu } from './kurallar.ts';
// Kart #688: kartın Operasyonlar adımı, rota taslağı açmak için ({ no, kod, ad }, no sırasıyla); kart yoksa null.
export { malzemeOperasyonlari } from './servis.ts';
// Kart #688: Rota'nın kendiliğinden taslak işi için kodlu operasyonu olan aktif mamul ve yarı mamul kartlar ({ no, kisiId }; kişi
// kartı onaya gönderen, yoksa açan: soru 520 2 b).
export { operasyonluAktifKartlar } from './servis.ts';
export type { KartOperasyonu } from './kurallar.ts';
// Üretim emirleri numara kuralı (kart #802): kurumun firma kodu ya da null.
export { firmaKodu } from './servis.ts';
// Örnek veri (kart #906): stok kodundan kart no; örnek kartın no'su anahtarla (stok kodunu sunucu verir, firma kodu ayarı değiştirir).
export { malzemeNoKoddan, ornekMalzemeNo } from './servis.ts';
export { ORNEK_MALZEME_ANAHTARLARI } from './kurallar.ts';
export type { OrnekMalzemeAnahtari } from './kurallar.ts';
// Satın almanın kg fiyatı (19.10.2026): kartın kalite, aile, form ve stok birimi (olmayan kart haritada yok; hammadde dışında kalite
// ve form null); kullanılan kaliteler aktif hammadde kartlarından, kart sayısıyla. birimKg bugün null (ağırlık sunucuda yok). Yetki denetlemez.
export { malzemeMaliyetBilgileri, kullanilanKaliteler } from './servis.ts';
export type { MalzemeMaliyetBilgisi } from './servis.ts';
export type { KullanilanKaliteSatiri as KullanilanKalite } from './sorgular.ts';
// 233 a: Rota kartın revizyonlarını veren işlevi kaydeder (Malzemeler Rota'yı ithal edemez); bağ sunucu/kablolama.ts'te.
export type { RotaRevizyonlariCozucusu } from './servis.ts';
export { rotaRevizyonlariCozucusuKaydet as rotaRevizyonlariCozucusu } from './servis.ts';
export type { LogoBirimSetiCozucusu } from './servis.ts';
export { logoBirimSetiCozucusuKaydet as logoBirimSetiCozucusu } from './servis.ts';
// Ters yöndeki bağ (2089-2 a): yeni stok kodu Logo'da kullanılan numarayı atlar; sunucu/kablolama.ts logonun aynasını bağlar.
export { logoKodCozucusuKaydet as logoKodCozucusu } from './servis.ts';
// 2116: Logo'dan gelen kartlar logo modülünün aynasından okunur; Logo'dan alınan kartın kod eşlemesini logo yazar. Üçünü sunucu/kablolama.ts bağlar.
export { logoAcilisCozucusuKaydet as logoAcilisCozucusu, logoKartAynasiKaydet as logoKartAynasiCozucusu, logoEslemeYaziciKaydet as logoEslemeYaziciCozucusu, logoTmiKodCozucusuKaydet as logoTmiKodCozucusu } from './servis.ts';
export { logoAynaOzetiKaydet as logoAynaOzetiCozucusu, logoKodKontroluKaydet as logoKodKontroluCozucusu } from './servis.ts';
export type { LogoAynaKarti, LogoAynaOzeti, LogoAynaOzetiCozucusu, LogoEslemeYazici, LogoKartAynasiCozucusu, LogoTmiKodCozucusu } from './servis.ts';
// 1104 a: satın almanın talep, teklif ve siparişte gösterdiği kart ayrıntısı (kalite, standart, tolerans, durum, yüzey, sertifikalar, en az sipariş ...).
// Kartın sürümü de döner: satın alma siparişteki kopyanın karttan geri kaldığını bununla bilir (1105 a). İptal ve olmayan kart haritada yok.
export { malzemeSatinAlmaAyrintilari } from './servis.ts';
export type { MalzemeSatinAlmaAyrintisi } from './servis.ts';
// 3121: satın alma ve Taleplerim tablolarının kalite, durum, işlem ve ölçü sütunları (kartın bugünkü hâli). Yetki denetlemez.
export { malzemeOzellikleri } from './servis.ts';
export type { MalzemeOzelligi } from './servis.ts';
// 3118: GKK formunun ölçü satırları, ad ve birimli değerle ({ ad: 'Çap', deger: '40 mm' }). Yetki denetlemez.
export { malzemeOlculeri } from './servis.ts';
export type { OlcuDegeri } from './kurallar.ts';
// 1469 a: 3D Atölyesi'nin ham önerisi için aktif hammadde kartlarının formu ve ölçüleri (`dims` olduğu gibi). Yetki denetlemez.
export { hammaddeStokOlculeri } from './servis.ts';
// 3321-2: 3D Atölyesi süre kartı: rota girdisinin kalitesi ve sınıfı, makinenin iş mili gücü, sınıftan ISO grubu ve Kienzle katsayısı.
export { hammaddeKaliteleri, makineIsMiliGucu } from './servis.ts';
export type { HammaddeKaliteSatiri as HammaddeKalitesi } from './sorgular.ts';
export { KESME_SINIFLARI, kesmeKatsayisi } from './kurallar.ts';
export type { KesmeKatsayisi } from './kurallar.ts';
export type { HammaddeStokOlcusu } from './servis.ts';
// Kart #688: çizim merkezi resmi kartla teknik resim no ve revizyonla eşler. Yalnız yarı mamul ve mamulde dolu; boş ya da yalnız
// boşluk null; olmayan kart haritada yok. Yetki denetlemez.
export { malzemeResimAnahtarlari } from './servis.ts';
export type { MalzemeResimAnahtari } from './servis.ts';
// 323 b: kartın alış birimi ve katsayısı (1 alış birimi = katsayı kadar stok birimi); Satın alma siparişi tedarikçinin biriminde girer,
// stoka kartın biriminde düşer. Yetki denetlemez.
export { malzemeBirimDonusumleri } from './servis.ts';
export type { MalzemeBirimDonusumu } from './servis.ts';
// CNC takım stoğu (153 a, 163 b): prototipin kütüphane kimliği karta bağlanır; CNC kurulumu stoğu bu bağla okur. Kart seçimi
// `malzemeAra` (sarf, demirbaş) ile. Yetki denetlemez; bağı yazan çağıran kart yazma işlemini korur.
export interface CncKimlikliMalzeme { malzemeId: number; kod: string; ad: string | null; birim: string | null; onayDurumu: KatalogKartDurumu }
// Kimlik listesi verilmezse bütün bağlı kartlar döner (CNC kurulumu kütüphanesini sunucuda bilmez).
export async function cncKimlikliMalzemeler(db: Db, kimlikler?: readonly string[]): Promise<Map<string, CncKimlikliMalzeme>> {
  if (kimlikler?.length === 0) return new Map();
  return new Map((await cncKimlikliKartlar(db, kimlikler === undefined ? null : [...new Set(kimlikler)])).map((k) => [k.cncKimligi, { malzemeId: k.id, kod: k.kod, ad: k.ad, birim: k.birim, onayDurumu: k.onayDurumu }]));
}
// Kimlik başka kartta bağlıysa oradan kalkar; null kartın bağını kaldırır. Bağı kalkan önceki kart döner.
export async function cncKimligiBagla(db: Db, malzemeId: number, kimlik: string | null): Promise<{ oncekiMalzemeId: number | null }> {
  const r = await cncKimligiYaz(db, malzemeId, kimlik);
  if (r.bagli) return { oncekiMalzemeId: r.oncekiNo };
  if ((await katalogMalzemeOzeti(db, malzemeId)) === null) throw bulunamadi('Malzeme kartı bulunamadı.');
  throw gecersiz('CNC kütüphanesine yalnız sarf ve demirbaş kartı bağlanır.');
}
// 3762: Takımhane kütüphane kaleminden kesici takım kartı açar (Malzemeler kaydetme yolu, onay akışına uyar). Yetki denetlemez.
export { takimKartiAc } from './servis.ts';
export type { TakimKartiAcimi } from './servis.ts';
// Ters yöndeki bağ (2114c): Arşiv kartın başka modüllerdeki izini sorar; modüllerin malzemeKartiIzleri işlevlerini sunucu/kablolama.ts bağlar.
export { kartIzleriCozucusuKaydet as kartIzleriCozucusu } from './servis.ts';
// 4596 D2: kart onayı dinleyicisi (açılış sayımının bekleyen satırları stoğa girer); kablolamada bağlanır.
export { logoKartiHazirDinleyicisiKaydet as logoKartiHazirDinleyicisi } from './servis.ts';
export { kartOnayiDinleyicisiKaydet as kartOnayiDinleyicisi, type KartOnayiDinleyicisi } from './servis.ts';
// 4359: silinemeyen kartın kullanıldığı yerler; her modülün okuyucusunu sunucu/kablolama/malzemeler.ts bağlar.
export { kartKullanimiCozucusuKaydet as kartKullanimiCozucusu } from './servis.ts';
export type { KartKullanimiOkuyucusu, KartKullanimiOkuyuculari } from './servis.ts';

// 3437: kartın alternatif zarfı ve adayın zarfa göre sonucu (talep, satın alma ve stok kontrol okur). Yetki denetlemez.
export { alternatifZarfiOku, alternatifDegerlendir } from './alternatif/servis.ts';
// 3463: kartın yerine kabul edilen kartlar (eşdeğer ve sınır içindeki alternatifler); talep ve satın alma seçicileri yalnız bunu okur.
export { kartinAlternatifKartlari } from './alternatif/servis.ts';
// 3593: talep ve satın almada işaretlenebilen alternatif kartları (kullanım yerine göre) ve tek satır özetleri. Yetki denetlemez.
export { alternatifKartiSecenekleri } from './alternatif/servis.ts';
export type { AlternatifBaglamlari } from './alternatif/servis.ts';
// 4280 D4: kartın üretimde seçilebilen alternatifleri, emrin bağlamıyla koşul sonucu ve müşteri onaylarıyla (emirde alternatif seçimi). Yetki denetlemez.
export { setKosulDurumu, uretimAlternatifleri, type UretimAlternatifi, type UretimAlternatifOnayi } from './alternatif/servis.ts';
export type { AlternatifKartiSecenegi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
// 3463-1b: kartın eşdeğer grubu (kart dahil); plan ve stok grubun stoğunu birlikte sayar.
// 3593 (Risk S3-S7): teklifte seçilen alternatif kartının bugünkü sınırı, ana kartın nitelikleri ve saf denetimleri (dondurulmuş sınıra
// uyum, teklif adayı, işlem farkı, ekran için çözülmüş sınır). Yetki denetlemez.
export { alternatifKartiSinirlari, anaKartNitelikleri, type AlternatifKartiSiniri } from './alternatif/servis.ts';
export { dondurulmusUyum, islemFarkliMi, sinirCoz, teklifAdayi, type CozulmusSinir, type DondurulmusSinir, type SetKarti, type TeklifNitelikleri } from './alternatif/kurallar.ts';
export { esdegerGruplari } from './alternatif/servis.ts';
export type { AlternatifBaglami, AlternatifKarti, KullanimYeri } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
// Saf: aday nitelikleri daraltılmış bir zarfa göre değerlendirmek için (satın alma teklifindeki alternatif).
export { zarfDegerlendir } from './alternatif/kurallar.ts';
// 3437 a (dilim 3b-2): satın almada onaylanan alternatifin kartı (varsa aynı nitelikli kart, yoksa ONAYDA yeni alt kart). Yetki denetlemez.
export { alternatifKartiAc, type AlternatifNitelikleri } from './alternatif/kart-ac.ts';
export type { AlternatifZarfi, ZarfSonucu } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
// 3438 a: alt kart ailesi. Emir ve sipariş ana kod girilince ailenin yürürlükteki revizyon kartını alır; alternatif bağını alternatif
// yazımı (3437) kurar, zarfı kendisi denetler. Yetki denetlemez; çağıran kendi işlemini korur.
export { altKartaBagla, revizyonBilgileri, type RevizyonBilgisi } from './alt-kart/servis.ts';
// 4463: seçicinin Logo araması (logo modülü kablolamayla bağlar).
export { logoCanliAramaKaydet as logoCanliAramaCozucusu } from './servis.ts';
// 4530: kartın SmartES stok kodu. smartesKodundanKart yalnız etkin (taslak, onayda, aktif) kartı bulur, yoksa null; smartesKoduYaz
// başka etkin kartta olan kodda çakışma (409, iletide öteki kart) verir, iz kartın değişiklik defterinde. Yetki denetlemez.
export { smartesIcinKart, smartesKodlari, smartesKodu, smartesKodundanKart, smartesKoduYaz } from './servis.ts';
// 4531: SmartES tanım gönderimi kodu boş karta stok kodunu yazar; dolu kodu ezmez, çakışan kodu yazmaz (sonuç döner, ret yok).
export { smartesKoduBosaYaz } from './servis.ts';
// 4596 M7: açılış sayımının "Mevcut kartla birleştir"i. Kartlar no sırasıyla kilitlenir (kart onayıyla aynı sıra); taslak kart katalogdaki
// iptal yoluyla iptal edilir (kullanıldığı yer varsa aynı "kullanımda" hatasıyla durur). Yetki çağıranın ucundadır.
export async function katalogKartlariniKilitle(db: Db, nolar: readonly number[]): Promise<void> {
  await kartlariKilitle(db, [...new Set(nolar)].sort((a, b) => a - b));
}
export async function katalogKartiniIptalEt(db: Db, kullanici: Kullanici, no: number): Promise<void> {
  const o = await katalogMalzemeOzeti(db, no);
  if (o === null) throw bulunamadi('Malzeme kartı bulunamadı.');
  await katalogKartiIptal(db, kullanici, o.kimlik);
}

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
