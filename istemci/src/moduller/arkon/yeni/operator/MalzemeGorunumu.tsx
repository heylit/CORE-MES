import type { ReactNode } from 'react';
import type { useIsim } from '../../../stok/disari.ts';
import { SayacTupleri } from './Sepetler.tsx';

// İşin malzemesinin tek görünümü: sayılar ve etiket, işin malzemeleri (teslim al, iste), Teslim et, Diğer. Basılan adımın bölümü önce gelir;
// Teslim et için uzun malzeme listesi kaydırılmaz.
export function MalzemeGorunumu({ isim, once, istasyon, emirId, opNo, urunKodu, hedef }: {
  isim: Pick<ReturnType<typeof useIsim>, 'malzeme' | 'gonder' | 'diger'>; once: 'al' | 'et'; istasyon: string; emirId: number | null; opNo: number | null; urunKodu: string | null; hedef: number;
}) {
  const bolum = (ad: string, icerik: ReactNode) => <section key={ad} aria-label={ad}><h3 className="tc-ay1-ust-yazi">{ad}</h3>{icerik}</section>;
  // İş yokken tek satır yeter: gösterilecek malzeme de teslim edilecek parça da yoktur.
  const isin = emirId === null ? [bolum('İşin malzemesi', isim.malzeme)] : [bolum('İşin malzemesi', isim.malzeme), bolum('Teslim et', isim.gonder)];
  return (
    <div className="tc-ay1-malzeme">
      {emirId === null ? null : <SayacTupleri istasyon={istasyon} emirId={emirId} opNo={opNo} urunKodu={urunKodu} hedef={hedef} />}
      {once === 'et' ? isin.reverse() : isin}
      {isim.diger === null ? null : bolum('Diğer', isim.diger)}
    </div>
  );
}
