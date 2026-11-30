import type { RolParcasi } from './tur.ts';

// Personel (`kisiler`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const KISILER: RolParcasi = {
  genel_mudur: ['kisiler.oku', 'sayfa.personel'],
  genel_mudur_yardimcisi: ['kisiler.oku', 'sayfa.personel'],
  idari_isler: ['kisiler.oku', 'sayfa.personel'],
  insan_kaynaklari: ['kisiler.oku', 'kisiler.yaz', 'sayfa.personel'],
  mudur: ['kisiler.oku', 'sayfa.personel'],
  planlama_muduru: ['kisiler.oku', 'sayfa.personel'],
  planlama_proje: ['kisiler.oku'],
  satin_alma_muduru: ['kisiler.oku', 'sayfa.personel'],
  uretim_muduru: ['kisiler.raci-yaz', 'kisiler.oku', 'sayfa.personel'],
};
