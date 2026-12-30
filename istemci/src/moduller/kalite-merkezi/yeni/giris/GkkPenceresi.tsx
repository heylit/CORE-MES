import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Dugme, Pencere, Rozet } from '../../../../ortak/arayuz/index.ts';
import { SonIs, useKapatmaSorusu } from '../is-akisi.tsx';

export interface GkkBolumOzeti { ad: string; kalan?: number; degil?: number; tamam?: boolean }

export function GkkBolumu({ no, baslik, aciklama, arac, children }: { no: number; baslik: string; aciklama?: ReactNode; arac?: ReactNode; children: ReactNode }) {
  return (
    <section className="tc-km-adim" aria-label={baslik} data-gkk-bolum>
      <div className="tc-km-adim-bas"><h3 className="tc-km-soru"><span className="tc-km-adim-no" aria-hidden="true">{no}</span>{baslik}</h3>{arac}</div>
      {aciklama && <p className="tc-km-gkk-soluk">{aciklama}</p>}
      {children}
    </section>
  );
}

const KAYMA_SURESI = 900;
// Bütün bölümler açık akar; yan liste bölüme götürür, eksik ve uygun değil sayısını gösterir. Okunan bölüm seçili görünür.
function BolumListesi({ bolumler, ozet }: { bolumler: readonly GkkBolumOzeti[]; ozet: string | null }) {
  const kok = useRef<HTMLElement | null>(null);
  const kilit = useRef(0);
  const [secili, seciliYaz] = useState(0);
  const hedefler = () => [...(kok.current?.parentElement?.querySelectorAll<HTMLElement>('[data-gkk-bolum]') ?? [])];
  useEffect(() => {
    const izle = () => {
      if (Date.now() < kilit.current) return;
      const esik = window.innerHeight * 0.4;
      seciliYaz(Math.max(0, hedefler().findLastIndex((b) => b.getBoundingClientRect().top < esik)));
    };
    document.addEventListener('scroll', izle, true);
    return () => { document.removeEventListener('scroll', izle, true); };
  }, []);
  // Basılan bölüm kayma bitene kadar seçili kalır; kısa sondaki bölüm eşiğe hiç ulaşamayabilir.
  const git = (i: number) => { seciliYaz(i); kilit.current = Date.now() + KAYMA_SURESI; hedefler()[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  return (
    <nav className="tc-km-akis-yan" aria-label="Bölümler" ref={kok}>
      {ozet !== null && <p className="tc-km-ilerleme">{ozet}</p>}
      <ol className="tc-km-adimlar">
        {bolumler.map((b, i) => (
          <li key={b.ad}>
            <button type="button" aria-current={i === secili ? 'step' : undefined} data-tamam={(!b.kalan && !b.degil && b.tamam !== false) || undefined} onClick={() => { git(i); }}>
              <span className="tc-km-adim-no">{i + 1}</span><span className="tc-km-adim-ad">{b.ad}</span>
              {!!b.degil && <Rozet ton="hata"><span className="tc-gizli-etiket">Uygun değil: </span>{b.degil}</Rozet>}
              {!!b.kalan && <Rozet ton="uyari"><span className="tc-gizli-etiket">Bakılmadı: </span>{b.kalan}</Rozet>}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function GkkPenceresi({ baslik, altBaslik, yazildi, bekliyor, kapat, metin = null, belge, eylemler, bolumler = [], ozet = null, children }: {
  baslik: string; altBaslik?: string; yazildi: boolean; bekliyor: boolean; kapat: () => void; metin?: string | null; belge?: ReactNode; eylemler?: ReactNode;
  bolumler?: readonly GkkBolumOzeti[]; ozet?: string | null; children: ReactNode;
}) {
  const cikis = useKapatmaSorusu(yazildi, kapat);
  return (
    <>
      <Pencere
        acik tur="tam" baslik={baslik} {...(altBaslik ? { altBaslik } : {})} kapat={() => { if (!bekliyor) cikis.kapat(); }} yaziSorusu={false}
        alt={<>{metin !== null && <p className="tc-km-gf-durum" role="status">{metin}</p>}{belge}<Dugme tur="ikincil" disabled={bekliyor} onClick={cikis.kapat}>{eylemler ? 'Vazgeç' : 'Kapat'}</Dugme>{eylemler}</>}
      >
        <div className="tc-km-form tc-km-akis tc-km-gf">
          <SonIs yazildi={yazildi} />
          {bolumler.length === 0 ? children : <div className="tc-km-akis-kap"><BolumListesi bolumler={bolumler} ozet={ozet} /><div className="tc-km-akis-govde tc-km-gf-govde">{children}</div></div>}
        </div>
      </Pencere>
      {cikis.soru}
    </>
  );
}
