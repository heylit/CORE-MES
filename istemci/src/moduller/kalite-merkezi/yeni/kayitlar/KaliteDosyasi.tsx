import { useState, type ReactNode } from 'react';
import type { MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { FaiRaporuPenceresi } from '../emirler/FaiRaporu.tsx';
import { OlcumRaporuPenceresi } from '../emirler/OlcumRaporu.tsx';
import { UygunlukBelgesiPenceresi } from '../emirler/UygunlukBelgesi.tsx';
import type { KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';

const RAPORLAR = [['olcum', 'Ölçüm raporu', OlcumRaporuPenceresi], ['fai', 'İlk parça raporu', FaiRaporuPenceresi], ['uygunluk', 'Uygunluk belgesi', UygunlukBelgesiPenceresi]] as const;
export interface DosyaEmri { id: number; no: string }

// Bir iş emrinin kalite dosyası: üç rapor ve o emrin uygunsuzlukları.
export function useKaliteDosyasi(veri: KmVerisi, yetki: KmYetkisi, uygunsuzlukAc: (kimlik: string) => void): { ogeler: (e: DosyaEmri) => MenuOgesi[]; ekran: ReactNode } {
  const [acik, acikYaz] = useState<{ rapor: (typeof RAPORLAR)[number][0]; emir: DosyaEmri } | null>(null);
  const Rapor = RAPORLAR.find(([a]) => a === acik?.rapor)?.[2];
  return {
    ogeler: (emir) => [
      ...RAPORLAR.map(([anahtar, baslik]) => ({ anahtar, baslik, simge: 'printer' as const, sec: () => { acikYaz({ rapor: anahtar, emir }); } })),
      ...veri.ncr.filter((n) => n.emir === emir.no).sort((a, b) => (b.tarih ?? '').localeCompare(a.tarih ?? '')).map((n) => ({ anahtar: n._id, baslik: `Uygunsuzluk ${n.no ?? ''}`.trim(), simge: 'alert' as const, sec: () => { uygunsuzlukAc(n._id); } })),
    ],
    ekran: acik && Rapor ? <Rapor uretimEmriId={acik.emir.id} emirNo={acik.emir.no} cikarabilir={yetki.yaz || yetki.onayla} kapat={() => { acikYaz(null); }} /> : null,
  };
}
