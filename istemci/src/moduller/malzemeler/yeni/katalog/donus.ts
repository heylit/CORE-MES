import type { Siralama } from '../../../../ortak/veri/liste-durumu.ts';
import type { FiltreSecimi } from './liste.ts';

// Katalogdan malzeme sayfasına geçerken liste durumu (arama, süzgeç, sıra, sayfa) burada bekler; sayfanın "Malzeme Kataloğu" geri
// bağlantısı katalogu aynı yerde açar (3839, Arayüz). Yalnız bellekte ve yalnız geri bağlantısıyla dönülünce kullanılır: menüden ya da
// başka sayfadan gelen katalog temiz açılır, sayfa yenilenince durum kaybolur.
export interface KatalogDurumu {
  ara: string;
  sec: FiltreSecimi;
  sayfa: number;
  siralama: Siralama | null;
}

let bekleyen: KatalogDurumu | null = null;
let donusIstendi = false;

export function katalogDurumunuSakla(d: KatalogDurumu): void {
  bekleyen = d;
  donusIstendi = false;
}

export function katalogaDonuluyor(): void {
  donusIstendi = true;
}

// Bir kez okunur: ikinci açılış temizdir.
export function katalogDurumunuAl(): KatalogDurumu | null {
  const d = donusIstendi ? bekleyen : null;
  bekleyen = null;
  donusIstendi = false;
  return d;
}
