import type { PlanVerisi, Siparis } from '../tipler.ts';
import { saatOku, sayiEki } from '../motor/kurallar.ts';

// Plana alınmamış siparişler (4948): emri hâlâ taslak olanlar. Plan bunları hesaba katmaz; bu yüzden plandaki siparişlerin sayısı tek
// başına "bütün siparişler" diye okunmaz.
export const YAKIN_GUN = 7;
export interface PlanDisiSiparis { s: Siparis; due: number | null; durum: 'gecti' | 'yakin' | null }
export interface PlanDisiOzeti { siparisler: PlanDisiSiparis[]; gecti: number; yakin: number }

// Termini en yakın olan başta, termini olmayan sonda.
export function planDisiOzeti(D: PlanVerisi, simdi: number): PlanDisiOzeti {
  const siparisler = D.siparisler.filter((s) => s.havuz === true && s.iptal !== true).map((s): PlanDisiSiparis => {
    const due = saatOku(D, s.termin);
    return { s, due, durum: due === null ? null : due < simdi ? 'gecti' : due <= simdi + YAKIN_GUN * 24 ? 'yakin' : null };
  }).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.s.id.localeCompare(b.s.id, 'tr', { numeric: true }));
  return { siparisler, gecti: siparisler.filter((x) => x.durum === 'gecti').length, yakin: siparisler.filter((x) => x.durum === 'yakin').length };
}

// "3'ünün termini geçti, 2'sinin termini 7 gün içinde"; yakın termin yoksa boş.
export function planDisiTerminYazisi(o: Pick<PlanDisiOzeti, 'gecti' | 'yakin'>): string {
  const nin = (n: number): string => { const e = sayiEki(n, 'i'); return `${String(n)}${e}n${e.slice(-1)}n`; };
  return [...(o.gecti > 0 ? [`${nin(o.gecti)} termini geçti`] : []), ...(o.yakin > 0 ? [`${nin(o.yakin)} termini ${String(YAKIN_GUN)} gün içinde`] : [])].join(', ');
}

// Plan şeridindeki kısa hâli: "3 geçmiş termin" ya da "2 yakın termin"; uzunu düğmenin ipucundadır.
export const planDisiKisaYazisi = (o: Pick<PlanDisiOzeti, 'gecti' | 'yakin'>): string =>
  (o.gecti > 0 ? `${String(o.gecti)} geçmiş termin` : o.yakin > 0 ? `${String(o.yakin)} yakın termin` : '');
