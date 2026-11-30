import type { RolParcasi } from './tur.ts';

// Fabrika haritası (`atolye`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 3165 a: atolye.yaz beş eyleme bölündü; eski işlem ayrı kartla kalkana dek satırda kalır.
export const ATOLYE: RolParcasi = {
  cam: ['sayfa.atolye'],
  depo: ['sayfa.atolye'],
  genel_mudur: ['sayfa.atolye'],
  genel_mudur_yardimcisi: ['sayfa.atolye'],
  kalite: ['sayfa.atolye'],
  mudur: ['sayfa.atolye'],
  planlama_muduru: [
    'atolye.yaz', 'atolye.salon-yaz', 'atolye.fabrika-yaz', 'atolye.kroki-yaz', 'atolye.model-yaz', 'atolye.kalem-yaz', 'sayfa.atolye',
  ],
  planlama_proje: [
    'atolye.yaz', 'atolye.salon-yaz', 'atolye.fabrika-yaz', 'atolye.kroki-yaz', 'atolye.model-yaz', 'atolye.kalem-yaz', 'sayfa.atolye',
  ],
  uretim_muduru: ['sayfa.atolye'],
};
