import type { ReactNode } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import './yan-panel.css';

// Genişte İşim'in sağında açık duran sütun: seçilen görünüm ve hangi işin olduğu. İçeriği terminal verir; pencere açıkken çizilmez.
export function YanPanel({ baslik, isAdi, buyut, kapat, children }: {
  baslik: string; isAdi: { no: string; op: string } | null; buyut: (() => void) | null; kapat: (() => void) | null; children: ReactNode;
}) {
  return (
    <aside className="tc-ay1-yan" aria-label={baslik}>
      <header className="tc-ay1-yan-bas">
        <div><h2>{baslik}</h2>{isAdi ? <p className="tc-ay1-resim-isi"><b className="tc-ay1-mono">{isAdi.no}</b><span>{isAdi.op}</span></p> : null}</div>
        {buyut ? <button type="button" className="tc-ay1-simge-dugme" onClick={buyut} title="Pencerede aç" aria-label="Pencerede aç"><Simge ad="expand" /></button> : null}
        {kapat ? <button type="button" className="tc-ay1-simge-dugme" onClick={kapat} title="Paneli kapat" aria-label="Paneli kapat"><Simge ad="x" /></button> : null}
      </header>
      <div className="tc-ay1-yan-govde">{children}</div>
    </aside>
  );
}
