import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { Rfq, RfqListesiCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { Dugme, DurumKutusu, Girdi, Kart, Rozet, Sekmeler, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { RFQ_DURUMU, RFQ_SEKMELERI, type RfqSekmesi } from './rfq-gorunum.ts';
import { tarihMetni } from './gorunum.ts';
import { useYazabilir } from './yazma.ts';
import './siparisler.css';
import './rfq.css';

const SIRALAMA_ALANLARI = ['no', 'olusturma'] as const;
const DURUMLAR = ['taslak', 'degerlendirmede', 'karar-bekliyor', 'go', 'teklife-dondu', 'no-go', 'beklemede', 'iptal'] as const;

// Arayüz tur 2 b: 360'ta firma hücresi etiketli tek satır (kart kipinde sütun başlığı yazılır).
const SUTUNLAR: Sutun<Rfq>[] = [
  {
    anahtar: 'no',
    baslik: 'RFQ',
    sirala: true,
    hucre: (r) => (
      <span className="tc-sp-ad">
        <strong>{r.konu}</strong>
        <span className="tc-sp-soluk mono">{r.no}</span>
      </span>
    ),
    csv: (r) => `${r.no} · ${r.konu}`,
  },
  { anahtar: 'firma', baslik: 'Müşteri', hucre: (r) => r.firmaAd ?? `Firma ${r.firmaId}` },
  { anahtar: 'kalem', baslik: 'Kalem', kirilmaz: true, hucre: (r) => String(r.kalemSayisi) },
  { anahtar: 'son', baslik: 'Teklif son tarihi', kirilmaz: true, hucre: (r) => tarihMetni(r.sonTarih) },
  { anahtar: 'olusturma', baslik: 'Açılış', sirala: true, kirilmaz: true, hucre: (r) => tarihMetni(r.olusturma) },
  { anahtar: 'durum', baslik: 'Durum', hucre: (r) => <Rozet ton={RFQ_DURUMU[r.durum].ton}>{RFQ_DURUMU[r.durum].etiket}</Rozet>, csv: (r) => RFQ_DURUMU[r.durum].etiket },
];

// 3829: Satış RFQ listesi (müşterinin teklif istekleri); satır RFQ kaydına gider. Satın almadaki tedarikçi teklif isteği ayrı ekrandır.
export function RfqListesi() {
  const gezin = useNavigate();
  const yazabilir = useYazabilir();
  const liste = useListeDurumu({
    suzgecler: { ara: '', durum: '' as string },
    suzgecDegerleri: { durum: [...DURUMLAR] },
    siralamaAlanlari: SIRALAMA_ALANLARI,
    adres: true,
  });
  const [arama, aramaYaz] = useState(liste.suzgecler.ara);
  useEffect(() => {
    const sayac = setTimeout(() => { if (arama !== liste.suzgecler.ara) liste.suzgecDegistir({ ara: arama }); }, 300);
    return () => clearTimeout(sayac);
  }, [arama]);

  const sekme: RfqSekmesi = DURUMLAR.find((d) => d === liste.suzgecler.durum) ?? 'tumu';
  const rfqler = useQuery({
    queryKey: anahtarlar.rfqListe(liste.sorgu),
    queryFn: () => api.get<RfqListesiCevabi>(`/siparisler/rfq${sorguMetni(liste.sorgu)}`),
  });
  useEffect(() => { if (rfqler.data) liste.sayfaEsitle(rfqler.data.sayfa, liste.sorgu.sayfa); }, [rfqler.data]);

  return (
    <section className="tc-sp">
      <Kart
        baslik="Satış RFQ"
        sag={(
          <span className="tc-sp-islemler">
            {yazabilir && <Dugme tur="birincil" simge="plus" onClick={() => { void gezin('/siparisler/rfq/yeni'); }}>Yeni RFQ</Dugme>}
            <Dugme simge="rotate" aria-label="Yenile" onClick={() => { void rfqler.refetch(); }} yukleniyor={rfqler.isFetching} />
          </span>
        )}
      >
        <Sekmeler etiket="RFQ durumu" sekmeler={RFQ_SEKMELERI} secili={sekme} sec={(d) => liste.suzgecDegistir({ durum: d === 'tumu' ? '' : d })} />
        <div className="tc-sp-arac">
          <Girdi etiket="Ara" type="search" placeholder="RFQ no ya da konu" value={arama} onChange={(o) => aramaYaz(o.target.value)} autoComplete="off" />
        </div>
        {rfqler.isError ? (
          <DurumKutusu durum="hata" mesaj={hataIletisi(rfqler.error, 'RFQ listesi alınamadı')} yenile={() => { void rfqler.refetch(); }} />
        ) : (
          <Tablo
            etiket="Satış RFQ"
            sutunlar={SUTUNLAR}
            satirlar={rfqler.data?.satirlar ?? []}
            satirAnahtari={(r) => r.id}
            satirSec={(r) => { void gezin(`/siparisler/rfq/${r.id}`); }}
            mesgul={rfqler.isPending}
            bosMesaj={rfqler.isPending ? 'Yükleniyor' : 'Bu süzgece uyan RFQ yok.'}
            siralama={liste.siralama}
            siralamaDegistir={liste.siralamaDegistir}
            {...(rfqler.data
              ? { sayfalama: { sayfa: rfqler.data.sayfa, sayfaBoyu: rfqler.data.sayfaBoyu, toplam: rfqler.data.toplam, degistir: liste.sayfaDegistir } }
              : {})}
          />
        )}
      </Kart>
    </section>
  );
}
