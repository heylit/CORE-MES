// Rolü seçen şablon sayısı (4692): ekrandan rol silme sorar. Yetki denetlemez; yalnız sayı döner.
export { roluSecenSablonSayisi } from './sorgular.ts';

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';

// 4886 D4a: yönetim belgeleri formların bölümlerini kullanır ve numarayı formlarla paylaşır. Yetki denetlemez: çağıran uç denetler.
export { bolumler as formBolumleri, formNumarasiVarMi } from './sorgular.ts';
export { belgeNumaralariKaydet, numaraKilidiAl } from './numara-ortakligi.ts';
export type { BelgeNumaralari } from './numara-ortakligi.ts';
