import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { TeklifVer } from './TeklifVer.tsx';
import { YeniFormDuzeni, useYeniForm } from './yeni-form.tsx';
import type { Teklif, TeklifAyrintiCevabi, TeklifListesiCevabi, TeklifSurumuCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import {
  Dugme, DurumKutusu, Kart, LOGO_DURUM_ADI, LogoRozetHucresi, Rozet, Sekmeler, Tablo, useBildirim, useLogoRozetleri, type Sekme, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { LogoAynaTablosu, LogoSenkronDugmesi, logoEksikSayisi, useLogoAyna } from '../logo/disari.ts';
import { sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { TEKLIF_ARSIV_NEDENI, TEKLIF_DURUMU, TEKLIF_SEKMELERI, tarihMetni, zamanMetni, type TeklifSekmesi } from './gorunum.ts';
import { SAYFA_BOYLARI, sunucuSuzgecli, useListeIzgarasi } from './liste-izgarasi.tsx';
import { useFiyatGorur, useYazabilir } from './yazma.ts';
import { basilanSurum, pdfSutunu } from './pdf-sutunu.tsx';
import { TeklifFormuPenceresi } from './TeklifFormuPenceresi.tsx';
import './siparisler.css';

const SIRALAMA_ALANLARI = ['no', 'olusturma'] as const;
const DURUMLAR = ['tumu', 'yeni', 'onay-bekliyor', 'verildi', 'revizyon', 'kabul', 'red', 'siparis', 'arsiv'] as const;

const SUTUNLAR: Sutun<Teklif>[] = [
  {
    anahtar: 'no',
    baslik: 'Teklif',
    sirala: true,
    sabit: 'sol',
    csv: (t) => `${t.no} · ${t.baslik}`,
    hucre: (t) => (
      <span className="tc-sp-ad">
        <strong className="tc-sp-uzun">{t.baslik}</strong>
        <span className="tc-sp-soluk mono tc-sp-kod">{t.no}</span>
      </span>
    ),
  },
  // 4423-D5: durum rozeti 1280'de sağdaki PDF sütununun altında kesilmesin; Teklif'ten hemen sonra (RFQ'daki gibi, 4424).
  { anahtar: 'durum', baslik: 'Durum', hucre: (t) => <Rozet ton={TEKLIF_DURUMU[t.durum].ton}>{TEKLIF_DURUMU[t.durum].etiket}</Rozet>, csv: (t) => TEKLIF_DURUMU[t.durum].etiket },
  { anahtar: 'firma', baslik: 'Firma', hucre: (t) => t.firmaAd ?? `Firma ${t.firmaId}` },
  { anahtar: 'firmaKodu', baslik: 'Firma kodu', kirilmaz: true, hucre: (t) => t.firmaKodu ?? '—' },
  { anahtar: 'istenen', baslik: 'İstenen teslim', kirilmaz: true, hucre: (t) => tarihMetni(t.istenenTarih) },
  { anahtar: 'surum', baslik: 'Son sürüm', kirilmaz: true, hucre: (t) => (t.sonSurumNo === null ? '—' : `Sürüm ${t.sonSurumNo}`) },
  { anahtar: 'olusturma', baslik: 'Açılış', sirala: true, kirilmaz: true, hucre: (t) => tarihMetni(t.olusturma) },
];

// 3275 a: 1280'de tablo sığsın diye neden ve arşivleyen tek sütunda; arşiv sekmesinde firma kodu düşer.
const firmaMi = (d: unknown): d is SecilenFirma => typeof d === 'object' && d !== null && typeof (d as SecilenFirma).id === 'number' && typeof (d as SecilenFirma).ad === 'string';

const ARSIV_SUTUNU: Sutun<Teklif> = {
  anahtar: 'arsiv',
  baslik: 'Arşiv',
  hucre: (t) => (t.arsiv === null ? '—' : (
    <span className="tc-sp-ad">
      <span>{TEKLIF_ARSIV_NEDENI[t.arsiv.neden]}</span>
      <span className="tc-sp-soluk">{`${t.arsiv.kisi ?? '—'} · ${zamanMetni(t.arsiv.an)}`}</span>
    </span>
  )),
  csv: (t) => (t.arsiv === null ? '' : `${TEKLIF_ARSIV_NEDENI[t.arsiv.neden]} · ${t.arsiv.kisi ?? '—'} · ${zamanMetni(t.arsiv.an)}`),
};

// Teklifler (prototipte "Müşteri teklif talepleri"): durum sekmeleri, arama ve firma süzgeci; satır teklif föyüne gider.
export function TeklifListesi() {
  const gezin = useNavigate();
  const yazabilir = useYazabilir();
  // 4515 (A): Logo'dan gelip CORE'a alınamayan teklifler "Logo'da eksik" sekmesinde salt okunur; senkron kapalıysa sekme yoktur.
  const [logoSekme, logoSekmeYaz] = useState(false);
  const logoEksik = logoEksikSayisi(useLogoAyna('satis-teklifi').data);
  const yeni = useYeniForm(yazabilir);
  const liste = useListeDurumu({
    suzgecler: { ara: '', durum: '' as string },
    suzgecDegerleri: { durum: ['yeni', 'onay-bekliyor', 'verildi', 'revizyon', 'kabul', 'red', 'siparis', 'arsiv'] },
    siralamaAlanlari: SIRALAMA_ALANLARI,
    sayfaBoyu: SAYFA_BOYLARI[0],
    sayfaBoyuSecenekleri: SAYFA_BOYLARI,
    adres: true,
  });
  const [arama, aramaYaz] = useState(liste.suzgecler.ara);
  const [firma, firmaYaz] = useState<SecilenFirma | null>(null);

  useEffect(() => {
    const sayac = setTimeout(() => { if (arama !== liste.suzgecler.ara) liste.suzgecDegistir({ ara: arama }); }, 300);
    return () => clearTimeout(sayac);
  }, [arama]);

  const sekme: TeklifSekmesi = DURUMLAR.find((d) => d === liste.suzgecler.durum) ?? 'tumu';
  // 3419 a: arşiv sekmesi durum süzgeci değil, ayrı sorgu alanıdır.
  const arsivde = sekme === 'arsiv';
  const sorgu = { ...liste.sorgu, ...(arsivde ? { durum: undefined, arsiv: 'evet' } : {}), ...(firma === null ? {} : { firmaId: firma.id }) };
  const teklifler = useQuery({
    queryKey: anahtarlar.teklifListe(sorgu),
    queryFn: () => api.get<TeklifListesiCevabi>(`/siparisler/teklifler${sorguMetni(sorgu)}`),
  });
  useEffect(() => { if (teklifler.data) liste.sayfaEsitle(teklifler.data.sayfa, liste.sorgu.sayfa); }, [teklifler.data]);
  // 3344: Logo'ya gidiş rozeti, görünen satırlar için tek istek.
  const logo = useLogoRozetleri('teklif', (teklifler.data?.satirlar ?? []).map((t) => t.id));
  // 3768: Firma kodu bizim firma kodumuzdur (3399 a), müşteri kodu değil. Görünen satırların hiçbirinde yoksa sütun çizilmez: kod
  // listesi tanımlı olmayan kurulumda boş sütun müşterinin kodu eksikmiş gibi okunuyordu.
  const kodlu = (teklifler.data?.satirlar ?? []).some((t) => t.firmaKodu !== null);
  // 4423-D5: satırın PDF'i teklif formudur (ayrıntıdaki "Teklif formu" penceresi; Yazdır / PDF orada). Form fiyatlı belgedir: fiyatı
  // görmeyende sütun yoktur (ayrıntıda da form düğmesi yok); fiyatlı sürümü olmayan teklifte düğme çizilmez.
  const fiyatGorur = useFiyatGorur();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [pdfMesgul, pdfMesgulYaz] = useState<number | null>(null);
  const [form, formYaz] = useState<{ teklif: TeklifAyrintiCevabi; surum: TeklifSurumuCevabi } | null>(null);
  const formAc = (t: Teklif) => {
    pdfMesgulYaz(t.id);
    istemci.fetchQuery({ queryKey: anahtarlar.teklif(t.id), queryFn: () => api.get<TeklifAyrintiCevabi>(`/siparisler/teklifler/${String(t.id)}`) })
      .then((a) => { const surum = basilanSurum(a); if (surum === null) bildir('bilgi', 'Teklifin basılacak sürümü yok.'); else formYaz({ teklif: a, surum }); })
      .catch((h: unknown) => { bildir('hata', `Teklif formu açılamadı: ${hataIletisi(h, 'bilinmeyen hata')}`); })
      .finally(() => { pdfMesgulYaz(null); });
  };
  const pdf = pdfSutunu<Teklif>({
    etiket: (t) => `${t.no} teklif formu PDF`, ipucu: 'Teklif formu (PDF)', ac: formAc, mesgul: pdfMesgul, var: (t) => t.sonSurumNo !== null,
  });
  const sutunlar: Sutun<Teklif>[] = [...(arsivde || !kodlu ? SUTUNLAR.filter((x) => x.anahtar !== 'firmaKodu') : SUTUNLAR), {
    anahtar: 'logo', baslik: 'Logo', suzgecsiz: true, hucre: (t) => <LogoRozetHucresi bilgi={logo.durum(t.id)} hata={logo.hata} />,
    csv: (t) => { const d = logo.durum(t.id); return d === null ? '' : LOGO_DURUM_ADI[d.durum]; },
  }, ...(arsivde ? [ARSIV_SUTUNU] : []), ...(fiyatGorur ? [pdf] : [])];
  const izgara = useListeIzgarasi({
    anahtar: 'teklifler', etiket: 'Teklifler', sutunlar, satirlar: teklifler.data?.satirlar ?? [],
    siralama: liste.siralama, siralamaDegistir: liste.siralamaDegistir, sayfaBoyu: liste.sayfaBoyu, sayfaBoyuDegistir: liste.sayfaBoyuDegistir,
    gorunum: {
      varsayilan: { ara: '', durum: '', firma: null as SecilenFirma | null },
      simdiki: () => ({ ara: liste.suzgecler.ara, durum: liste.suzgecler.durum, firma }),
      uygula: (d) => {
        const ara = typeof d.ara === 'string' ? d.ara : '';
        aramaYaz(ara);
        liste.suzgecDegistir({ ara, durum: typeof d.durum === 'string' && (DURUMLAR as readonly string[]).includes(d.durum) && d.durum !== 'tumu' ? d.durum : '' });
        firmaYaz(firmaMi(d.firma) ? d.firma : null);
      },
    },
  });

  const sekmeler: readonly Sekme<TeklifSekmesi | 'logo'>[] = logoEksik === null
    ? TEKLIF_SEKMELERI : [...TEKLIF_SEKMELERI, { anahtar: 'logo', baslik: 'Logo\'da eksik', sayi: logoEksik }];
  const sekmeSecici = (
    <Sekmeler etiket="Teklif durumu" sekmeler={sekmeler} secili={logoSekme && logoEksik !== null ? 'logo' : sekme}
      sec={(d) => { logoSekmeYaz(d === 'logo'); if (d !== 'logo') liste.suzgecDegistir({ durum: d === 'tumu' ? '' : d }); }} />
  );
  return (
    <YeniFormDuzeni
      acik={yeni.acik}
      form={() => <TeklifVer kapat={yeni.kapat} />}
      liste={(
      <Kart
        baslik="Teklifler"
        sag={(
          <span className="tc-sp-islemler">
            {yazabilir && <Dugme tur="birincil" simge="plus" onClick={yeni.ac}>Yeni teklif</Dugme>}
            {/* 4515: Logo durumu ve yenile tek kutu; yenile yazabilende Logo turunu da ister. "Logo'da ara" kalktı. */}
            <LogoSenkronDugmesi tur="satis-teklifi" turIster={yazabilir} tazeleniyor={teklifler.isFetching} tabloda={() => logoSekmeYaz(true)}
              yenilendi={() => { void teklifler.refetch(); void istemci.invalidateQueries({ queryKey: ['logo', 'ayna', 'satis-teklifi'] }); }} />
          </span>
        )}
      >
        {izgara.gorunumler}
        {izgara.suzgecNotu}
        {logoSekme && logoEksik !== null ? (
          <>
            <div className="tc-ayna-sekmeler">{sekmeSecici}</div>
            <LogoAynaTablosu tur="satis-teklifi" alabilir={yazabilir && fiyatGorur} />
          </>
        ) : teklifler.isError ? (
          <DurumKutusu durum="hata" mesaj={hataIletisi(teklifler.error, 'Teklifler alınamadı')} yenile={() => { void teklifler.refetch(); }} />
        ) : (
          <Tablo
            etiket="Teklifler"
            sutunlar={sutunlar}
            satirlar={izgara.satirlar}
            kip="kaydir"
            izgara={sunucuSuzgecli(izgara.izgara, {
              ara: { sutun: 'no', deger: arama, degistir: aramaYaz },
              firma: { deger: firma, degistir: (f) => { firmaYaz(f); liste.sayfaDegistir(1); } },
            })}
            arac={{
              ...izgara.arac,
              sol: sekmeSecici,
            }}
            satirAnahtari={(t) => t.id}
            satirSec={(t) => { void gezin(`/siparisler/teklifler/${t.id}`); }}
            mesgul={teklifler.isPending}
            bosMesaj={teklifler.isPending ? 'Yükleniyor' : izgara.suzgecli ? 'Sütun süzgecine uyan teklif yok.' : arsivde ? 'Arşivde teklif yok.' : 'Bu süzgece uyan teklif yok.'}
            siralama={liste.siralama}
            siralamaDegistir={liste.siralamaDegistir}
            {...(teklifler.data
              ? { sayfalama: { sayfa: teklifler.data.sayfa, sayfaBoyu: teklifler.data.sayfaBoyu, toplam: teklifler.data.toplam, degistir: liste.sayfaDegistir, boy: izgara.sayfaBoyuSecimi } }
              : {})}
          />
        )}
        {form && <TeklifFormuPenceresi acik kapat={() => { formYaz(null); }} teklif={form.teklif} surum={form.surum} />}
      </Kart>
      )}
    />
  );
}
