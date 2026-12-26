// Seçim sayıları 0'dan başlar ve o anki adaylara göre katlanır: dizi kısalınca kalan adımlar yine geçerli bir kayda düşer.
export type Secim = readonly number[];

export const kat = <T>(liste: readonly T[], n: number | undefined): T | null => (liste.length === 0 ? null : liste[(n ?? 0) % liste.length] ?? null);
export const eleman = (s: Secim, i: number): number => s[i] ?? 0;
export const metin = (n: number): string => String(n);

// Adet seçimi: en sık tamamı ve yarısı, sonra sınırlar (bir, bir eksik, bir fazla).
export function adetSec(ust: number, n: number): number {
  const u = Math.max(1, Math.floor(ust));
  return Math.max(1, [u, Math.ceil(u / 2), 1, u - 1, u, Math.ceil(u / 3), u + 1][n % 7] ?? u);
}
