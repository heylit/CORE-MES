import { SayfaBasligi } from '../../ortak/arayuz/SayfaBasligi.tsx';
import { TeslimPerformansiEkrani } from '../../ortak/arayuz/TeslimPerformansi.tsx';
import { anahtarlar } from './anahtarlar.ts';

// 4324 D1: satış siparişi satırlarında OTD, In-Full, OTIF; satır siparişi açar.
export function TeslimPerformansi() {
  return (
    <section className="tc-sayfa">
      <SayfaBasligi baslik="Teslim performansı" simge="chart" />
      <TeslimPerformansiEkrani uc="/siparisler/teslim-performansi" anahtar={anahtarlar.teslimPerformansi} firmaBasligi="Müşteri"
        belgeAdresi={(s) => `/siparisler/${String(s.belgeId)}`} yazmaIslemi="siparisler.yaz" />
    </section>
  );
}
