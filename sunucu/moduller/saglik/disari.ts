// Güvenlik Merkezi koruma durumu yedeği sağlık uyarısıyla aynı kaynaktan ve aynı eşikle okur.
export { yedekUyarisi, type YedekBilgisi } from './kurallar.ts';
export { surecYedegi } from './servis.ts';
// Güvenlik Merkezi sunucu durumu kartı diski aynı ölçüm ve aynı "az yer" eşiğiyle gösterir.
export { diskDurumu } from './kurallar.ts';
export { diskOku, type DiskOlcusu } from './servis.ts';
// Geri yükleme denemesinin kayıt dosyası ve satır biçimi (1670): araç yazar, sağlık okur.
export { DENEME_KAYDI_DOSYASI, denemeSatiri } from './kurallar.ts';
// Güvenlik Merkezi ayar denetimi geri yükleme denemesini aynı eşik ve metinle sınıflar (2164).
export { denemeUyarisi } from './kurallar.ts';
// Şifreli dış kopya kaydının dosya adı ve satır biçimi (2290, 2282b): araç yazar, sağlık okur.
export { DIS_KOPYA_KAYDI_DOSYASI, disKopyaSatiri } from './kurallar.ts';
export type { DisKopyaKaydi } from '#paylasilan/sozlesme/saglik.ts';

// Sistem Merkezi menüsündeki Bakım ve Testler sayıları (5110).
export { bakimSayisi } from './bakim-sayisi.ts';
export { testSayisi } from './test-sayisi.ts';
export { stokUyusmazligiOkuyucusuKaydet, stokUyusmazligiSayisiOkuyucusuKaydet } from './sorun/stok-uyusmazligi.ts';

// Önceki kapanışın kaydı (kart 3668): kablolama.ts açılış kancası olarak kaydeder.
export { kapanmaAcilisKancasi } from './kapanma.ts';
// Sorunlar (5110): çekirdeğin bildirdiği hatalar kuyruğa girer, kapanışta bekleyen yazılır.
// Kurulum paketi içerdiği commit'leri bu dosyada taşır: araç yazar, sorun kaydı okur.
export { COMMIT_LISTESI_DOSYASI, commitListesiCoz } from './sorun/kurallar.ts';
// Test robotunun sonucu paketle gelir: araç yazar, Testler ekranı okur.
export { ROBOT_SONUCU_DOSYASI, robotSonucuCoz } from './robot-sonucu.ts';
export { acikSorunSayisi, isHatasiniKuyrugaEkle, sayiUyusmazliginiKuyrugaEkle, sorunKapanisKancasi, sunucuHatasiniKuyrugaEkle } from './sorun/servis.ts';

// Şu an ve dış bağlantılar ekranının okumaları (3668 B): başka modüllerin durumunu `kablolama.ts` bu kayıtlarla bağlar.
export { oturumSayisiOkuyucusuKaydet, planHesapOkuyucusuKaydet } from './su-an.ts';
export { logoBaglantiOkuyucusuKaydet, smartesBaglantiOkuyucusuKaydet, yaziciBaglantiOkuyucusuKaydet } from './dis-baglanti.ts';
