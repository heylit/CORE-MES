import type { PlanlamaCalismasi } from '../tipler.ts';
import { planDisi } from '../tipler.ts';

// İş emrinin plandaki bitişinin geçmişi (saf): çalışma, plan kaydedilirken bitişi oynayan emre satır ekler (`sevkIz`). Saat ekseni planın
// başlangıç günü 00:00'dan saattir; duvar saati UTC alanlarında taşınır (motor engine.betik baseMs).

const nesneMi = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const sayiMi = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const metin = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export const AKIS_SINIRI = 60;

const GUN_AD = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const iki = (n: number): string => String(n).padStart(2, '0');

// Planın başlangıç günü (UTC ms); belge başlangıç taşımıyorsa null (saat tarihe çevrilemez, uydurulmaz).
export function tabanMs(c: PlanlamaCalismasi): number | null {
  const b = c.D.meta?.baslangic;
  const m = typeof b === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(b) : null;
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

// "GG.AA Gün SS:DD" (engine.betik fmtDT).
export function tarihSaatYaz(taban: number, t: number | null): string {
  if (t === null || !Number.isFinite(t)) return '—';
  const d = new Date(taban + t * 3_600_000);
  return `${iki(d.getUTCDate())}.${iki(d.getUTCMonth() + 1)} ${GUN_AD[d.getUTCDay()]} ${iki(d.getUTCHours())}:${iki(d.getUTCMinutes())}`;
}

export interface BitisKaydi { C: number; t: number; kaynak: string; kim: string }
const bitisKaydi = (x: unknown): x is BitisKaydi => nesneMi(x) && sayiMi(x.C) && sayiMi(x.t);
export function gecmisOku(c: PlanlamaCalismasi, id: string): BitisKaydi[] {
  const iz = c.sevkIz;
  if (!nesneMi(iz) || !Array.isArray(iz[id])) return [];
  return (iz[id] as unknown[]).filter(bitisKaydi).map((x) => ({ C: x.C, t: x.t, kaynak: metin(x.kaynak) ?? 'plan', kim: metin(x.kim) ?? '—' }));
}

// Geçmişteki i. planın adı.
export function planAdi(l: readonly BitisKaydi[], i: number): string {
  if (i === 0) return 'İlk plan';
  return (oncekineGore(l, i) ?? 0) > 0 ? `Ertelenmiş plan ${String(i)}` : `Öne çekilmiş plan ${String(i)}`;
}

// i. planın bir önceki plana göre farkı (saat, artı geç); ilk planda null.
export function oncekineGore(l: readonly BitisKaydi[], i: number): number | null {
  const x = l[i], o = l[i - 1];
  return i > 0 && x && o ? x.C - o.C : null;
}

export interface AkisSatiri { id: string; kayit: BitisKaydi; sira: number; fark: number; ad: string }

// Plandaki iş emirlerinin bitiş değişiklikleri tek akışta, en yenisi üstte (ilk plan değişiklik sayılmaz). Plan ya da başlangıç günü yoksa null.
export function bitisAkisi(c: PlanlamaCalismasi): { satirlar: AkisSatiri[]; taban: number } | null {
  const taban = tabanMs(c); const J = (c.plan as { J?: unknown } | null)?.J;
  if (!nesneMi(J) || taban === null) return null;
  const a: AkisSatiri[] = [];
  for (const s of c.D.siparisler) {
    if (planDisi(s) || !nesneMi(J[s.id])) continue;
    const l = gecmisOku(c, s.id);
    l.forEach((kayit, sira) => {
      const fark = oncekineGore(l, sira);
      if (fark !== null) a.push({ id: s.id, kayit, sira, fark, ad: planAdi(l, sira) });
    });
  }
  return { satirlar: a.sort((p, q) => q.kayit.t - p.kayit.t || q.sira - p.sira), taban };
}

// Saat farkı "+1,5 sa" / "−2 sa".
export const farkYaz = (f: number): string => `${f > 0 ? '+' : '−'}${Math.abs(f).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sa`;
