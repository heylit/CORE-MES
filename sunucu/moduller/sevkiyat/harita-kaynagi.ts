import { fileURLToPath } from 'node:url';
import { haritaDiziniOku } from '#cekirdek/ayar.ts';
import { dosyadanHaritaKaynagi } from './servis.ts';

// Depodaki Ankara paketi varsayılandır ki `git pull` sonrası `.env` gerekmesin; başka bölge için değişken paketin yerini alır.
export const DEPODAKI_PAKET = fileURLToPath(new URL('./harita-paketi/', import.meta.url));
export const haritaKaynagi = dosyadanHaritaKaynagi(haritaDiziniOku() ?? DEPODAKI_PAKET);
