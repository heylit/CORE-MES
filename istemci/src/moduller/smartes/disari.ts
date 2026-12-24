// Başka modül ekranlarının ithal edebildiği tek dosya.
// 4556: Üretim Emirleri'nin "SmartES'te eksik" sekmesi; sayı aynı sorgudan, senkron kapalıysa null (sekme yok).
export { SmartesEksikTablosu, smartesEksikSayisi, useSmartesEksik } from './EksikEmirler.tsx';
// 4760: emrin Kayıtlar sekmesindeki devreye alma izi.
export { DevreyeKayitlari } from './DevreyeKayitlari.tsx';
// 4850: emri CORE'a devralma komutları ve izi.
export { YonetimKayitlari, useSmartesDevri } from './SmartesDevri.tsx';
