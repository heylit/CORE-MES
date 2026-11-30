import type { RolParcasi } from './tur.ts';

// İdari işler (`idari-isler`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const IDARI_ISLER: RolParcasi = {
  bakim: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  cam: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  depo: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  genel_mudur: ['idari-isler.arac-talebi-ac', 'idari-isler.oku', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  genel_mudur_yardimcisi: ['idari-isler.arac-talebi-ac', 'idari-isler.oku', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  guvenlik_gorevlisi: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  idari_isler: [
    'idari-isler.arac-talebi-ac', 'idari-isler.filo-yaz', 'idari-isler.kontrol-yaz', 'idari-isler.oku', 'idari-isler.talep-ac',
    'idari-isler.talep-yonet', 'idari-isler.yemek-yaz', 'idari-isler.zimmet-yaz', 'sayfa.idari-isler',
  ],
  insan_kaynaklari: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  kalite: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  markalama_gorevlisi: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  mudur: ['idari-isler.arac-talebi-ac', 'idari-isler.oku', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  muhasebe_finans: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  operator: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  planlama_muduru: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  planlama_proje: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  proses_muhendisi: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  satin_alma: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  satin_alma_muduru: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  satis: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  sevkiyat: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  uretim_muduru: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
  vardiya_sorumlusu: ['idari-isler.arac-talebi-ac', 'idari-isler.talep-ac', 'sayfa.idari-isler'],
};
