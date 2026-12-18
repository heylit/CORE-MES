import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { Ayarlar } from './Ayarlar.tsx';

// 4604: Stok ayarları (raf gözü kodu, bölüm deposu, Logo ambarı) yalnız Sistem Ayarları'ndadır; işlemler eski Ayarlar sekmesiyle aynı.
export const ayarEkranlari: AyarEkrani[] = [{ anahtar: 'stok', baslik: 'Stok', simge: 'tool', sira: 30, islem: 'stok.harita-yaz', veya: ['stok.raf-yaz', 'stok.konum-yaz', 'stok.malzeme-ayari'], ekran: Ayarlar }];
