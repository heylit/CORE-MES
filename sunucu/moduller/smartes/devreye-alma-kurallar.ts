// 4760: SmartES ile CORE arasındaki sayım farkının kuralları. Fark yazılınca CORE adedi SmartES'e eşitlenir; okunmamış ya da yazılmayı
// bekleyen sayım varken yazılsaydı aynı adet sonradan bir daha yazılırdı.
export const GECMIS_OKUNUYOR = 'Geçmiş sayım okunuyor; bitince fark hesaplanır.';
export const SAYIM_ESKI = 'SmartES sayımları bu adetten önce okundu; sonraki okumadan sonra yenileyin.';
export const CORE_FAZLA = 'CORE adedi SmartES’ten fazla; sayım düzeltmesiyle azaltılır.';
export const TABAN_YOK = 'Açılıştan önceki adet henüz CORE’a yazılmadı; SmartES alımı bitince yeniden açın.';

export interface FarkGirdisi {
  smartes: number | null; core: number; bekleyen: number; gecmisBitti: boolean; gecmisHata: string | null; sayimGuncel: boolean;
}
// fark: SmartES eksi CORE eksi bekleyen. engel: fark yazılamaz, nedeni. Farkı olmayan adımın engeli yoktur.
export function sayimFarki(g: FarkGirdisi): { fark: number | null; engel: string | null } {
  if (g.smartes === null) return { fark: null, engel: null };
  const fark = g.smartes - g.core - g.bekleyen;
  if (fark === 0) return { fark, engel: null };
  if (!g.gecmisBitti) return { fark, engel: g.gecmisHata ?? GECMIS_OKUNUYOR };
  if (!g.sayimGuncel) return { fark, engel: SAYIM_ESKI };
  return { fark, engel: fark < 0 ? CORE_FAZLA : null };
}

// "iş emri:adet" listesi. Aynı iş emri iki kez geçemez: null.
export function farkSecimi(metin: string): Map<number, number> | null {
  if (metin === '') return new Map();
  const ciftler = metin.split(',').map((x) => x.split(':').map(Number) as [number, number]);
  const m = new Map(ciftler);
  return m.size === ciftler.length ? m : null;
}
