// Başka modül ekranlarının ithal edebildiği tek dosya.

// 542 a, 546 a: Satın Alma menüsünün malzeme satın alma planı ve fason planı sayfaları. Özellik almazlar; veriyi kendileri okur
// (GET /plan/planlama-calismasi/satin-alma), salt okunurdur.
export { SatinAlmaFasonPlani, SatinAlmaMalzemePlani } from './planlama/satin-alma/SatinAlmaPlanlari.tsx';

// 933 a: Projeler ekranının "Plan" sekmesi. Projeyi okuyan görür; veriyi kendisi okur (GET /plan/projeler/:projeId/plan-gerceklesen), salt okunurdur.
export { ProjePlani } from './proje/ProjePlani.tsx';

// 4620 D7d1 (8 a): MRP satırının serbest stok revizyon notu (farklı revizyon sayılmadı, bilinmeyen sayıldı); emrin MRP fişi de aynı metni yazar.
export { fasondanNotlari, lotNotlari, serbestNotlari } from './mrp/kurallar.ts';
export { MrpNotlu } from './mrp/MrpNotlu.tsx';
