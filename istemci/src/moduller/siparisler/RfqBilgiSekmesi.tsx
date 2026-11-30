import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { Dugme, Kart, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { miktarMetni, tarihMetni } from './gorunum.ts';
import { RfqBelgeleriKarti } from './RfqBelgeleri.tsx';
import type { Duzenleme } from './RfqDegerlendirme.tsx';
import { RfqFormKarti } from './RfqFormlari.tsx';
import { RfqGirisi } from './RfqGirisi.tsx';
import { RfqToplantilariKarti } from './RfqToplantilari.tsx';
import { rfqDuzenlenir } from './rfq-gorunum.ts';

const KALEM_SUTUNLARI: Sutun<RfqAyrintisi['kalemler'][number]>[] = [
  { anahtar: 'sira', baslik: '#', kirilmaz: true, hucre: (k) => String(k.sira) },
  {
    anahtar: 'tanim', baslik: 'Kalem',
    hucre: (k) => <span className="tc-sp-ad"><strong>{k.tanim}</strong>{k.malzemeKodu !== null && <span className="tc-sp-soluk mono">{k.malzemeKodu}</span>}</span>,
    csv: (k) => (k.malzemeKodu === null ? k.tanim : `${k.malzemeKodu} · ${k.tanim}`),
  },
  { anahtar: 'miktar', baslik: 'Miktar', kirilmaz: true, hucre: (k) => `${miktarMetni(k.miktar)}${k.birim === null ? '' : ` ${k.birim}`}` },
  { anahtar: 'yillik', baslik: 'Yıllık adet', kirilmaz: true, hucre: (k) => (k.yillikAdet === null ? '—' : miktarMetni(k.yillikAdet)) },
  { anahtar: 'parti', baslik: 'Parti', kirilmaz: true, hucre: (k) => (k.partiMiktari === null ? '—' : miktarMetni(k.partiMiktari)) },
];

// RFQ sekmesi: bilgiler, kalemler, RFQ formu, belgeler ve toplantılar.
// Aynı anda tek kart düzenlenir: başka kart açıkken `bilgi.ac` boştur ve düğmeler pasiftir.
export function RfqBilgiSekmesi({ rfq, yazar, bilgi, rfqFormu, gonder }: { rfq: RfqAyrintisi; yazar: boolean; bilgi: Duzenleme; rfqFormu: Duzenleme; gonder: () => void }) {
  const baskaKartAcik = bilgi.ac === null;
  return (
    <>
      {bilgi.acik
        ? <RfqGirisi key={rfq.surum} rfq={rfq} kapat={bilgi.kapat} />
        : (
          <>
            <Kart
              baslik="RFQ bilgileri"
              sag={(
                <span className="tc-sp-islemler">
                  {yazar && rfqDuzenlenir(rfq, 'rfq') && <Dugme simge="edit" disabled={baskaKartAcik} onClick={() => bilgi.ac?.()}>Düzenle</Dugme>}
                  {yazar && rfq.durum === 'taslak' && <Dugme tur="birincil" simge="upload" disabled={baskaKartAcik} onClick={() => gonder()}>Değerlendirmeye gönder</Dugme>}
                </span>
              )}
            >
              <dl className="tc-sp-rfq-bilgi">
                <div><dt>Müşteri</dt><dd>{rfq.firmaAd ?? `Firma ${rfq.firmaId}`}</dd></div>
                <div><dt>Müşteri RFQ no</dt><dd>{rfq.musteriRfqNo ?? '—'}</dd></div>
                <div><dt>İlgili kişi</dt><dd>{rfq.ilgiliKisi ?? '—'}</dd></div>
                <div><dt>İstenen teslim</dt><dd>{tarihMetni(rfq.istenenTarih)}</dd></div>
                <div><dt>Teklif son tarihi</dt><dd>{tarihMetni(rfq.sonTarih)}</dd></div>
                <div><dt>Para birimi</dt><dd>{rfq.paraBirimi}</dd></div>
              </dl>
              {rfq.aciklama !== null && <p className="tc-sp-rfq-aciklama">{rfq.aciklama}</p>}
            </Kart>
            <Kart baslik="Kalemler">
              <Tablo etiket="RFQ kalemleri" sutunlar={KALEM_SUTUNLARI} satirlar={rfq.kalemler} satirAnahtari={(k) => k.id} bosMesaj="Kalem yok." />
            </Kart>
          </>
        )}
      <RfqFormKarti rfq={rfq} tur="rfq" yazilir={yazar && rfqDuzenlenir(rfq, 'rfq')} duzenle={rfqFormu} />
      <RfqBelgeleriKarti rfq={rfq} />
      <RfqToplantilariKarti rfq={rfq} />
    </>
  );
}
