import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { BilgiListesi, DurumKutusu, Dugme, Kart, KilitliDeger, LogodanIsareti, Rozet, SayfaBasligi, YETKI_ADI, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { BEKLEYEN_HALI, LogoBelgeEksikleri, aynaParaMetni, eksikOzeti, useLogoBelgesi } from '../logo/disari.ts';
import { tarihMetni } from './gorunum.ts';
import { belgeTermini, logoFirmaAdi } from './logo-satiri.tsx';
import { logoBelgesindenKagit } from './pdf-sutunu.tsx';
import { siparisPdfIndir } from './siparis-pdf.ts';
import { useFiyatGorur, useOnaylayabilir } from './yazma.ts';
import './siparisler.css';

const TUR = {
  'satis-siparisi': { liste: '/siparisler', don: 'Siparişlere dön', tarih: 'Sipariş tarihi', termin: 'Termin' },
  'satis-teklifi': { liste: '/siparisler/teklifler', don: 'Tekliflere dön', tarih: 'Teklif tarihi', termin: 'İstenen teslim' },
} as const;
// Belge sipariş olmadığından bu işler yapılamaz; düğmeler nedenini söylesin diye görünür durur.
const KAPALI_NEDENI = 'Belge henüz sipariş değil; eksiği giderilince açılır.';

// 4763: eksiği yüzünden henüz sipariş ya da teklif olmamış Logo belgesinin sayfası. CORE kaydı açılınca aynı adres ona yönlenir. Teklifin
// kâğıdı sürümün formudur; teklif olmamış belgede PDF ve sipariş işleri yoktur.
export function LogoBelgesi({ tur = 'satis-siparisi' }: { tur?: keyof typeof TUR }) {
  const t = TUR[tur];
  const siparis = tur === 'satis-siparisi';
  const logoKayitNo = Number(useParams()['logoKayitNo']);
  const gezin = useNavigate();
  const { bildir } = useBildirim();
  const fiyatGorur = useFiyatGorur();
  const onaylayabilir = useOnaylayabilir();
  const [pdfSuruyor, pdfSuruyorYaz] = useState(false);
  const sorgu = useLogoBelgesi(tur, logoKayitNo);
  const listeye = () => { void gezin(t.liste); };

  if (!Number.isSafeInteger(logoKayitNo) || logoKayitNo <= 0) return <DurumKutusu durum="hata" mesaj="Logo belgesi bulunamadı" />;
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj="Logo belgesi alınamadı" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;
  if (sorgu.data.siparisId !== null) return <Navigate to={`${t.liste}/${String(sorgu.data.siparisId)}`} replace />;
  const b = sorgu.data.belge;
  if (b === null) return <DurumKutusu durum="bos" mesaj="Bu Logo belgesi artık beklemiyor."><Dugme simge="chev-left" onClick={listeye}>{t.don}</Dugme></DurumKutusu>;

  const hal = BEKLEYEN_HALI[b.hal];
  const no = b.no ?? b.logoNo;
  const pdfIndir = () => {
    pdfSuruyorYaz(true);
    siparisPdfIndir(logoBelgesindenKagit(b, fiyatGorur))
      .catch((h: unknown) => { bildir('hata', `PDF hazırlanamadı: ${hataIletisi(h, 'bilinmeyen hata')}`); })
      .finally(() => { pdfSuruyorYaz(false); });
  };
  const kapali = (etiket: string, simge: 'check' | 'truck' | 'mail') => (
    <Dugme key={etiket} simge={simge} className="tc-sbaslik-birincil" aria-disabled title={KAPALI_NEDENI} onClick={() => { bildir('bilgi', KAPALI_NEDENI); }}>
      <span className="tc-sbaslik-birincil-metin">{etiket}</span>
    </Dugme>
  );
  return (
    <section className="tc-sp tc-sp-ic">
      <SayfaBasligi
        baslik={`${no} · ${logoFirmaAdi(b)}`}
        geri={{ etiket: t.don, yap: listeye }}
        alt={(
          <span className="tc-sp-ic-rozetler">
            <LogodanIsareti />
            <Rozet ton={hal.ton}>{hal.metin}</Rozet>
            {eksikOzeti(b.eksik) !== null && <Rozet ton="uyari" gorunum="cizgi">{`Eksik: ${eksikOzeti(b.eksik) ?? ''}`}</Rozet>}
          </span>
        )}
        ek={siparis && (
          <>
            <Dugme simge="file" title="Eksik belge PDF'i; müşteriye gönderilmez" yukleniyor={pdfSuruyor} onClick={pdfIndir}>PDF</Dugme>
            {kapali('E-posta', 'mail')}
            {kapali('Sevk et', 'truck')}
            {onaylayabilir && kapali('Onayla', 'check')}
          </>
        )}
      />
      <div className="tc-sp-ic-bilgi">
        <BilgiListesi satirlar={[
          ['Firma', logoFirmaAdi(b)],
          ['Logo cari kodu', b.cariKodu === null ? null : <span key="c" className="mono">{b.cariKodu}</span>],
          ...(siparis || b.musteriSiparisNo !== null ? [['Müşteri sipariş no', b.musteriSiparisNo === null ? null : <span key="m" className="mono">{b.musteriSiparisNo}</span>] as const] : []),
        ]} />
        <BilgiListesi satirlar={[
          ['Logo no', <span key="l" className="mono">{b.logoNo}</span>],
          [t.tarih, tarihMetni(b.tarih)],
          [t.termin, siparis ? belgeTermini(b) : tarihMetni(b.termin)],
          ['Logo tutarı', !fiyatGorur ? <KilitliDeger key="t" yetki={YETKI_ADI.siparisFiyati} /> : b.net === null ? null : aynaParaMetni(b.net, b.paraBirimi)],
        ]} />
      </div>
      <Kart baslik="Eksikler ve kalemler" simge="alert">
        <LogoBelgeEksikleri tur={tur} belge={b} />
      </Kart>
    </section>
  );
}
