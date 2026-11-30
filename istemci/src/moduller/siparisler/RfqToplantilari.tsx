import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { RfqAyrintisi, RfqToplantilariCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { TOPLANTI_DURUM_ADLARI, type ToplantiDurumu } from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import { DurumKutusu, Kart, Rozet, Simge, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';

type Satir = RfqToplantilariCevabi['toplantilar'][number];
const DURUM_TONU: Readonly<Record<ToplantiDurumu, RozetTonu>> = { planlandi: 'bilgi', yapildi: 'tamam', iptal: 'pasif' };

// 4001-7: RFQ'ya bağlı toplantı RFQ'dan açılır (Toplantılar'ın formu üretilebilirlik GG şablonu ve Konu=RFQ ile başlar). Düğme toplantı
// yazabilene ve iptal olmayan RFQ'da; RFQ her aşamada açılabildiği için sekmelerin üstünde durur.
export function ToplantiAcBaglantisi({ rfq }: { rfq: RfqAyrintisi }) {
  const yetki = useYetki();
  if (rfq.durum === 'iptal' || !yetki.var('sayfa.toplantilar') || !yetki.var('toplantilar.yaz')) return null;
  return (
    <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/toplantilar/yeni?rfq=${String(rfq.id)}`}>
      <Simge ad="calendar" />Toplantı aç
    </Link>
  );
}

// Liste toplantı modülünün kuralıyla gelir (kişi görebildiği toplantıları görür); bağlantı Toplantılar sayfasını açabilene.
export function RfqToplantilariKarti({ rfq }: { rfq: RfqAyrintisi }) {
  const sayfaVar = useYetki().var('sayfa.toplantilar');
  const q = useQuery({
    queryKey: anahtarlar.rfqToplantilari(rfq.id),
    queryFn: () => api.get<RfqToplantilariCevabi>(`/siparisler/rfq/${String(rfq.id)}/toplantilar`),
  });
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'baslik', baslik: 'Toplantı', hucre: (t) => (sayfaVar ? <Link to={`/toplantilar/${String(t.id)}`}>{t.baslik}</Link> : t.baslik), csv: (t) => t.baslik },
    { anahtar: 'baslangic', baslik: 'Başlangıç', kirilmaz: true, hucre: (t) => zamanMetni(t.baslangic) },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, hucre: (t) => <Rozet ton={DURUM_TONU[t.durum]}>{TOPLANTI_DURUM_ADLARI[t.durum]}</Rozet>, csv: (t) => TOPLANTI_DURUM_ADLARI[t.durum] },
  ];
  return (
    <Kart baslik="Toplantılar">
      {q.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Toplantılar alınamadı')} yenile={() => { void q.refetch(); }} />}
      {q.data === undefined && !q.isError && <DurumKutusu durum="yukleniyor" mesaj="Toplantılar yükleniyor" />}
      {q.data !== undefined && (
        <Tablo etiket="RFQ toplantıları" sutunlar={sutunlar} satirlar={q.data.toplantilar} satirAnahtari={(t) => t.id} bosMesaj="Bu RFQ'ya bağlı toplantı yok." />
      )}
    </Kart>
  );
}
