import type { ReactNode } from 'react';
import { Dugme } from './Dugme.tsx';
import './sayfa-ici-form.css';

// 4423: "Yeni ..." formu ayrı sayfa değildir; listenin sayfasında açılır. Başlık ve kapatma düğmesi burada, alanlar ve
// Kaydet/Vazgeç çubuğu formun kendisinde. Kapatma kaydedilmemiş değişikliği sormayı formun vazgeç işine bırakır.
export function SayfaIciForm({ baslik, alt, kapat, ek, children }: {
  baslik: string;
  alt?: ReactNode;
  kapat: () => void;
  // Başlığın yanında rozet ya da bağlantı.
  ek?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="tc-sif" aria-label={baslik}>
      <header className="tc-sif-ust">
        <div className="tc-sif-ad">
          <h2 className="tc-sif-baslik">{baslik}{ek}</h2>
          {alt !== undefined && <p className="tc-sif-alt">{alt}</p>}
        </div>
        <Dugme simge="x" aria-label={`${baslik}: kapat`} onClick={kapat} />
      </header>
      {children}
    </section>
  );
}
