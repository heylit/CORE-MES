import type { SayfaTanimi } from '../sayfa-tanimi.ts';

export const KUYRUK_SAYFALARI = [
  // Ayrı ekranı yok: işlem Üretim Hazırlık > Plan Kuyruğu'nu salt okunur açar. Rol satırları ve cihaz profilleri bu işlemi taşıdığı
  // için sayfa kayıtta kalır, menüde görünmez; adres yer imleri için Plan Kuyruğu'na gider.
  { yol: '/kuyruk', islem: 'sayfa.kuyruk', baslik: 'Plan Kuyruğu (salt okunur)', simge: 'layers', grup: 'Üretim', sira: 30, menudeGizli: true },
] as const satisfies readonly SayfaTanimi[];
