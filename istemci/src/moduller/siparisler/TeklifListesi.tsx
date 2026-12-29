import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { TeklifVer } from './TeklifVer.tsx';
import { YeniFormDuzeni, useYeniForm } from './yeni-form.tsx';
import type { TeklifAyrintiCevabi, TeklifSurumuCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import type { BirlesikTeklifCevabi, KayitKaynagi, TeklifKumesi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import {
  Dugme, DurumKutusu, Kart, KaynakSuzgeci, Pencere, Sekmeler, Tablo, kaynakMi, useBildirim, useLogoRozetleri,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { LogoAynaTablosu, LogoBelgePenceresi, LogoSenkronDugmesi, SiparisinLogoEksikleri } from '../logo/disari.ts';
import { sayfaDegisirkenTut, sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { TEKLIF_SEKMELERI, teklifKapaliMi, type TeklifSekmesi } from './gorunum.ts';
import { LogoCipleri } from './LogoCipleri.tsx';
import { SAYFA_BOYLARI, sunucuSuzgecli, useListeIzgarasi } from './liste-izgarasi.tsx';
import { useFiyatGorur, useYazabilir } from './yazma.ts';
import { basilanSurum, pdfSutunu } from './pdf-sutunu.tsx';
import { teklifKalemSatiriMi, teklifKalemSatirlari, teklifKimlikleri, teklifNo, teklifSatirAnahtari, teklifSatiriYap, teklifSutunlariKur, type TeklifSatiri } from './teklif-sutunlari.tsx';
import { TeklifFormuPenceresi } from './TeklifFormuPenceresi.tsx';
import './siparisler.css';

const SIRALAMA_ALANLARI = ['no', 'durum', 'firma', 'firmaKodu', 'istenen', 'surum', 'olusturma', 'kaynak', 'proje', 'tutar', 'siparis', 'musteriSiparisNo', 'musteriRfqNo', 'kayitIzi', 'onaylayan'] as const;
const DURUMLAR = ['tumu', 'yeni', 'onay-bekliyor', 'verildi', 'revizyon', 'kabul', 'red', 'siparis', 'arsiv'] as const;

// 4763: Logo'dan eksik gelenlerin çipleri.
type Cip = TeklifKumesi | 'gecmis';
const CIPLER: readonly { deger: Cip; baslik: string }[] = [
  { deger: 'eksik', baslik: 'Eksiği olan' }, { deger: 'cift-sayim', baslik: 'Çift sayım şüphesi' }, { deger: 'gecmis', baslik: 'Senkron öncesi' },
];

const firmaMi = (d: unknown): d is SecilenFirma => typeof d === 'object' && d !== null && typeof (d as SecilenFirma).id === 'number' && typeof (d as SecilenFirma).ad === 'string';

const satirAdresi = (s: TeklifSatiri): string => (s.kaynak === 'logo' ? `/siparisler/teklifler/logo/${String(s.logoKayitNo)}` : `/siparisler/teklifler/${String(s.id)}`);

// Teklifler (prototipte "Müşteri teklif talepleri"): durum sekmeleri, arama ve firma süzgeci; satır teklif föyüne gider. 4763: Logo'dan gelip eksiği
// yüzünden teklif olmamış belgeler aynı listededir (Eksik sütunu ve çipler).
export function TeklifListesi() {
  const gezin = useNavigate();
  const yazabilir = useYazabilir();
  const [eksigiAcik, eksigiAcikYaz] = useState<TeklifSatiri | null>(null);
  const yeni = useYeniForm(yazabilir);
  const liste = useListeDurumu({
    suzgecler: { ara: '', durum: '' as string, kume: '' as Cip | '', kaynak: '' as KayitKaynagi | '' },
    suzgecDegerleri: { durum: ['yeni', 'onay-bekliyor', 'verildi', 'revizyon', 'kabul', 'red', 'siparis', 'arsiv'], kume: CIPLER.map((c) => c.deger), kaynak: ['core', 'logo'] },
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
  const kume = liste.suzgecler.kume;
  const gecmiste = kume === 'gecmis';
  const sorgu = { ...liste.sorgu, ...(gecmiste ? { kume: undefined } : {}), ...(arsivde ? { durum: undefined, arsiv: 'evet' } : {}), ...(firma === null ? {} : { firmaId: firma.id }) };
  const teklifler = useQuery({
    queryKey: anahtarlar.teklifListe(sorgu),
    placeholderData: sayfaDegisirkenTut(anahtarlar.teklifListe(sorgu)),
    queryFn: () => api.get<BirlesikTeklifCevabi>(`/siparisler/teklifler/birlesik${sorguMetni(sorgu)}`),
  });
  const satirlar = (teklifler.data?.satirlar ?? []).map(teklifSatiriYap);
  // Çip sayıları yeni cevap gelene kadar durur; süzgeç değişirken çipler kaybolup yerleşimi oynatmasın.
  const [sayilar, sayilarYaz] = useState<Pick<BirlesikTeklifCevabi, 'kumeler' | 'senkronOncesi'>>({ kumeler: [], senkronOncesi: 0 });
  useEffect(() => {
    if (!teklifler.data) return;
    liste.sayfaEsitle(teklifler.data.sayfa, liste.sorgu.sayfa);
    sayilarYaz({ kumeler: teklifler.data.kumeler, senkronOncesi: teklifler.data.senkronOncesi });
  }, [teklifler.data]);
  // 3344: Logo'ya gidiş rozeti, görünen satırlar için tek istek.
  const logo = useLogoRozetleri('teklif', teklifKimlikleri(satirlar));
  // 4423-D5: satırın PDF'i teklif formudur (ayrıntıdaki "Teklif formu" penceresi; Yazdır / PDF orada). Form fiyatlı belgedir: fiyatı
  // görmeyende sütun yoktur (ayrıntıda da form düğmesi yok); fiyatlı sürümü olmayan teklifte ve teklif olmamış Logo
  // belgesinde düğme çizilmez.
  const fiyatGorur = useFiyatGorur();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [pdfMesgul, pdfMesgulYaz] = useState<number | null>(null);
  const [form, formYaz] = useState<{ teklif: TeklifAyrintiCevabi; surum: TeklifSurumuCevabi } | null>(null);
  const formAc = (t: TeklifSatiri) => {
    pdfMesgulYaz(t.id);
    istemci.fetchQuery({ queryKey: anahtarlar.teklif(t.id), queryFn: () => api.get<TeklifAyrintiCevabi>(`/siparisler/teklifler/${String(t.id)}`) })
      .then((a) => { const surum = basilanSurum(a); if (surum === null) bildir('bilgi', 'Teklifin basılacak sürümü yok.'); else formYaz({ teklif: a, surum }); })
      .catch((h: unknown) => { bildir('hata', `Teklif formu açılamadı: ${hataIletisi(h, 'bilinmeyen hata')}`); })
      .finally(() => { pdfMesgulYaz(null); });
  };
  const pdf = pdfSutunu<TeklifSatiri>({
    etiket: (t) => `${teklifNo(t)} teklif formu PDF`, ipucu: 'Teklif formu (PDF)', ac: formAc, mesgul: pdfMesgul, var: (t) => t.kaynak === 'core' && t.sonSurumNo !== null,
  });
  const sutunlar = teklifSutunlariKur({ satirlar, ara: liste.suzgecler.ara, fiyatGorur, arsivde, logo, eksigiAc: eksigiAcikYaz, pdf: fiyatGorur ? pdf : null });
  const izgara = useListeIzgarasi({
    anahtar: 'teklifler', etiket: 'Teklifler', sutunlar, satirlar,
    siralama: liste.siralama, siralamaDegistir: liste.siralamaDegistir, sayfaBoyu: liste.sayfaBoyu, sayfaBoyuDegistir: liste.sayfaBoyuDegistir,
    gorunum: {
      varsayilan: { ara: '', durum: '', kume: '', kaynak: '', firma: null as SecilenFirma | null },
      simdiki: () => ({ ara: liste.suzgecler.ara, durum: liste.suzgecler.durum, kume, kaynak: liste.suzgecler.kaynak, firma }),
      uygula: (d) => {
        const ara = typeof d.ara === 'string' ? d.ara : '';
        aramaYaz(ara);
        liste.suzgecDegistir({ ara, durum: typeof d.durum === 'string' && (DURUMLAR as readonly string[]).includes(d.durum) && d.durum !== 'tumu' ? d.durum : '',
          kume: CIPLER.find((c) => c.deger === d.kume)?.deger ?? '', kaynak: kaynakMi(d.kaynak) ? d.kaynak : '' });
        firmaYaz(firmaMi(d.firma) ? d.firma : null);
      },
    },
  });

  const sekmeSecici = (
    <Sekmeler etiket="Teklif durumu" sekmeler={TEKLIF_SEKMELERI} secili={sekme}
      sec={(d) => { liste.suzgecDegistir({ durum: d === 'tumu' ? '' : d, ...(gecmiste ? { kume: '' as const } : {}) }); }} />
  );
  // Çipler sekmelerin altındadır: yan yana dururken orta ekranda durum sekmeleri kesiliyordu.
  const sol = <div className="tc-sp-sekme-cip">{sekmeSecici}<div className="tc-sp-cipler"><LogoCipleri cipler={CIPLER} secili={kume} sec={(d) => { liste.suzgecDegistir({ kume: d }); }} {...sayilar} />
    {!gecmiste && <KaynakSuzgeci secili={liste.suzgecler.kaynak} sec={(k) => { liste.suzgecDegistir({ kaynak: k }); }} />}</div></div>;
  const eksigi = eksigiAcik === null ? null : satirlar.find((s) => s.id === eksigiAcik.id) ?? eksigiAcik;
  const cubuk = liste.sayfalama(teklifler.data);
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
            <LogoSenkronDugmesi tur="satis-teklifi" turIster={yazabilir} tazeleniyor={teklifler.isFetching} tabloda={() => { liste.suzgecDegistir({ durum: '', kume: 'eksik' }); }}
              yenilendi={() => { void teklifler.refetch(); void istemci.invalidateQueries({ queryKey: ['logo', 'ayna', 'satis-teklifi'] }); }} />
          </span>
        )}
      >
        {izgara.gorunumler}
        {izgara.suzgecNotu}
        {gecmiste ? (
          <>
            <div className="tc-tablo-arac">{sol}</div>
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
              firma: { deger: firma, degistir: (f) => { firmaYaz(f); liste.sayfaDegistir(1); } },
            })}
            arac={{
              ...izgara.arac,
              arama: { deger: arama, degistir: aramaYaz, etiket: 'Tekliflerde ara', yerTutucu: 'Teklif no, konu, firma, malzeme, proje, sipariş no' },
              sol,
            }}
            satirAnahtari={teklifSatirAnahtari}
            altSatirlar={teklifKalemSatirlari}
            satirTuru={(t) => (teklifKalemSatiriMi(t) ? 'kalem' : undefined)}
            satirSec={(t) => { void gezin(satirAdresi(t)); }}
            mesgul={teklifler.isPending || teklifler.isPlaceholderData}
            bosMesaj={teklifler.isPending ? 'Yükleniyor' : izgara.suzgecli ? 'Sütun süzgecine uyan teklif yok.' : arsivde ? 'Arşivde teklif yok.' : 'Bu süzgece uyan teklif yok.'}
            siralama={liste.siralama}
            siralamaDegistir={liste.siralamaDegistir}
            sayfalama={cubuk && { ...cubuk, boy: izgara.sayfaBoyuSecimi }}
          />
        )}
        <Pencere
          acik={eksigi !== null} kapat={() => { eksigiAcikYaz(null); }} tur="yan" genis baslik={eksigi === null ? 'Eksik' : `${teklifNo(eksigi)} eksiği`}
          alt={<Dugme simge="chev-right" onClick={() => { if (eksigi !== null) void gezin(satirAdresi(eksigi)); }}>{eksigi?.kaynak === 'logo' ? 'Belgeyi aç' : 'Teklifi aç'}</Dugme>}
        >
          {eksigi?.kaynak === 'logo' && <LogoBelgePenceresi tur="satis-teklifi" logoKayitNo={eksigi.logoKayitNo} />}
          {eksigi?.kaynak === 'core' && <SiparisinLogoEksikleri tur="satis-teklifi" siparisId={eksigi.id} durum={teklifKapaliMi(eksigi) ? 'kapali' : 'onayli'} bosMetni="Logo'da bakılacak değişiklik kalmadı." />}
        </Pencere>
        {form && <TeklifFormuPenceresi acik kapat={() => { formYaz(null); }} teklif={form.teklif} surum={form.surum} />}
      </Kart>
      )}
    />
  );
}
