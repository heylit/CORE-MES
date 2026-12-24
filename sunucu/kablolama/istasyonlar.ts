import type { Db } from '#cekirdek/db.ts';
import { acikIsOkuyucusuKaydet, istasyonAcildiDinle, istasyonSilinecekDinle, makineIsiOkuyucusuKaydet, makineSinyaliOkuyucusuKaydet } from '../moduller/istasyonlar/disari.ts';
import { smartesCalisanMakineler } from '../moduller/smartes/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import { calisanTezgahlar } from '../moduller/tezgah-baglantisi/disari.ts';
import { istasyonlarinAcikIsleri, makineIsDurumlari } from '../moduller/uretim-emirleri/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `istasyonlar` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function istasyonlarBaglari(): Bag[] {
  return [
    bag('istasyon açıldı -> stok konumu', istasyonAcildiDinle, stok.istasyonAcildiYansit),
    bag('istasyon silinecek -> kullanılmamış stok konumu', istasyonSilinecekDinle, stok.istasyonSilinecekYansit),
    bag('istasyonun açık işleri -> kapatma onayı', acikIsOkuyucusuKaydet, istasyonlarinAcikIsleri),
    bag('makinedeki iş -> ana sayfada makinenin canlı durumu', makineIsiOkuyucusuKaydet, makineIsDurumlari),
    bag('tezgâh ve SmartES sinyali -> ana sayfada makinenin canlı durumu', makineSinyaliOkuyucusuKaydet, typeof calisanTezgahlar === 'function' && typeof smartesCalisanMakineler === 'function'
      ? async (db: Db, simdi: Date) => [...await calisanTezgahlar(db, simdi), ...await smartesCalisanMakineler(db, simdi)] : undefined),
  ];
}
