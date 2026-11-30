import type { RolParcasi } from './tur.ts';

// Değişiklik yönetimi (`degisiklik-yonetimi`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const DEGISIKLIK_YONETIMI: RolParcasi = {
  proses_muhendisi: [
    'degisiklik-yonetimi.konfigurasyon-kilitle', 'degisiklik-yonetimi.revizyon-hazirla', 'degisiklik-yonetimi.talep-ac', 'sayfa.degisiklik-yonetimi',
  ],
};
