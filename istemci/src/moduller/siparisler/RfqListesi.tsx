import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { RfqGirisi } from './RfqGirisi.tsx';
import { YeniFormDuzeni, useYeniForm } from './yeni-form.tsx';
import type { Rfq, RfqAyrintisi, RfqListesiCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { Dugme, DurumKutusu, Kart, Rozet, Sekmeler, Tablo, kayitIziSutunu, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { sayfaDegisirkenTut, sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { RFQ_DURUMU, RFQ_SEKMELERI, type RfqSekmesi } from './rfq-gorunum.ts';
import { tarihMetni } from './gorunum.ts';
import { SAYFA_BOYLARI, sunucuSuzgecli, useListeIzgarasi } from './liste-izgarasi.tsx';
import { useRfqYazar } from './yazma.ts';
import { pdfSutunu } from './pdf-sutunu.tsx';
import { rfqFormPdfIndir } from './rfq-pdf-kaydet.ts';
import './siparisler.css';
import './rfq.css';

const SIRALAMA_ALANLARI = ['no', 'durum', 'firma', 'musteriRfqNo', 'kalem', 'son', 'olusturma'] as const;
const DURUMLAR = ['taslak', 'degerlendirmede', 'karar-bekliyor', 'go', 'teklife-dondu', 'no-go', 'beklemede', 'iptal'] as const;

// Arayüz tur 2 b: 360'ta firma hücresi etiketli tek satır (kart kipinde sütun başlığı yazılır).
const SUTUNLAR: Sutun<Rfq>[] = [
  {
    anahtar: 'no',
    baslik: 'RFQ',
    sirala: true,
    sabit: 'sol',
    hucre: (r) => (
      <span className="tc-sp-ad">
        <strong className="tc-sp-uzun">{r.konu}</strong>
        <span className="tc-sp-soluk mono tc-sp-kod">{r.no}</span>
      </span>
    ),
    csv: (r) => `${r.no} · ${r.konu}`,
  },
  // 4424: durum rozeti 1280'de kaydırma arkasında kalmasın; RFQ'dan hemen sonra.
  { anahtar: 'durum', baslik: 'Durum', sirala: true, hucre: (r) => <Rozet ton={RFQ_DURUMU[r.durum].ton}>{RFQ_DURUMU[r.durum].etiket}</Rozet>, csv: (r) => RFQ_DURUMU[r.durum].etiket },
  { anahtar: 'firma', baslik: 'Müşteri', sirala: true, hucre: (r) => r.firmaAd ?? `Firma ${r.firmaId}` },
  { anahtar: 'musteriRfqNo', baslik: 'Müşteri RFQ no', sirala: true, kirilmaz: true, mono: true, hucre: (r) => r.musteriRfqNo ?? '—', csv: (r) => r.musteriRfqNo ?? '' },
  { anahtar: 'son', baslik: 'Teklif son tarihi', sirala: true, kirilmaz: true, hucre: (r) => tarihMetni(r.sonTarih) },
  // Durum ve son tarihten sonra: sığmayan genişlikte onlar değil, bu sütun ve arkası kaydırmaya düşer.
  kayitIziSutunu((r) => r.iz),
  { anahtar: 'kalem', baslik: 'Kalem', sirala: true, kirilmaz: true, hucre: (r) => String(r.kalemSayisi) },
  { anahtar: 'olusturma', baslik: 'Açılış', sirala: true, kirilmaz: true, hucre: (r) => tarihMetni(r.olusturma) },
];

// 3829: Satış RFQ listesi (müşterinin teklif istekleri); satır RFQ kaydına gider. Satın almadaki tedarikçi teklif isteği ayrı ekrandır.
export function RfqListesi() {
  const gezin = useNavigate();
  const yazabilir = useRfqYazar();
  const yeni = useYeniForm(yazabilir);
  const liste = useListeDurumu({
    suzgecler: { ara: '', durum: '' as string },
    suzgecDegerleri: { durum: [...DURUMLAR] },
    siralamaAlanlari: SIRALAMA_ALANLARI,
    sayfaBoyu: SAYFA_BOYLARI[0],
    sayfaBoyuSecenekleri: SAYFA_BOYLARI,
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
    placeholderData: sayfaDegisirkenTut(anahtarlar.rfqListe(liste.sorgu)),
    queryFn: () => api.get<RfqListesiCevabi>(`/siparisler/rfq${sorguMetni(liste.sorgu)}`),
  });
  useEffect(() => { if (rfqler.data) liste.sayfaEsitle(rfqler.data.sayfa, liste.sorgu.sayfa); }, [rfqler.data]);
  // 4423-D5: satırın PDF'i RFQ formudur (RFQ kaydındaki "RFQ formu" ile aynı belge, son kayıttan). Form doldurulmamışsa basılacak
  // belge yoktur; liste satırı formun durumunu taşımadığı için bu, basınca söylenir.
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [pdfMesgul, pdfMesgulYaz] = useState<number | null>(null);
  const pdfIndir = (r: Rfq) => {
    pdfMesgulYaz(r.id);
    istemci.fetchQuery({ queryKey: anahtarlar.rfq(r.id), queryFn: () => api.get<RfqAyrintisi>(`/siparisler/rfq/${String(r.id)}`) })
      .then(async (a) => { if (a.formlar.rfq === null) bildir('bilgi', `${a.no}: RFQ formu doldurulmamış; basılacak PDF yok.`); else await rfqFormPdfIndir(a, 'rfq'); })
      .catch((h: unknown) => { bildir('hata', `PDF hazırlanamadı: ${hataIletisi(h, 'bilinmeyen hata')}`); })
      .finally(() => { pdfMesgulYaz(null); });
  };
  const sutunlar = [...SUTUNLAR, pdfSutunu<Rfq>({ etiket: (r) => `${r.no} RFQ formu PDF`, ipucu: 'RFQ formu (PDF)', ac: pdfIndir, mesgul: pdfMesgul })];
  const izgara = useListeIzgarasi({
    anahtar: 'satis-rfq', etiket: 'Satış RFQ', sutunlar, satirlar: rfqler.data?.satirlar ?? [],
    siralama: liste.siralama, siralamaDegistir: liste.siralamaDegistir, sayfaBoyu: liste.sayfaBoyu, sayfaBoyuDegistir: liste.sayfaBoyuDegistir,
    gorunum: {
      varsayilan: { ara: '', durum: '' },
      simdiki: () => ({ ara: liste.suzgecler.ara, durum: liste.suzgecler.durum }),
      uygula: (d) => {
        const ara = typeof d.ara === 'string' ? d.ara : '';
        aramaYaz(ara);
        liste.suzgecDegistir({ ara, durum: typeof d.durum === 'string' && (DURUMLAR as readonly string[]).includes(d.durum) ? d.durum : '' });
      },
    },
  });

  const cubuk = liste.sayfalama(rfqler.data);
  return (
    <YeniFormDuzeni
      acik={yeni.acik}
      form={() => <RfqGirisi rfq={null} kapat={yeni.kapat} />}
      liste={(
      <Kart
        baslik="Satış RFQ"
        sag={(
          <span className="tc-sp-islemler">
            {yazabilir && <Dugme tur="birincil" simge="plus" onClick={yeni.ac}>Yeni RFQ</Dugme>}
            <Dugme simge="rotate" aria-label="Yenile" onClick={() => { void rfqler.refetch(); }} yukleniyor={rfqler.isFetching} />
          </span>
        )}
      >
        {izgara.gorunumler}
        {izgara.suzgecNotu}
        {rfqler.isError ? (
          <DurumKutusu durum="hata" mesaj={hataIletisi(rfqler.error, 'RFQ listesi alınamadı')} yenile={() => { void rfqler.refetch(); }} />
        ) : (
          <Tablo
            etiket="Satış RFQ"
            sutunlar={sutunlar}
            satirlar={izgara.satirlar}
            kip="kaydir"
            izgara={sunucuSuzgecli(izgara.izgara, { ara: { sutun: 'no', deger: arama, degistir: aramaYaz } })}
            arac={{
              ...izgara.arac,
              sol: <Sekmeler etiket="RFQ durumu" sekmeler={RFQ_SEKMELERI} secili={sekme} sec={(d) => liste.suzgecDegistir({ durum: d === 'tumu' ? '' : d })} />,
            }}
            satirAnahtari={(r) => r.id}
            satirSec={(r) => { void gezin(`/siparisler/rfq/${r.id}`); }}
            mesgul={rfqler.isPending || rfqler.isPlaceholderData}
            bosMesaj={rfqler.isPending ? 'Yükleniyor' : izgara.suzgecli ? 'Sütun süzgecine uyan RFQ yok.' : 'Bu süzgece uyan RFQ yok.'}
            siralama={liste.siralama}
            siralamaDegistir={liste.siralamaDegistir}
            sayfalama={cubuk && { ...cubuk, boy: izgara.sayfaBoyuSecimi }}
          />
        )}
      </Kart>
      )}
    />
  );
}
