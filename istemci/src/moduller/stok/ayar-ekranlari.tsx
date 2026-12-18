import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { Ayarlar } from './Ayarlar.tsx';
import { LogoAmbarlari } from './LogoAmbarlari.tsx';

// 4604: Stok ayarları (raf gözü kodu, harita eşlemesi) yalnız Sistem Ayarları'ndadır; işlemler eski Ayarlar sekmesiyle aynı. Bölümün
// Logo ambarı Bağlantılar > Logo'da açılır (anahtar 'logo': kabuk onu Logo alt sekmesine koyar).
export const ayarEkranlari: AyarEkrani[] = [
  { anahtar: 'stok', baslik: 'Stok', simge: 'tool', sira: 30, islem: 'stok.harita-yaz', veya: ['stok.raf-yaz', 'stok.konum-yaz', 'stok.malzeme-ayari'], ekran: Ayarlar },
  { anahtar: 'logo', baslik: 'Stok', simge: 'tool', sira: 31, islem: 'stok.harita-yaz', bolum: 'baglanti', ekran: LogoAmbarlari },
];
