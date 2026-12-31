import type { Db } from '#cekirdek/db.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import { firmaKayitKaynagi } from './servis.ts';

// Başka modüller (finans, satın alma, stok, sevkiyat, projeler, rota, üretim emirleri, Logo, portal) firmayı buradan alır.
// Fonksiyonlar çağıranın db'sini kullanır, transaction açmaz ve yetki denetlemez (denetim çağıran modülün ucundadır).
export {
  fasonFirmalari, firmaAdlari, firmaAdSirasi, firmaKisaltmasi, firmaLogoKodlari, firmaAra, logoCarisiOlanFirmalar, firmaDurumuDegistir, firmaKonumlari, firmaNoKoddan, firmaOzeti, firmaOzetleri, firmaVarMi, musteriSiniflari, tumFirmalar,
} from './servis.ts';
export type { DefterEki, FirmaKonumu, FirmaOzeti } from './servis.ts';
// 4707: dışarıda işi olan firmaların harita kaydı (tek sorgu); koordinatı göstermek için musteri-tedarikci.oku çağıranda denetlenir.
export { haritaFirmalari } from './servis.ts';
// 4668: Üretim akışında seçilen işaretsiz tedarikçiyi fason işaretler; yetki (musteri-tedarikci.yaz) çağıranın ucunda.
export { firmayiFasonIsaretle } from './servis.ts';
// 2133-1 b: firma ya da adresi yazılınca sevkiyat noktasını açar ya da günceller; bağ sunucu/kablolama.ts'te.
export { firmaDegistiDinle } from './firma-olaylari.ts';
export type { FirmaDegistiDinleyicisi, FirmaDegistiOlayi } from './firma-olaylari.ts';
// Tedarikçi karnesi (1259 c): satın alma ve Kalite Merkezi olayı kendi transaction'ında iter; teklif kıyası karneyi okur.
export { karneOlayiYaz, karneOzetleri } from './servis.ts';
// 5579: hatalı parça oranının adetleri Kalite Merkezi'nden; sunucu/kablolama bağlar. Oranı Kalite Merkezi de buradan okur.
export { lotAdediCozucusuKaydet, tedarikciHataliParcalari } from './servis.ts';
export type { LotAdediCozucusu } from './servis.ts';
// Kart 1474: geri alınan teslimin olayı kalkar; plan ve malzeme planlaması tedarikçi gecikmesini buradan okur.
export { karneOlayiKaldir, teslimGecikmeleri } from './servis.ts';
export type { TeslimGecikmesi } from './servis.ts';
export type { GecikmeOzeti } from './kurallar.ts';
export type { FirmaDurumu } from './kurallar.ts';
export { musteriOlabilirMi, tedarikciOlabilirMi } from './kurallar.ts';
export { ORNEK_FIRMA_ANAHTARLARI, ornekFirmaNo } from './ornek-veri.ts';
export type { OrnekFirmaAnahtari } from './ornek-veri.ts';

// Ctrl K genel araması (sözleşme 1233): çekirdek bu adı bulur ve yetkiyi kaynağı çağırmadan önce denetler.
export const kayitAramaKaynaklari: readonly KayitAramaKaynagi<Db>[] = [firmaKayitKaynagi];
// 2118: Logo cari araması ve tek cari okuması ters yöndedir (logo bu modülü ithal eder); sunucu/kablolama.ts bağlar.
export { firmaPasifEngeliKaydet, logoCariAynasiKaydet, logoCariCrmKaydet, logoCariCozuculeriKaydet, logoCrmCozucusuKaydet } from './servis.ts';
export type { LogoCrmKodCozucusu } from './servis.ts';
export type { LogoCariAramaCozucusu, LogoCariOkumaCozucusu, LogoCariSonucu } from './servis.ts';
export type { LogoCariBilgisi } from './kurallar.ts';

// 4466: kategori ağacı çözücüsü (malzemeler kablolamada bağlar) ve satın alma önerisi için firma kategorileri (yalnız tür|kod; yetki denetlemez).
export { firmaKategoriAnahtarlari, kategoriAgaciCozucusuKaydet } from './servis.ts';
export type { KategoriAgaciCozucusu } from './servis.ts';

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
