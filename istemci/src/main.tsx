import { lazy, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ortak/tasarim/tokens.css';
import './ortak/tasarim/fonts.css';
import './ortak/tasarim/temel.css';
import { kartSatiriKaynagiKur } from './moduller/satin-alma/merkez/kart-satirlari.ts';
import { kartAyrintiSatirlari, MALZEME_LOGO_PARCALARI } from './moduller/malzemeler/disari.ts';
import { FIRMA_LOGO_PARCALARI, firmaParcalariniKur } from './moduller/musteri-tedarikci/disari.ts';
import { KALITE_FIRMA_PARCALARI } from './moduller/kalite-merkezi/disari.ts';
import { SATIN_ALMA_FIRMA_PARCALARI } from './moduller/satin-alma/firma-sekmeleri/parcalar.ts';
import { App } from './App.tsx';
import { HataSiniri } from './ortak/arayuz/HataSiniri.tsx';
import { firmaLogoParcalariniKur } from './ortak/arayuz/firma-logo-yuvasi.tsx';
import { malzemeLogoParcalariniKur } from './ortak/arayuz/malzeme-logo-yuvasi.tsx';
import { devreyeFisiParcalariniKur } from './ortak/arayuz/devreye-fisleri-yuvasi.tsx';
import { uretimGirisiEkraniniKur } from './ortak/arayuz/uretim-girisi-yuvasi.tsx';
import { servisCalisaniKaydet } from './ortak/pwa/kayit.ts';
import { cihazNabziniBaslat } from './ortak/veri/cihaz-nabzi.ts';
import { ekranHatasiDinleyicisiniKur } from './ortak/veri/ekran-hatasi.ts';

// 4463: seçicilerin Logo bölümü malzemelerden gelir; seçiciyi kullanan modüller malzemeleri ithal etmez (kat kuralı). İlk çizimden önce kurulur.
malzemeLogoParcalariniKur(MALZEME_LOGO_PARCALARI);
// 4515: firma aramalarının Logo satırları müşteri-tedarikçiden gelir (aynı kat kuralı).
firmaLogoParcalariniKur(FIRMA_LOGO_PARCALARI);
// 4524: tedarikçi bilgisi tek firma kartında; Kalite Merkezi (ve D1-D2'de Satın alma) sekme ve sütunu tek çağrıda kurar (ikinci çağrı ilkini ezer).
firmaParcalariniKur(KALITE_FIRMA_PARCALARI, SATIN_ALMA_FIRMA_PARCALARI);
// 4770: Üretim akışı > Üretim girişi stoktan gelir (aynı kat kuralı); yalnız açılınca iner.
uretimGirisiEkraniniKur(lazy(() => import('./moduller/stok/uretim-girisi/UretimGirisi.tsx').then((m) => ({ default: m.UretimGirisi }))));
// 4760 D4: emrin Fişler sekmesindeki devreye alma fişleri de stoktan gelir (aynı kat kuralı).
devreyeFisiParcalariniKur({
  Fisler: lazy(() => import('./moduller/stok/DevreyeFisleri.tsx').then((m) => ({ default: m.DevreyeFisleri }))),
  DuzeltPenceresi: lazy(() => import('./moduller/stok/DevreyeFisleri.tsx').then((m) => ({ default: m.DevreyeDuzeltPenceresi }))),
});

const kok = document.getElementById('kok');
if (!kok) throw new Error('#kok bulunamadı');
// Kabuğun kendisi düşerse beyaz sayfa yerine hata ve Yeniden dene görünür; ekran hataları kabuğun içinde kalır (App.tsx).
createRoot(kok).render(
  <StrictMode>
    <HataSiniri mesaj="Uygulama açılırken bir hata oluştu"><App /></HataSiniri>
  </StrictMode>,
);
// Kayıt ilk çizimi geciktirmesin diye sayfa yüklendikten sonra yapılır.
window.addEventListener('load', () => { servisCalisaniKaydet(); });
kartSatiriKaynagiKur(kartAyrintiSatirlari);
cihazNabziniBaslat();
ekranHatasiDinleyicisiniKur();
