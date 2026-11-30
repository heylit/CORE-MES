import type { RolParcasi } from './tur.ts';

// Müşteri ve tedarikçi portalı (`portal`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const PORTAL: RolParcasi = {
  genel_mudur: ['portal.finans', 'portal.kalite', 'portal.oku', 'portal.satinalma', 'portal.satis', 'portal.yaz', 'sayfa.portal'],
  genel_mudur_yardimcisi: ['portal.finans', 'portal.kalite', 'portal.oku', 'portal.satinalma', 'portal.satis', 'portal.yaz', 'sayfa.portal'],
  kalite: ['portal.kalite', 'portal.oku', 'portal.yaz', 'sayfa.portal'],
  mudur: ['portal.finans', 'portal.kalite', 'portal.oku', 'portal.satinalma', 'portal.satis', 'portal.yaz', 'sayfa.portal'],
  muhasebe_finans: ['portal.finans', 'portal.oku', 'portal.yaz', 'sayfa.portal'],
  planlama_muduru: ['portal.oku', 'sayfa.portal'],
  planlama_proje: ['portal.oku', 'sayfa.portal'],
  satin_alma: ['portal.oku', 'portal.satinalma', 'portal.yaz', 'sayfa.portal'],
  satin_alma_muduru: ['portal.oku', 'portal.satinalma', 'portal.yaz', 'sayfa.portal'],
  satis: ['portal.oku', 'portal.satis', 'portal.yaz', 'sayfa.portal'],
  sevkiyat: ['portal.oku', 'portal.yaz', 'sayfa.portal'],
};
