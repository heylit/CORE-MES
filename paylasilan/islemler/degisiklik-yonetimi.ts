// Her adım ayrı işlemdir (1122 a, 1126 a). Talebi açan kendi talebine kurul imzası veremez; hurda, rework, sapma, yedek ve MRB kodlu kararlar
// karar-ver ile değil mrb-karar ile verilir (1122 düzeltmesi).
// Kurul dört birimdir (4952): her birim kendi işlemiyle imzalar; ccb-karar yalnız yetkilisi olmayan birim adına, sistem yöneticisinindir.
// oku yalnız görecek roller içindir; adım işlemi olan zaten okur.
// ECN teyidi bölüm başına ayrı işlemdir (3832): bölümün teyidini o bölümün rolü verir; hangi rolün taşıdığı yetki matrisindedir.
// Konfigürasyonun ilk kilidi yayından ayrı işlemdir (3998 b): ECO'suz tek kayıt olduğu için yayın yetkisinden bağımsız verilebilir.
export const DEGISIKLIK_YONETIMI_ISLEMLERI = [
  'degisiklik-yonetimi.talep-ac', 'degisiklik-yonetimi.siniflandir', 'degisiklik-yonetimi.ccb-karar', 'degisiklik-yonetimi.musteri-onayi',
  'degisiklik-yonetimi.emir-ac', 'degisiklik-yonetimi.revizyon-hazirla', 'degisiklik-yonetimi.yayinla', 'degisiklik-yonetimi.karar-ver',
  'degisiklik-yonetimi.mrb-karar', 'degisiklik-yonetimi.fai-onayla', 'degisiklik-yonetimi.kapat',
  'degisiklik-yonetimi.ccb-kalite', 'degisiklik-yonetimi.ccb-planlama', 'degisiklik-yonetimi.ccb-uretim', 'degisiklik-yonetimi.ccb-tasarim',
  'degisiklik-yonetimi.ecn-teyit-uretim', 'degisiklik-yonetimi.ecn-teyit-kalite', 'degisiklik-yonetimi.ecn-teyit-takimhane',
  'degisiklik-yonetimi.ecn-teyit-satin-alma', 'degisiklik-yonetimi.ecn-teyit-depo', 'degisiklik-yonetimi.konfigurasyon-kilitle',
  'degisiklik-yonetimi.oku',
] as const;
