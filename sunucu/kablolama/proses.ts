import { prosesKapisi as degisiklikProsesKapisi } from '../moduller/degisiklik-yonetimi/disari.ts';
import { prosesEcoKapisiKaydet } from '../moduller/proses/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `proses` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function prosesBaglari(): Bag[] {
  return [
    bag('değişiklik ECO kapısı -> NC onayı ve PFMEA yayını', prosesEcoKapisiKaydet, degisiklikProsesKapisi),
  ];
}
