import type { LdModu, ModluGorunum } from './kokpit-sabitleri.ts';

// 4395: Tezgâhlar ve Siparişler'in son seçilen modu bu tarayıcıda görünüm başına saklanır; ilk açılış Gantt (bugünkü tahta).
export type ModTercihi = Readonly<Record<ModluGorunum, LdModu>>;
export const MOD_ANAHTARI = 'coremes.kokpit-mod';
export const ILK_MOD: ModTercihi = { tezgah: 'gantt', siparis: 'gantt' };

const modMu = (x: unknown): x is LdModu => x === 'gantt' || x === 'zaman' || x === 'karma';

// Bozuk ya da eski kayıt Gantt'a düşer; tanınmayan alan yok sayılır.
export function modCoz(ham: string | null): ModTercihi {
  if (!ham) return ILK_MOD;
  try {
    const v = JSON.parse(ham) as unknown;
    if (typeof v !== 'object' || v === null) return ILK_MOD;
    const r = v as Record<string, unknown>;
    return { tezgah: modMu(r['tezgah']) ? r['tezgah'] : 'gantt', siparis: modMu(r['siparis']) ? r['siparis'] : 'gantt' };
  } catch {
    return ILK_MOD;
  }
}

// Depo okunamazsa (gizli pencere, kapalı depo) tercih yalnız bu oturumda kalır.
export function modOku(): ModTercihi {
  try { return modCoz(localStorage.getItem(MOD_ANAHTARI)); } catch { return ILK_MOD; }
}
export function modYaz(t: ModTercihi): void {
  try { localStorage.setItem(MOD_ANAHTARI, JSON.stringify(t)); } catch { /* yalnız bu oturumda */ }
}
