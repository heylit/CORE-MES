import { useEffect, useRef, useState } from 'react';
import { ApiHatasi } from '../../ortak/veri/api.ts';

// Çok sayıda formu tek tek işleyen pencerelerin (toplu alma, topluca yayımlama) ortak yürütücüsü: biri olmazsa ötekiler sürer,
// oturum ya da bağlantı kesilirse kalan yerinde durur, sayfadan ayrılırken uyarılır.
export type IsSonucu = { tur: 'tamam' | 'atlandi' | 'olmadi'; not: string | null };
export interface SiraliDurum { biten: number; toplam: number; calisiyor: boolean; kesildi: boolean }

const kesildiMi = (h: unknown): boolean => !(h instanceof ApiHatasi) || h.durum === 401 || h.durum >= 500;

export function useSiraliIs<T>(yap: (oge: T) => Promise<IsSonucu>, hataYazisi: (h: unknown) => string) {
  const [durum, durumYaz] = useState<SiraliDurum>({ biten: 0, toplam: 0, calisiyor: false, kesildi: false });
  const dur = useRef(false);
  useEffect(() => () => { dur.current = true; }, []);
  useEffect(() => {
    if (!durum.calisiyor) return undefined;
    const uyar = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', uyar);
    return () => { window.removeEventListener('beforeunload', uyar); };
  }, [durum.calisiyor]);

  // Biten her öğenin sonucu; işlenmeyen (durdurulan, kesilen) öğe haritada yoktur.
  const baslat = async (ogeler: readonly T[]): Promise<Map<T, IsSonucu>> => {
    const sonuclar = new Map<T, IsSonucu>();
    dur.current = false;
    let kesildi = false;
    durumYaz({ biten: 0, toplam: ogeler.length, calisiyor: true, kesildi });
    for (const oge of ogeler) {
      if (dur.current) break;
      try { sonuclar.set(oge, await yap(oge)); } catch (h) {
        if (kesildiMi(h)) { kesildi = true; break; }
        sonuclar.set(oge, { tur: 'olmadi', not: hataYazisi(h) });
      }
      durumYaz({ biten: sonuclar.size, toplam: ogeler.length, calisiyor: true, kesildi });
    }
    durumYaz({ biten: sonuclar.size, toplam: ogeler.length, calisiyor: false, kesildi });
    return sonuclar;
  };
  return { durum, baslat, durdur: () => { dur.current = true; } };
}
