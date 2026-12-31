import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { BekleyenIs } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import type { AdimMatrisiCevabi, AdimStatusu, BitenEmirlerCevabi, IzlemeEmri, IzlemeListeCevabi, KapanisListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, DurumKutusu, Kart, Tablo, tabloCsvSatirlari, useGenisEkran, useIzgaraListesi, useTelefon, Yenile, type Sutun } from '../../ortak/arayuz/index.ts';
import { sutunSiralanir } from '../../ortak/arayuz/yerel-siralama.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { useKucukResimler } from '../belge-merkezi/disari.ts';
import { SmartesEksikTablosu, smartesEksikSayisi, useSmartesEksik } from '../smartes/disari.ts';
import { STATU } from './adim-durumu.ts';
import { adimUyar, bul, duzKalemler, emirKapali, gorunenStatu, kalemKur, suzgecAcik, type Kalem, type MatrisEmri } from './adim-matrisi.ts';
import { AdimPenceresi } from './AdimPenceresi.tsx';
import { AdimSeridi } from './AdimSeridi.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { useBekleyenIsIslemleri, useBekleyenIsler } from './bekleyen-isler/BekleyenIsler.tsx';
import { BITEN_SIRALANAN, SIRA_DEGERLERI, emirSutunlari, type AdimSutunlari, type YaziYetkisi } from './emir-sutunlari.tsx';
import { EmirDuzenle } from './EmirDuzenle.tsx';
import { listeninYeniYeri } from './EskiAdresler.tsx';
import { ACIK_DURUMLAR, BITEN_DURUMLAR, FILTRESIZ, ISARETLER, filtreCipleri, filtreOku, filtreYaz, gosterSec, type BitenDurum, type EmirFiltresi, type Goster } from './filtre.ts';
import { FiltreDugmesi, type FiltreSayilari } from './FiltreDugmesi.tsx';
import { ADIMLI_OKUMA_ISLEMLERI, seritTonu, type ListedenGelis } from './gorunum.ts';
import { HazirlikCubugu } from './HazirlikCubugu.tsx';
import { IsAcmaPenceresi } from './is-acma/IsAcmaPenceresi.tsx';
import { useIsAcmaTurleri, type IsAcmaTuru, type IsAcmaYuvalari } from './is-acma/ortak.tsx';
import { isEmriSutunlari, useIsEmriAltSatirlari, type EmirSatiri } from './is-emri-alt-satirlari.tsx';
import { IsEmriDuzenle, isEmriYetkisi } from './IsEmriDuzenle.tsx';
import { kisaEmir } from './kisa-emir.tsx';
import { gonderilmeyiBekler, TopluGonder, useSmartesGonderir } from './SmartesIslemleri.tsx';
import { useSmartesRozetleri } from './SmartesRozeti.tsx';
import { TekMaddeHucresi } from './TekMadde.tsx';
import { SecimliNo } from './TopluSecim.tsx';
import { TopluSerit } from './TopluSerit.tsx';
import { useTopluDurum } from './toplu-durum.ts';
import './uretim-emirleri.css';

// Emrin ana yeri burasıdır (3003 a): emir burada açılır, ayrıntısında plana alınır, bölünür ve iptal edilir. Yeni emir ve ek adım formu
// Reçete ve Rota'nındır (rota seçimi ve plan onun köprüsünde); bu modül alt kattadır (ADR 0006), formları üstteki modül parametre olarak
// verir (`emirAcma`). Düğme yalnız bir iş açabilene görünür; yeni emir açamayan emir seçerek iş ekler. `?yeni=1` (Ctrl K, Reçete ve Rota) pencereyi açar, `urun=` ürünü seçili getirir,
// `tur=` ve `adet=` formu doldurur (3296: başlamış emirden ayrılamayan parti için "FAI için yeni emir aç");
// istek bir kez karşılanır ve adresten düşer.
export interface YeniEmirIstegi { urun: string | null; tur?: string | null; adet?: string | null; rota?: string | null }
export interface EmirAcmaYuvasi {
  acabilir: boolean;
  // Başlıktaki ek düğmeler (Excel); yalnız yeni emir açabilene çizilir.
  ustDugmeler: ReactNode;
  // Düğmeleri ve pencereyi üst modülün köprüsüyle sarar.
  sar: (icerik: ReactNode) => ReactNode;
  yeniEmir: (istek: YeniEmirIstegi, kapat: () => void) => ReactNode;
  isAcma: IsAcmaYuvalari;
}
const YUVASIZ: IsAcmaYuvalari = {};
const icerigiVer = (icerik: ReactNode) => icerik;
const BOS_EMIRLER: readonly IzlemeEmri[] = [];
const BOS_MATRIS: readonly MatrisEmri[] = [];
const BOS_KALEMLER: readonly Kalem[] = [];
type BitenDurumu = BitenDurum | '';
interface AcikPencere { ilk: IsAcmaTuru | null; istek: YeniEmirIstegi; emirId?: number }

const SAYFA_BOYU = 50;
const IZGARA = 'uretim-emirleri-liste';
const SAYAC_ADI: Readonly<Record<Goster, string>> = { acik: 'açık emir', bekleyen: 'bekleyen işi olan emir', bitenler: 'biten emir' };
const sayfaOku = (metin: string | null): number => (/^[1-9]\d*$/.test(metin ?? '') ? Number(metin) : 1);

export function UretimEmirleri({ emirAcma }: { emirAcma?: EmirAcmaYuvasi }) {
  const [adres] = useSearchParams();
  const yeni = listeninYeniYeri(adres);
  if (yeni !== null) return <Navigate replace to={yeni} />;
  return <EmirListesi {...(emirAcma === undefined ? {} : { emirAcma })} />;
}

// 5655: açık, bekleyen işi olan ve biten emirler tek tablodur; hangisinin geleceğini ve süzgeçleri "Filtre" seçer. Adım durumu ayrı sayfa değildir:
// emir satırında adım şeridi, açılan iş emirlerinde durum, son durum ve hazırlık; birçok adıma yazma "Toplu seç" iledir.
function EmirListesi({ emirAcma }: { emirAcma?: EmirAcmaYuvasi }) {
  const yonlendir = useNavigate();
  const istemci = useQueryClient();
  const { search } = useLocation();
  const emriAc = (e: IzlemeEmri) => { void yonlendir(`/uretim-emirleri/${e.id}`, { state: { liste: search } satisfies ListedenGelis }); };
  const acabilir = emirAcma?.acabilir ?? false;
  const genis = useGenisEkran();
  // Telefonda toplu yazma çubuğu listenin altında, ekranın dibine yapışık durur.
  const telefon = useTelefon();
  const [adres, adresYaz] = useSearchParams();
  const isTurleri = useIsAcmaTurleri({ yeni: acabilir, yuvalar: emirAcma?.isAcma ?? YUVASIZ });
  const [pencere, setPencere] = useState<AcikPencere | null>(null);
  const pencereKapat = () => { setPencere(null); };
  useEffect(() => {
    if (!adres.has('yeni')) return;
    if (adres.get('yeni') === '1' && acabilir) {
      setPencere({ ilk: 'yeni', istek: { urun: adres.get('urun'), tur: adres.get('tur'), adet: adres.get('adet'), rota: adres.get('rota') } });
    }
    adresYaz((a) => { const y = new URLSearchParams(a); for (const k of ['yeni', 'urun', 'tur', 'adet', 'rota']) y.delete(k); return y; }, { replace: true });
  }, [adres, acabilir]);
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const adimliOkur = ADIMLI_OKUMA_ISLEMLERI.some((i) => islemler.includes(i));
  const duzenler = islemler.includes('uretim-emirleri.duzenle');
  const smartesEksik = smartesEksikSayisi(useSmartesEksik(1, adimliOkur).data);
  const adimDurumuOkur = adimliOkur || islemler.includes('sayfa.adim-durumu');
  const yaziYetkisi: YaziYetkisi = { okur: adimDurumuOkur, yazar: islemler.includes('uretim-emirleri.adim-durumu-yaz') };
  const bekleyen = useBekleyenIsler();
  const eksikGorunumu = adres.get('gorunum') === 'smartes' && smartesEksik !== null;
  const filtre = filtreOku(adres, bekleyen.gorur);
  const { goster } = filtre;
  const biten = goster === 'bitenler';
  const filtreSec = (f: EmirFiltresi) => { adresYaz((a) => filtreYaz(a, f), { replace: true }); };
  const adresDegistir = (anahtar: string, deger: string) => {
    adresYaz((a) => { const y = new URLSearchParams(a); if (anahtar !== 'sayfa') y.delete('sayfa'); if (deger === '') y.delete(anahtar); else y.set(anahtar, deger); return y; }, { replace: true });
  };
  // 4284: arama adreste tutulur; açık ve biten emirler aynı aramayı paylaşır ("Bitenlerde ara").
  const araGirdi = adres.get('ara') ?? '';
  const araHam = araGirdi.trim();
  const araYaz = (d: string) => { adresDegistir('ara', d); };
  // 5368: süzgeç ve sayfa adrestedir; emirden Geri'ye basan aynı listenin aynı sayfasını görür.
  const sayfaYaz = (n: number) => { adresDegistir('sayfa', n <= 1 ? '' : String(n)); };
  const istenenSayfa = sayfaOku(adres.get('sayfa'));
  const [bitenSirasi, setBitenSirasi] = useState<Siralama | null>(null);
  const [filtreAcildi, setFiltreAcildi] = useState(false);

  // Açık emirler tek okumadır; süzgeç istemcidedir (sayılar aynı listeden).
  const liste = useQuery({
    queryKey: anahtarlar.liste(''),
    queryFn: () => api.get<IzlemeListeCevabi>('/uretim-emirleri?istasyonsuz=1'),
    enabled: !eksikGorunumu && (goster === 'acik' || filtreAcildi),
  });
  const bitenler = useQuery({
    queryKey: anahtarlar.bitenler(filtre.durum as BitenDurumu, araHam, istenenSayfa, bitenSirasi),
    queryFn: () => {
      const q = new URLSearchParams({ istasyonsuz: '1', sayfa: String(istenenSayfa) });
      if (filtre.durum !== '') q.set('durum', filtre.durum);
      if (araHam !== '') q.set('ara', araHam);
      if (bitenSirasi !== null) { q.set('sirala', bitenSirasi.alan); q.set('yon', bitenSirasi.yon); }
      return api.get<BitenEmirlerCevabi>(`/uretim-emirleri/bitenler?${q.toString()}`);
    },
    enabled: !eksikGorunumu && biten,
    placeholderData: (onceki) => onceki,
  });
  // Biten sayıları sunucunun durum süzgecinden gelir ve yalnız Filtre açılınca istenir.
  const bitenSayilari = useQueries({
    queries: ([''] as BitenDurumu[]).concat(BITEN_DURUMLAR.map((d) => d.deger)).map((d) => ({
      queryKey: anahtarlar.bitenler(d, '', 1),
      queryFn: () => api.get<BitenEmirlerCevabi>(`/uretim-emirleri/bitenler?istasyonsuz=1&sayfa=1${d === '' ? '' : `&durum=${d}`}`),
      enabled: filtreAcildi && !eksikGorunumu,
    })),
  });
  // Kapanış bekleyen emirler açık listede değildir (üretimi bitti); sayısı kapanış kuyruğundan, düğme o sayfayı açar.
  const kapanis = useQuery({
    queryKey: anahtarlar.kapanislar('', '', 1),
    queryFn: () => api.get<KapanisListeCevabi>('/kapanislar?sayfa=1'),
    enabled: !eksikGorunumu && goster === 'acik',
    retry: false,
  });
  const bekleyenEmirler = bekleyen.sorgu.data?.emirler ?? BOS_EMIRLER;
  const taban = goster === 'acik' ? liste.data?.emirler ?? BOS_EMIRLER : goster === 'bekleyen' ? bekleyenEmirler : BOS_EMIRLER;
  const bitenSatirlari = biten ? bitenler.data?.satirlar ?? BOS_EMIRLER : BOS_EMIRLER;
  const sorgu = goster === 'acik' ? liste : goster === 'bekleyen' ? bekleyen.sorgu : bitenler;

  // Açık listede matris bütün açık emirlerindir (Hazırlık listesiyle aynı önbellek); ötekilerde yalnız gösterilen emirler sorulur.
  const matrisEmirleri = goster === 'acik' ? null : (biten ? bitenSatirlari : bekleyenEmirler).map((e) => e.id).join(',');
  const matrisOkuma = useQuery({
    queryKey: anahtarlar.adimMatrisi(matrisEmirleri),
    queryFn: () => api.get<AdimMatrisiCevabi>(`/adimli-emirler/adim-matrisi${matrisEmirleri === null ? '' : `?emirler=${matrisEmirleri}`}`),
    enabled: adimDurumuOkur && !eksikGorunumu && matrisEmirleri !== '',
  });
  const matris = adimDurumuOkur ? new Map((matrisOkuma.data?.emirler ?? []).map((m) => [m.emirId, m])) : null;

  const smartesGonderir = useSmartesGonderir();
  const acikMi = goster === 'acik' && !eksikGorunumu;
  const gitmeyenRozet = useSmartesRozetleri(acikMi && adimliOkur ? taban.map((e) => e.id) : [], acikMi && adimliOkur);
  // Emrin toplamı başka adımı öne çıkarabilir (ör. Durdu); gönderilmeyi bekleyen adımı olan her emir sayılır.
  const gitmeyenMi = (e: IzlemeEmri): boolean => gitmeyenRozet.emir(e.id)?.adimlar.some(gonderilmeyiBekler) === true;
  const isaretUyar = (i: (typeof ISARETLER)[number], e: IzlemeEmri): boolean => (i.uyar === null ? gitmeyenMi(e) : i.uyar(e));
  const adimSuzgeci = filtre.adim;
  const adimSuzer = !biten && matris !== null && suzgecAcik(adimSuzgeci);
  const durumUyar = ACIK_DURUMLAR.find((d) => d.deger === filtre.durum)?.uyar;
  const emirler = taban.filter((e) => (durumUyar === undefined || durumUyar(e))
    && ISARETLER.every((i) => !filtre.isaretler.includes(i.deger) || isaretUyar(i, e))
    && (!adimSuzer || matris.get(e.id)?.adimlar.some((a) => adimUyar(a, adimSuzgeci)) === true));
  const smartesGitmeyen = emirler.filter(gitmeyenMi);

  const gorunenler = biten ? bitenSatirlari : emirler;
  const resimler = useKucukResimler('malzemeler', gorunenler.flatMap((e) => (e.malzemeNo == null ? [] : [e.malzemeNo])));
  const smartesGorur = adimliOkur && !eksikGorunumu;
  const smartesOkuma = useSmartesRozetleri(smartesGorur ? gorunenler.map((e) => e.id) : [], smartesGorur);
  const smartes = smartesGorur ? { ...smartesOkuma, sayfaGorur: islemler.includes('sayfa.smartes') } : null;

  const isler = new Map<number, BekleyenIs[]>();
  for (const s of bekleyen.sorgu.data?.isler ?? []) isler.set(s.emir.id, [...(isler.get(s.emir.id) ?? []), s]);
  const bekleyenIslemi = useBekleyenIsIslemleri(emirAcma?.isAcma ?? YUVASIZ, (emirId) => { setPencere({ ilk: 'telafi', istek: { urun: null }, emirId }); });

  // ----- toplu yazma ve adım penceresi -----
  const [topluIstendi, setTopluIstendi] = useState(false);
  const topluAcik = topluIstendi && yaziYetkisi.yazar && !biten && !eksikGorunumu;
  const [acikAdim, setAcikAdim] = useState<string | null>(null);
  const yenile = async () => {
    await Promise.all([
      istemci.invalidateQueries({ queryKey: ['uretim-emirleri', 'adim-matrisi'] }),
      istemci.invalidateQueries({ queryKey: ['uretim-emirleri', 'adim-durumu'] }),
    ]);
  };
  const topluRef = useRef<ReturnType<typeof useTopluDurum> | null>(null);
  const adimaBas = (k: Kalem, shift: boolean) => {
    const t = topluRef.current;
    if (!topluAcik || t === null) { setAcikAdim(k.anahtar); return; }
    if (t.madde !== null && !shift) t.maddeyeDokun(k); else t.adimiSec(k, shift);
  };
  const adimSutunlari: AdimSutunlari | null = matris === null ? null : {
    emir: matris, hal: matrisOkuma.isError && !matrisOkuma.data ? 'hata' : matrisOkuma.data ? 'hazir' : 'bekliyor',
    serit: (m) => (
      <AdimSeridi emir={m} kip={topluAcik ? { secili: topluRef.current?.secili ?? new Set(), madde: topluRef.current?.madde ?? null } : null}
        bas={(k, o) => { adimaBas(k, o.shiftKey || o.ctrlKey || o.metaKey); }} />
    ),
  };
  const temelSutunlar = emirSutunlari({
    resimler, smartes, biten, yetki: yaziYetkisi, adimlar: adimSutunlari, bekleyen: bekleyen.gorur ? { isler, tam: goster === 'bekleyen', islem: bekleyenIslemi.islem } : null,
  });
  const izgara = useIzgaraListesi({
    anahtar: IZGARA, sutunlar: temelSutunlar, satirlar: emirler, siraDegeri: SIRA_DEGERLERI, degerListesi: true,
    arama: { deger: araGirdi, degistir: araYaz, etiket: 'Emirlerde ara', yerTutucu: 'Emir, malzeme, durum, istasyon' },
  });
  // Toplu yazma süzgece ve aramaya uyan bütün emirleri görür, yalnız çizilen sayfayı değil.
  const suzulenMatris = topluAcik && matris !== null ? izgara.satirlar.flatMap((e) => { const m = matris.get(e.id); return m === undefined ? [] : [m]; }) : BOS_MATRIS;
  const toplu = useTopluDurum({
    acik: topluAcik, gorunen: suzulenMatris, uyanlar: topluAcik ? duzKalemler(suzulenMatris, adimSuzgeci).filter((k) => !emirKapali(k.emir)) : BOS_KALEMLER, yenile,
    oku: async () => (await matrisOkuma.refetch()).data?.emirler ?? [],
  });
  topluRef.current = toplu;

  const isEmirleri = useIsEmriAltSatirlari();
  const [duzenlenen, setDuzenlenen] = useState<{ emirId: number; isEmriId: number } | null>(null);
  const [emirDuzenlenen, setEmirDuzenlenen] = useState<number | null>(null);
  const hazirlikHucresi = (k: Kalem): ReactNode => {
    if (topluAcik && toplu.madde !== null) {
      return <TekMaddeHucresi kalem={k} madde={toplu.madde} yazabilir coklu={false} secildi={toplu.secili.has(k.anahtar)} kisa={false} mesgul={toplu.hazirlik.mesgul}
        tikla={(o) => { o.stopPropagation(); adimaBas(k, o.shiftKey); }} geriAl={() => { toplu.maddeAc([k], 'geri', true); }} />;
    }
    return (
      <button type="button" className="tc-as-hazirlik" aria-label={`${k.emir.emirNo}, OP ${String(k.adim.opNo)} ${k.adim.ad}: hazırlık ve ayrıntı`} onClick={(o) => { o.stopPropagation(); setAcikAdim(k.anahtar); }}>
        <HazirlikCubugu adim={k.adim} />
      </button>
    );
  };
  const altSutunlar = isEmriSutunlari(temelSutunlar, {
    matris, yazar: yaziYetkisi.yazar, bekleyenOnde: goster === 'bekleyen', hazirlikOnde: topluAcik && toplu.madde !== null, hazirlik: hazirlikHucresi, uyar: adimSuzer ? (k) => adimUyar(k.adim, adimSuzgeci) : null,
  }, duzenler ? (x) => { setDuzenlenen({ emirId: x.emir.id, isEmriId: x.i.id }); } : null).map((s): Sutun<EmirSatiri> => (s.anahtar !== 'emirNo' || !topluAcik || matris === null ? s
    : { ...s, hucre: (e) => <SecimliNo emir={matris.get(e.id)} isEmriId={e.ie?.i.id ?? null} yalniz={e.altParca?.isler.map((i) => i.id)} no={e.ie ? null : e.altParca ? `${e.emirNo} ${e.altParca.dal ?? 'mamul'}` : e.emirNo} toplu={toplu}>{s.hucre(e)}</SecimliNo> }));
  const duzenEmri = duzenlenen === null ? null : isEmirleri.emir(duzenlenen.emirId);
  const duzenIsEmri = duzenEmri?.isEmirleri.find((i) => i.id === duzenlenen?.isEmriId);
  const emirDuzenEmri = emirDuzenlenen === null ? null : isEmirleri.emir(emirDuzenlenen);
  const pencereAdimi = acikAdim === null ? null : bul(matrisOkuma.data?.emirler ?? [], acikAdim);

  // 5368: bitmeyen emirlerin hepsi tarayıcıdadır; arama, süzgeç, sıralama, sayaç ve CSV hepsine uyar, yalnız çizilen satır sayfalanır.
  const sayfa = biten ? istenenSayfa : Math.min(istenenSayfa, Math.max(1, Math.ceil(izgara.satirlar.length / SAYFA_BOYU)));
  const satirlar = biten ? bitenSatirlari : izgara.satirlar.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU);
  // Tablo yalnız verilen sayfayı görür. Boş sütunun gizlenmesi ve sıralama düğmesi bütün emirlere bakar; sayfa değişince sütun gelip gitmez. Biten liste
  // sunucuda sayfalıdır: sıralama da sunucuda, yalnız kabul ettiği sütunlardadır.
  const sutunlar = altSutunlar.map((s) => (biten ? { ...s, sirala: BITEN_SIRALANAN.has(s.anahtar) } : {
    ...s,
    ...(sutunSiralanir(s, izgara.satirlar) ? { sirala: true } : {}),
    ...(s.bossaGizle ? { bossaGizle: izgara.satirlar.every((e) => { const h = s.hucre(e); return h === null || h === undefined || h === ''; }) } : {}),
  }));
  // Emir kapanıp sayfa sayısı azalınca (ya da elle yazılan sayfa yoksa) adres görünen sayfayı söyler.
  const listeGeldi = !biten && !eksikGorunumu && sorgu.data !== undefined && !(adimSuzer && matrisOkuma.isPending);
  const sayfaMetni = adres.get('sayfa');
  useEffect(() => {
    if (listeGeldi && sayfaMetni !== null && sayfaMetni !== String(sayfa)) sayfaYaz(sayfa);
  }, [listeGeldi, sayfaMetni, sayfa]);

  const [smartesToplu, setSmartesToplu] = useState(false);
  const bitenSayisi = (sira: number): number | undefined => bitenSayilari[sira]?.data?.toplam ?? undefined;
  const sayilar: FiltreSayilari = {
    goster: { acik: liste.data?.emirler.length, bekleyen: bekleyen.sorgu.data?.emirler?.length, bitenler: bitenSayisi(0) },
    durum: biten ? { '': bitenSayisi(0), bitti: bitenSayisi(1), iptal: bitenSayisi(2) }
      : { '': taban.length, ...Object.fromEntries(ACIK_DURUMLAR.map((d) => [d.deger, taban.filter(d.uyar).length])) },
    isaret: Object.fromEntries(ISARETLER.map((i) => [i.deger, taban.filter((e) => isaretUyar(i, e)).length])),
  };
  const statuler = matris === null ? null : (Object.keys(STATU) as AdimStatusu[]).filter((s) => [...matris.values()].some((m) => m.adimlar.some((a) => gorunenStatu(a) === s)));
  const suzulu = izgara.suzuluyor || filtreCipleri(filtre).some((c) => c.anahtar !== 'goster');
  const toplamAdet = biten ? bitenler.data?.toplam ?? 0 : izgara.satirlar.length;
  const bekleyenSayisi = bekleyen.sorgu.data?.isler.length ?? 0;
  // Telefonda iki sayı düğmesi yan yana sığsın diye simgesiz ve kısa adlıdır.
  const sayiSimgesi = telefon ? {} : { simge: 'clipboard-check' as const };
  const sol = (
    <>
      <FiltreDugmesi filtre={filtre} yaz={filtreSec} sayilar={sayilar} gosterimler={['acik', ...(bekleyen.gorur ? ['bekleyen' as const] : []), 'bitenler']} adimStatuleri={statuler}
        acildi={() => { setFiltreAcildi(true); }} />
      <span className="tc-emir-sayac" role="status">{biten || toplamAdet === taban.length ? `${String(toplamAdet)} ${SAYAC_ADI[goster]}` : `${String(toplamAdet)} / ${String(taban.length)} ${SAYAC_ADI[goster]}`}</span>
      {goster === 'acik' && bekleyenSayisi > 0 && <Dugme {...sayiSimgesi} onClick={() => { filtreSec({ ...FILTRESIZ, goster: 'bekleyen' }); }}>{telefon ? 'Bekleyen' : 'Bekleyen iş'} {bekleyenSayisi}</Dugme>}
      {goster === 'acik' && kapanis.data && <Dugme {...sayiSimgesi} onClick={() => { void yonlendir('/uretim-emirleri/kapanis'); }}>{telefon ? 'Kapanış' : 'Kapanış bekliyor'} {kapanis.data.toplam}</Dugme>}
      {goster === 'acik' && smartesEksik !== null && <Dugme simge="alert" onClick={() => { adresYaz({ gorunum: 'smartes' }); }}>SmartES’te eksik {smartesEksik}</Dugme>}
      {smartesGonderir && filtre.isaretler.includes('smartes-gitmeyen') && smartesGitmeyen.length > 0 && <Dugme tur="birincil" simge="upload" onClick={() => { setSmartesToplu(true); }}>SmartES'e gönder</Dugme>}
    </>
  );
  const bosMesaj = suzulu || araHam !== '' ? 'Süzgece uyan emir yok' : biten ? 'Biten emir yok' : goster === 'bekleyen' ? 'Bekleyen iş yok' : 'Açık emir yok';
  const satiraBas = (e: EmirSatiri) => {
    const m = topluAcik ? matris?.get(e.id) : undefined;
    if (m === undefined) { emriAc(e); return; }
    const a = e.ie ? m.adimlar.find((x) => x.isEmriId === e.ie?.i.id) : undefined;
    if (e.ie) { if (a) toplu.adimiSec(kalemKur(m, a), false); } else toplu.secimiDegistir(m.adimlar.filter((x) => !e.altParca || e.altParca.isler.some((i) => i.id === x.isEmriId)).map((x) => kalemKur(m, x)));
  };
  const satirTuru = (e: EmirSatiri): string | undefined => {
    const secili = topluAcik && (e.ie ? toplu.secili.has(`${String(e.id)}:${String(e.ie.i.id)}`) : false);
    return [e.ie && 'is-emri', e.altParca && 'parca', secili && 'secili'].filter(Boolean).join(' ') || undefined;
  };
  // Elle durum CSV'de kendi sütunundadır; Durum sütunu otomatik durumu yazar.
  const csvYaz = () => {
    const { basliklar, satirlar: veri } = tabloCsvSatirlari(altSutunlar, izgara.satirlar);
    csvIndir('uretim-emirleri', [...basliklar, 'Elle durum'], veri.map((s, i) => { const elle = izgara.satirlar[i]?.emirElle; return [...s, elle == null ? null : STATU[elle.statu].ad]; }));
  };

  if (eksikGorunumu) {
    return (
      <Kart baslik="SmartES’te eksik" baslikEki={<Dugme simge="chev-left" onClick={() => { adresYaz({}); }}>Üretim emirleri</Dugme>}>
        <SmartesEksikTablosu ara={araGirdi} araYaz={araYaz} />
      </Kart>
    );
  }
  const serit = topluAcik && <TopluSerit t={toplu} kapat={() => { setTopluIstendi(false); }} />;
  const tablo = (
    <Tablo<EmirSatiri> etiket={biten ? 'Biten üretim emirleri' : 'Üretim emirleri'} kip="kayit" sikisik {...(topluAcik ? {} : { kisa: kisaEmir(smartes, matris) })}
      serit={(e) => (e.ie || e.altParca ? undefined : seritTonu(e))} sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(e) => (e.ie ? `ie${String(e.ie.i.id)}` : e.altParca ? `parca${e.altParca.dal ?? ''}` : e.id)}
      satirSec={satiraBas} satirTuru={satirTuru} altSatirlar={isEmirleri.altSatirlar} mesgul={biten && bitenler.isPlaceholderData}
      ayrinti={(e) => isEmirleri.ayrinti(e, (d) => (duzenler && d.smartesKaynakli !== true && ['taslak', 'planli', 'basladi'].includes(d.durum) && !d.arsiv
        ? <div className="tc-ie-acilim-ust"><Dugme simge="edit" onClick={() => { setEmirDuzenlenen(d.id); }}>Emri düzenle</Dugme></div> : null))}
      bosMesaj={bosMesaj}
      bosEylem={suzulu ? <Dugme simge="x" onClick={() => { izgara.suzgeciTemizle(); filtreSec({ ...FILTRESIZ, goster }); }}>Süzgeci temizle</Dugme> : undefined}
      {...(biten ? { siralama: bitenSirasi, siralamaDegistir: (s: Siralama | null) => { setBitenSirasi(s); sayfaYaz(1); }, izgara: { anahtar: IZGARA } }
        : { siralama: izgara.siralama, siralamaDegistir: (s: Siralama | null) => { izgara.siralamaDegistir(s); sayfaYaz(1); }, izgara: izgara.izgara })}
      sayfalama={biten ? { sayfa: bitenler.data?.sayfa ?? sayfa, sayfaBoyu: bitenler.data?.sayfaBoyu ?? SAYFA_BOYU, toplam: toplamAdet, degistir: sayfaYaz, etiket: 'Biten emir sayfaları' }
        : izgara.satirlar.length > SAYFA_BOYU ? { sayfa, sayfaBoyu: SAYFA_BOYU, toplam: izgara.satirlar.length, degistir: sayfaYaz, etiket: 'Emir sayfaları' } : undefined}
      arac={{
        sol, siraDugmesi: { ad: 'Sırala ve sütunlar', simge: 'sort' }, gorunum: biten ? { anahtar: IZGARA } : izgara.gorunum,
        arama: biten ? { deger: araGirdi, degistir: araYaz, etiket: 'Bitenlerde ara', yerTutucu: 'Emir no, malzeme' } : izgara.arama!,
        ...(biten ? {} : { csv: { ad: 'uretim-emirleri', satirlar: izgara.satirlar, indir: csvYaz } }),
        ...(yaziYetkisi.yazar && !biten && matris !== null ? { topluSec: () => { setTopluIstendi(!topluAcik); }, topluSecYeri: telefon ? 'menu' as const : 'arac' as const, topluSecAcik: topluAcik } : {}),
      }} />
  );

  return (
    <Kart>
      {/* Kartın kendi başlığı yerine: genişlik değişince (tablet dönünce) düğme satır değiştirir ama yeniden kurulmaz, açık form kaybolmaz. */}
      {(!genis || isTurleri.length > 0) && (
        <div className="tc-emir-ust-satiri">
          <header className="tc-kart-ust">
            {!genis && <div className="tc-kart-bas"><h2 className="tc-kart-baslik">Üretim Emirleri</h2></div>}
            {emirAcma && isTurleri.length > 0 && (
              <div className="tc-kart-sag" key="sag">
                <div className="tc-emir-ust tc-emir-ust-sag">
                  {(acabilir || pencere !== null) && emirAcma.sar(
                    <>
                      {acabilir && emirAcma.ustDugmeler}
                      {pencere !== null && (
                        <IsAcmaPenceresi
                          ilk={pencere.ilk} emirId={pencere.emirId ?? null} turler={isTurleri} kapat={pencereKapat}
                          yuvalar={{ ...emirAcma.isAcma, yeniEmir: (kapat) => emirAcma.yeniEmir(pencere.istek, kapat) }}
                        />
                      )}
                    </>,
                  )}
                  <Dugme tur="birincil" simge="plus" onClick={() => { setPencere({ ilk: acabilir ? 'yeni' : null, istek: { urun: null } }); }}>
                    {acabilir ? 'Yeni üretim emri' : 'Emre iş ekle'}
                  </Dugme>
                </div>
              </div>
            )}
          </header>
        </div>
      )}
      <Yenile sorgu={sorgu} ad="Üretim emirleri" />
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && !sorgu.data && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Emirler alınamadı.')} yenile={() => { void sorgu.refetch(); }} />}
      {matrisOkuma.isError && !matrisOkuma.data && <DurumKutusu durum="hata" mesaj={hataIletisi(matrisOkuma.error, 'Adımların durumu alınamadı.')} yenile={() => { void matrisOkuma.refetch(); }} />}
      {!telefon && serit}
      {sorgu.data !== undefined && (adimSuzer && matrisOkuma.isPending ? <DurumKutusu durum="yukleniyor" /> : tablo)}
      {telefon && serit}
      {(emirAcma?.sar ?? icerigiVer)(bekleyenIslemi.pencere)}
      {pencereAdimi !== null && <AdimPenceresi key={pencereAdimi.anahtar} kalem={pencereAdimi} yazabilir={yaziYetkisi.yazar} liste={search} kapat={() => { setAcikAdim(null); }} yenile={yenile} />}
      {smartesToplu && <TopluGonder emirler={smartesGitmeyen.map((e) => ({ id: e.id, emirNo: e.emirNo, parca: e.parcaAd, bilgi: gitmeyenRozet.emir(e.id)! }))} kapat={() => { setSmartesToplu(false); }} />}
      {duzenlenen !== null && duzenEmri && duzenIsEmri && (
        <IsEmriDuzenle emir={duzenEmri} isEmri={duzenIsEmri} yetki={isEmriYetkisi(islemler)} kapat={() => { setDuzenlenen(null); }} />
      )}
      {emirDuzenEmri && (
        <EmirDuzenle emir={emirDuzenEmri} kunye={gorunenler.find((e) => e.id === emirDuzenEmri.id) ?? {}} kapat={() => { setEmirDuzenlenen(null); }}
          adetDegistir={emirAcma ? () => { void yonlendir(`/uretim-emirleri/${String(emirDuzenEmri.id)}?islem=adet`); } : undefined} />
      )}
      {goster === 'acik' && araHam !== '' && sorgu.data !== undefined && izgara.satirlar.length === 0 && (
        <Dugme simge="search" onClick={() => { filtreSec(gosterSec(filtre, 'bitenler')); }}>Bitenlerde ara</Dugme>
      )}
    </Kart>
  );
}
