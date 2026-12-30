import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { MuayeneVeAql, OrtakFormBasligi } from './yeni/ayarlar/KaliteAyarlari.tsx';

// Kalite Merkezi'nin ayarları yalnız Sistem Ayarları > Kalite'dedir (5364). Ekran kalite kayıtlarının akışını okur: kalite sayfasını
// göremeyen ayar yazarında hata yerine hiç görünmez.
export const ayarEkranlari: AyarEkrani[] = [
  { anahtar: 'kalite-ortak-baslik', baslik: 'Kalite Merkezi', simge: 'clipboard-check', sira: 40, islem: 'ayarlar.yaz', ayrica: 'kalite-merkezi.oku', ekran: OrtakFormBasligi },
  { anahtar: 'kalite-aql', baslik: 'Kalite Merkezi', simge: 'clipboard-check', sira: 41, islem: 'ayarlar.yaz', ayrica: 'kalite-merkezi.oku', ekran: MuayeneVeAql },
];
