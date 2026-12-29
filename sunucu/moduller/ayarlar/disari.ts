export { numaraAl, sabitNumara, siradakiNumara, sistemAyariOku, type NumaraIstegi } from './servis.ts';
// Bildirim e-postası şablonda açıksa kurum logosunu gömer (kart 3435-2 logo a); bağ sunucu/kablolama.ts'te.
export { kurumLogosuOku } from './servis.ts';
// 3399 a: kendi firmalarımızın kodu; proje, malzeme, teklif ve sipariş seçimi buradan doğrular.
export { firmaKoduListesi, firmaKoduSecenekleri, firmaKoduSecimi, firmaKoduVarMi, varsayilanFirmaKodu } from './servis.ts';
// Modül kendi ayarını kendi ekranından değiştirir (Fabrika Haritası kroki saydamlığı, 2122-5 a).
export { modulAyariDegistir, type AyarKaynagi } from './servis.ts';
// Modül kendi ayarlarını son değiştireniyle gösterir (Planlama ayarları sayfası, 3561).
export { ayarSonlari, type AyarSonu } from './servis.ts';
// 2133-4 a: fabrika ayarı değişince sevkiyat fabrika noktasını açar ya da günceller; bağ sunucu/kablolama.ts'te.
export { ayarDegistiDinle, type AyarDegistiDinleyicisi, type AyarDegistiOlayi } from './ayar-olaylari.ts';
// Paket üretici (araclar/paket-yap.ts) biçimi buradan alır; doğrulayan kodla aynı kaynak.
export { AZAMI_DEGISIKLIK, AZAMI_DEGISIKLIK_METNI, PAKET_IMLECI, paketBasliginiCoz, ortakAnahtar } from './kurallar.ts';
// Güncelleyici (araclar/guncelleyici.ts) istek, sonuç ve çalışan sürüm dosyalarını ve geri gitme kuralını buradan alır (kart #1210).
export {
  CALISAN_SURUM_DOSYASI, GUNCELLEYICI_DOSYASI, SURUMLER_KLASORU, UYGULAMA_HATASI_EN_UZUN, UYGULAMA_ISTEGI_DOSYASI,
  UYGULAMA_GECMISI_DOSYASI, UYGULAMA_REDDI_ILETISI, UYGULAMA_SONUCU_DOSYASI, UYGULANIYOR_DOSYASI,
  calisanSurumSemasi, guncelleyiciSemasi, surumEtiketi, uygulamaIstegiSemasi, uygulamaReddi, uygulamaSonucuSemasi,
  type CalisanSurum, type GecmisKaydi, type UygulamaIstegi, type UygulamaReddi, type UygulamaSonucu,
} from './kurallar.ts';
export { saklananPaketiDogrula } from './guncelleme.ts';
// Güvenlik Merkezi koruma durumu güncelleme imzasının kurulu olup olmadığını buradan okur.
export { guncellemeKanaliDurumu } from './guncelleme.ts';
// Sağlık ayrıntısı çalışan yayının adını buradan okur (1565 c).
export { calisanYayinOku } from './guncelleme.ts';
// Güvenlik Merkezi ayar denetimi çalışan yayını ve paket taramasını buradan okur (2164).
export { calisanPaketiOku, type CalisanPaketBilgisi } from './guncelleme.ts';
// Güncelleyici kurmadan önce aynı yedeği alır (kart #1205 kodu).
export { yedekAl, yedekOrtamiOku, yedekSifreliMi, yedekSifresiniCoz, yedekYeriniDenetle, type YedekOrtami } from './yedek.ts';
// Güncelleyici yedek klasörünü veritabanısız buradan okur (kart #1205 eki).
export { YEDEK_DIZINI_DOSYASI, yedekDizini } from './yedek-dizini.ts';
// Sağlık ayrıntısı yedek klasörünün boş yerini ölçer; geçerli klasör (ayar ya da ortam) tek yerden okunur.
export { yedekOrtaminiKur } from './yedek-dizini.ts';
// Sağlık uyarısı "yedek alınmadı"yı Sistem Ayarları'nın yedek listesiyle aynı kaynaktan okur.
export { yedekleriListele } from './yedek.ts';
// Komut satırı talimat medyasını aynalar ve aynadan geri yükler (1004 a, 1005 a).
export {
  MEDYA_AYNA_KLASORU, dosyasiOlmayanlar, medyaAynala, medyaDiziniOku, medyaGeriYukle, type MedyaAynaSonucu, type MedyaGeriYuklemeSonucu,
} from './medya-yedek.ts';
// Deneme işaretli kayıt kimlikleri: sahibi modül listesinden gizler (3395 madde 2).
export { denemeIsaretiKalkmaAni, denemeIsaretiniDevret, denemeIsaretliKimlikler } from './veri-temizleme.ts';
