import { SayfaBasligi, Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';

// Teklifler (4418): teklif toplama (RFQ) listesi; talep başına tek satır. Satırlar ve sütunlar sonraki dilimde gelir.
interface TeklifSatiri { talepId: string }
const SUTUNLAR: Sutun<TeklifSatiri>[] = [];

export function Teklifler() {
  return (
    <div className="sa-ekran sa-ekran-teklifler">
      <SayfaBasligi baslik="Teklifler" simge="tag" alt="Talep başına teklif toplama (RFQ)." />
      <Tablo kip="kayit" etiket="Teklifler" sutunlar={SUTUNLAR} satirlar={[]} satirAnahtari={(s) => s.talepId} bosMesaj="Henüz teklif istenmiş talep yok." />
    </div>
  );
}
