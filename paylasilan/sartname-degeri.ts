import { sadeMetin } from './icerik-farki.ts';

// Şartname değerinin okunan metni ("36 – 40 HRC"): adımdaki satır, rota karşılaştırması ve yürürlük farkı aynı metni yazar.
type Deger = number | readonly (number | string)[] | string | boolean | null;
interface Alan { anahtar: string; birim: string | null }

export function sartnameDegerMetni(p: Pick<Alan, 'birim'>, d: Deger): string | null {
  if (d === null) return null;
  const birim = p.birim ? ` ${p.birim}` : '';
  if (typeof d === 'boolean') return d ? 'Evet' : 'Hayır';
  if (typeof d === 'number') return `${sadeMetin(d)}${birim}`;
  if (typeof d === 'string') return d === '' ? null : d;
  if (d.length === 2 && typeof d[0] === 'number' && typeof d[1] === 'number') return `${sadeMetin(d[0])} – ${sadeMetin(d[1])}${birim}`;
  return d.length ? d.join(', ') : null;
}

// Adımda yazılı değerler, şartnamenin alan sırasıyla. Yürürlükteki sürümde artık olmayan alanın değeri de yazılır, yoksa değişiklik görünmezdi.
// Adımda değer yoksa şartnamenin yalnız bağlı olduğu söylenir.
export function sartnameDegerleriMetni(alanlar: readonly Alan[], degerler: Readonly<Record<string, Deger>>): string {
  const bilinen = new Set(alanlar.map((p) => p.anahtar));
  const kalan = Object.keys(degerler).filter((k) => !bilinen.has(k)).sort().map((anahtar) => ({ anahtar, birim: null }));
  return [...alanlar, ...kalan].flatMap((p) => sartnameDegerMetni(p, degerler[p.anahtar] ?? null) ?? []).join(', ') || 'Var';
}
