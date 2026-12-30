import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { abone, oku, yaz } from '../../veri/tercih-deposu.ts';

// Panelin bu cihazdaki hâli: yeri ve saydamlığı ekrana bağlıdır, kişinin profiline yazılmaz. Ortak bilgisayarda kişi kimliğiyle ayrılır.
export type PanelDurumu = 'serit' | 'acik' | 'gizli';
export interface PanelAyari {
  durum: PanelDurumu;
  // Yüzde; yalnız zemin saydamlaşır.
  saydam: number;
  // Sol ve alt kenara uzaklık (piksel); null: içeriğin sol altı.
  yer: { sol: number; alt: number } | null;
  // Masaüstü penceresinin büyük hâlinin boyu ve son bırakıldığı biçim. elle: kişi kenarından tutup değiştirdi; değilse açıldığı
  // kestirimdir ve dizilim değişince yenisi geçer. null: pencere bu cihazda hiç açılmadı.
  masa: { en: number; boy: number; elle: boolean; kucuk: boolean } | null;
}
export const EN_COK_SAYDAM = 50;
export const VARSAYILAN: PanelAyari = { durum: 'serit', saydam: 40, yer: null, masa: null };
const anahtarOf = (kisiId: number) => `tmi-widget-paneli-${String(kisiId)}`;

const sayiMi = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export function ayariCoz(ham: string | null): PanelAyari {
  let d: unknown = null;
  try { d = ham === null ? null : JSON.parse(ham); } catch { /* bozuk kayıt: başlangıç değeri */ }
  if (typeof d !== 'object' || d === null) return VARSAYILAN;
  const { durum, saydam, yer, masa } = d as { durum?: unknown; saydam?: unknown; yer?: { sol?: unknown; alt?: unknown } | null; masa?: { en?: unknown; boy?: unknown; elle?: unknown; kucuk?: unknown } | null };
  return {
    durum: durum === 'acik' || durum === 'gizli' ? durum : 'serit',
    saydam: sayiMi(saydam) ? Math.max(0, Math.min(EN_COK_SAYDAM, saydam)) : VARSAYILAN.saydam,
    yer: yer !== null && typeof yer === 'object' && sayiMi(yer.sol) && sayiMi(yer.alt) ? { sol: yer.sol, alt: yer.alt } : null,
    masa: masa !== null && typeof masa === 'object' && sayiMi(masa.en) && sayiMi(masa.boy) ? { en: masa.en, boy: masa.boy, elle: masa.elle === true, kucuk: masa.kucuk === true } : null,
  };
}

export function usePanelAyari(kisiId: number): [PanelAyari, (degisen: Partial<PanelAyari>) => void] {
  const anahtar = anahtarOf(kisiId);
  const ham = useSyncExternalStore(abone, () => oku(anahtar));
  const ayar = useMemo(() => ayariCoz(ham), [ham]);
  const degistir = useCallback((degisen: Partial<PanelAyari>) => { yaz(anahtar, JSON.stringify({ ...ayariCoz(oku(anahtar)), ...degisen })); }, [anahtar]);
  return [ayar, degistir];
}
