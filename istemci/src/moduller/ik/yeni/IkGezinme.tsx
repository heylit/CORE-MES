import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiltreCipleri, Sekmeler, type Sekme } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import type { IkKoku } from './gorunumler.ts';
import { maddeAcik, menuAlanlari, menuMaddeleri, type MenuMaddesi } from './menu.ts';
import './ik-yeni.css';

const ALAN_SIMGELERI: Readonly<Record<string, SimgeAdi>> = {
  Bugün: 'bell', Çalışanlar: 'users', Zaman: 'clock', Bordro: 'lira', Gelişim: 'target', Yönetim: 'gear',
};

// İK'nın gezinmesi (4879 a): İnsan Kaynakları'nda altı alan sekmedir, alanın birden çok sayfası altındaki çiplerdedir. İK İşlemlerim'in
// yedi maddesi tek sıra sekmedir. Kişinin açamadığı madde çizilmez; maddesi kalmayan alan da çizilmez.
export function IkGezinme({ kok, secili, children }: { kok: IkKoku; secili: string | null; children?: ReactNode }) {
  const git = useNavigate();
  const yetki = useYetki();
  const oku = yetki.var('ik.oku');
  const acik = (m: MenuMaddesi) => maddeAcik(m, yetki, oku);
  const ac = (m: MenuMaddesi | undefined) => { if (m) void git(m.yol); };
  const alanlar = menuAlanlari(kok).map((a) => ({ ...a, maddeler: a.maddeler.filter(acik) })).filter((a) => a.maddeler.length > 0);
  const alan = kok === '/ik' ? alanlar.find((a) => a.maddeler.some((m) => m.anahtar === secili)) : undefined;
  const sekmeler: readonly Sekme<string>[] = kok === '/ik'
    ? alanlar.map((a) => ({ anahtar: a.baslik, baslik: a.baslik, ...(ALAN_SIMGELERI[a.baslik] ? { simge: ALAN_SIMGELERI[a.baslik] } : {}) }))
    : menuMaddeleri(kok).filter(acik).map((m) => ({ anahtar: m.anahtar, baslik: m.baslik, ...(m.simge ? { simge: m.simge } : {}) }));
  const cipler = useRef<HTMLDivElement>(null);
  // Telefonda çipler yana kayar: açık sayfanın çipi görünür kalır.
  useLayoutEffect(() => {
    const cip = cipler.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (cip?.parentElement) cip.parentElement.scrollLeft = cip.offsetLeft - cip.parentElement.offsetLeft - (cip.parentElement.clientWidth - cip.offsetWidth) / 2;
  }, [secili, alan?.baslik]);
  const sec = (anahtar: string) => {
    ac(kok === '/ik' ? alanlar.find((a) => a.baslik === anahtar)?.maddeler[0] : menuMaddeleri(kok).find((m) => m.anahtar === anahtar));
  };
  return (
    <>
      <div className="tc-ik-ust">
        <Sekmeler etiket={kok === '/ik' ? 'İnsan Kaynakları' : 'İK İşlemlerim'} sekmeler={sekmeler} secili={(kok === '/ik' ? alan?.baslik : secili) ?? ''} sec={sec} />
        {children && <div className="tc-ik-arac">{children}</div>}
      </div>
      {alan && alan.maddeler.length > 1 && (
        <div ref={cipler} className="tc-ik-sayfalar">
          <FiltreCipleri
            etiket={`${alan.baslik} sayfaları`} secenekler={alan.maddeler.map((m) => ({ deger: m.anahtar, baslik: m.baslik }))}
            secili={secili ?? ''} sec={(a) => { ac(alan.maddeler.find((m) => m.anahtar === a)); }}
          />
        </div>
      )}
    </>
  );
}
