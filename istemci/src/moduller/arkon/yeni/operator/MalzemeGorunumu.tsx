import type { ReactNode } from 'react';
import type { useIsim } from '../../../stok/disari.ts';
import { GidenOzeti } from './Sepetler.tsx';

export type MalzemeSayfasi = 'al' | 'et' | 'ikisi';

// İki iş ayrı sayfadadır: Teslim al (gelen ve istenecek malzeme) ve Teslim et (giden parça). İş akışı yokken tek giriş vardır, sayfa ikisini
// alt alta gösterir. Seçili işin olmayanlar kapalı satırda, sayısıyla durur.
export function MalzemeGorunumu({ isim, sayfa, istasyon, emirId, urunKodu }: {
  isim: Pick<ReturnType<typeof useIsim>, 'malzeme' | 'gonder' | 'digerGelen' | 'digerGiden'>; sayfa: MalzemeSayfasi; istasyon: string; emirId: number | null; urunKodu: string | null;
}) {
  const ikili = sayfa === 'ikisi' && emirId !== null;
  const bolum = (ad: string, icerik: ReactNode) => <section key={ad} aria-label={ad}>{ikili ? <h3 className="tc-ay1-ust-yazi">{ad}</h3> : null}{icerik}</section>;
  // İş yokken tek satır yeter; bekleyen gelen de giden de aynı sayfada durur.
  const al = sayfa !== 'et' || emirId === null, et = sayfa !== 'al' || emirId === null;
  return (
    <div className="tc-ay1-malzeme">
      {al ? bolum('Teslim al', <>{isim.malzeme}{isim.digerGelen}</>) : null}
      {et ? bolum('Teslim et', <>{emirId === null ? null : <><GidenOzeti istasyon={istasyon} emirId={emirId} urunKodu={urunKodu} />{isim.gonder}</>}{isim.digerGiden}</>) : null}
    </div>
  );
}
