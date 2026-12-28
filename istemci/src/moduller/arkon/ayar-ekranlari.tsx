import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { ArkonAyarBolumu } from './yeni/ArkonYeni.tsx';
import { UretimKurallari } from './yeni/ayarlar/TerminalKurallari.tsx';

// Üretim Hazırlık > Ayarlar menü maddesiyle aynı işlem (paylasilan/sayfalar/arkon.ts ARKON_IKINCI_MENU 'ayarlar') ve aynı kartlar.
export const ayarEkranlari: AyarEkrani[] = [
  { anahtar: 'uretim-kurallari', baslik: 'Üretim kuralları', simge: 'cube', sira: 49, islem: 'sayfa.arkon', ekran: UretimKurallari },
  { anahtar: 'arkon', baslik: 'Üretim', simge: 'cube', sira: 50, islem: 'sayfa.arkon', ekran: ArkonAyarBolumu },
];
