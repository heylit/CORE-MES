import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { AsamaSeridi, Dugme, DurumKutusu, KlasorBaglantisi, Rozet, Sekmeler, panelKimligi, sekmeKimligi } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { RfqBilgiSekmesi } from './RfqBilgiSekmesi.tsx';
import { BekletPenceresi, DegerlendirmeKarti, GecisPenceresi, KararKarti, type Duzenleme } from './RfqDegerlendirme.tsx';
import { RfqGirisi } from './RfqGirisi.tsx';
import { IptalPenceresi, TeklifHazirlaPenceresi } from './RfqPencereleri.tsx';
import { RfqTeklifSekmesi } from './RfqTeklifSekmesi.tsx';
import { ToplantiAcBaglantisi } from './RfqToplantilari.tsx';
import { RFQ_ASAMALARI, RFQ_ASAMA_SEKMELERI, RFQ_DURUMU, rfqAcilisSekmesi, rfqDuzenlenir, rfqAsamaSekmesiMi, rfqSeridi, type RfqAsamaSekmesi } from './rfq-gorunum.ts';
import { SayfaBasligi } from './SayfaBasligi.tsx';
import { useRfqDegerlendirir, useRfqYazar, useYazabilir } from './yazma.ts';
import './siparisler.css';
import './rfq.css';

// Kayıt sayfası kabuktur: başlık, aşama şeridi, sekmeler ve pencereler. Giriş formu, RFQ ve teklif sekmeleri ile pencereler kendi dosyalarındadır.
function useRfq(id: number | null) {
  return useQuery({
    queryKey: anahtarlar.rfq(id ?? 0),
    queryFn: () => api.get<RfqAyrintisi>(`/siparisler/rfq/${String(id)}`),
    enabled: id !== null && Number.isInteger(id) && id > 0,
  });
}
const idOku = (ham: string | undefined): number | null => (ham === undefined ? null : Number(ham));

type Pencere = 'iptal' | 'gonder' | 'beklet' | 'devam' | 'teklif';

type DuzenlenenKart = 'bilgi' | 'rfq-formu' | 'on-teknik' | 'go-no-go';
const DUZENLENEN_SEKMESI: Record<DuzenlenenKart, RfqAsamaSekmesi> = { bilgi: 'rfq', 'rfq-formu': 'rfq', 'on-teknik': 'on-teknik', 'go-no-go': 'go-no-go' };
const DUZENLENEN_ADI: Record<DuzenlenenKart, string> = { bilgi: 'RFQ bilgileri', 'rfq-formu': 'RFQ formu', 'on-teknik': 'Ön teknik değerlendirme', 'go-no-go': 'GO / NO-GO' };

function Ayrinti({ rfq, bilgiDuzenle = false }: { rfq: RfqAyrintisi; bilgiDuzenle?: boolean }) {
  const gezin = useNavigate();
  const yazar = useRfqYazar();
  const degerlendirir = useRfqDegerlendirir();
  const teklifAcar = useYazabilir();
  const [pencere, pencereYaz] = useState<Pencere | null>(null);
  // 4001-1 a: kartlar yerinde düzenlenir; aynı anda tek kart (öteki kartların düzenle düğmesi bu sürede pasiftir).
  const [duzenlenen, duzenlenenYaz] = useState<DuzenlenenKart | null>(bilgiDuzenle && rfqDuzenlenir(rfq, 'rfq') ? 'bilgi' : null);
  const duzenleme = (ad: DuzenlenenKart): Duzenleme => ({
    acik: duzenlenen === ad,
    ac: duzenlenen === null ? () => duzenlenenYaz(ad) : null,
    kapat: () => {
      duzenlenenYaz(null);
      if (bilgiDuzenle) void gezin(`/siparisler/rfq/${String(rfq.id)}`, { replace: true });
    },
  });
  // Sekme adreste durur (?sekme=): bağlantı ve geri tuşu aynı sekmeyi açar; adreste yoksa RFQ'nun bulunduğu aşama.
  const [adres, adresYaz] = useSearchParams();
  const istenen = adres.get('sekme');
  const sekme: RfqAsamaSekmesi = rfqAsamaSekmesiMi(istenen) ? istenen : rfqAcilisSekmesi(rfq.durum, rfq.oncekiDurum);
  const sekmeSec = (s: RfqAsamaSekmesi) => { adresYaz((a) => { const y = new URLSearchParams(a); y.set('sekme', s); return y; }, { replace: true }); };
  const acikSekme = duzenlenen === null ? null : DUZENLENEN_SEKMESI[duzenlenen];
  const kapat = () => pencereYaz(null);
  const durum = RFQ_DURUMU[rfq.durum];
  const serit = rfqSeridi(rfq.durum, rfq.oncekiDurum);
  const iptalEdilir = yazar && rfq.durum !== 'teklife-dondu' && rfq.durum !== 'no-go' && rfq.durum !== 'iptal';
  const bekletilir = degerlendirir && (rfq.durum === 'degerlendirmede' || rfq.durum === 'karar-bekliyor');
  // Etiket durduğu ya da beklediği aşamanın altına yazılır (şerit aşama sırasına göre dizinlenir).
  const etiket = rfq.durum === 'iptal' ? 'İptal edildi' : rfq.durum === 'taslak' ? 'Taslak' : rfq.durum === 'beklemede' ? 'Beklemede' : null;
  const bilgi = etiket === null ? [] : [...Array<null>(serit.sira).fill(null), etiket];
  return (
    <section className="tc-sp tc-sp-rfq-sayfa">
      <SayfaBasligi
        baslik={`${rfq.no}: ${rfq.konu}`}
        alt={`${rfq.firmaAd ?? `Firma ${rfq.firmaId}`}${rfq.musteriRfqNo === null ? '' : ` · Müşteri RFQ ${rfq.musteriRfqNo}`} · Açılış ${zamanMetni(rfq.olusturma)}${rfq.olusturan === null ? '' : ` · ${rfq.olusturan}`}`}
        ek={<Rozet ton={durum.ton}>{durum.etiket}</Rozet>}
        geriYol="/siparisler/rfq"
        geriMetni="RFQ listesine dön"
      />
      <AsamaSeridi etiket="RFQ aşamaları" asamalar={RFQ_ASAMALARI} sira={serit.sira} durdu={serit.durdu} bilgi={bilgi} />
      {rfq.durum === 'iptal' && rfq.iptalNedeni !== null && <p className="tc-sp-bildirim" role="status">{`İptal nedeni: ${rfq.iptalNedeni}`}</p>}
      {rfq.durum === 'beklemede' && (
        <div className="tc-sp-bildirim tc-sp-rfq-bekleme" role="status">
          <span>{`Beklemede: ${rfq.beklemeNotu ?? ''}`}</span>
          {degerlendirir && <Dugme simge="play" onClick={() => pencereYaz('devam')}>Devam et</Dugme>}
        </div>
      )}
      {/* Her aşamada geçerli işlemler sekmenin üstünde: değerlendirici ön teknik sekmesinden de bekletir. */}
      <div className="tc-sp-islemler tc-sp-rfq-genel">
        {bekletilir && <Dugme simge="pause" onClick={() => pencereYaz('beklet')}>Beklet</Dugme>}
        {iptalEdilir && <Dugme simge="x" onClick={() => pencereYaz('iptal')}>İptal et</Dugme>}
        <ToplantiAcBaglantisi rfq={rfq} />
        <KlasorBaglantisi tur="rfq" id={rfq.id} />
      </div>
      <Sekmeler etiket="RFQ aşamaları sekmeleri" sekmeler={RFQ_ASAMA_SEKMELERI} secili={sekme} sec={sekmeSec} kimlik="tc-sp-rfq" />
      {acikSekme !== null && acikSekme !== sekme && duzenlenen !== null && (
        <div className="tc-sp-bildirim tc-sp-rfq-bekleme" role="status">
          <span>{`Kaydedilmemiş düzenleme: ${DUZENLENEN_ADI[duzenlenen]}. Girdikleriniz duruyor.`}</span>
          <Dugme simge="edit" onClick={() => sekmeSec(acikSekme)}>Düzenlemeye dön</Dugme>
        </div>
      )}
      {/* 4056: düzenlenen kartın sekmesi başka sekmeye geçilince gizlenir, kaldırılmaz; girilenler kaybolmaz. */}
      {RFQ_ASAMA_SEKMELERI.map(({ anahtar: s }) => (s === sekme || s === acikSekme) && (
        <div key={s} className="tc-sp-yigin" role="tabpanel" hidden={s !== sekme} id={panelKimligi('tc-sp-rfq', s)} aria-labelledby={sekmeKimligi('tc-sp-rfq', s)}>
          {s === 'rfq' && <RfqBilgiSekmesi rfq={rfq} yazar={yazar} bilgi={duzenleme('bilgi')} rfqFormu={duzenleme('rfq-formu')} gonder={() => pencereYaz('gonder')} />}
          {s === 'on-teknik' && <DegerlendirmeKarti rfq={rfq} duzenle={duzenleme('on-teknik')} />}
          {s === 'go-no-go' && <KararKarti rfq={rfq} duzenle={duzenleme('go-no-go')} />}
          {s === 'teklif' && <RfqTeklifSekmesi rfq={rfq} teklifAcar={teklifAcar} hazirla={() => pencereYaz('teklif')} />}
        </div>
      ))}
      {pencere === 'iptal' && <IptalPenceresi rfq={rfq} kapat={kapat} />}
      {pencere === 'beklet' && <BekletPenceresi rfq={rfq} kapat={kapat} />}
      {pencere === 'teklif' && <TeklifHazirlaPenceresi rfq={rfq} kapat={kapat} />}
      {pencere === 'gonder' && (
        <GecisPenceresi
          rfq={rfq} ad="degerlendirmeye-gonder" baslik="Değerlendirmeye gönder" dugme="Gönder" basari="değerlendirmeye gönderildi." kapat={kapat}
          govde={`${rfq.no} teknik ekibe gider; gönderildikten sonra RFQ bilgileri ve kalemleri düzenlenmez.`}
        />
      )}
      {pencere === 'devam' && (
        <GecisPenceresi
          rfq={rfq} ad="devam-et" baslik="Beklemeden çık" dugme="Devam et" basari="beklemeden çıktı." kapat={kapat}
          govde={`${rfq.no} beklemeye alındığı aşamaya döner.`}
        />
      )}
    </section>
  );
}

// /siparisler/rfq/yeni, /siparisler/rfq/:id ve /siparisler/rfq/:id/duzenle.
export function RfqKaydi({ duzenle = false }: { duzenle?: boolean }) {
  const id = idOku(useParams()['id']);
  const q = useRfq(id);
  if (id === null) return <RfqGirisi rfq={null} />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'RFQ alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="RFQ yükleniyor" />;
  // Eski düzenle adresi RFQ sekmesinde bilgileri yerinde açar (4001-1 a).
  if (duzenle && !rfqDuzenlenir(q.data, 'rfq')) return <DurumKutusu durum="bos" mesaj="Teklife dönmüş ya da iptal edilmiş RFQ düzenlenmez." />;
  return <Ayrinti rfq={q.data} bilgiDuzenle={duzenle} />;
}
