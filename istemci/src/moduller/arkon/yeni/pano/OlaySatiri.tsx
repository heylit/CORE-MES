import { ANOMALI_OLAY_ETIKETI, sureMetni, type AnomaliOlayi } from '../../../../../../arkon/web/src/data/anomali.ts';
import { zamanMetni } from '../../../../ortak/veri/zaman-metni.ts';
import type { Renk } from './kurallar.ts';
import { Cip } from './ortak.tsx';

// Zaman olayı: açık olay türünün rengiyle, kapanan "kapandı" ile; dakika net aktif dakikadır. Olay günlerce açık kalabilir, saat günüyle yazılır.
const OLAY_RENGI: Record<AnomaliOlayi['tur'], Renk> = {
  'gec-giris': 'stop', 'gec-teslim': 'hazard', 'ardil-etkisi': 'hold', 'teslim-riski': 'stop', 'toplu-tutarsiz': 'hazard', 'bitis-kaymasi': 'hold', 'sure-asimi': 'hold',
};
export function OlaySatiri({ o }: { o: AnomaliOlayi }) {
  const yer = [o.istasyon?.ad, o.kaynak?.ad].filter((x): x is string => !!x).join(' · ');
  return (
    <div className="tc-ay3-anom-satir">
      <div><b>{o.emirNo ?? `İş ${o.isEmriId}`}{o.opNo !== null ? ` · OP ${o.opNo}` : ''}</b>{yer ? <small className="tc-ay3-not"> {yer}</small> : null}</div>
      <div className="mono" title={o.tur === 'teslim-riski' ? 'Teslim gününün sonundan sonra (takvim)' : 'Net aktif süre'}>{sureMetni(o.dakika)}</div>
      <div className="tc-ay3-anom-sag">
        <Cip renk={o.kapanis === null ? OLAY_RENGI[o.tur] : 'done'} simge={o.kapanis === null ? 'clock' : 'check'}>{ANOMALI_OLAY_ETIKETI[o.tur]}{o.kapanis === null ? '' : ' · kapandı'}</Cip>
        {o.planAni !== null && <small title="Olay açıldığındaki plan">plan {zamanMetni(o.planAni)}</small>}
        {o.gercekAni !== null && <small>gerçekleşen {zamanMetni(o.gercekAni)}</small>}
        {o.tabanDakika !== null && <small title="Sabit taban plana göre; yalnız bilgi">tabana göre {sureMetni(Math.max(0, o.tabanDakika))}</small>}
      </div>
    </div>
  );
}
