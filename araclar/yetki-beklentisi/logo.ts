import type { RolParcasi } from './tur.ts';

// Logo (`logo`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const LOGO: RolParcasi = {
  cam: ['sayfa.logo-gecisi'],
  depo: ['sayfa.logo-gecisi', 'logo.irsaliye-oku', 'sayfa.logo-irsaliyeleri'],
  genel_mudur: ['sayfa.logo-gecisi'],
  genel_mudur_yardimcisi: ['sayfa.logo-gecisi'],
  kalite: ['sayfa.logo-gecisi'],
  mudur: ['sayfa.logo-gecisi'],
  muhasebe_finans: ['logo.giden-oku', 'logo.irsaliye-oku', 'sayfa.logo-irsaliyeleri'],
  planlama_muduru: ['sayfa.logo-gecisi'],
  planlama_proje: ['sayfa.logo-gecisi'],
  satin_alma: ['logo.giden-oku', 'sayfa.logo-gecisi', 'logo.irsaliye-oku', 'sayfa.logo-irsaliyeleri'],
  satin_alma_muduru: ['logo.giden-oku', 'logo.siparis-duzelt', 'sayfa.logo-gecisi', 'logo.irsaliye-oku', 'sayfa.logo-irsaliyeleri'],
  sevkiyat: ['logo.irsaliye-oku', 'sayfa.logo-irsaliyeleri'],
};
