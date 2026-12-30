import * as sevkiyat from '../moduller/sevkiyat/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `sevkiyat` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function sevkiyatBaglari(): Bag[] {
  return [
    bag('fason sevki -> stok', sevkiyat.fasonSevkiDinle, stok.fasonSevkiYansit),
    bag('ürün sevki -> stok', sevkiyat.urunSevkiDinle, stok.urunSevkiYansit),
    bag('ürün kaleminden çıkan adet -> sevkiyat', sevkiyat.cikanAdetCozucusuKaydet, stok.kalemdenCikanAdet),
    bag('fasona giden miktar -> sipariş birimi', sevkiyat.siparisKarsiligiCozucusuKaydet, stok.gonderiminSiparisKarsiligi),
    bag('sevkin lotları -> sevk formu', sevkiyat.sevkLotuCozucusuKaydet, stok.sevkKalemlerininLotlari),
    bag('parti lotu -> sevk formu', sevkiyat.partiLotuCozucusuKaydet, stok.partiGirisZamanlari),
    bag('lot no -> sevkiyat adres araması', sevkiyat.lotEmriCozucusuKaydet, stok.lotunEmri),
  ];
}
