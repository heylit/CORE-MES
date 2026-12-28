// 5464: ilk operasyonu fason olan işte parça değil malzeme gider; neyin nereden alınacağı gönderilmeden yazar.
import { tamMiktar } from '../sevkiyat/disari.ts';
import type { GidecekMalzeme } from './gonderim.ts';

// Uzun liste, altındaki "Kim götürüyor?" seçimini telefonda ekranın altına iter.
const GORUNEN_YER = 3;
function yerleri(m: GidecekMalzeme): string {
  const kalan = m.yerler.length - GORUNEN_YER;
  return [
    ...m.yerler.slice(0, GORUNEN_YER).map((y) => `${y.yer === null ? 'işe verilmiş' : y.parti === null ? y.yer : `${y.yer} (${y.parti})`} ${tamMiktar(y.miktar, m.birim)}`),
    ...(kalan > 0 ? [`ve ${String(kalan)} yer daha`] : []), ...(m.eksik > 0 ? [`${tamMiktar(m.eksik, m.birim)} yok`] : []),
  ].join(', ');
}
export function MalzemeNotu({ malzemeler }: { malzemeler: readonly GidecekMalzeme[] }) {
  if (malzemeler.length === 0) return null;
  const eksik = malzemeler.some((m) => m.eksik > 0);
  return (
    <div className={eksik ? 'tc-stok-bilgi tc-stok-teslim tc-stok-bilgi-uyari' : 'tc-stok-bilgi tc-stok-teslim'} role="status">
      <p>Malzeme de firmaya geçer:</p>
      <ul>{malzemeler.map((m) => <li key={m.malzemeId}><strong>{`${m.ad ?? ''} ${tamMiktar(m.miktar, m.birim)}`.trim()}</strong>{`: ${yerleri(m)}`}</li>)}</ul>
      {eksik && <p>Eksik malzemeyle de gönderebilirsiniz; eksiği dönüşte sorulur.</p>}
    </div>
  );
}
