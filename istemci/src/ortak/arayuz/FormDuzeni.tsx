import type { ReactNode } from 'react';
import { Simge } from './Simge.tsx';
import './form-duzeni.css';

// Ortak form düzeni (4088): bölüm, ızgara hücresi ve eylem çubuğu. Alanın kendisi Alan.tsx'tedir (etiket üstte, hata altta).

export function FormBolumu({ baslik, aciklama, araclar, no, children }: {
  baslik: string;
  aciklama?: ReactNode;
  // Bölümün kendi işleri (ör. "Tümüne uygula"); başlığın sağında, telefonda altında.
  araclar?: ReactNode;
  no?: number;
  children: ReactNode;
}) {
  return (
    <section className="tc-fbolum" aria-label={baslik}>
      <header className="tc-fbolum-ust">
        <div className="tc-fbolum-ad">
          <h3 className="tc-fbolum-baslik">{no !== undefined && <span className="tc-fbolum-no" aria-hidden="true">{no}</span>}{baslik}</h3>
          {aciklama && <p className="tc-fbolum-aciklama">{aciklama}</p>}
        </div>
        {araclar && <div className="tc-fbolum-araclar">{araclar}</div>}
      </header>
      {children}
    </section>
  );
}

export type FormGenisligi = 'kisa' | 'orta' | 'yarim' | 'tam';

// 12 sütunlu ızgara: kısa (tarih, sayı) 3, orta 4, yarım 6, tam 12 sütun; 1023 px altında kısa/orta/yarım yarıya, 767 px altında hepsi tam.
export function FormIzgara({ children }: { children: ReactNode }) {
  return <div className="tc-fizgara">{children}</div>;
}

export function FormHucre({ genislik, children }: { genislik: FormGenisligi; children: ReactNode }) {
  return <div className={`tc-fhucre tc-fhucre-${genislik}`}>{children}</div>;
}

export function ZorunluNotu() {
  return <span className="tc-fzorunlu-not"><span className="tc-alan-zorunlu" aria-hidden="true">*</span> zorunlu alan</span>;
}

export interface FormHatasi {
  metin: string;
  // Hatalı alanın kimliği: özetteki bağlantı o alana odaklar.
  hedef?: string;
}

// Düğme çubuğu formun altında, kayarken ekranın altına yapışır; birincil düğme en sağdadır (çocukların son öğesi). Gönderilmeyen
// formda hatalar çubuğun hemen üstünde toplanır: alanın yanında kısa cümle, burada alana götüren liste. Özet yapışmaz: telefonda
// yapışan özet düzeltilecek alanın üstünü örtüyordu.
export function FormEylemleri({ hatalar = [], genelHata = null, children }: {
  hatalar?: readonly FormHatasi[];
  genelHata?: string | null;
  children: ReactNode;
}) {
  const odakla = (hedef: string) => {
    const alan = document.getElementById(hedef);
    if (!alan) return;
    // Hedef bir hücre ya da kapsa içindeki ilk kutuya odaklanılır; tarayıcı odaklanan kutuyu görünür yere kaydırır.
    const kutu = alan.matches('input, select, textarea, button') ? alan : (alan.querySelector<HTMLElement>('input, select, textarea, button') ?? alan);
    kutu.focus();
  };
  return (
    <>
      {(hatalar.length > 0 || genelHata !== null) && (
        <div className="tc-fozet" role="alert">
          <Simge ad="alert" boyut="k" />
          <div className="tc-fozet-ic">
            {genelHata !== null && <p className="tc-fozet-baslik">{genelHata}</p>}
            {hatalar.length > 0 && (
              <>
                <p className="tc-fozet-baslik">Gönderilmedi: {hatalar.length === 1 ? 'bir alanı' : `${String(hatalar.length)} alanı`} düzeltin.</p>
                <ul>
                  {hatalar.map((h, i) => (
                    <li key={`${h.hedef ?? ''}${String(i)}`}>
                      {h.hedef === undefined ? h.metin : (
                        <a href={`#${h.hedef}`} onClick={(e) => { e.preventDefault(); odakla(h.hedef!); }}>{h.metin}</a>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}
      <div className="tc-feylem">{children}</div>
    </>
  );
}
