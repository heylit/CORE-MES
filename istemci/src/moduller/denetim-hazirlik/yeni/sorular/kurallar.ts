import type { DenetimBelgesi } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import type { Soru } from '#paylasilan/sozlesme/denetim-sorulari.ts';
import { tsvCoz } from '../../../../ortak/arayuz/index.ts';

// Soru taslağının formdaki hâli ve Excel'den yapıştırma. Sınırlar sözleşmedekiyle aynıdır (paylasilan/sozlesme/denetim-sorulari.ts).
export const AZAMI_SORU = 200;
export const AZAMI_METIN = 500;
export const AZAMI_MADDE = 20;
export const BELGELER: readonly { anahtar: DenetimBelgesi; ad: string }[] = [
  { anahtar: 'iso9001', ad: 'ISO 9001' }, { anahtar: 'as9100', ad: 'AS9100' }, { anahtar: 'iso27001', ad: 'ISO 27001' }, { anahtar: 'eydep', ad: 'EYDEP' },
];

export interface SoruFormu { anahtar: string; metin: string; maddeler: Record<DenetimBelgesi, string> }
let sayac = 0;
export const bosSoru = (metin = '', maddeler: Partial<Record<DenetimBelgesi, string>> = {}): SoruFormu =>
  ({ anahtar: `s${String(++sayac)}`, metin, maddeler: { iso9001: '', as9100: '', iso27001: '', eydep: '', ...maddeler } });

export const formaCevir = (l: readonly Soru[]): SoruFormu[] => l.map((s) => bosSoru(s.metin, Object.fromEntries(s.maddeler.map((m) => [m.belge, m.madde]))));
const bosMu = (s: SoruFormu): boolean => s.metin.trim() === '' && BELGELER.every((b) => s.maddeler[b.anahtar].trim() === '');
// Bütünüyle boş satır kaydedilmez.
export const govdeyeCevir = (l: readonly SoruFormu[]): Soru[] => l.filter((s) => !bosMu(s)).map((s) => ({
  metin: s.metin.trim(),
  maddeler: BELGELER.flatMap((b) => { const madde = s.maddeler[b.anahtar].trim(); return madde === '' ? [] : [{ belge: b.anahtar, madde }]; }),
}));

export function hatalari(l: readonly SoruFormu[]): Record<string, string> {
  const h: Record<string, string> = {};
  l.forEach((s, i) => {
    if (bosMu(s)) return;
    if (s.metin.trim() === '') h[`sorular.${String(i)}.metin`] = 'Maddesi yazılan sorunun metni boş olamaz.';
    if (s.metin.trim().length > AZAMI_METIN) h[`sorular.${String(i)}.metin`] = `Soru en çok ${String(AZAMI_METIN)} karakter olur.`;
    for (const b of BELGELER) if (s.maddeler[b.anahtar].trim().length > AZAMI_MADDE) h[`sorular.${String(i)}.${b.anahtar}`] = `En çok ${String(AZAMI_MADDE)} karakter olur.`;
  });
  if (l.filter((s) => !bosMu(s)).length > AZAMI_SORU) h['sorular'] = `Listede en çok ${String(AZAMI_SORU)} soru olur.`;
  return h;
}

export const maddeMetni = (l: Soru['maddeler']): string =>
  BELGELER.flatMap((b) => { const m = l.find((x) => x.belge === b.anahtar); return m ? [`${b.ad} ${m.madde}`] : []; }).join(' · ');

export function tasi<T>(l: readonly T[], i: number, yon: -1 | 1): T[] {
  const y = [...l];
  const [a, b] = [y[i], y[i + yon]];
  if (a === undefined || b === undefined) return y;
  y[i] = b;
  y[i + yon] = a;
  return y;
}

const BASLIKLAR = ['soru', 'sorular', 'soru metni'];
const sade = (m: string) => m.toLocaleLowerCase('tr-TR').replace(/\s/g, '');

export interface Yapistirilan { sorular: SoruFormu[]; atlanan: number; baslik: boolean; taninmayan: string[] }
// Her satır bir soru; ilk sütun soru, sonrakiler BELGELER sırasıyla madde. Metni olmayan satır atlanır ve sayılır, sessizce düşmez.
// Excel'in başlık satırı soru değildir; belge adı taşıyorsa sütunlar sırayla değil adla eşlenir, tanınmayan sütun söylenir.
export function yapistirilaniOku(metin: string): Yapistirilan {
  const hepsi = tsvCoz(metin);
  const ilk = hepsi[0] ?? [];
  const baslik = BASLIKLAR.includes((ilk[0] ?? '').trim().toLocaleLowerCase('tr-TR'));
  const satirlar = baslik ? hepsi.slice(1) : hepsi;
  const adlar = baslik ? ilk.slice(1).map((h) => h.trim()) : [];
  const belgesi = (h: string) => BELGELER.find((b) => sade(h).includes(sade(b.ad)));
  const adli = adlar.some((h) => belgesi(h) !== undefined);
  const sutun = (b: (typeof BELGELER)[number], i: number) => (adli ? adlar.findIndex((h) => belgesi(h) === b) : i);
  const sorular = satirlar.filter((s) => (s[0] ?? '').trim() !== '')
    .map((s) => bosSoru((s[0] ?? '').replace(/\s+/g, ' ').trim(), Object.fromEntries(BELGELER.map((b, i) => { const k = sutun(b, i); return [b.anahtar, k < 0 ? '' : (s[k + 1] ?? '').trim()]; }))));
  return { sorular, atlanan: satirlar.length - sorular.length, baslik, taninmayan: adli ? adlar.filter((h) => h !== '' && belgesi(h) === undefined) : [] };
}
