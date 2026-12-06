import type { ReactNode } from 'react';
import './bilgi-listesi.css';

export type BilgiSatiri = readonly [ad: string, deger: ReactNode];

// Etiket solda, değer sağda. Değeri olmayan satır tireyle görünür: etiket kaybolmaz, sıfır ya da boş metin uydurulmaz.
export function BilgiListesi({ satirlar }: { satirlar: readonly BilgiSatiri[] }) {
  return (
    <dl className="tc-bilgi">
      {satirlar.map(([ad, deger]) => (
        <div key={ad} className="tc-bilgi-satir"><dt>{ad}</dt><dd>{deger ?? '—'}</dd></div>
      ))}
    </dl>
  );
}
