import type { RolParcasi } from './tur.ts';

// Finans ve muhasebe (`finans`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const FINANS: RolParcasi = {
  genel_mudur: ['finans.butce-onayla', 'finans.onay', 'finans.maliyet-oku', 'finans.oku', 'sayfa.finans'],
  genel_mudur_yardimcisi: ['finans.maliyet-oku', 'finans.oku', 'sayfa.finans'],
  mudur: ['finans.onay', 'finans.maliyet-oku', 'finans.oku', 'sayfa.finans'],
  muhasebe_finans: [
    'finans.beyan-yaz', 'finans.butce-yaz', 'finans.kur-yaz', 'finans.maliyet-oku', 'finans.oku', 'finans.yaz', 'finans.yonet', 'finans.iptal', 'finans.cek-yonet',
    'finans.hesap-yonet', 'finans.oran-yaz', 'finans.sabit-kiymet', 'finans.maliyet-yaz', 'finans.duzenli-odeme', 'sayfa.finans',
  ],
  planlama_muduru: ['sayfa.finans'],
  planlama_proje: ['sayfa.finans'],
  satin_alma: ['finans.kur-yaz', 'sayfa.finans'],
  satin_alma_muduru: ['finans.kur-yaz', 'sayfa.finans'],
};
