import type { RolParcasi } from './tur.ts';

// Üretim emirleri (`uretim-emirleri`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 3165 a: uretim-emirleri.yaz sekiz eyleme bölündü (3207 a); eski işlem ayrı kartla kalkana dek satırda kalır.
// 3337-2 a: refakat kartı okutulmadan gerekçeyle iş başlatma.
// 4248 madde 3 a: üretim akışında elle üretim girişi ve düzeltmesi, adım yazabilen her rolde.
// 4213 karar 3: Üretim Terminali başlatma ve bitirme kurallarının kipi (üretim müdürü; yönetici bayraklı).
export const URETIM_EMIRLERI: RolParcasi = {
  cam: ['sayfa.adim-durumu', 'sayfa.uretim-emirleri'],
  depo: ['uretim-emirleri.fason'],
  genel_mudur: [
    'sayfa.adim-durumu', 'sayfa.uretim-emirleri', 'uretim-emirleri.adim-durumu-yaz', 'uretim-emirleri.fason', 'uretim-emirleri.hazirlik-muaf',
    'uretim-emirleri.kapanis-oku', 'uretim-emirleri.kapanis-onay', 'uretim-emirleri.yaz', 'uretim-emirleri.emir-ac', 'uretim-emirleri.duzenle',
    'uretim-emirleri.adim-yaz', 'uretim-emirleri.bol-birlestir', 'uretim-emirleri.plana-al', 'uretim-emirleri.beklet', 'uretim-emirleri.iptal',
    'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.uretim-ekle',
  ],
  genel_mudur_yardimcisi: [
    'sayfa.adim-durumu', 'sayfa.uretim-emirleri', 'uretim-emirleri.adim-durumu-yaz', 'uretim-emirleri.fason', 'uretim-emirleri.hazirlik-muaf',
    'uretim-emirleri.kapanis-oku', 'uretim-emirleri.kapanis-onay', 'uretim-emirleri.yaz', 'uretim-emirleri.emir-ac', 'uretim-emirleri.duzenle',
    'uretim-emirleri.adim-yaz', 'uretim-emirleri.bol-birlestir', 'uretim-emirleri.plana-al', 'uretim-emirleri.beklet', 'uretim-emirleri.iptal',
    'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.uretim-ekle',
  ],
  kalite: ['sayfa.adim-durumu', 'sayfa.uretim-emirleri', 'uretim-emirleri.kapanis-kalite', 'uretim-emirleri.kapanis-oku'],
  mudur: [
    'uretim-emirleri.kartsiz-baslat', 'sayfa.adim-durumu', 'sayfa.uretim-emirleri', 'uretim-emirleri.adim-durumu-yaz', 'uretim-emirleri.fason',
    'uretim-emirleri.hazirlik-muaf', 'uretim-emirleri.kapanis-oku', 'uretim-emirleri.kapanis-onay', 'uretim-emirleri.yaz', 'uretim-emirleri.emir-ac',
    'uretim-emirleri.duzenle', 'uretim-emirleri.adim-yaz', 'uretim-emirleri.bol-birlestir', 'uretim-emirleri.plana-al', 'uretim-emirleri.beklet',
    'uretim-emirleri.iptal', 'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.uretim-ekle',
  ],
  muhasebe_finans: ['sayfa.adim-durumu', 'sayfa.uretim-emirleri'],
  operator: ['uretim-emirleri.ara-istasyon'],
  planlama_muduru: [
    'sayfa.adim-durumu', 'sayfa.uretim-emirleri', 'uretim-emirleri.adim-durumu-yaz', 'uretim-emirleri.fason', 'uretim-emirleri.hazirlik-muaf',
    'uretim-emirleri.kapanis-oku', 'uretim-emirleri.kapanis-onay', 'uretim-emirleri.yaz', 'uretim-emirleri.emir-ac', 'uretim-emirleri.duzenle',
    'uretim-emirleri.adim-yaz', 'uretim-emirleri.bol-birlestir', 'uretim-emirleri.plana-al', 'uretim-emirleri.beklet', 'uretim-emirleri.iptal',
    'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.uretim-ekle',
  ],
  planlama_proje: [
    'sayfa.adim-durumu', 'sayfa.uretim-emirleri', 'uretim-emirleri.adim-durumu-yaz', 'uretim-emirleri.fason', 'uretim-emirleri.kapanis-oku',
    'uretim-emirleri.yaz', 'uretim-emirleri.emir-ac', 'uretim-emirleri.duzenle', 'uretim-emirleri.adim-yaz', 'uretim-emirleri.bol-birlestir',
    'uretim-emirleri.plana-al', 'uretim-emirleri.beklet', 'uretim-emirleri.iptal', 'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.uretim-ekle',
  ],
  proses_muhendisi: ['sayfa.adim-durumu', 'sayfa.uretim-emirleri'],
  satin_alma: ['uretim-emirleri.fason'],
  satin_alma_muduru: ['uretim-emirleri.fason'],
  uretim_muduru: [
    'sayfa.adim-durumu', 'sayfa.uretim-emirleri', 'uretim-emirleri.adim-durumu-yaz', 'uretim-emirleri.ara-istasyon', 'uretim-emirleri.fason',
    'uretim-emirleri.hazirlik-muaf', 'uretim-emirleri.kapanis-oku', 'uretim-emirleri.kapanis-onay', 'uretim-emirleri.sayim-duzelt',
    'uretim-emirleri.yaz', 'uretim-emirleri.emir-ac', 'uretim-emirleri.duzenle', 'uretim-emirleri.adim-yaz', 'uretim-emirleri.bol-birlestir',
    'uretim-emirleri.plana-al', 'uretim-emirleri.beklet', 'uretim-emirleri.iptal', 'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.kartsiz-baslat',
    'uretim-emirleri.hazirlik-ayar', 'uretim-emirleri.terminal-kural', 'uretim-emirleri.uretim-ekle',
  ],
  vardiya_sorumlusu: ['uretim-emirleri.ara-istasyon', 'uretim-emirleri.sayim-duzelt'],
};
