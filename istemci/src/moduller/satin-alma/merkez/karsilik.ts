import { hedefKuru, hedefKurYokNedeni, liveRate } from './calc.ts';
import { COMMITTED } from './constants.ts';
import type { Currency, PurchaseRequest, Settings } from './tipler.ts';
import { money, nfx } from './util.ts';

/** Tutarın yanında parantez içinde yazan öteki para. `secili` TRY ise kendiliğinden: TL tutarda dolar, dövizde TL. */
export interface Karsilik { secili: Currency; kuru: (c: Currency) => number | null; notu: (c: Currency) => string; /** Karşılık bu kararın sabit kuruyla değil güncel kurla yazılıyor. */ yaklasik: (c: Currency) => boolean }
export function karsilik(r: PurchaseRequest, secili: Currency, set: Settings): Karsilik {
  // Onay bekleyen kararda yalnız teklif paralarının kuru sabittir; ötekinin karşılığı bilgi içindir, güncel kurla yazılır.
  const guncel = (c: Currency) => (COMMITTED.includes(r.status) ? null : liveRate(c, set));
  const kuru = (c: Currency) => hedefKuru(r, c, set) ?? guncel(c);
  const yaklasik = (c: Currency) => hedefKuru(r, c, set) === null;
  return { secili, kuru, yaklasik, notu: (c) => { const k = kuru(c); return k === null ? hedefKurYokNedeni(r) : `1 ${c} = ${nfx.format(k)} TL${hedefKuru(r, c, set) === null ? ', güncel kur' : ''}`; } };
}
/** Kutu ve özette kuruş yalnız küçük tutarda yazar; tam tutar ipucunda ve teklif formundadır. */
export const kisaPara = (n: number, c: Currency): string => money(n, c, Math.abs(n) < 100 ? 2 : 0);
export const karsiBirim = (kendi: Currency, secili: Currency): Currency => (secili !== kendi ? secili : kendi === 'TRY' ? 'USD' : 'TRY');
/** TL tutarın öteki paradaki yazısı, küçük tutar dışında kuruşsuz; kur yoksa null, uydurma sayı yazılmaz. */
export function karsiTutar(tl: number, kendi: Currency, k: Karsilik): { metin: string; not: string } | null {
  // Seçilen paranın kuru yoksa kendiliğinden olana dönülür.
  const c = [karsiBirim(kendi, k.secili), karsiBirim(kendi, 'TRY')].find((x) => k.kuru(x) !== null), kur = c === undefined ? null : k.kuru(c);
  return c === undefined || kur === null ? null : { metin: `${k.yaklasik(c) ? '≈ ' : ''}${kisaPara(tl / kur, c)}`, not: k.notu(kendi === 'TRY' ? c : kendi) };
}
/** Karar toplamı TL'dir ve kuruşsuz yazar. */
export const toplamMetni = (tl: number, k: Karsilik): string => { const o = karsiTutar(tl, 'TRY', k); return `${money(tl, 'TRY', 0)}${o ? ` (${o.metin})` : ''}`; };
