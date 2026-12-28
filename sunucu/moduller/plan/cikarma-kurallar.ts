import { cikarmaIsaretleri, cikarmaKaldir, cikarmaOku, type CikarmaIsaretleri } from '#paylasilan/plan-cikarilan.ts';
import type { GeriYama } from './atolye-komutlari-kurallar.ts';

// 5388 (kullanıcı kararı a): plandan çıkarma işaretinin plan komutlarındaki karşılığı. İşaret w.cikarilan'dadır, kuralı paylasilan/plan-cikarilan.ts'te; plan
// komutta değişmez, dizme çıkan işleri plana almaz (motor engine.js cikarildiMi).

type Nesne = Record<string, unknown>;
const nesne = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);

export function cikarmaImzasi(c: unknown): Record<string, string> {
  if (Object.keys(cikarmaIsaretleri(c)).length === 0) return {};
  const o = cikarmaOku(c);
  return Object.fromEntries(o.emirler.filter(o.disarida).sort().map((id) => [id, '1']));
}

export function isaretYaz(w: unknown, isaretler: CikarmaIsaretleri): Nesne {
  const { cikarilan: _, ...kalan } = nesne(w) ? w : {};
  return Object.keys(isaretler).length === 0 ? kalan : { ...kalan, cikarilan: isaretler };
}
export const isaretYamasi = (w: unknown): GeriYama => (nesne(w) && w.cikarilan !== undefined ? { yol: ['w'], id: 'cikarilan', once: w.cikarilan } : { yol: ['w'], id: 'cikarilan' });

// Emri plana koyan her komut işareti aynı satırda kaldırır. Emirlerin hiçbiri dışarıda değilse null.
export function geriKoy(deger: Nesne, emirler: readonly string[]): { w: Nesne; geri: GeriYama } | null {
  const o = cikarmaOku(deger);
  const cikan = emirler.filter(o.disarida);
  return cikan.length === 0 ? null : { w: isaretYaz(deger.w, cikarmaKaldir(deger, cikan)), geri: isaretYamasi(deger.w) };
}

// Komut hesabının gördüğü çalışma: çıkarılan emirlerin, plan yeniden dizilene kadar duran eski yerleri dolu sayılmaz. Taslak yeniden
// oynatılırken aradaki dizmenin planı yoktur; komut yazıldığı andakiyle aynı sonucu ancak böyle verir.
export function cikanlarsiz(deger: Nesne): Nesne {
  const plan = nesne(deger.plan) ? deger.plan : null;
  if (plan === null || !nesne(plan.ops) || Object.keys(cikarmaIsaretleri(deger)).length === 0) return deger;
  const o = cikarmaOku(deger), cikan = Object.keys(plan.ops).filter(o.cikan);
  if (cikan.length === 0) return deger;
  const dusen = new Set(cikan), fail = Array.isArray(plan.fail) ? plan.fail as unknown[] : [];
  return { ...deger, plan: { ...plan, ops: Object.fromEntries(Object.entries(plan.ops).filter(([id]) => !dusen.has(id))), fail: [...new Set([...fail, ...cikan])] } };
}

// Canlıya alma. Silinecek küme yalnız çıkarma işaretinden gelir; başlamış iş yerinde kalır. Kilit kaldırma yetkisi olmayan kişide canlıda
// kilitli ya da dondurulmuş işi olan aile bütün kalır.
export interface CikanIs { isEmriId: number; aile: string }
// hazirlik: iş canlıdan kalkar ama operatör terminalde hazırlığına başlamıştır; planlamacı bilerek onaylasın diye yazılır.
export type CikmamaNedeni = 'basladi' | 'kilitli' | 'belirsiz' | 'hazirlik';
export interface Cikmayan { ad: string; aile: string; neden: CikmamaNedeni }
export function cikmaKarari<T extends CikanIs & { basladi: boolean; sabit: boolean }>(isler: readonly T[], kilitYetkisi: boolean): { silinecek: T[]; kalan: { is: T; neden: 'basladi' | 'kilitli' }[] } {
  const kilitli = new Set(kilitYetkisi ? [] : isler.filter((i) => i.sabit && !i.basladi).map((i) => i.aile));
  return {
    silinecek: isler.filter((i) => !i.basladi && !kilitli.has(i.aile)),
    kalan: isler.filter((i) => i.basladi || kilitli.has(i.aile)).map((i) => ({ is: i, neden: i.basladi ? 'basladi' : 'kilitli' })),
  };
}
const AD_EN_COK = 5;
export const adlar = (l: readonly string[], birim: string): string => (l.length <= AD_EN_COK ? l.join(', ') : `${l.slice(0, AD_EN_COK).join(', ')} ve ${String(l.length - AD_EN_COK)} ${birim} daha`);
export function cikmayanUyarilari(l: readonly Cikmayan[]): string[] {
  const sec = (neden: CikmamaNedeni, ad: (x: Cikmayan) => string) => [...new Set(l.filter((x) => x.neden === neden).map(ad))];
  const basladi = sec('basladi', (x) => x.ad), kilitli = sec('kilitli', (x) => x.aile), belirsiz = sec('belirsiz', (x) => x.ad), hazirlik = sec('hazirlik', (x) => x.ad);
  return [
    ...(basladi.length > 0 ? [`Plandan çıkarılan ama bu arada başlayan iş canlıda yerinde kaldı: ${adlar(basladi, 'iş')}.`] : []),
    ...(kilitli.length > 0 ? [`Canlıda kilitli emri plandan çıkarmak plan kilitleme yetkisi ister; canlıda kaldı: ${adlar(kilitli, 'emir')}.`] : []),
    ...(belirsiz.length > 0 ? [`Aynı OP numarasında birden çok iş emri olduğu için canlıdaki yeri kaldırılmadı: ${adlar(belirsiz, 'iş')}.`] : []),
    ...(hazirlik.length > 0 ? [`Plandan çıkarılan işin terminalde hazırlığı başlamış; iş canlıdan yine kalkar: ${adlar(hazirlik, 'iş')}.`] : []),
  ];
}
