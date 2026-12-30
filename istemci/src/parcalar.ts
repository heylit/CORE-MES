import { lazy } from 'react';
import { kartSatiriKaynagiKur } from './moduller/satin-alma/merkez/kart-satirlari.ts';
import { kartAyrintiSatirlari, MALZEME_LOGO_PARCALARI } from './moduller/malzemeler/disari.ts';
import { FIRMA_LOGO_PARCALARI, firmaParcalariniKur } from './moduller/musteri-tedarikci/disari.ts';
import { KALITE_FIRMA_PARCALARI } from './moduller/kalite-merkezi/disari.ts';
import { SATIN_ALMA_FIRMA_PARCALARI } from './moduller/satin-alma/firma-sekmeleri/parcalar.ts';
import { firmaLogoParcalariniKur } from './ortak/arayuz/firma-logo-yuvasi.tsx';
import { malzemeLogoParcalariniKur } from './ortak/arayuz/malzeme-logo-yuvasi.tsx';
import { devreyeFisiParcalariniKur } from './ortak/arayuz/devreye-fisleri-yuvasi.tsx';
import { emirMuayeneleriniKur } from './ortak/arayuz/emir-muayeneleri-yuvasi.tsx';
import { reworkGonderDugmesiniKur } from './ortak/arayuz/rework-gonder-yuvasi.tsx';
import { bakilacakIslerListesiniKur } from './ortak/arayuz/bakilacak-isler-yuvasi.tsx';
import { kurulImzasiEkraniniKur } from './ortak/arayuz/kurul-imzasi-yuvasi.tsx';
import { uretimGirisiEkraniniKur } from './ortak/arayuz/uretim-girisi-yuvasi.tsx';

// Bir modülün başka modüle çizdirdiği parçalar burada bağlanır (modüller birbirini ithal etmez, kat kuralı). İlk çizimden önce çağrılır;
// uygulama ve gösterim çerçevesi aynı kurulumla açılır.
export function parcalariKur(): void {
  // 4463: seçicilerin Logo bölümü malzemelerden gelir.
  malzemeLogoParcalariniKur(MALZEME_LOGO_PARCALARI);
  // 4515: firma aramalarının Logo satırları müşteri-tedarikçiden gelir.
  firmaLogoParcalariniKur(FIRMA_LOGO_PARCALARI);
  // 4524: tedarikçi bilgisi tek firma kartında; Kalite Merkezi ve Satın alma sekme ve sütunu tek çağrıda kurar (ikinci çağrı ilkini ezer).
  firmaParcalariniKur(KALITE_FIRMA_PARCALARI, SATIN_ALMA_FIRMA_PARCALARI);
  // 4770: Üretim akışı > Üretim girişi stoktan gelir; yalnız açılınca iner.
  uretimGirisiEkraniniKur(lazy(() => import('./moduller/stok/uretim-girisi/UretimGirisi.tsx').then((m) => ({ default: m.UretimGirisi }))));
  // 4760 D4: emrin Fişler sekmesindeki devreye alma fişleri de stoktan gelir.
  devreyeFisiParcalariniKur({
    Fisler: lazy(() => import('./moduller/stok/DevreyeFisleri.tsx').then((m) => ({ default: m.DevreyeFisleri }))),
    DuzeltPenceresi: lazy(() => import('./moduller/stok/DevreyeFisleri.tsx').then((m) => ({ default: m.DevreyeDuzeltPenceresi }))),
  });
  // 4877: Onaylar'dan açılan hatalı parça kurul imzası Kalite Merkezi'nden gelir.
  kurulImzasiEkraniniKur(lazy(() => import('./moduller/kalite-merkezi/yeni/kurul/OnaydanKurul.tsx').then((m) => ({ default: m.OnaydanKurul }))));
  // 5349: Kalite Merkezi'nde kararı verilmiş parçayı rework istasyonuna yollayan düğme stoktan gelir.
  reworkGonderDugmesiniKur(lazy(() => import('./moduller/stok/ReworkeGonder.tsx').then((m) => ({ default: m.ReworkeGonder }))));
  // 5515: Kalite Merkezi > İşler > Bakılacak işler listesi stoktan gelir.
  bakilacakIslerListesiniKur(lazy(() => import('./moduller/stok/BakilacakIsler.tsx').then((m) => ({ default: m.BakilacakIsler }))));
  // 5526: sevkiyat işinin ayrıntısındaki kaynağında muayene kararları Üretim Emirleri'nden gelir.
  emirMuayeneleriniKur(lazy(() => import('./moduller/uretim-emirleri/EmrinMuayeneleri.tsx').then((m) => ({ default: m.EmrinMuayeneleri }))));
  kartSatiriKaynagiKur(kartAyrintiSatirlari);
}
