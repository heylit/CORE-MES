import type { ReactNode } from 'react';
import { Pencere } from '../../../ortak/arayuz/index.ts';

// 4061 d: matris, kontrol planı, MSA ve Cp/Cpk Resim ve modeller'de resmin altındaki çalışma alanında gömülü açılır; başka yerden
// açılırsa bugünkü yan pencerede kalır. İçerik ve alt düğmeler iki durumda aynıdır.
export function IsCercevesi({ gomulu, acik, kapat, baslik, alt, children }: {
  gomulu: boolean; acik: boolean; kapat: () => void; baslik: string; alt?: ReactNode; children: ReactNode;
}) {
  if (!gomulu) return <Pencere acik={acik} kapat={kapat} baslik={baslik} tur="yan" genis alt={alt}>{children}</Pencere>;
  return (
    <div className="km-st-is-ic">
      {children}
      {alt ? <div className="km-st-is-alt">{alt}</div> : null}
    </div>
  );
}
