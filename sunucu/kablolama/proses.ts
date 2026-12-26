import { belgeKapisi, ncOnayiDustu } from '../moduller/degisiklik-yonetimi/disari.ts';
import { ncOnayiDusunceDinle, prosesEcoKapisiKaydet, takimOkuyucusuKaydet } from '../moduller/proses/disari.ts';
import { onerilecekTakimlar } from '../moduller/takimhane/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `proses` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function prosesBaglari(): Bag[] {
  return [
    bag('değişiklik ECO kapısı -> NC onayı ve PFMEA yayını', prosesEcoKapisiKaydet, belgeKapisi),
    bag('onayı düşen NC programı -> değişiklik yürürlük kaydı', ncOnayiDusunceDinle, ncOnayiDustu),
    bag('takımhane kartları -> takım önerisi', takimOkuyucusuKaydet, onerilecekTakimlar),
  ];
}
