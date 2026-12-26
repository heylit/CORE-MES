export interface Kutu { x: number; y: number; en: number; boy: number }

export const KENAR = 8;
const ARA = 18;
// Üstte daha çok pay: alanın ve düğmenin adı hemen üstünde yazar.
const UST_ARA = 34;
const BALON_EN = 400;
export const kutuOku = (e: Element): Kutu => { const k = e.getBoundingClientRect(); return { x: k.x, y: k.y, en: k.width, boy: k.height }; };
export const ayniMi = (a: Kutu | null, b: Kutu | null): boolean => a === b || (a !== null && b !== null && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.en - b.en) + Math.abs(a.boy - b.boy) < 0.5);

const kesisim = (a: Kutu, b: Kutu): number =>
  Math.max(0, Math.min(a.x + a.en, b.x + b.en) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.boy, b.y + b.boy) - Math.max(a.y, b.y));

// Balon, düğmeyi (hedef) ve metnin söz ettiği yerleri (bak) örtmeyen ilk yere konur; boş yer yoksa en az örtene. Düğmeyi örtmek
// bilgiyi örtmekten ağırdır. `capa` verilirse balon hedefe göre değil ona göre durur: art arda tuşta yerinden oynamaz.
export function balonYeri({ ekran, balonBoy, hedef, bak, capa }: { ekran: { en: number; boy: number }; balonBoy: number; hedef: Kutu; bak: readonly Kutu[]; capa?: Kutu | undefined }): { x: number; y: number; en: number } {
  const en = Math.min(BALON_EN, ekran.en - 3 * KENAR);
  const genis = ekran.en - 3 * KENAR;
  const c = capa ?? hedef;
  const kacin: Kutu[] = [...(capa === undefined ? [{ x: hedef.x - KENAR, y: hedef.y - KENAR, en: hedef.en + 2 * KENAR, boy: hedef.boy + 2 * KENAR }] : [capa]), ...bak];
  const sol = Math.min(...kacin.map((k) => k.x)), ust = Math.min(...kacin.map((k) => k.y));
  const sag = Math.max(...kacin.map((k) => k.x + k.en)), alt = Math.max(...kacin.map((k) => k.y + k.boy));
  const ortaX = Math.max(1.5 * KENAR, Math.min(ekran.en - en - 1.5 * KENAR, c.x + c.en / 2 - en / 2));
  const ortaY = Math.max(KENAR, Math.min(ekran.boy - balonBoy - KENAR, c.y + c.boy / 2 - balonBoy / 2));
  const adaylar: Kutu[] = ([
    [ortaX, c.y + c.boy + ARA, en], [ortaX, c.y - balonBoy - UST_ARA, en],
    [ortaX, alt + KENAR, en], [ortaX, ust - balonBoy - KENAR, en],
    [sag + ARA, ortaY, en], [sol - en - ARA, ortaY, en],
    [1.5 * KENAR, KENAR, genis], [1.5 * KENAR, ekran.boy - balonBoy - KENAR, genis],
  ] as const).map(([x, y, g]) => ({ x, y, en: g, boy: balonBoy }));
  let secilen = adaylar[6]!;
  let enAz = Infinity;
  for (const a of adaylar) {
    if (a.x < KENAR || a.y < KENAR / 2 || a.x + a.en > ekran.en - KENAR || a.y + a.boy > ekran.boy - KENAR / 2) continue;
    const orten = kacin.reduce((t, k, i) => t + kesisim(a, k) * (i === 0 ? 50 : 1), 0);
    if (orten < enAz) { enAz = orten; secilen = a; }
    if (orten === 0) break;
  }
  return { x: secilen.x, y: secilen.y, en: secilen.en };
}
