import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import './durus-nedeni.css';

// Duruş ve hatalı parça nedenlerinin ortak sayfası: bütün nedenler ikonuyla tek sayfada; sığmazsa (telefon, büyük yazı) önce gruplar.

// "Bekleme(Kalite" gibi boşluksuz yazılmış ad dar karoda taşar: ayraçtan önce bölünebilir, ad değişmez.
const araliBol = (ad: string): string => ad.replace(/(\S)\(/g, '$1\u200B(');

// Ölçüm hep "hepsi" düzeninde yapılır: pencere büyüyünce ya da üstteki alan küçülünce sayfa gruplardan geri dönebilsin.
function useSigar(anahtar: string): readonly [RefObject<HTMLDivElement>, boolean] {
  const kutu = useRef<HTMLDivElement>(null);
  const [sigar, sigarYaz] = useState(true);
  const [deneme, denemeYaz] = useState(0);
  const [olculen, olculenYaz] = useState(anahtar);
  if (olculen !== anahtar) { olculenYaz(anahtar); sigarYaz(true); denemeYaz(deneme + 1); }
  useLayoutEffect(() => {
    const el = kutu.current;
    if (el) sigarYaz(el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1);
  }, [deneme]);
  useEffect(() => {
    const yeniden = () => { sigarYaz(true); denemeYaz((n) => n + 1); };
    window.addEventListener('resize', yeniden);
    return () => { window.removeEventListener('resize', yeniden); };
  }, []);
  return [kutu, sigar];
}

export interface NedenKarosu {
  kod: string; ad: string; simge: SimgeAdi;
  // isaret: ana simgenin köşesindeki küçük işaret. ek: adın altındaki kısa satır, her ekranda durur. gerekce: önerinin nedeni, dar ekranda yazmaz.
  isaret: SimgeAdi | null; ek?: ReactNode; gerekce?: string | undefined; onerilen?: boolean; sik?: boolean;
}
export interface NedenGrubu<K extends string> { id: K; ad: string; simge: SimgeAdi; nedenler: readonly NedenKarosu[] }

// Ad sonundaki "(Operatör)" gibi ayraçlar ikinci satıra iner: benzer iki neden kimin olduğundan ayrılır, ad değişmez.
const adiBol = (ad: string): readonly [string, string | null] => {
  const e = /^(.*?\S)\s*((?:\([^()]*\)\s*)+)$/.exec(ad);
  return e ? [e[1]!, e[2]!.trim()] : [ad, null];
};

export function NedenSayfasi<K extends string>({ ad, gruplar, ust, grup, grupSec, sec, secili, kilitli = false, sigmaAnahtari = '' }: {
  ad: string; gruplar: readonly NedenGrubu<K>[];
  // ust: gruplu düzende en üstte duran sık seçilenler.
  ust: readonly NedenKarosu[];
  grup: K | null; grupSec: (g: K) => void; sec: (kod: string) => void;
  // secili verilirse karolar seçenektir (null: seçilmedi); verilmezse dokunmak kaydeder.
  secili?: string | null;
  // kilitli: açan dokunuşun ikincisi sayfanın altına gelen nedeni seçmesin.
  kilitli?: boolean;
  // Sayfanın çevresindeki alanın boyu değişince değişir: sığma yeniden ölçülür.
  sigmaAnahtari?: string;
}) {
  const secmeli = secili !== undefined;
  const acik = gruplar.find((x) => x.id === grup) ?? null;
  // Açık grup da anahtardadır: grup açıkken ölçülen boy bütün nedenlerin boyu değildir, gruptan çıkınca yeniden ölçülür.
  const [kutu, sigar] = useSigar(`${gruplar.map((x) => x.nedenler.length).join()}|${acik?.id ?? ''}|${sigmaAnahtari}`);
  const karo = (r: NedenKarosu, buyuk = false) => {
    const [metin, ayrac] = secmeli ? adiBol(r.ad) : [r.ad, null];
    return (
      <button key={r.kod} type="button" className="tc-dn-karo" {...(secmeli ? { role: 'radio', 'aria-checked': secili === r.kod } : {})}
        data-buyuk={buyuk || undefined} data-onerilen={r.onerilen || undefined} data-sik={r.sik || undefined}
        data-kilitli={kilitli ? '' : undefined} aria-disabled={kilitli || undefined} onClick={() => { if (!kilitli) sec(r.kod); }}>
        <span className="tc-dn-simge" aria-hidden="true"><Simge ad={secili === r.kod ? 'check' : r.simge} boyut="b" />{r.isaret && secili !== r.kod ? <i data-isaret={r.isaret}><Simge ad={r.isaret} boyut="k" /></i> : null}</span>
        <span className="tc-dn-yazi"><b>{araliBol(metin)}</b>{ayrac ? <> <em>{ayrac}</em></> : null}{r.gerekce ? <small data-gerekce="">{r.gerekce}</small> : null}{r.ek ? <small>{r.ek}</small> : null}</span>
      </button>
    );
  };
  return (
    <div className="tc-dn" ref={kutu} data-duzen={acik ? 'grup' : sigar ? 'hepsi' : 'gruplar'} aria-label={ad} role={secmeli ? 'radiogroup' : 'group'}>
      {acik ? <div className="tc-dn-karolar">{acik.nedenler.map((r) => karo(r, true))}</div>
        : sigar ? gruplar.map((x) => (
          <div key={x.id} className="tc-dn-grup" role="group" aria-label={x.ad} data-sayi={Math.min(x.nedenler.length, 8)}>
            <span className="tc-dn-grup-adi"><Simge ad={x.simge} boyut="k" />{x.ad}</span><div>{x.nedenler.map((r) => karo(r))}</div>
          </div>
        ))
          : <>
            {ust.length > 0 ? <div className="tc-dn-ust" role="group" aria-label="Sık seçilen">{ust.map((r) => karo(r))}</div> : null}
            <div className="tc-dn-gruplar" role="group" aria-label="Gruplar">
              {gruplar.map((x) => {
                const secilen = secmeli ? x.nedenler.find((r) => r.kod === secili) : undefined;
                return (
                  <button key={x.id} type="button" className="tc-dn-grup-tusu" data-secili={secilen ? '' : undefined}
                    aria-label={`${x.ad}, ${String(x.nedenler.length)} neden${secilen ? `, seçilen: ${secilen.ad}` : ''}`} onClick={() => { if (!kilitli) grupSec(x.id); }}>
                    <span className="tc-dn-simge" aria-hidden="true"><Simge ad={secilen ? 'check' : x.simge} boyut="b" /></span><b>{x.ad}</b><small>{String(x.nedenler.length)}</small>
                  </button>
                );
              })}
            </div>
          </>}
    </div>
  );
}
