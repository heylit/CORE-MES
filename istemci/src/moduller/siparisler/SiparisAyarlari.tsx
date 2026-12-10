import { OdemeSecenekleri } from './OdemeSecenekleri.tsx';
import { SiparisBirimleri } from './SiparisBirimleri.tsx';

// 4341: Sistem Ayarları > Siparişler iki bölümdür: satış birimleri (3996 a) ve ödeme seçenekleri.
export function SiparisAyarlari() {
  return (
    <div className="tc-sp-ayarlar">
      <SiparisBirimleri />
      <OdemeSecenekleri />
    </div>
  );
}
