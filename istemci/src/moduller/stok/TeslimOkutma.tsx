import type { OkutCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Rozet } from '../../ortak/arayuz/index.ts';
import { teslimOkutIletisi } from './okut-akisi.ts';
import { GelenTeslim } from './sepet-satirlari.tsx';
import { TeslimSatiri } from './TeslimSatiri.tsx';

// 4404 D4 (A2): malzeme etiketi okutulunca. Alan istasyon tek dokunuşla alır ("Teslim al, 40"), eksik gelirse miktarı yazar ya da reddeder;
// alınca ya da reddedince sonuç kapanır. Öteki durumlarda (gönderen, başka istasyon, eski etiket) yalnız bilgi.
export function TeslimOkutmaSonucu({ c, salt, kapat }: { c: Extract<OkutCozCevabi, { tur: 'teslim' }>; salt: boolean; kapat: () => void }) {
  const t = c.teslim;
  const eski = c.eylem === 'kapandi';
  return (
    <section className="tc-stok-is tc-stok-okut-sonuc" aria-label="Okutma sonucu">
      <div className="tc-stok-form">
        <div className="tc-stok-okut-sonuc-bas">
          <Rozet ton={eski ? 'uyari' : 'tamam'}>Malzeme etiketi</Rozet>
          <strong>{t.malzemeAd ?? `Malzeme #${t.malzemeId}`}</strong>
          <span className="tc-stok-mono">{t.no}</span>
          <Dugme simge="x" aria-label="Okutma sonucunu kapat" onClick={kapat} />
        </div>
        <p className={eski ? 'tc-stok-bilgi tc-stok-bilgi-uyari' : 'tc-stok-bilgi'} role="status">{teslimOkutIletisi(c)}</p>
        <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Malzeme etiketinin teslimi">
          {c.eylem === 'teslim-al' && !salt ? <GelenTeslim t={t} bitti={kapat} /> : <TeslimSatiri t={t} />}
        </ul>
      </div>
    </section>
  );
}
