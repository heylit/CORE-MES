import type { ReactNode } from 'react';
import { Dugme, Pencere } from '../../ortak/arayuz/index.ts';

// Toplu işlemin seçimi: tek alan, tek onay. Komut hepsini ya da hiçbirini yazar; ret iletisi reddedilen kaydın kodunu taşır.
export function TopluPencere({ baslik, onay, kapali, mesgul, ret, uygula, kapat, children }: {
  baslik: string; onay: string; kapali: boolean; mesgul: boolean; ret: string | null; uygula: () => void; kapat: () => void; children: ReactNode;
}) {
  return (
    <Pencere acik kapat={kapat} baslik={baslik} alt={(
      <>
        <Dugme onClick={kapat} disabled={mesgul}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={kapali} yukleniyor={mesgul} onClick={uygula}>{onay}</Dugme>
      </>
    )}>
      <div className="tc-ist-bolum">
        {children}
        {ret && <p className="tc-ist-hata" role="alert">{ret} Hiçbir kayıt değişmedi.</p>}
      </div>
    </Pencere>
  );
}
