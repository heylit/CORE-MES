import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BilgiListesi, DurumKutusu, Dugme, Kart, KilitliDeger, LogodanIsareti, Rozet, SayfaBasligi, YETKI_ADI, useBildirim } from '../../../ortak/arayuz/index.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { BEKLEYEN_HALI, LogoBelgeEksikleri, aynaParaMetni, eksikOzeti, useLogoBelgesi } from '../../logo/disari.ts';
import { yenile } from '../merkez/store.ts';
import { fiyatKilitli, fmtDate } from '../merkez/util.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import { logoBelgeNo, logoBelgesininEmri, logoFirmaAdi } from './logo-satiri.tsx';

// Belge sipariş olmadığından bu işler yapılamaz; düğmeler nedenini söylesin diye görünür durur.
const KAPALI_NEDENI = 'Belge henüz sipariş değil; eksiği giderilince açılır.';

// 4763: eksiği yüzünden henüz sipariş olmamış Logo belgesinin sayfası (?logo=<Logo kayıt no>). Sipariş açılınca aynı adres siparişe gider.
export function LogoSiparisBelgesi({ logoKayitNo }: { logoKayitNo: number }) {
  const [, adresYaz] = useSearchParams();
  const { bildir } = useBildirim();
  const yazar = useYetki().var('satin-alma.yaz');
  const kilit = fiyatKilitli();
  const [kagitAcik, kagitAcikYaz] = useState(false);
  const logo = useKurumLogosu(!kilit && kagitAcik);
  const sorgu = useLogoBelgesi('satin-alma-siparisi', logoKayitNo);
  const siparisId = sorgu.data?.siparisId ?? null;
  // Sipariş listesi açılış verisindedir: yeni sipariş orada görünmeden adresi açılamaz.
  useEffect(() => {
    if (siparisId === null) return undefined;
    let canli = true;
    void yenile().finally(() => { if (canli) adresYaz({ siparis: String(siparisId) }, { replace: true }); });
    return () => { canli = false; };
  }, [siparisId, adresYaz]);
  const listeye = () => { adresYaz((eski) => { const y = new URLSearchParams(eski); y.delete('logo'); return y; }); };

  if (sorgu.isPending || siparisId !== null) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj="Logo belgesi alınamadı" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;
  const b = sorgu.data.belge;
  if (b === null) return <DurumKutusu durum="bos" mesaj="Bu Logo belgesi artık beklemiyor."><Dugme simge="chev-left" onClick={listeye}>Siparişlere dön</Dugme></DurumKutusu>;

  const hal = BEKLEYEN_HALI[b.hal];
  const eksik = eksikOzeti(b.eksik);
  const kapali = (etiket: string, simge: 'mail' | 'edit') => (
    <Dugme simge={simge} aria-disabled title={KAPALI_NEDENI} onClick={() => { bildir('bilgi', KAPALI_NEDENI); }}>{etiket}</Dugme>
  );
  return (
    <div className="sa-ekran sa-ekran-ayrinti sa-ekran-siparis">
      <SayfaBasligi
        baslik={logoBelgeNo(b)}
        geri={{ etiket: 'Siparişlere dön', yap: listeye }}
        alt={(
          <span className="sa-tek-bilgi">
            <span className="sa-sp-tedarikci">{logoFirmaAdi(b)}</span>
            <LogodanIsareti />
            <Rozet ton={hal.ton}>{hal.metin}</Rozet>
            {eksik !== null && <Rozet ton="uyari" gorunum="cizgi">{`Eksik: ${eksik}`}</Rozet>}
          </span>
        )}
        ek={(
          <span className="sa-sp-belge-dugmeleri">
            {!kilit && <Dugme simge="file" title="Eksik belge PDF'i; tedarikçiye gönderilmez" onClick={() => { kagitAcikYaz(true); }}>Sipariş emri formu</Dugme>}
            {yazar && kapali('Sipariş onay maili', 'mail')}
            {yazar && kapali('Siparişi düzenle', 'edit')}
          </span>
        )}
      />
      <div className="sa-ts-bilgi">
        <BilgiListesi satirlar={[
          ['Tedarikçi', logoFirmaAdi(b)],
          ['Logo cari kodu', b.cariKodu === null ? null : <span key="c" className="mono">{b.cariKodu}</span>],
          ['Logo no', <span key="l" className="mono">{b.logoNo}</span>],
        ]} />
        <BilgiListesi satirlar={[
          ['Sipariş tarihi', fmtDate(b.tarih)],
          ['Beklenen teslim', b.termin === null ? null : fmtDate(b.termin)],
          ['Logo tutarı', kilit ? <KilitliDeger key="t" yetki={YETKI_ADI.satinAlmaFiyati} /> : b.net === null ? null : aynaParaMetni(b.net, b.paraBirimi)],
        ]} />
      </div>
      <Kart baslik="Eksikler ve kalemler" simge="alert">
        <LogoBelgeEksikleri tur="satin-alma-siparisi" belge={b} />
      </Kart>
      <BelgePenceresi baslik="Satınalma Sipariş Emri" html={kagitAcik && !kilit ? logoBelgesininEmri(b, logo.data?.logo ?? null) : null} kapat={() => { kagitAcikYaz(false); }} />
    </div>
  );
}
