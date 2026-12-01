import { parcaninNcProgramKunyeleri } from '../moduller/proses/disari.ts';
import { ncProgramCozucusuKaydet as tezgahNcProgramCozucusu } from '../moduller/tezgah-baglantisi/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `tezgah-baglantisi` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function tezgahBaglantisiBaglari(): Bag[] {
  return [
    // 4128: deneme sayımında program eşleşmesi parçanın Proses'teki NC programlarıyla (tezgah-baglantisi prosesi ithal edemez: kat).
    bag('parça NC programları -> tezgâh deneme program eşleşmesi', tezgahNcProgramCozucusu, parcaninNcProgramKunyeleri),
  ];
}
