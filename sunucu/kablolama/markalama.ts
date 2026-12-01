import { markalamaKapisi as degisiklikMarkalamaKapisi } from '../moduller/degisiklik-yonetimi/disari.ts';
import { markalamaEcoKapisiKaydet, markalamaKaynakAdimCozucusu, markalamaOperasyonCozucusu } from '../moduller/markalama/disari.ts';
import { yururlukteKaynakAdimlari, yururlukteOperasyonlar } from '../moduller/rota/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `markalama` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function markalamaBaglari(): Bag[] {
  return [
    bag('rota operasyonları -> markalama tanımı', markalamaOperasyonCozucusu, yururlukteOperasyonlar),
    bag('rota kaynak adımları -> markalama istasyonu operasyonları', markalamaKaynakAdimCozucusu, yururlukteKaynakAdimlari),
    bag('değişiklik ECO kapısı -> markalama tanımı yazımı', markalamaEcoKapisiKaydet, degisiklikMarkalamaKapisi),
  ];
}
