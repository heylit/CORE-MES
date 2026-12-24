// Zod taşımaz: istemci değer olarak ithal eder (eslint.config.js `ZODSUZ`).
export const PLAKA_GECERSIZ = 'Plaka "34 ABC 123" biçiminde olmalı.';

// IDR-20: plaka il kodu (01-81), 1-3 harf ve 2-5 rakamdır; boşluksuz ya da küçük harfle yazılan plaka "34 ABC 123" biçimine çevrilir.
export function plakaBicimle(metin: string): string | null {
  const sade = metin.replace(/[\s-]+/g, '').toUpperCase();
  const p = /^(\d{2})([A-Z]{1,3})(\d{2,5})$/.exec(sade);
  if (p === null) return null;
  const il = Number(p[1]);
  if (il < 1 || il > 81) return null;
  return `${p[1]} ${p[2]} ${p[3]}`;
}
