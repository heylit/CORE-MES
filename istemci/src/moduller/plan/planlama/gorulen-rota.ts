import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import type { PlanlamaCalismasi } from './tipler.ts';

// 5557: iş anahtarı adımın rotadaki sırasıdır. "Rotayı güncelle" çalışma sürümünü artırmaz; komut, andığı emirlerin sayfada görülen rotasını da
// taşır ki rota arada değiştiyse sunucu komutu başka operasyona yazmasın.
export type GorulenRota = Record<string, Record<string, string>>;
const emirOf = (isId: string): string => { const i = isId.lastIndexOf('.'); return i > 0 ? isId.slice(0, i) : isId; };

export type GorulenCalisma = { D?: Partial<PlanlamaCalismasi['D']> } | null | undefined;
export function gorulenRota(c: GorulenCalisma, isIdleri: readonly string[], emirler: readonly string[] = []): GorulenRota | undefined {
  const istenen = new Set([...isIdleri.map(emirOf), ...emirler]), y: GorulenRota = {};
  if (istenen.size === 0) return undefined;
  const urunler = new Map((c?.D?.urunler ?? []).map((u) => [u.id, u]));
  for (const s of c?.D?.siparisler ?? []) {
    if (!istenen.has(s.id)) continue;
    const l = (urunler.get(s.urun)?.rota ?? []).flatMap((o) => (o.opKimlik == null ? [] : [[String(o.k), String(o.opKimlik)] as const]));
    if (l.length > 0) y[s.id] = Object.fromEntries(l);
  }
  return Object.keys(y).length === 0 ? undefined : y;
}

export function komutunRotasi(c: GorulenCalisma, k: TaslakKomutu): GorulenRota | undefined {
  if (k.tur === 'plana-al') return gorulenRota(c, (k.adimlar ?? []).map((a) => a.isId), [k.emirId]);
  return 'isId' in k ? gorulenRota(c, [k.isId, ...(k.tur === 'istasyon-sira' ? k.sira : [])]) : undefined;
}
