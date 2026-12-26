import { TESIS_SAAT_DILIMI } from '#paylasilan/tesis-zamani.ts';
import { Rozet } from '../../../../../ortak/arayuz/index.ts';
import type { BekleyenDegisiklik } from '../../tipler.ts';
import './degisiklik-seridi.css';
import { canliBayatKaynagi, canliBayatSatiri, type CanliBayatlik } from './kurallar.ts';

const saat = (t: number): string => (t > 0 ? new Date(t).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short', timeZone: TESIS_SAAT_DILIMI }) : '');

// Planı eskiten değişiklikler ve canlı planı eskiten olaylar; sayfalar bunları başlıklarındaki plan durumunda açar (ortak/sayfa/PlanDurumu).
export function DegisiklikListesi({ liste }: { liste: readonly BekleyenDegisiklik[] }) {
  return (
    <ul className="tc-py-ds-liste">
      {liste.map((b) => (
        <li key={b.id}>
          <span className="tc-py-ds-ne">
            {b.dis === true ? <Rozet ton="uyari">Başka sayfa</Rozet> : <Rozet ton="bilgi">Bu sayfa</Rozet>}
            <b>{b.ne}</b>
          </span>
          <span className="tc-py-ds-kim">{[saat(b.t), b.kim === '' ? 'Kim: bilinmiyor' : b.kim].filter(Boolean).join(' · ')}</span>
          {b.ayrinti !== '' && <span className="tc-py-ds-ayrinti">{b.ayrinti}</span>}
        </li>
      ))}
      <li className="tc-py-ds-not">Değişiklikler Canlıya al şeridinde plana uygulanır ya da reddedilir; başka sayfadan geleni yalnız uygulanır.</li>
    </ul>
  );
}
export function CanliOlaylar({ canli }: { canli: CanliBayatlik }) {
  return (
    <ul className="tc-py-ds-liste tc-py-ds-canli" aria-label="Canlı planı eskiten olaylar">
      {canli.olaylar.map((o, i) => (
        <li key={`${o.neden}-${o.zaman}-${String(i)}`}>
          <span className="tc-py-ds-ne"><Rozet ton="uyari">{canliBayatKaynagi(o.neden)}</Rozet><b>{canliBayatSatiri(o)}</b></span>
          <span className="tc-py-ds-kim">{saat(Date.parse(o.zaman))}</span>
        </li>
      ))}
      <li className="tc-py-ds-not">Plan kendiliğinden değişmez; yeniden planlayıp canlıya alınca işaret kalkar.</li>
    </ul>
  );
}
