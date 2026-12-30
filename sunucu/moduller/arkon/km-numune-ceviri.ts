import { emreOzelPlanli } from '#paylasilan/km-operasyon.ts';
import type { KmNumunePlani } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';

// 3689: Kalite Merkezi numune kuralının paket (`samp`) biçimine çevirisi. İstemci pakete alırken, sunucu paket yazılırken aynı dosyayı kullanır;
// böylece "plan Kalite Merkezi'nindir" kuralı iki tarafta aynı çeviriyle denetlenir.
export interface PaketNumuneKurali {
  id: string; when: 'first' | 'every' | 'time' | 'shift' | 'last'; n?: number; who: ('q' | 'op')[]; items: 'all' | 'crit' | number[]; gate?: boolean;
}
const ZAMAN = { ilk: 'first', her: 'every', sure: 'time', vardiya: 'shift', son: 'last' } as const;

// 4367: AQL lot kuralı numune sıklığı değildir, pakete (`samp`) geçmez; terminal lot numunesini Kalite Merkezi'nin lot planından alır.
// İstemcideki eşi (arkon/yeni/hazirlik/km-cizim.ts) aynı süzmeyi yapar.
export function kmNumuneKurallari(plan: Pick<KmNumunePlani, 'kurallar'>): PaketNumuneKurali[] {
  return plan.kurallar.flatMap((k) => (k.ne === 'aql' ? [] : [{ ...k, ne: k.ne }])).map((k) => ({
    id: k.kimlik,
    when: ZAMAN[k.ne],
    ...(k.n === undefined ? {} : { n: k.n }),
    who: k.kim.map((w): 'q' | 'op' => (w === 'kalite' ? 'q' : 'op')),
    items: k.balonlar === 'hepsi' ? 'all' : k.balonlar === 'kritik' ? 'crit' : [...k.balonlar],
    ...(k.kapi === undefined ? {} : { gate: k.kapi }),
  }));
}

// Anahtar sırasından bağımsız karşılaştırma (JSON'dan dönen belgede anahtar sırası korunmaz).
function kanonik(d: unknown): string {
  if (Array.isArray(d)) return `[${d.map(kanonik).join(',')}]`;
  if (d !== null && typeof d === 'object') {
    return `{${Object.entries(d as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${kanonik(v)}`).join(',')}}`;
  }
  return JSON.stringify(d) ?? 'null';
}
const sampOku = (g: unknown): unknown => (g !== null && typeof g === 'object' ? (g as Record<string, unknown>)['samp'] ?? [] : []);
export function kmNumuneBagiSurumu(g: unknown): number | null {
  const b = g !== null && typeof g === 'object' ? (g as Record<string, unknown>)['kmNumune'] : undefined;
  const s = b !== null && typeof b === 'object' ? (b as Record<string, unknown>)['surum'] : undefined;
  return typeof s === 'number' ? s : null;
}

// 5682: iş emrinin geçerli planı. Emre özel plan pakete her okumada ve yazmada sunucuda yazılır; yayınlanmış pakette de geçer. Özel plan
// bırakılınca ondan kalan kopyanın yerine parçanın planı gelir.
export interface PaketinPlani extends Pick<KmNumunePlani, 'kurallar' | 'surum'> { emreOzel?: boolean }
export const paketNumunesi = (plan: PaketinPlani | null): { samp: PaketNumuneKurali[]; kmNumune?: { surum: number; emir?: true } } =>
  (plan === null ? { samp: [] } : { samp: kmNumuneKurallari(plan), kmNumune: { surum: plan.surum, ...(plan.emreOzel === true ? { emir: true as const } : {}) } });

// Kalite Merkezi'ne bağlı pakette numune planı yalnız Kalite Merkezi planının çevirisiyle değişir: aynı sürümü bağlayıp `samp`'ı o çeviriye
// eşitleyen yazım geçer, öteki her `samp` ya da bağ değişikliği reddedilir. Bağsız paket (malzemesiz eski paket) etkilenmez.
export function kmNumuneDegisimiGerekli(yeni: unknown, eski: unknown): boolean {
  const yb = kmNumuneBagiSurumu(yeni), eb = kmNumuneBagiSurumu(eski);
  if (yb === null && eb === null) return false;
  return yb !== eb || emreOzelPlanli(yeni) !== emreOzelPlanli(eski) || kanonik(sampOku(yeni)) !== kanonik(sampOku(eski));
}
export function kmNumuneDegisimiGecerli(yeni: unknown, plan: PaketinPlani | null): boolean {
  const yb = kmNumuneBagiSurumu(yeni);
  return yb !== null && plan !== null && plan.surum === yb && (plan.emreOzel === true) === emreOzelPlanli(yeni) && kanonik(sampOku(yeni)) === kanonik(kmNumuneKurallari(plan));
}
