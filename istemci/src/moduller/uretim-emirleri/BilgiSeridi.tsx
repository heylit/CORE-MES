import type { ReactNode } from 'react';
import type { AdimliEmirAyrintisi, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ONCELIK_ADI } from './EmirDuzenle.tsx';
import { gunMetni, zamanMetni } from './gorunum.ts';

const gun = (g: string | null | undefined): string | null => (g == null ? null : gunMetni(g));

// 4710: emrin ana bilgileri başlığın altında, tek hizada. Öncelik iş emirli emrin okumasındadır; onu okuyamayan kişide hücre çizilmez.
export function BilgiSeridi({ emir, adimli, oncelikGorur, partiler }: {
  emir: IzlemeEmri; adimli: AdimliEmirAyrintisi | undefined; oncelikGorur: boolean;
  // Üst kaydın adedi partilerindedir ("2 parti, 100 adet"); partisiz emirde null.
  partiler: string | null;
}) {
  const hucreler: [string, ReactNode][] = [
    ['Adet', partiler ?? String(emir.adet)],
    ['Teslim', gun(emir.termin)],
    ['Sipariş termini', gun(emir.musteriTermini)],
    ['Planlanan bitiş', zamanMetni(emir.planBitis ?? null) ?? (emir.bitis === null && emir.iptal === null ? 'Planda yok' : null)],
    ...(oncelikGorur ? [['Öncelik', adimli ? ONCELIK_ADI[adimli.oncelik] : null] satisfies [string, ReactNode]] : []),
    ['İstasyon', partiler !== null ? 'Partilerde' : emir.istasyon?.ad ?? 'Atanmamış'],
  ];
  return (
    <dl className="tc-emir-serit" aria-label="Emrin ana bilgileri">
      {hucreler.map(([ad, deger]) => <div key={ad}><dt>{ad}</dt><dd>{deger ?? '—'}</dd></div>)}
    </dl>
  );
}
