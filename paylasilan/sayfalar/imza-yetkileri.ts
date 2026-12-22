import type { SayfaTanimi } from '../sayfa-tanimi.ts';

// 4674: imza ve onay yetkileri. Bilgi sayfasıdır, veri yetkisi vermez. Ana menüde kendi satırı yoktur: Onaylar ve Vekaletler'in
// maddesidir (sayfalar/bildirim.ts); bu kısa adres oraya yönlenir. Sayfa işlemi göçle bütün rollere verildi.
export const IMZA_YETKILERI_SAYFALARI = [
  { yol: '/imza-yetkileri', islem: 'sayfa.imza-yetkileri', baslik: 'İmza yetkileri', simge: 'clipboard-check', grup: 'Yönetim', sira: 4, menudeGizli: true },
] as const satisfies readonly SayfaTanimi[];
