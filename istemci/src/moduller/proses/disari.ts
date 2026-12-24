// Başka modül ekranlarının ithal edebildiği tek dosya. 4181 b: Proses menüsündeki kontrol planı sayfası Kalite Merkezi'nindir (kayıt orada);
// parça listesi, PFMEA önbellek anahtarları ve PFMEA yapısındaki makine buradan okunur.
export { anahtarlar as prosesAnahtarlari } from './anahtarlar.ts';
export { makineHaritasi, sinifTonu } from './kontrol-plani.ts';
export { PfmeaListesi } from './PfmeaListesi.tsx';
export { adrestekiParca, KONTROL_PLANI_YOLU, PFMEA_YOLU, SARTNAMELER_YOLU, SOP_YOLU } from './yollar.ts';
// 4209 A: Parça SOP'si sayfası; Reçete ve Rota talimat düzenleyicisini vererek kaydeder.
export { SopSayfasi, type TalimatYazici } from './SopSayfasi.tsx';
// Şartname ve talimatlar Tanımlar maddesinin sekmesidir, ekranı Reçete ve Rota'nındır.
export { TanimSayfasi } from './TanimSayfasi.tsx';
// PfmeaListesi'nin biçimi Proses'in stil dosyasındadır; listeyi başka modülde açan da aynı görünümü alır.
import './proses.css';
