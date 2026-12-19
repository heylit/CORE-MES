import { useEffect, useState } from 'react';
import { api } from '../../../../ortak/veri/api.ts';
import type { TmiMedya } from '../veri/depo.ts';

// 4633: talimat adımının resim ve videosu terminalde. Liste işin sabitlenen talimat sürümündendir (sunucu eşler, adım kimliğiyle);
// dosya yalnız bu işin medyası olarak okunur. Okunamazsa maddeler bugünkü gibi kalır.
export interface MedyaKaynagi { harita: ReadonlyMap<number, readonly TmiMedya[]>; adres: (ozet: string) => string; hata: string | null }

export function useTalimatMedyasi(isEmriId: number | null, kapali: boolean): MedyaKaynagi | null {
  const [harita, haritaYaz] = useState<ReadonlyMap<number, readonly TmiMedya[]> | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  useEffect(() => {
    haritaYaz(null); hataYaz(null);
    if (isEmriId === null || kapali) return;
    let canli = true;
    api.get<{ adimlar: { adimId: number; medya: TmiMedya[] }[] }>(`/arkon/is-emirleri/${String(isEmriId)}/talimat-medyasi`).then(
      (c) => { if (canli) haritaYaz(new Map(c.adimlar.map((a) => [a.adimId, a.medya]))); },
      () => { if (canli) hataYaz('Talimat resimleri alınamadı; maddeler yazıyla gösteriliyor.'); },
    );
    return () => { canli = false; };
  }, [isEmriId, kapali]);
  if (isEmriId === null || kapali) return null;
  return { harita: harita ?? new Map(), adres: (ozet) => `/api/arkon/is-emirleri/${String(isEmriId)}/talimat-medyasi/${ozet}`, hata };
}
