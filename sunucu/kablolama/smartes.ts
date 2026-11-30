import { makineOeeleri } from '../moduller/oee/disari.ts';
import { coreOeeCozucusuKaydet as smartesCoreOeeCozucusu } from '../moduller/smartes/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `smartes` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function smartesBaglari(): Bag[] {
  return [
    // 2147: istasyona elle bildirim, o günkü istasyon atamasındaki kişilere (bildirim istasyonları ithal edemez: döngü).
    bag('makine OEE -> SmartES hesap karşılaştırması', smartesCoreOeeCozucusu, makineOeeleri),
  ];
}
