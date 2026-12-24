// Takvim (3448): toplantılar takvimde görünür; kişi kendi toplantısını, `toplantilar.oku` hepsini görür.
export { takvimKayitlari } from './servis.ts';
// 4973: toplantı görevi bitince ya da yeniden açılınca aksiyon izler (kablolama/projeler.ts).
export { aksiyonuGoreveEsitle } from './servis.ts';
// 3842 a: girdi bloğu için Kalite Merkezi özeti ters yönde bağlanır (kablolama).
export { kaliteOzetiCozucusuKaydet } from './girdiler.ts';
// 3904-3: RFQ sayfası RFQ'ya bağlı toplantıları okuyana göre listeler (RFQ yazarıyla uzlaşı).
export { rfqToplantilari } from './servis.ts';
// 4184-3: Çizim Merkezi kök revizyonunun üstünde toplantı işaretleri (salt okunur katman); kablolamada kaydolur.
export { cizimdekiToplantiKatmanlari } from './cizim-katmani.ts';
// 4612 a: silinen teklifin projesi toplantıya bağlıysa arşive gitmez (kablolama/projeler.ts).
export { projeyeBagliToplantiVarMi } from './sorgular.ts';
