import type { LogodakiSatir } from '#paylasilan/sozlesme/logo.ts';
import { Rozet } from '../../ortak/arayuz/index.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import { miktarMetni } from './gorunum.ts';

const HAL: Record<'iptal' | 'kapandi' | 'oneri' | 'sevk-edilemez' | 'bilinmiyor', { ad: string; ton: RozetTonu }> = {
  iptal: { ad: 'İptal', ton: 'pasif' }, kapandi: { ad: 'Kapandı', ton: 'tamam' }, oneri: { ad: 'Öneri', ton: 'bilgi' },
  'sevk-edilemez': { ad: 'Sevk edilemez', ton: 'uyari' }, bilinmiyor: { ad: 'Onayı bilinmiyor', ton: 'pasif' },
};
const hali = (x: LogodakiSatir): keyof typeof HAL | null =>
  (x.iptal ? 'iptal' : x.kapali ? 'kapandi' : x.onay === null ? 'bilinmiyor' : x.onay === 'sevk-edilebilir' ? null : x.onay);

// Kalemin Logo'daki sevki ve hali; CORE sevkinin altında durur, ayrı sütun dar ekranda tabloyu sıkıştırıyordu. coreSevk null: CORE sevki ölçülmüyor ya da birimler ayrı, fark yazılmaz.
// iadeYerine: dönen parçanın yerine giden adet; Logo'da siparişe bağlanıp bağlanmadığı bilinmez, iki sayı da farklı sayılmaz.
export function LogodakiSatirBilgisi({ satir, coreSevk, iadeYerine = 0 }: { satir: LogodakiSatir | null; coreSevk: number | null; iadeYerine?: number }) {
  if (satir === null) return <span className="tc-sp-ipucu">Logo'da bilinmiyor</span>;
  const h = hali(satir);
  return (
    <>
      <span className="tc-sp-ipucu">{`Logo'da ${miktarMetni(satir.sevkEdilen)}`}</span>
      {h !== null && <Rozet ton={HAL[h].ton} gorunum="cizgi">{HAL[h].ad}</Rozet>}
      {!satir.iptal && coreSevk !== null && ![coreSevk, coreSevk - iadeYerine].includes(Number(satir.sevkEdilen)) && <Rozet ton="uyari" gorunum="cizgi">Farklı</Rozet>}
    </>
  );
}
