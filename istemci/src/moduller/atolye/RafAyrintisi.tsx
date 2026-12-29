import { useEffect, useRef, type ReactNode } from 'react';
import { Dugme } from '../../ortak/arayuz/index.ts';
import { kayanKap } from './kayan-kap.ts';

// Bir rafın ayrıntısı: üstte bütün raflara dönüş, altında DepoGorunumu. Fabrika Haritası ve Stok Merkezi aynı çerçeveyi kullanır.
export function RafAyrintisi({ geri, sol, sag, children }: { geri: () => void; sol?: ReactNode; sag?: ReactNode; children: ReactNode }) {
  const ust = useRef<HTMLDivElement>(null);
  // Uzun listenin ortasından açılınca sayfa ortasında kalmasın: dönüş düğmesi görünür yerde başlar.
  useEffect(() => {
    const u = ust.current;
    if (!u) return;
    const kap = kayanKap(u);
    if (kap) kap.scrollTop = 0;
    if (u.getBoundingClientRect().top > window.innerHeight / 2) u.scrollIntoView?.({ block: 'start' });
  }, []);
  return (
    <div className="tc-atolye-depo-paneli">
      <div ref={ust} className="tc-atolye-depo-paneli-ust">
        <div className="tc-atolye-depo-paneli-sol"><Dugme simge="chev-left" onClick={geri}>Bütün raflar</Dugme>{sol}</div>
        {sag}
      </div>
      {children}
    </div>
  );
}
