import type { RolParcasi } from './tur.ts';

// Satın alma (`satin-alma`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const SATIN_ALMA: RolParcasi = {
  bakim: ['satin-alma.talep-ac', 'sayfa.taleplerim'],
  cam: ['satin-alma.talep-ac', 'sayfa.taleplerim'],
  depo: ['satin-alma.talep-ac', 'sayfa.taleplerim'],
  genel_mudur: [
    'satin-alma.oku', 'satin-alma.fiyat-oku', 'satin-alma.onayla', 'satin-alma.oneri-gonder', 'satin-alma.talep-ac', 'sayfa.satin-alma',
    'sayfa.taleplerim',
  ],
  genel_mudur_yardimcisi: [
    'satin-alma.oku', 'satin-alma.fiyat-oku', 'satin-alma.onayla', 'satin-alma.oneri-gonder', 'satin-alma.talep-ac', 'sayfa.satin-alma',
    'sayfa.taleplerim',
  ],
  idari_isler: ['satin-alma.talep-ac', 'sayfa.taleplerim'],
  insan_kaynaklari: ['satin-alma.talep-ac', 'sayfa.taleplerim'],
  kalite: ['satin-alma.talep-ac', 'sayfa.taleplerim', 'sayfa.tedarikci-degerlendirme'],
  mudur: [
    'satin-alma.oku', 'satin-alma.fiyat-oku', 'satin-alma.onayla', 'satin-alma.oneri-gonder', 'satin-alma.talep-ac', 'satin-alma.on-talep',
    'sayfa.satin-alma', 'sayfa.taleplerim',
  ],
  muhasebe_finans: ['satin-alma.fatura-bagla', 'satin-alma.oku', 'satin-alma.fiyat-oku', 'sayfa.satin-alma'],
  planlama_muduru: [
    'satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.on-talep', 'satin-alma.planlama-onayi', 'sayfa.satin-alma', 'sayfa.taleplerim',
  ],
  planlama_proje: ['satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.on-talep', 'sayfa.satin-alma', 'sayfa.taleplerim'],
  proses_muhendisi: ['satin-alma.talep-ac', 'sayfa.taleplerim'],
  satin_alma: [
    'satin-alma.ayar', 'satin-alma.fatura-bagla', 'satin-alma.oku', 'satin-alma.fiyat-oku', 'satin-alma.talep-ac', 'satin-alma.yaz',
    'satin-alma.on-talep', 'sayfa.satin-alma', 'sayfa.taleplerim',
  ],
  satin_alma_muduru: [
    'satin-alma.ayar', 'satin-alma.fatura-bagla', 'satin-alma.oku', 'satin-alma.fiyat-oku', 'satin-alma.onayla', 'satin-alma.oneri-gonder',
    'satin-alma.talep-ac', 'satin-alma.yaz', 'satin-alma.on-talep', 'sayfa.satin-alma', 'sayfa.taleplerim',
  ],
  takimhane_operatoru: ['satin-alma.talep-ac', 'sayfa.taleplerim'],
  uretim_muduru: ['satin-alma.talep-ac', 'sayfa.taleplerim'],
};
