import type { RolParcasi } from './tur.ts';

// Değişiklik yönetimi (`degisiklik-yonetimi`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// Kurulun dört birimi (4952): Kalite; Planlama Müdürü ile Planlama ve Proje; Üretim Müdürü; Tasarım. Müdürler yalnız okur.
export const DEGISIKLIK_YONETIMI: RolParcasi = {
  cam: ['degisiklik-yonetimi.talep-ac', 'sayfa.degisiklik-yonetimi'],
  depo: ['degisiklik-yonetimi.ecn-teyit-depo', 'sayfa.degisiklik-yonetimi'],
  genel_mudur: ['degisiklik-yonetimi.oku', 'sayfa.degisiklik-yonetimi'],
  genel_mudur_yardimcisi: ['degisiklik-yonetimi.oku', 'sayfa.degisiklik-yonetimi'],
  kalite: [
    'degisiklik-yonetimi.ccb-kalite', 'degisiklik-yonetimi.ecn-teyit-kalite', 'degisiklik-yonetimi.fai-onayla',
    'degisiklik-yonetimi.kapat', 'degisiklik-yonetimi.mrb-karar', 'degisiklik-yonetimi.talep-ac',
    'sayfa.degisiklik-yonetimi',
  ],
  mudur: ['degisiklik-yonetimi.oku', 'sayfa.degisiklik-yonetimi'],
  planlama_muduru: [
    'degisiklik-yonetimi.ccb-planlama', 'degisiklik-yonetimi.karar-ver', 'degisiklik-yonetimi.musteri-onayi',
    'degisiklik-yonetimi.talep-ac', 'degisiklik-yonetimi.yayinla', 'sayfa.degisiklik-yonetimi',
  ],
  planlama_proje: [
    'degisiklik-yonetimi.ccb-planlama', 'degisiklik-yonetimi.emir-ac', 'degisiklik-yonetimi.musteri-onayi',
    'degisiklik-yonetimi.revizyon-hazirla', 'degisiklik-yonetimi.siniflandir', 'degisiklik-yonetimi.talep-ac',
    'sayfa.degisiklik-yonetimi',
  ],
  proses_muhendisi: [
    'degisiklik-yonetimi.emir-ac', 'degisiklik-yonetimi.konfigurasyon-kilitle', 'degisiklik-yonetimi.revizyon-hazirla',
    'degisiklik-yonetimi.siniflandir', 'degisiklik-yonetimi.talep-ac', 'sayfa.degisiklik-yonetimi',
  ],
  satin_alma: ['degisiklik-yonetimi.ecn-teyit-satin-alma', 'sayfa.degisiklik-yonetimi'],
  takimhane_operatoru: ['degisiklik-yonetimi.ecn-teyit-takimhane', 'sayfa.degisiklik-yonetimi'],
  tasarim: ['degisiklik-yonetimi.ccb-tasarim', 'sayfa.degisiklik-yonetimi'],
  uretim_muduru: ['degisiklik-yonetimi.ccb-uretim', 'degisiklik-yonetimi.ecn-teyit-uretim', 'sayfa.degisiklik-yonetimi'],
};
