import { markalamaKapisi as degisiklikMarkalamaKapisi } from '../moduller/degisiklik-yonetimi/disari.ts';
import { markalamaEcoKapisiKaydet, markalamaEmirLotCozucusu, markalamaEmirSevkCozucusu, markalamaKaynakAdimCozucusu, markalamaOperasyonCozucusu, markalamaUretimGirisiKaydi, markalamaUretimGirisiKontrolu } from '../moduller/markalama/disari.ts';
import { yururlukteKaynakAdimlari, yururlukteOperasyonlar } from '../moduller/rota/disari.ts';
import { emirlerinSevkleri } from '../moduller/sevkiyat/disari.ts';
import { emirlerinTakipLotlari, uretimGirisiniKaydet, uretimGirisiniKontrolEt } from '../moduller/stok/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `markalama` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function markalamaBaglari(): Bag[] {
  return [
    bag('rota operasyonları -> markalama tanımı', markalamaOperasyonCozucusu, yururlukteOperasyonlar),
    bag('rota kaynak adımları -> markalama istasyonu operasyonları', markalamaKaynakAdimCozucusu, yururlukteKaynakAdimlari),
    bag('değişiklik ECO kapısı -> markalama tanımı yazımı', markalamaEcoKapisiKaydet, degisiklikMarkalamaKapisi),
    bag('stok emir lotları -> markalama takip listesi', markalamaEmirLotCozucusu, emirlerinTakipLotlari),
    bag('sevkiyat emir sevkleri -> markalanan malzemelerin sevki', markalamaEmirSevkCozucusu, emirlerinSevkleri),
    bag('stok üretim girişi kontrolü -> seri numarasıyla hurda', markalamaUretimGirisiKontrolu, uretimGirisiniKontrolEt),
    bag('stok üretim girişi kaydı -> seri numarasıyla hurda', markalamaUretimGirisiKaydi, uretimGirisiniKaydet),
  ];
}
