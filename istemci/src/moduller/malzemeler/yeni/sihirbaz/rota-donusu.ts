import type { Taslak } from './durum.ts';

// 4352: Reçete ve Rota'nın "YM kartı oluştur" düğmesi Malzeme Ekle'yi `?tur=yarimamul&ad&op&mamul&donus` ile açar.
// Dönüş yalnız uygulama içi Reçete ve Rota adresidir: yol parçaları yalnız küçük harf, rakam ve tire, böylece başka site ("//",
// "http:"), üst klasör ("..") ya da ters bölü yolda geçemez.
const ROTA_ADRESI = /^\/recete-rota(?:\/[a-z0-9-]+)*(?:\?[^#\s]*)?$/;
export const rotayaDonus = (donus: string | null): string | null => (donus !== null && ROTA_ADRESI.test(donus) ? donus : null);
export const donusAdresi = (donus: string, kod: string): string => `${donus}${donus.includes('?') ? '&' : '?'}ciktiKod=${encodeURIComponent(kod)}`;

// Önden doldurma yalnız yarı mamul taslağında; kullanıcı her alanı değiştirebilir. Boş parametre alanı doldurmaz. Ad sınırını
// (200) sunucu denetler; uzun ad kayıtta alan iletisiyle döner.
export function ymOnDolgu(d: Taslak, arama: URLSearchParams): void {
  if (d.tur !== 'yarimamul') return;
  const al = (k: string): string | null => { const v = arama.get(k)?.trim(); return v ? v : null; };
  const ad = al('ad');
  const op = al('op');
  const mamul = al('mamul');
  d.g = { ...d.g, ...(ad ? { ad } : {}), ...(op ? { cikisOp: op } : {}), ...(mamul ? { mamul } : {}) };
}
