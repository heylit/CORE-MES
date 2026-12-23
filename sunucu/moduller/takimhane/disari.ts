export { takimKoduMu } from './kurallar.ts';
// 3651: canlı plan penceresi plan modülündedir (üst kat); bağı kablolama.ts kurar.
export { canliPlanOkuyucusuKaydet as canliPlanOkuyucusu } from './aparat.ts';
export type { CanliPlanOkuyucusu } from './aparat.ts';
// Takım önerisi (4409): Proses'e kablolama ile bağlanır; ön rotada takımın yalnız kodu, adı, çapı ve raftaki adedi görünür. Yetki denetlemez;
// çağıran kendi okuma işlemini ister ve öteki alanları cevaba koymaz.
export { onerilecekTakimlar } from './servis.ts';
