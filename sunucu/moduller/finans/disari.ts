// Başka modüller (satın alma, stok, plan, proje maliyet) kuru, faizi, alış belgelerini, makine amortismanını ve genel gider oranını buradan alır; firma musteri-tedarikci'dedir. Fonksiyonlar çağıranın db'sini kullanır, transaction açmaz,
// yetki denetlemez (denetim çağıran modülün ucundadır) ve firmanın finans rakamını döndürmez (FNS-48, FNS-49).
import { firmaSevkiOzetiCozucusuKaydet, satisSevkleriCozucusuKaydet, satisSiparisleriCozucusuKaydet, sevkIsiOzetiCozucusuKaydet, siparisOzetiCozucusuKaydet } from './servis.ts';
import type { SatisSevkleriCozucusu, SatisSiparisleriCozucusu, SevkIsiOzetiCozucusu, SiparisOzetiCozucusu } from './servis.ts';
export {
  alisBelgeleri, belgeSiparisBagla, faizGetir, gunlukFaizGetir, kdvSecenekleri, genelKdvOranlari, siparisOdemePlaniKaldir, siparisOdemePlaniYaz, siparisAvansAlacagiYaz, alacakliSiparisler, siparisOtomatikPlaniVarMi, siparisPlanlari, faizler, kurGetir, kurlar, makineAmortismani, birimMaliyetleri, genelGiderOrani,
} from './servis.ts';
// 260 a: satış siparişinin faturaları ve iadeleri (tutar finans rakamıdır; FNS-48 yetkisi çağıranın ucundadır).
export { siparisFaturalari } from './servis.ts';
// Soru 186 a, 4720: sevk işini ya da firmanın aldığı kalemi bağlayan fatura numaraları; boş değilse çıkış geri alınmaz, iş iptal edilmez.
export { kalemlerinSevkFaturalari } from './servis.ts';
export { acikSevkFaturaNolari } from './servis.ts';
export { firmaPasifEngeli } from './servis.ts';
// 2132c (karar 2132-1): satış siparişinden beklenen tahsilat; siparişlerin ucu yazar ve siler. Yetki denetlemez.
export { beklenenTahsilatKaldir, beklenenTahsilatYaz } from './servis.ts';
// 4895: siparişe bağlı satış faturalarının net tutarı (iade düşülür, iptal sayılmaz); sipariş adedi bunun altına inmez.
export { siparisFaturalanani } from './sorgular.ts';
export type { BeklenenTahsilatYazimi } from './servis.ts';
// 911 b, 940 c: projeye bağlanan gider belgeleri ve seçicisi (tutar KDV hariç TL; FNS-48 yetkisi çağıranın ucundadır).
export { giderBelgeleri, giderBelgesiSecenekleri } from './servis.ts';
export type { GecerliGunlukFaiz } from './servis.ts';
// Kart 2238: kur alış/satış çifti ve türlü yıllık oran (kredi, mevduat, politika). Hangi kullanımın hangisini okuyacağı
// #paylasilan/sozlesme/finans.ts ORAN_KULLANIMLARI'ndadır; çift ya da oran yoksa null.
export { kurEskiHatasi } from './kurallar.ts';
export { kurCiftiGetir, kurCiftleri, oranGetir, oranlar } from './servis.ts';
export type { FaizTuru, GecerliOran, KurTuru } from './servis.ts';
export type { SatisSevkleriCozucusu, SatisSiparisleriCozucusu, SevkIsiOzetiCozucusu, SiparisFaturasi, SiparisOzetiCozucusu } from './servis.ts';
// Siparişin durumu ve müşterisi kablolamadan gelir (siparişler -> malzemeler -> finans döngüsü).
export const siparisOzetiCozucusu = (cozucu: SiparisOzetiCozucusu | null): void => siparisOzetiCozucusuKaydet(cozucu);
export const satisSiparisleriCozucusu = (cozucu: SatisSiparisleriCozucusu | null): void => satisSiparisleriCozucusuKaydet(cozucu);
export const sevkIsiOzetiCozucusu = (cozucu: SevkIsiOzetiCozucusu | null): void => sevkIsiOzetiCozucusuKaydet(cozucu);
export const firmaSevkiOzetiCozucusu = (cozucu: SevkIsiOzetiCozucusu | null): void => firmaSevkiOzetiCozucusuKaydet(cozucu);
export const satisSevkleriCozucusu = (cozucu: SatisSevkleriCozucusu | null): void => satisSevkleriCozucusuKaydet(cozucu);
export type { AvansAlacagiSonucu } from './servis.ts';
export type { BirimMaliyeti, GenelGiderOrani, AlisBelgesi, GiderBelgesi, GecerliFaiz, GecerliKur, SiparisAnahtari, SiparisOdemesi, SiparisPlani } from './servis.ts';
export type { MaliyetTuru } from './kurallar.ts';
// Tedarikçi olabilme kuralı firmanın sahibi musteri-tedarikci'dedir; finansın eski çağıranları için yeniden verilir.
export { tedarikciOlabilirMi } from '../musteri-tedarikci/disari.ts';
// Takvim (891): aralıktaki vergi beyan ve ödeme son günleri (genel kural, tutarsız). Yetki denetlemez; çağıran finans.oku'yu denetler.
export { takvimKayitlari } from './servis.ts';
// 1840 (karar 1839 a): satın almanın üç yollu eşleşme uyarısı için alış faturasının KDV hariç tutarı ve para birimi. Yalnız bu
// tutar çıkar; KDV, toplam, kalan ve öteki finans rakamları çıkmaz (FNS-48). Firmanın olmayan, gider olmayan ya da iptal
// edilmiş belgede null döner.
import type { Db } from '#cekirdek/db.ts';
import { belgeGetir } from './sorgular.ts';
export async function alisBelgesiEslesmeTutari(db: Db, belgeId: number, firmaId: number): Promise<{ tutar: string; paraBirimi: string } | null> {
  const b = await belgeGetir<{ yon: string; firmaId: number | null; durum: string; tutar: string; paraBirimi: string }>(db, belgeId);
  if (b === null || b.yon !== 'gider' || b.durum === 'iptal' || b.firmaId !== firmaId) return null;
  return { tutar: b.tutar, paraBirimi: b.paraBirimi };
}
export { malzemeKartiIzleri } from './sorgular.ts';
// 3675 D2: Logo faturasıyla eşleştirilecek finans faturaları (tutar KDV hariç, kdvTutari; yalnız okunur; FNS-48 yetkisi çağıranın ucundadır).
export { logoEslesmeBelgeleri, numarasizAlisBelgeleri } from './sorgular.ts';
export type { LogoEslesmeBelgesi } from './sorgular.ts';
// 2594 b (Mimar K1): genel gider bileşenlerinin başka modüllerdeki kaynakları kablolamada kaydedilir; finans onları ithal etmez.
export {
  dolayliPersonelCozucusuKaydet as dolayliPersonelCozucusu, emilmeyenDogrudanCozucusuKaydet as emilmeyenDogrudanCozucusu, genelGiderOraniCozucusuKaydet as genelGiderOraniCozucusu,
  projeMasrafiCozucusuKaydet as projeMasrafiCozucusu, stokCikisiCozucusuKaydet as stokCikisiCozucusu,
} from './genel-gider/servis.ts';
// 4947 madde 22: bütçenin birimleri İK departmanlarıdır; liste kablolamada bağlanır, finans İK'yı ithal etmez.
export { alimDagilimiCozucusuKaydet as alimDagilimiCozucusu } from './butce-raporu/alim-dagilimi.ts';
// Satın alma onayı bütçeyi aşan alımı buradan bulur; kilit, kalanı okumadan önce alınır.
export { alimButceleri, alimButceYili, alimKullanimi, type AlimButceleri, type AlimPayi } from './butce-raporu/alim-siniri.ts';
export { alimiButceKilitle } from './yil-butcesi/servis.ts';
export { yonetilenBirimCozucusuKaydet as yonetilenBirimCozucusu } from './butce-raporu/servis.ts';
export { birimCozucusuKaydet as butceBirimCozucusu } from './yil-butcesi/servis.ts';
// Tek bütçenin öteki okuyucuları: satın alma birimleri ve İK departmanı. Eski tutarını yazan modül önce `eskiTutarYazimi`nı çağırır.
export { eskiTutarKapali, eskiTutarKapaliYili, eskiTutarYazimi, onayIsiKaydet as butceOnayIsi, yilinAlimButcesi, yilinPersonelButcesi, type YilinButcesi } from './yil-butcesi/servis.ts';
// 4106 (a): Malzeme maliyetleri listesinin kartları ve rota bilgisi kablolamada bağlanır; finans malzemeler ve rotayı ithal etmez.
export { malzemeKartlariCozucusuKaydet as malzemeKartlariCozucusu } from './malzeme-maliyet/servis.ts';
export type { MalzemeKartlariCozucusu } from './malzeme-maliyet/servis.ts';
export type { MalzemeKarti } from './malzeme-maliyet/kurallar.ts';
export type { AylikTutarCozucusu, BelgeSiparisi, DolayliPersonelCozucusu, FaturaEslemesi, PersonelTutariCozucusu, GenelGiderOraniCozucusu, ProjeMasrafiCozucusu } from './genel-gider/servis.ts';
// 2642 b: fatura eşlemesi (satın alma) belgenin siparişini ve tutarını okur; kilit seçeneği aynı işlem içindir.
export { belgelerinSiparisleri } from './genel-gider/servis.ts';

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
