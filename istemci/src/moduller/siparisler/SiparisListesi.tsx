import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { SiparisFormu } from './SiparisFormu.tsx';
import { YeniFormDuzeni, useYeniForm } from './yeni-form.tsx';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import type { BirlesikSiparisCevabi, KayitKaynagi, SiparisKumesi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import {
  Dugme, DurumKutusu, Kart, KaynakSuzgeci, KilitliSutunNotu, Pencere, Sekmeler, Tablo, YETKI_ADI, csvHucresi, sutunSuzgeciUygula, tabloCsvSatirlari, kaynakMi, useBildirim, useLogoRozetleri,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { LogoAynaTablosu, LogoBelgePenceresi, LogoSenkronDugmesi, SiparisinLogoEksikleri, TopluMalzemePenceresi, eksikOzeti, logodaKalanSatir } from '../logo/disari.ts';
import { LogoCipleri } from './LogoCipleri.tsx';
import { sayfaDegisirkenTut, sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { SIPARIS_SEKMELERI, type SiparisSekmesi } from './gorunum.ts';
import { SAYFA_BOYLARI, sunucuSuzgecli, useListeIzgarasi } from './liste-izgarasi.tsx';
import { useFiyatGorur, useOnaylayabilir, useYazabilir } from './yazma.ts';
import { kayittanKagit, logoBelgesindenKagit, pdfSutunu } from './pdf-sutunu.tsx';
import { siparisPdfIndir } from './siparis-pdf.ts';
import { akistakiler, asamalariOku, bakisOku, kalemSatiriMi, kalemSatirlari, satirAnahtari, satirNo, satirYap, siparisKimlikleri, sutunlariKur, type Bakis, type Satir } from './siparis-sutunlari.tsx';
import './siparisler.css';

const SIRALAMA_ALANLARI = ['no', 'firma', 'firmaKodu', 'siparisTarihi', 'termin', 'tutar', 'durum', 'kaynak', 'musteriSiparisNo', 'proje', 'odemeKosulu', 'aciklama', 'kayitIzi', 'onaylayan'] as const;
// CSV bütün listeyi sayfa sayfa toplar; üst sınır 10.000 satır.
const CSV_SAYFA_BOYU = 200;
const CSV_SAYFA_SINIRI = 50;
// 4763: Logo'dan eksik gelenlerin çipleri.
type Cip = SiparisKumesi | 'gecmis';
const CIPLER: readonly { deger: Cip; baslik: string }[] = [
  { deger: 'eksik', baslik: 'Eksiği olan' }, { deger: 'oneri', baslik: 'Logo\'da öneri' }, { deger: 'cift-sayim', baslik: 'Çift sayım şüphesi' }, { deger: 'gecmis', baslik: 'Senkron öncesi' },
];
const DURUMLAR = ['tumu', 'taslak', 'onayli', 'kapandi', 'iptal', 'fazla', 'arsiv'] as const;

const firmaMi = (d: unknown): d is SecilenFirma => typeof d === 'object' && d !== null && typeof (d as SecilenFirma).id === 'number' && typeof (d as SecilenFirma).ad === 'string';

const satirAdresi = (s: Satir): string => (s.kaynak === 'logo' ? `/siparisler/logo/${String(s.logoKayitNo)}` : `/siparisler/${String(s.id)}`);

// Satış siparişleri (asıl sayfa): durum sekmeleri, arama ve firma süzgeci; satır ayrıntıya gider. 4763: Logo'dan gelip eksiği yüzünden
// sipariş olmamış belgeler aynı listededir (Eksik sütunu ve çipler); eksiği satırdan da tamamlanır, satırı kendi sayfasına gider.
export function SiparisListesi() {
  const gezin = useNavigate();
  const yazabilir = useYazabilir();
  const yeni = useYeniForm(yazabilir);
  const fiyatGorur = useFiyatGorur();
  const onaylayabilir = useOnaylayabilir();
  const [eksigiAcik, eksigiAcikYaz] = useState<Satir | null>(null);
  const malzemeYazar = useYetki().var('malzemeler.yaz');
  const [malzemesiEklenecek, malzemesiEklenecekYaz] = useState<readonly Satir[] | null>(null);
  const liste = useListeDurumu({
    suzgecler: { ara: '', durum: '' as string, kume: '' as Cip | '', kaynak: '' as KayitKaynagi | '' },
    suzgecDegerleri: { durum: ['taslak', 'onayli', 'kapandi', 'iptal', 'fazla', 'arsiv'], kume: CIPLER.map((c) => c.deger), kaynak: ['core', 'logo'] },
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

  const sekme: SiparisSekmesi = DURUMLAR.find((d) => d === liste.suzgecler.durum) ?? 'tumu';
  // Firma süzgeci adrese yazılmaz: seçili firmanın adı yalnız bu oturumda bellidir.
  // 3425 a, 4827: arşiv ve fazla sekmeleri durum süzgeci değil, ayrı sorgu alanıdır; arşivdekileri yalnız kendi sekmesi gösterir.
  const arsivde = sekme === 'arsiv';
  const fazlada = sekme === 'fazla';
  const kume = liste.suzgecler.kume;
  const gecmiste = kume === 'gecmis';
  const sorgu = { ...liste.sorgu, ...(gecmiste ? { kume: undefined } : {}), ...(arsivde ? { durum: undefined, arsiv: 'evet' } : { arsiv: 'hayir', ...(fazlada ? { durum: undefined, fazla: 'evet' } : {}) }), ...(firma === null ? {} : { firmaId: firma.id }) };
  const suzulu = liste.suzulu || firma !== null;
  const siparisler = useQuery({
    queryKey: anahtarlar.siparisListe(sorgu),
    placeholderData: sayfaDegisirkenTut(anahtarlar.siparisListe(sorgu)),
    queryFn: () => api.get<BirlesikSiparisCevabi>(`/siparisler/birlesik${sorguMetni(sorgu)}`),
  });
  const satirlar = (siparisler.data?.satirlar ?? []).map(satirYap);
  // Çip sayıları yeni cevap gelene kadar durur; süzgeç değişirken çipler kaybolup yerleşimi oynatmasın.
  const [sayilar, sayilarYaz] = useState<Pick<BirlesikSiparisCevabi, 'kumeler' | 'senkronOncesi'>>({ kumeler: [], senkronOncesi: 0 });
  useEffect(() => {
    if (!siparisler.data) return;
    liste.sayfaEsitle(siparisler.data.sayfa, liste.sorgu.sayfa);
    sayilarYaz({ kumeler: siparisler.data.kumeler, senkronOncesi: siparisler.data.senkronOncesi });
  }, [siparisler.data]);
  // 3344: Logo'ya gidiş rozeti, görünen satırlar için tek istek.
  const logo = useLogoRozetleri('satis-siparisi', siparisKimlikleri(satirlar));
  // 3429-1 (B), 3429-2 (D): onaylı satırların aşaması ve termin riski; 4457 D4: taslak dışındaki satırların kalem sevki. Görünen sayfa
  // için 100'erli istek; okunamazsa rozet ve sevk sütunları boş kalır, liste yine görünür.
  const akisIdleri = akistakiler(satirlar);
  const asamalar = useQuery({ queryKey: anahtarlar.siparisAsamalari(akisIdleri), queryFn: () => asamalariOku(akisIdleri), enabled: akisIdleri.length > 0 });
  // 4423-D5: satırın PDF'i kayıttan basılır (formdaki "PDF indir" ile aynı kâğıt); fiyatı görmeyene tutarsız.
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [pdfMesgul, pdfMesgulYaz] = useState<number | null>(null);
  const pdfIndir = (s: Satir) => {
    pdfMesgulYaz(s.id);
    // 4763: belgesi ya da bir satırı Logo'da eksik kalan sipariş "EKSİK BELGE" ibaresiyle basılır.
    const hazir = s.kaynak === 'logo' ? siparisPdfIndir(logoBelgesindenKagit(s, fiyatGorur))
      : istemci.fetchQuery({ queryKey: anahtarlar.siparis(s.id), queryFn: () => api.get<SiparisAyrintisi>(`/siparisler/${String(s.id)}`) })
        .then((a) => siparisPdfIndir(kayittanKagit(a, fiyatGorur, logodaKalanSatir(s.eksik) > 0 ? eksikOzeti(s.eksik) : null), a.id));
    hazir
      .catch((h: unknown) => { bildir('hata', `PDF hazırlanamadı: ${hataIletisi(h, 'bilinmeyen hata')}`); })
      .finally(() => { pdfMesgulYaz(null); });
  };
  const pdf = pdfSutunu<Satir>({ etiket: (s) => `${satirNo(s)} sipariş PDF`, ipucu: 'Sipariş formu (PDF)', ac: pdfIndir, mesgul: pdfMesgul });
  const sutunlar = (bakis: Bakis, l: readonly Satir[]) => sutunlariKur({ bakis, satirlar: l, ara: liste.suzgecler.ara, fiyatGorur, arsivde, fazlada, eksigiAc: eksigiAcikYaz, pdf });
  const ekranSutunlari = sutunlar({ asamalar: asamalar.data, logo: logo.durum, logoHata: logo.hata }, satirlar);
  const izgara = useListeIzgarasi({
    anahtar: 'satis-siparisleri', etiket: 'Satış siparişleri', sutunlar: ekranSutunlari, satirlar,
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

  const sunucuSuzgec = sunucuSuzgecli(izgara.izgara, {
    firma: { deger: firma, degistir: (f) => { firmaYaz(f); liste.sayfaDegistir(1); } },
  });

  const sekmeSecici = (
    <Sekmeler etiket="Sipariş durumu" sekmeler={SIPARIS_SEKMELERI} secili={sekme}
      sec={(d) => { liste.suzgecDegistir({ durum: d === 'tumu' ? '' : d, ...(gecmiste ? { kume: '' as const } : {}) }); }} />
  );
  // Çipler sekmelerin altındadır: yan yana dururken orta ekranda durum sekmeleri kesiliyordu.
  const sol = <div className="tc-sp-sekme-cip">{sekmeSecici}<div className="tc-sp-cipler"><LogoCipleri cipler={CIPLER} secili={kume} sec={(d) => { liste.suzgecDegistir({ kume: d }); }} {...sayilar} />
    {!gecmiste && <KaynakSuzgeci secili={liste.suzgecler.kaynak} sec={(k) => { liste.suzgecDegistir({ kaynak: k }); }} />}</div></div>;
  // CSV süzülmüş bütün listedir: sayfalar sunucudan sırayla toplanır, ekrandaki sütun süzgeci hepsine uygulanır.
  const csvSuruyor = useRef(false);
  const csvAl = async () => {
    if (csvSuruyor.current) return;
    csvSuruyor.current = true;
    try {
      const hepsi: Satir[] = [];
      for (let s = 1; s <= CSV_SAYFA_SINIRI; s += 1) {
        const c = await api.get<BirlesikSiparisCevabi>(`/siparisler/birlesik${sorguMetni({ ...sorgu, sayfa: s, sayfaBoyu: CSV_SAYFA_BOYU })}`);
        hepsi.push(...c.satirlar.map(satirYap));
        if (c.satirlar.length < c.sayfaBoyu || (c.toplam !== null && hepsi.length >= c.toplam)) break;
      }
      const s = sutunlar(await bakisOku(hepsi), hepsi);
      const { basliklar, satirlar: veri } = tabloCsvSatirlari(s, sutunSuzgeciUygula(
        s.filter((x) => !x.suzgecsiz), hepsi, izgara.izgara.suzgec?.degerler ?? {}, (x, satir) => String(csvHucresi(x, satir) ?? '')));
      csvIndir('satis-siparisleri', basliklar, veri);
    } catch (h) {
      bildir('hata', hataIletisi(h, 'CSV alınamadı'));
    } finally {
      csvSuruyor.current = false;
    }
  };
  const eksigi = eksigiAcik === null ? null : satirlar.find((s) => s.id === eksigiAcik.id) ?? eksigiAcik;
  const cubuk = liste.sayfalama(siparisler.data);
  return (
    <YeniFormDuzeni
      acik={yeni.acik}
      form={() => <SiparisFormu kapat={yeni.kapat} />}
      liste={(
      <Kart
        baslik="Satış siparişleri"
        sag={(
          <span className="tc-sp-islemler">
            {yazabilir && <Dugme tur="birincil" simge="plus" onClick={yeni.ac}>Yeni sipariş</Dugme>}
            {/* 4515: Logo durumu ve yenile tek kutu; yenile yazabilende Logo turunu da ister. "Logo'da ara" kalktı. */}
            <LogoSenkronDugmesi tur="satis-siparisi" turIster={yazabilir} tazeleniyor={siparisler.isFetching} tabloda={() => { liste.suzgecDegistir({ durum: '', kume: 'eksik' }); }}
              yenilendi={() => { void siparisler.refetch(); void istemci.invalidateQueries({ queryKey: ['logo', 'ayna', 'satis-siparisi'] }); }} />
          </span>
        )}
      >
        {izgara.gorunumler}
        {!fiyatGorur && <KilitliSutunNotu ne="Birim fiyat ve tutar sütunları" yetki={YETKI_ADI.siparisFiyati} />}
        {izgara.suzgecNotu}
        {gecmiste ? (
          <>
            <div className="tc-tablo-arac">{sol}</div>
            <LogoAynaTablosu tur="satis-siparisi" alabilir={yazabilir && fiyatGorur} />
          </>
        ) : siparisler.isError ? (
          <DurumKutusu durum="hata" mesaj={hataIletisi(siparisler.error, 'Siparişler alınamadı')} yenile={() => { void siparisler.refetch(); }} />
        ) : (
          <Tablo
            etiket="Satış siparişleri"
            sutunlar={ekranSutunlari}
            satirlar={izgara.satirlar}
            kip="kayit"
            izgara={sunucuSuzgec}
            arac={{
              ...izgara.arac,
              arama: { deger: arama, degistir: aramaYaz, etiket: 'Siparişlerde ara', yerTutucu: 'Sipariş no, müşteri sipariş no, firma, malzeme, proje' },
              csv: { ad: 'satis-siparisleri', satirlar: izgara.satirlar, indir: () => { void csvAl(); } },
              sol,
            }}
            satirAnahtari={satirAnahtari}
            altSatirlar={kalemSatirlari}
            {...(kume === 'eksik' && malzemeYazar ? { toplu: { eylemler: [{ anahtar: 'malzeme', baslik: 'Malzemeleri ekle', simge: 'box' as const, yap: malzemesiEklenecekYaz }], buyukSecim: true } } : {})}
            satirTuru={(s) => (kalemSatiriMi(s) ? 'kalem' : undefined)}
            satirSec={(s) => { void gezin(satirAdresi(s)); }}
            mesgul={siparisler.isPending || siparisler.isPlaceholderData}
            bosMesaj={siparisler.isPending ? 'Yükleniyor' : izgara.suzgecli ? 'Sütun süzgecine uyan sipariş yok.' : arsivde ? 'Arşivde sipariş yok.' : fazlada ? 'Siparişten fazla sevke alınan sipariş yok.' : suzulu ? 'Bu süzgece uyan sipariş yok.' : 'Henüz satış siparişi yok.'}
            bosEylem={siparisler.isPending ? undefined : suzulu || izgara.suzgecli
              ? <Dugme simge="x" onClick={() => { liste.suzgecleriTemizle(); aramaYaz(''); firmaYaz(null); izgara.suzgecTemizle(); }}>Süzgeci temizle</Dugme>
              : yazabilir && <Dugme simge="plus" onClick={yeni.ac}>Yeni sipariş</Dugme>}
            siralama={liste.siralama}
            siralamaDegistir={liste.siralamaDegistir}
            sayfalama={cubuk && { ...cubuk, boy: izgara.sayfaBoyuSecimi }}
          />
        )}
        {malzemesiEklenecek !== null && (
          <TopluMalzemePenceresi tur="satis-siparisi" kapat={() => { malzemesiEklenecekYaz(null); }}
            secili={malzemesiEklenecek.map((s) => (s.kaynak === 'logo' ? { satirlar: s.kalemler } : { siparisId: s.id }))}
            bitti={() => { void siparisler.refetch(); void istemci.invalidateQueries({ queryKey: ['logo', 'ayna', 'satis-siparisi'] }); }} />
        )}
        <Pencere
          acik={eksigi !== null} kapat={() => { eksigiAcikYaz(null); }} tur="yan" genis baslik={eksigi === null ? 'Eksik' : `${satirNo(eksigi)} eksiği`}
          alt={<Dugme simge="chev-right" onClick={() => { if (eksigi !== null) void gezin(satirAdresi(eksigi)); }}>{eksigi?.kaynak === 'logo' ? 'Belgeyi aç' : 'Siparişi aç'}</Dugme>}
        >
          {eksigi?.kaynak === 'logo' && <LogoBelgePenceresi tur="satis-siparisi" logoKayitNo={eksigi.logoKayitNo} />}
          {eksigi?.kaynak === 'core' && (
            <SiparisinLogoEksikleri tur="satis-siparisi" siparisId={eksigi.id} onaylayabilir={onaylayabilir} bosMetni="Siparişe girmemiş Logo satırı kalmadı."
              durum={eksigi.durum === 'taslak' || eksigi.durum === 'onayli' ? eksigi.durum : 'kapali'} />
          )}
        </Pencere>
      </Kart>
      )}
    />
  );
}
