import { ayarDegistiDinle } from '../moduller/ayarlar/disari.ts';
import * as sevkiyat from '../moduller/sevkiyat/disari.ts';
import { aktarimAcilisiniYaz, ayarGonderimTetigi as smartesAyarTetigi, eslenmemisKisiDenetle } from '../moduller/smartes/disari.ts';
import { parcaSahibiAyariDegisti } from '../moduller/stok/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `ayarlar` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function ayarlarBaglari(): Bag[] {
  return [
    bag('ayar değişti -> sevkiyat fabrika noktası', ayarDegistiDinle, sevkiyat.ayarDegistiYansit),
    // 4651: SmartES ayarı değişince bekleyen iş emirleri hemen denenir.
    bag('ayar değişti -> SmartES gönderim tetiği', ayarDegistiDinle, smartesAyarTetigi),
    // 4676: SmartES'in yedek kişisi yalnız etkin kişi olabilir; ret ayar yazmasını geri alır.
    bag('ayar değişti -> SmartES yedek kişi denetimi', ayarDegistiDinle, eslenmemisKisiDenetle),
    // 4874: aktarım, ayarın açıldığı andan sonra başlayan hiçbir satırı kaçırmaz.
    bag('ayar değişti -> SmartES aktarım açılışı', ayarDegistiDinle, aktarimAcilisiniYaz),
    // 5247: ayar kapatılınca kayıt o anda durur, gece işi beklenmez.
    bag('ayar değişti -> parça sahibi kaydı', ayarDegistiDinle, parcaSahibiAyariDegisti),
  ];
}
