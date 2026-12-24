import { OnayPenceresi } from './OnayPenceresi.tsx';
import './asim-onayi.css';

export type AsimSayisi = string | number;
export interface AsimSatiri {
  anahtar: string;
  ad: string;
  alt?: string;
  // Siparişi olmayan satırda yazılmaz.
  siparis?: AsimSayisi;
  onceki: AsimSayisi;
  simdiki: AsimSayisi;
  // null: sipariş aşılmadı, neden `not`ta yazar.
  fazla: AsimSayisi | null;
  birim?: string | null;
  not?: string;
}

interface Ozellikler {
  acik: boolean;
  baslik: string;
  aciklama?: string;
  satirlar: readonly AsimSatiri[];
  sutunlar?: { onceki: string; simdiki: string };
  onayMetni: string;
  vazgecMetni?: string;
  yukleniyor?: boolean;
  onayla: () => void;
  vazgec: () => void;
}

const sayi = (x: AsimSayisi): string => Number(x).toLocaleString('tr-TR', { maximumFractionDigits: 4 });

// Fazla satırı yoksa ve sipariş yazılmıyorsa birim sayıların yanındadır; öbür hâlde yalnız fazlada.
const birimli = (x: AsimSayisi, s: AsimSatiri): string => (s.siparis === undefined && s.birim ? `${sayi(x)} ${s.birim}` : sayi(x));

// Siparişi aşan sevk ve kabulün onayı: kişi onayı kararın dayandığı sayılarla birlikte görür.
export function AsimOnayi({
  acik, baslik, aciklama, satirlar, sutunlar = { onceki: 'Daha önce', simdiki: 'Şimdi' }, onayMetni, vazgecMetni, yukleniyor, onayla, vazgec,
}: Ozellikler) {
  return (
    <OnayPenceresi acik={acik} baslik={baslik} onayMetni={onayMetni} vazgecMetni={vazgecMetni} yukleniyor={yukleniyor} onayla={onayla} vazgec={vazgec}>
      <div className="tc-asim">
        {aciklama && <p className="tc-asim-aciklama">{aciklama}</p>}
        <ul className="tc-asim-liste">
          {satirlar.map((s) => (
            <li key={s.anahtar} className="tc-asim-satir">
              <div className="tc-asim-ad"><strong>{s.ad}</strong>{s.alt && <span>{s.alt}</span>}</div>
              <dl className="tc-asim-sayilar">
                {s.siparis !== undefined && <div><dt>Sipariş</dt><dd>{sayi(s.siparis)}</dd></div>}
                <div><dt>{sutunlar.onceki}</dt><dd>{birimli(s.onceki, s)}</dd></div>
                <div><dt>{sutunlar.simdiki}</dt><dd>{birimli(s.simdiki, s)}</dd></div>
                {s.fazla !== null && <div data-fazla><dt>Fazla</dt><dd>{sayi(s.fazla)} {s.birim ?? 'adet'}</dd></div>}
              </dl>
              {s.not && <p className="tc-asim-not">{s.not}</p>}
            </li>
          ))}
        </ul>
      </div>
    </OnayPenceresi>
  );
}
