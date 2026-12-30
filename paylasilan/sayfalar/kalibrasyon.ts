import type { SayfaTanimi } from '../sayfa-tanimi.ts';

// Ölçü aletleri Kalite Merkezi'nin bölümüdür (5679, paylasilan/sayfalar/kalite-merkezi.ts). Sayfa menüde yoktur; işlemi, kayıtlı
// bildirimlerin ve yer imlerinin adresi için durur ve rotası oraya yönlendirir.
export const KALIBRASYON_SAYFALARI = [
  { yol: '/kalibrasyon', islem: 'sayfa.kalibrasyon', baslik: 'Ölçü Aletleri', simge: 'ruler', grup: 'Kalite', sira: 10, menudeGizli: true },
] as const satisfies readonly SayfaTanimi[];
