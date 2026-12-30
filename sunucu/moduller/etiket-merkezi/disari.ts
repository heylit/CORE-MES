import { yaziciAgiOku } from './ag.ts';

// Güvenlik Merkezi ayar denetimi (2164) yalnız doğrudan baskının açık olup olmadığını okur; adres aralığı modülden çıkmaz.
export function yaziciBaglantisiAcikMi(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return yaziciAgiOku(env) !== null;
}

// 3124 a: malzeme etiketinin GKK satırı Kalite Merkezi'nden kablolamayla bağlanır (mal kabul satırı kimliğiyle toplu; yetki denetlemez).
export { gkkOzetiCozucusuKaydet } from './gkk-ozeti.ts';

// 4596 M10: açılış paletinin etiketi basıldı mı; stok kablolamayla bağlar.
export { acilisBasilmisSatirlar } from './servis.ts';
// 4706: üretim lotunun malzeme kartı basıldı mı; stok kablolamayla bağlar.
export { kartiBasilmisLotlar } from './servis.ts';
// 5346 D5: terminaldeki hatalı parçaların etiketi bekliyor mu, basıldı mı; stok kablolamayla bağlar.
export { hataliParcaEtiketHalleri } from './servis.ts';
// 4711: hazırlık listesindeki "Kart basıldı" ve "Kartı bas"; üretim emirleri kablolamayla bağlar.
export { emirlerinMalzemeKartlari } from './servis.ts';
export type { GkkOzetiCozucusu } from './gkk-ozeti.ts';
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
