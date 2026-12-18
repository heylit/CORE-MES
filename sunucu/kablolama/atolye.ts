import * as atolye from '../moduller/atolye/disari.ts';
import * as cncKurulum from '../moduller/cnc-kurulum/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `atolye` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function atolyeBaglari(): Bag[] {
  return [
    bag('makine 3B görünümü -> atölye', atolye.makineModelTuruCozucusu, cncKurulum.makineModelTurleri),
    bag('depoda stoklu malzemeler -> atölye 3B modeli', atolye.depoMalzemeCozucusu, stok.haritaStokluMalzemeleri),
    bag('raf silme engeli (malzeme, açık iş) -> atölye', atolye.rafSilmeEngeliCozucusu, stok.gozSilmeEngelleri),
    bag('bölüm açıldı -> stok deposu', atolye.bolumAcildiDinle, stok.bolumAcildiYansit),
    bag('harita kaydı -> stok konumları', atolye.haritaKaydedildiDinle, stok.haritaKaydiYansit),
  ];
}
