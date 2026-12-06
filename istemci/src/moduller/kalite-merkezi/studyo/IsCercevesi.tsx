import type { ReactNode } from 'react';
import { Pencere } from '../../../ortak/arayuz/index.ts';

// 4061 d: matris, kontrol planı, MSA ve Cp/Cpk Resim ve modeller'de resmin altındaki çalışma alanında gömülü açılır; başka yerden
// açılırsa bugünkü yan pencerede kalır. İçerik ve alt düğmeler iki durumda aynıdır.
// yapiskan: düzenleme kipinde alt düğmeler kayan çalışma alanının altına yapışır (uzun ızgarada Kaydet ve Vazgeç hep görünür).
export function IsCercevesi({ gomulu, acik, kapat, baslik, alt, children, yapiskan = false }: {
  gomulu: boolean; acik: boolean; kapat: () => void; baslik: string; alt?: ReactNode; children: ReactNode; yapiskan?: boolean;
}) {
  if (!gomulu) return <Pencere acik={acik} kapat={kapat} baslik={baslik} tur="yan" genis alt={alt}>{children}</Pencere>;
  return (
    <div className="km-st-is-ic">
      {children}
      {alt ? <div className="km-st-is-alt" data-yapiskan={yapiskan ? '' : undefined}>{alt}</div> : null}
    </div>
  );
}
