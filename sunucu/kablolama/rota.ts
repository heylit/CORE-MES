import { ecoKapisi as degisiklikEcoKapisi } from '../moduller/degisiklik-yonetimi/disari.ts';
import * as receteRota from '../moduller/recete-rota/disari.ts';
import { araHalCozucusuKaydet as rotaAraHalCozucusu, ecoKapisiKaydet as rotaEcoKapisi, opNumaralariDizildiDinle as rotaOpNumaralariDizildiDinle } from '../moduller/rota/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `rota` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function rotaBaglari(): Bag[] {
  return [
    bag('ara hal çözücüsü -> rota önizlemesi', rotaAraHalCozucusu, receteRota.adimAraHalleri),
    bag('değişiklik ECO kapısı -> rota yürürlüğe alma', rotaEcoKapisi, degisiklikEcoKapisi),
    bag('rota OP numaraları dizildi -> reçete adım bağları', rotaOpNumaralariDizildiDinle, receteRota.opNumaralariDizildiYansit),
  ];
}
