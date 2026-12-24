// Rolü seçen şablon sayısı (4692): ekrandan rol silme sorar. Yetki denetlemez; yalnız sayı döner.
export { roluSecenSablonSayisi } from './sorgular.ts';

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
