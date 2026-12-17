import { makineOeeleri } from '../moduller/oee/disari.ts';
import { adimEtkinSureleriToplu, smartesEmriAc, smartesRotaAdimlari } from '../moduller/rota/disari.ts';
import { coreOeeCozucusuKaydet as smartesCoreOeeCozucusu, rotaAdimCozucusuKaydet, rotaSureCozucusuKaydet, smartesEmriAciciKaydet } from '../moduller/smartes/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `smartes` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function smartesBaglari(): Bag[] {
  return [
    // 2147: istasyona elle bildirim, o günkü istasyon atamasındaki kişilere (bildirim istasyonları ithal edemez: döngü).
    bag('makine OEE -> SmartES hesap karşılaştırması', smartesCoreOeeCozucusu, makineOeeleri),
    // 4529: süre gönderimi açıkken yenileme süresi rotadaki değişimdir.
    bag('rota adım süreleri -> SmartES süre gönderimi', rotaSureCozucusuKaydet, adimEtkinSureleriToplu),
    // 4531 D3: SmartES iş emri grubu kartın yürürlükteki rotasına bağlanır ve rotadan salt okunur emir olarak açılır.
    bag('rota adımları -> SmartES iş emri eşleştirmesi', rotaAdimCozucusuKaydet, smartesRotaAdimlari),
    bag('rotadan emir açma -> SmartES iş emri alımı', smartesEmriAciciKaydet, smartesEmriAc),
  ];
}
