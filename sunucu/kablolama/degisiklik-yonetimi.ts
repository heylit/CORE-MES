import { kontrolPlaniCozucusuKaydet as degisiklikKontrolPlaniCozucusu, markalamaCozucusuKaydet as degisiklikMarkalamaCozucusu, ncProgramCozucusuKaydet as degisiklikNcProgramCozucusu, pfmeaYayinCozucusuKaydet as degisiklikPfmeaYayinCozucusu } from '../moduller/degisiklik-yonetimi/disari.ts';
import { stokEtkisiOkuyucusuKaydet as degisiklikStokEtkisiOkuyucusu, stokKarariIsleyicisiKaydet as degisiklikStokKarariIsleyicisi } from '../moduller/degisiklik-yonetimi/disari.ts';
import { seriOzetiCozucusuKaydet as degisiklikSeriOzetiCozucusu } from '../moduller/degisiklik-yonetimi/disari.ts';
import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import { emirSeriOzetleri, parcaninMarkalamaTanimlari } from '../moduller/markalama/disari.ts';
import { parcaninNcProgramKunyeleri, parcaninPfmeaYayinlari } from '../moduller/proses/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `degisiklik-yonetimi` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function degisiklikYonetimiBaglari(): Bag[] {
  return [
    bag('proses NC programları -> değişiklik konfigürasyonu', degisiklikNcProgramCozucusu, parcaninNcProgramKunyeleri),
    bag('proses PFMEA yayınları -> değişiklik konfigürasyonu', degisiklikPfmeaYayinCozucusu, parcaninPfmeaYayinlari),
    bag('kalite kontrol planı yayınları -> değişiklik konfigürasyonu', degisiklikKontrolPlaniCozucusu, kaliteMerkezi.parcaninKontrolPlaniSurumleri),
    bag('markalama tanım sürümleri -> değişiklik konfigürasyonu', degisiklikMarkalamaCozucusu, parcaninMarkalamaTanimlari),
    bag('markalama serileri -> ECO kapanış kanıtı', degisiklikSeriOzetiCozucusu, emirSeriOzetleri),
    bag('değişiklik emrinin stok kararı -> kalite uygunsuzluğu', degisiklikStokKarariIsleyicisi, kaliteMerkezi.degisiklikKarariniIsle),
    bag('kalite uygunsuzluğu -> değişiklik emrindeki stok etkisi', degisiklikStokEtkisiOkuyucusu, kaliteMerkezi.degisiklikStokEtkileri),
  ];
}
