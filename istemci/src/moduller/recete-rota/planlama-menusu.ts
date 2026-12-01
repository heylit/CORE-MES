import type { IkinciMenuTanimi } from '#paylasilan/sayfa-tanimi.ts';

// Planlama plan modülünün sayfasıdır (658 b). Anahtar planlama görünümünün kimliğidir; eski `/recete-rota/<anahtar>` bağlantıları
// Planlama'ya yönlenir (rotalar.tsx).
export const PLANLAMA_ANAHTARLARI: readonly string[] = [
  'kokpit', 'plan', 'veri', 'studio', 'kanban', 'ysiparis', 'maliyet', 'giderler', 'kapasite', 'mesaiplan', 'fasonplan', 'malzplan', 'terminler', 'denge', 'yillik', 'ufuk', 'sevkiyat',
];
// Kapasite sayfasının bölümleridir (3038): menüde ayrı madde değiller, eski adresleri yine Planlama'ya yönlenir.
export const KAPASITE_BOLUM_ANAHTARLARI: readonly string[] = ['mesaiplan', 'fasonplan', 'yillik', 'ufuk'];

// Planlama sayfalarını görme işlemi; yönetici, müdür ve planlamadadır (195 a, 663 a).
export const PLANLAMA_ISLEMI = 'plan.planlama-oku';

// Maliyet ve kâr gösteren planlama sayfaları birim maliyet okumasını da ister: planlama rolü maliyet görmez (200 a), 195 a bunu korur.
export const MALIYET_ISLEMI = 'finans.maliyet-oku';
export const MALIYET_ANAHTARLARI: readonly string[] = ['maliyet', 'giderler', 'denge'];

// İkinci menü önerisi (Aşama 1): menü paylasilan/sayfalar/recete-rota.ts'dedir (çekirdek şeridi); test ikisinin aynı olduğunu denetler.
export const ONERILEN_IKINCI_MENU = {
  kok: '/recete-rota',
  baslik: 'Reçete ve Rota',
  simge: 'tool',
  cerceveli: true,
  gruplar: [
    { baslik: 'Reçete ve Rota', maddeler: [
      { anahtar: 'orders', baslik: 'Üretim emirleri', yol: '/recete-rota', simge: 'list', islem: 'sayfa.recete-rota' },
      { anahtar: 'schema', baslik: 'Ürün ve rotalar', yol: '/recete-rota/schema', simge: 'layers', islem: 'sayfa.recete-rota' },
      { anahtar: 'sureler', baslik: 'Süreler', yol: '/recete-rota/sureler', simge: 'clock', islem: 'sayfa.recete-rota' },
      { anahtar: 'sartnameler', baslik: 'Şartname ve talimatlar', yol: '/recete-rota/sartnameler', simge: 'clipboard-check', islem: 'sayfa.recete-rota' },
      { anahtar: 'rota-sablonlari', baslik: 'Rota şablonları', yol: '/recete-rota/rota-sablonlari', simge: 'route', islem: 'sayfa.recete-rota' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
