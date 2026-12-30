import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { emrinParcaRevYazisi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { EmirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { AdetDegisimiOlayi, BekletmeOlayi, EmirAyrintiCevabi, UretimKaydi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AcilirBolum, AdimListesi, Dugme, DurumKutusu, Kart, Menu, Rozet, Sekmeler, Tablo, type MenuOgesi, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { KucukResimKutusu, useKucukResimler } from '../belge-merkezi/disari.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { DevreyeKayitlari, useSmartesDevri, YonetimKayitlari } from '../smartes/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { RefakatKartlari } from './RefakatKartlari.tsx';
import { StokTamamlama, stokTamamlanir } from './StokTamamlama.tsx';
import { BeslemeBagi } from './BeslemeBagi.tsx';
import { EmrinTerminOnerisi } from './TerminOnerisi.tsx';
import { EmirFisleriBolumu } from './EmirFisleri.tsx';
import { stokOkur } from './refakat.ts';
import { UretimYerleri } from './UretimYerleri.tsx';
import { useAdimSatirEki } from './AdimSatiri.tsx';
import type { AdimTablosuYuvasi } from './AdimTablosu.tsx';
import { IsEmriTablosu } from './IsEmriTablosu.tsx';
import { AsamaCubugu, Kunye, UyariBandi } from './EmirUstu.tsx';
import { emirDurumHucresi } from './emir-sutunlari.tsx';
import { SmartesEmirBasligi, emriYoneten } from './SmartesRozeti.tsx';
import { Ilerleme } from './Ilerleme.tsx';
import { Iplik } from './Iplik.tsx';
import { BeklemeSeridi, BekletPenceresi, KatilanHurdaSeridi, MusteriOnayiSeridi, beklemeNedeni, useBekletOgesi } from './Bekletme.tsx';
import { AltParcaEkleSeridi } from './AltParcaEkle.tsx';
import { RotaBekliyorSeridi } from './RotaBekliyor.tsx';
import { EmirBilgileri } from './EmirBilgileri.tsx';
import { EmirDuzenle, ONCELIK_ADI } from './EmirDuzenle.tsx';
import { ParcaRevizyonuSeridi } from './ParcaRevizyonuSeridi.tsx';
import { GecmisGirisPenceresi, GecmisGirisSeridi, useGecmisGirisOgesi } from './GecmisGiris.tsx';
import { iplikDuraklari, konumDuraklari } from './iplik.ts';
import { ParcaGecmisi } from './Ogrenilenler.tsx';
import { UretimAkisi } from './UretimAkisi.tsx';
import { EmriKapat } from './EmriKapat.tsx';
import { ParcaKalmadiSeridi } from './ParcaKalmadi.tsx';
import { EmirDersSeridi } from './DersSeridi.tsx';
import { TelafiBagi, useTelafiEksigi, useTelafiOgesi } from './Telafi.tsx';
import { IsAcmaPenceresi } from './is-acma/IsAcmaPenceresi.tsx';
import { useIsAcmaOgeleri } from './is-acma/ogeler.ts';
import { useIsAcmaTurleri, type IsAcmaTuru, type IsAcmaYuvalari } from './is-acma/ortak.tsx';
import { ADIMLI_OKUMA_ISLEMLERI, OLAY_ETIKETI, kayitAdedi, kayitKisisi, kayitNedeni, zamanMetni, type ListedenGelis } from './gorunum.ts';
import { AlternatifSecimi } from './AlternatifSecimi.tsx';
import './uretim-emirleri.css';
import './emir-sayfasi.css';

// Kayıt defteri üretim kayıtlarını ve bekletme olaylarını (3050 a, "Bekletildi", "Devam etti") birlikte, zamana göre gösterir.
type DefterSatiri = { tur: 'kayit'; k: UretimKaydi } | { tur: 'bekletme'; b: BekletmeOlayi } | { tur: 'adet'; a: AdetDegisimiOlayi };
const KAYIT_SUTUNLARI: Sutun<DefterSatiri>[] = [
  { anahtar: 'olay', baslik: 'Olay', hucre: (s) => s.tur === 'kayit' ? OLAY_ETIKETI[s.k.olay] : s.tur === 'adet' ? 'Adet değişti' : s.b.olay === 'beklet' ? 'Bekletildi' : 'Devam etti' },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', hucre: (s) => s.tur === 'kayit' ? kayitAdedi(s.k) : s.tur === 'adet' ? `${String(s.a.eski)} → ${String(s.a.yeni)}` : null },
  { anahtar: 'neden', baslik: 'Neden', hucre: (s) => s.tur === 'kayit' ? kayitNedeni(s.k) : s.tur === 'adet' ? s.a.neden
    : s.b.neden === null ? null : `${beklemeNedeni({ neden: s.b.neden })}${s.b.not ? ` · ${s.b.not}` : ''}` },
  { anahtar: 'kisi', baslik: 'Kişi', hucre: (s) => s.tur === 'kayit' ? kayitKisisi(s.k) : s.tur === 'adet' ? s.a.kisi.ad : s.b.kisi.ad },
  { anahtar: 'zaman', baslik: 'Zaman', kirilmaz: true, hucre: (s) => zamanMetni(defterZamani(s)) },
];
const defterZamani = (s: DefterSatiri): string => (s.tur === 'kayit' ? s.k.zaman : s.tur === 'adet' ? s.a.zaman : s.b.zaman);
const defterAnahtari = (s: DefterSatiri): string => (s.tur === 'kayit' ? String(s.k.id) : s.tur === 'adet' ? `a${String(s.a.id)}` : `b${String(s.b.id)}`);
const defterSatirlari = (v: EmirAyrintiCevabi): DefterSatiri[] => {
  const ekler: DefterSatiri[] = [...(v.bekletmeler ?? []).map((b): DefterSatiri => ({ tur: 'bekletme', b })), ...(v.adetDegisimleri ?? []).map((a): DefterSatiri => ({ tur: 'adet', a }))];
  if (ekler.length === 0) return v.kayitlar.map((k) => ({ tur: 'kayit', k }));
  // Sunucu kayıtları eskiden yeniye verir; bekletme ve adet değişimi zamanına göre araya girer (aynı anda kayıt önce).
  return [...v.kayitlar.map((k): DefterSatiri => ({ tur: 'kayit', k })), ...ekler]
    .map((s, i) => ({ s, i })).sort((a, b) => Date.parse(defterZamani(a.s)) - Date.parse(defterZamani(b.s)) || a.i - b.i).map((x) => x.s);
};

// Emir sayfası (3039, 5660): üstte kimlik ve tek satır künye, yalnız varsa uyarılar, altta dört sekme. Her bilgi tek yerde durur: adımlar yalnız "İş emirleri"
// sekmesindedir. Emri değiştiren parçalar (işlemler, adım listesi, malzeme) üstteki modülden parametre olarak gelir (ADR 0006); verilmezse
// sayfa salt okunurdur ve adımlar emrin kendi ilerlemesinden çizilir.
export interface EmirParcalari {
  // Parçaların ortak kaynağı (sayfa başına tek köprü) bütün sayfayı sarar.
  sar: (icerik: ReactNode) => ReactNode;
  // ekOgeler: bu modülün kendi işlemleri (3050 a "Beklet"), baglantilar: emri başka ekranda açan maddeler. İkisi de sahibin "İşlemler"
  // menüsüne girer, tek menü kalır.
  islemler: (emirId: number, ekOgeler: readonly MenuOgesi[], baglantilar: readonly MenuOgesi[]) => ReactNode;
  // Adım tablosunu (statü, hazırlık, ayrıntı) bu modül çizer (3581); üstteki modül kendi adım satırlarıyla `tablo`yu çağırır.
  adimlar: (emirId: number, tablo: AdimTablosuYuvasi) => ReactNode;
  malzeme: (emirId: number) => ReactNode;
  // Üstteki modülün uyarıları (rota farkı, teslim takvimi, açık kapanış); işi durduranı ayrı istenir, uyarı bandında katlanmaz.
  uyarilar?: (emirId: number, tur: 'durduran' | 'oteki') => ReactNode;
  // 4710: emir bu modülde düzenlenince üstteki modülün aynı emri okuyan önbelleği yenilenir.
  yenile?: () => void;
  // Emre bağlı iş açma penceresinin bu modülde çizilemeyen parçaları (ek adım, rework adımı).
  isAcma?: IsAcmaYuvalari;
}
const PARCASIZ: IsAcmaYuvalari = {};
const NORMAL = 3;

const SEKMELER = [
  { anahtar: 'adimlar', baslik: 'İş emirleri', simge: 'route' },
  { anahtar: 'malzeme', baslik: 'Malzeme', simge: 'box' },
  { anahtar: 'kayitlar', baslik: 'Kayıtlar', simge: 'list' },
  { anahtar: 'bilgi', baslik: 'Bilgi', simge: 'file' },
] as const;
type SekmeAdi = (typeof SEKMELER)[number]['anahtar'];
// Yer imleri, bildirimler ve Logo'ya giden fiş kaydı eski sekme adlarını taşır; bilinmeyen ad İş emirleri'dir.
const ESKI_SEKMELER: Readonly<Record<string, SekmeAdi>> = { fisler: 'malzeme', gecmis: 'kayitlar' };

export function EmirAyrintisi({ parcalar }: { parcalar?: EmirParcalari }) {
  const icerik = <EmirSayfasi parcalar={parcalar} />;
  return parcalar ? <>{parcalar.sar(icerik)}</> : icerik;
}

function EmirSayfasi({ parcalar }: { parcalar?: EmirParcalari }) {
  const { id } = useParams();
  const emirId = Number(id);
  const yonlendir = useNavigate();
  const [adres, adresYaz] = useSearchParams();
  // Sekme değişince geçmişteki kayıt yenilenir ve durumu silinir; liste adresi ilk açılışta alınır.
  const gelis = useLocation().state as Partial<ListedenGelis> | null;
  const [listeAdresi] = useState(() => gelis?.liste ?? '');
  const oturum = useOturum();
  const islemler = oturum.data?.islemler ?? [];
  const receteRotaGorur = islemler.includes('sayfa.recete-rota');
  // Risk D1 (3175): emrin fişleri stok hareketidir; sunucunun stok okuma listesiyle aynı koşulla görünür (stok.istek herkeste vardır,
  // stok okuması açmaz). MRP fişi plan okumasıyla (M1).
  const fislerGorur = stokOkur(islemler);
  const mrpGorur = islemler.includes('plan.planlama-oku');
  // 5425: kayıt listesinin okuma yetkisi emir ayrıntısından dardır; yalnız terminal yetkisi olan kişiye bu sayfanın kendi defteri kalır.
  const kayitListesiOkur = ADIMLI_OKUMA_ISLEMLERI.some((i) => islemler.includes(i));
  // 4293: son durum notu Adım Durumu okumasıyla görünür, Adım Durumu yazımıyla yazılır (sunucudaki uçla aynı koşul).
  const sonDurum = { gorur: kayitListesiOkur || islemler.includes('sayfa.adim-durumu'), yazar: islemler.includes('uretim-emirleri.adim-durumu-yaz') };
  const ayrinti = useQuery({
    queryKey: anahtarlar.ayrinti(emirId),
    queryFn: () => api.get<EmirAyrintiCevabi>(`/uretim-emirleri/${emirId}`),
  });
  const emir = ayrinti.data?.emir;
  const bekleme = emir?.bekletme ?? null;
  const bekletOgesi = useBekletOgesi(emir);
  const gecmisOgesi = useGecmisGirisOgesi(emir);
  // Açılan iş adreste durur: başka sayfa (Kalite Merkezi) ve adım tablosundaki "Buraya ekle" aynı pencereyi açar.
  const isAcmaYuvalari = parcalar?.isAcma ?? PARCASIZ;
  const isTurleri = useIsAcmaTurleri({ yeni: false, yuvalar: isAcmaYuvalari });
  const isAc = (t: IsAcmaTuru) => { adresYaz((a) => { const y = new URLSearchParams(a); y.set('islem', t); y.delete('yer'); return y; }, { replace: true }); };
  const isKapat = () => { adresYaz((a) => { const y = new URLSearchParams(a); y.delete('islem'); y.delete('yer'); return y; }, { replace: true }); };
  const acilanIs = isTurleri.find((t) => t === adres.get('islem')) ?? null;
  const yerHam = adres.get('yer');
  const telafiOgesi = useTelafiOgesi(emir, () => { isAc('telafi'); });
  const isOgeleri = useIsAcmaOgeleri(emir, isTurleri, isAc, telafiOgesi);
  const telafiEksigi = useTelafiEksigi(emir);
  const kontrolAdimlari = ayrinti.data?.adimlar ?? [];
  const malzemeNo = emir?.malzemeNo ?? null;
  const resim = useKucukResimler('malzemeler', malzemeNo === null ? [] : [malzemeNo]);
  // Emrin sabit çizimi varsa resim ondan gelir: kartın yeni çizimi değil, üretilen parça görünür. Önizlemesi yoksa resim kutusu boş kalır.
  const sabitRevizyonId = emir?.parcaCizimRevizyonId ?? null;
  const emrinResmi = sabitRevizyonId !== null ? { revizyonId: sabitRevizyonId } : malzemeNo === null ? null : resim.get(malzemeNo);
  const sekmeHam = adres.get('sekme') ?? '';
  const sekme: SekmeAdi = ESKI_SEKMELER[sekmeHam] ?? SEKMELER.find((s) => s.anahtar === sekmeHam)?.anahtar ?? 'adimlar';
  // Önceki emirlerin açıklığı adrestedir: ders şeridi ve eski "Parça geçmişi" bağlantısı aynı yere gelir.
  const oncekiler = sekmeHam === 'gecmis';
  const sekmeSec = (s: SekmeAdi | 'gecmis') => {
    adresYaz((a) => { const y = new URLSearchParams(a); if (s === 'adimlar') y.delete('sekme'); else y.set('sekme', s); y.delete('islem'); y.delete('yer'); y.delete('op'); return y; }, { replace: true });
  };
  const satirEki = useAdimSatirEki(emirId, malzemeNo);
  const adimliEmir = satirEki.adimli.data?.emir;
  // SmartES'ten alınmış emri yöneten sistem; başka emirde null.
  const yoneten = emriYoneten(satirEki.smartes.bilgi?.toplam.durum);
  const devir = useSmartesDevri(emirId, islemler.includes('ayarlar.yaz') && (emir?.durum === 'planli' || emir?.durum === 'basladi') ? yoneten : null);
  const emirDuzenler = islemler.includes('uretim-emirleri.duzenle') && malzemeNo !== null;
  const [duzenleAcik, setDuzenleAcik] = useState(false);
  const adetDegistir = () => { adresYaz((a) => { const y = new URLSearchParams(a); y.set('islem', 'adet'); return y; }, { replace: true }); };
  const [iplikAcik, setIplikAcik] = useState(false);
  const [oynatma, setOynatma] = useState(0);
  // Parti, rota adımı saatleri ve sevk Akış Süresi okumasındadır; o yetki yoksa bu duraklar "kayıt yok" kalır.
  const akisGorur = islemler.includes('sayfa.akis');
  const akis = useQuery({
    queryKey: anahtarlar.akis(emirId),
    queryFn: () => api.get<EmirAkisiCevabi>(`/akis/emirler/${String(emirId)}`),
    enabled: iplikAcik && akisGorur,
  });
  const akisBekleniyor = akisGorur && akis.isPending;
  // 2224-1 b: Parçayı izle konumdan konuma yolu çizer, istasyonda adım bilgisiyle; konum hareketi yoksa adım ipliği kalır.
  const konumlu = ayrinti.data && akis.data ? konumDuraklari(ayrinti.data, akis.data) : [];
  const izle = () => {
    if (!iplikAcik) setIplikAcik(true);
    setOynatma((n) => n + 1);
  };
  const baglantilar: MenuOgesi[] = [
    // 4287: emir Reçete ve Rota'da listelenmez; bağlantı emrin ürününün rotasını açar.
    ...(receteRotaGorur ? [{ anahtar: 'rr', baslik: 'Rotasını gör', simge: 'route' as const, sec: () => { void yonlendir(malzemeNo === null ? '/recete-rota/schema' : `/recete-rota/schema?urun=${String(malzemeNo)}`); } }] : []),
    // 4760: SmartES'ten alınan emrin eksik adet ve stoğu; yazma yetkisini sunucu denetler.
    ...(yoneten !== null && islemler.includes('ayarlar.yaz')
      ? [{ anahtar: 'devreye-alma', baslik: 'SmartES devreye alma', simge: 'upload' as const, sec: () => { void yonlendir(`/smartes/devreye-alma/${String(emirId)}`); } }] : []),
    ...(emir && akisGorur ? [{ anahtar: 'akis', baslik: "Akış Süresi'nde aç", simge: 'gantt' as const, sec: () => { void yonlendir(`/akis/${String(emirId)}`); } }] : []),
  ];
  const stokVar = emir !== undefined && stokTamamlanir(emir, islemler);
  // Kapanmış emirde stok bölümünün işi bitmiştir: iş emirlerini aşağı itmesin diye altta katlı durur.
  const kapandi = Boolean(emir?.kapanisSonucu);

  const revizyonSeridi = emir?.malzemeNo != null && emir.parcaRevizyonu !== undefined && (
    <ParcaRevizyonuSeridi
      emirId={emir.id} emirNo={emir.emirNo} malzemeNo={emir.malzemeNo} surum={emir.surum}
      parcaRevizyonu={emir.parcaRevizyonu} secimGerekli={emir.parcaRevizyonuSecimGerekli === true}
      acik={emir.durum === 'taslak' || emir.durum === 'planli' || emir.durum === 'basladi'}
    />
  );

  const geri = <Dugme simge="chev-left" aria-label="Üretim emirleri" title="Üretim emirleri" onClick={() => { void yonlendir(`/uretim-emirleri${listeAdresi}`); }} />;
  return (
    <>
    <Kart baslik={emir ? undefined : 'Üretim emri'}>
      {!emir && geri}
      {ayrinti.isPending && <DurumKutusu durum="yukleniyor" />}
      {ayrinti.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(ayrinti.error, 'Emir alınamadı.')} yenile={() => { void ayrinti.refetch(); }} />}
      {emir && ayrinti.data && (
        <>
          <header className="tc-emir-bas">
            {geri}
            {malzemeNo !== null && <KucukResimKutusu resim={emrinResmi} ad={emir.parcaAd} boy="orta" />}
            <div className="tc-emir-bas-metin">
              <div className="tc-emir-bas-no">
                <h2>{emir.emirNo}</h2>
                {/* Emrin elle durumu adım durumu okumasındadır; okunmadan yazdırılmaz. */}
                {emirDurumHucresi({ ...emir, emirElle: satirEki.durum.data?.emirElle ?? null }, { okur: sonDurum.gorur, yazar: sonDurum.yazar && satirEki.durum.data !== undefined })}
                {adimliEmir !== undefined && adimliEmir.oncelik !== NORMAL && <Rozet ton={adimliEmir.oncelik < NORMAL ? 'uyari' : 'pasif'} gorunum="cizgi">{ONCELIK_ADI[adimliEmir.oncelik]} öncelik</Rozet>}
                {satirEki.smartes.gorunur && <SmartesEmirBasligi bilgi={satirEki.smartes.bilgi} hata={satirEki.smartes.hata} />}
              </div>
              <span className="tc-emir-bas-parca">
                <b>{emir.parcaNo}</b> {emir.parcaAd}
                {emir.parcaRevizyonu !== undefined && <> <span className="tc-emir-rev" data-bos={emir.parcaRevizyonu === null ? '' : undefined}>{emrinParcaRevYazisi(emir)}</span></>}
                {emir.ustKayit === true && <small>Üst kayıt, partilerde üretilir</small>}
                <AsamaCubugu emir={emir} />
              </span>
            </div>
            <div className="tc-emir-ust tc-emir-ust-sag">
              {emirDuzenler && <Dugme simge="edit" disabled={adimliEmir === undefined} onClick={() => { setDuzenleAcik(true); }}>Düzenle</Dugme>}
              {parcalar ? parcalar.islemler(emir.id, [...isOgeleri, ...bekletOgesi, ...gecmisOgesi, ...devir.ogeler], baglantilar)
                : (
                  <>
                    {isOgeleri.length > 0 && <Menu etiket={`${emir.emirNo} işlemleri`} metin="İşlemler" ogeler={isOgeleri} />}
                    {baglantilar.length > 0 && <Menu etiket="Emri başka ekranda aç" metin="Bağlantılar" simge="expand" ogeler={baglantilar} />}
                  </>
                )}
            </div>
          </header>
          <Kunye veri={ayrinti.data} bekleme={bekleme} statu={satirEki.statu} sonDurum={sonDurum} />
          <UyariBandi
            durduran={(
              <>
                {emir.parcaKalmadi === 'hepsi' && (
                  <ParcaKalmadiSeridi telafi={telafiOgesi[0]}>
                    {adimliEmir && <EmriKapat emir={adimliEmir} eksik={telafiEksigi} telafiAcilir={telafiOgesi[0] !== undefined && telafiOgesi[0].pasif !== true} yenile={parcalar?.yenile} />}
                  </ParcaKalmadiSeridi>
                )}
                {bekleme && <BeklemeSeridi emirId={emir.id} bilgi={bekleme} />}
                {emir.rotaBekliyor === true && <RotaBekliyorSeridi emirId={emir.id} />}
                <AltParcaEkleSeridi emir={emir} siparisli={adimliEmir?.siparisSatiriId != null} />
                {parcalar?.uyarilar?.(emir.id, 'durduran')}
                {emir.parcaRevizyonuSecimGerekli === true && revizyonSeridi}
              </>
            )}
            oteki={(
              <>
                {(ayrinti.data.musteriOnayiBekleyen ?? []).length > 0 && <MusteriOnayiSeridi liste={ayrinti.data.musteriOnayiBekleyen ?? []} />}
                {(ayrinti.data.katilanHurda ?? []).length > 0 && <KatilanHurdaSeridi liste={ayrinti.data.katilanHurda ?? []} />}
                {parcalar?.uyarilar?.(emir.id, 'oteki')}
                <EmrinTerminOnerisi emirId={emir.id} />
                <TelafiBagi emir={emir} />
                <BeslemeBagi emirId={emir.id} />
                {emir.parcaRevizyonuSecimGerekli !== true && revizyonSeridi}
                {emir.malzemeNo != null && <EmirDersSeridi emirId={emir.id} gecmisAc={() => { sekmeSec('gecmis'); }} />}
                {emir.malzemeNo != null && <GecmisGirisSeridi emirId={emir.id} />}
              </>
            )}
          />
          <BekletPenceresi emirId={emir.id} emirNo={emir.emirNo} />
          {acilanIs !== null && malzemeNo !== null && (
            <IsAcmaPenceresi
              ilk={acilanIs} emirId={emir.id} ilkYer={yerHam !== null && /^\d+$/.test(yerHam) ? Number(yerHam) : null}
              turler={isTurleri} yuvalar={isAcmaYuvalari} kapat={isKapat}
            />
          )}
          {gecmisOgesi.length > 0 && <GecmisGirisPenceresi emirId={emir.id} emirNo={emir.emirNo} adet={emir.adet} />}
          {duzenleAcik && adimliEmir && (
            <EmirDuzenle emir={adimliEmir} kunye={emir} kapat={() => { setDuzenleAcik(false); }} degisti={parcalar?.yenile} adetDegistir={parcalar ? adetDegistir : undefined} />
          )}

          <Sekmeler etiket="Emrin bölümleri" sekmeler={SEKMELER} secili={sekme} sec={sekmeSec} />
          <div className="tc-emir-sekme" role="tabpanel" aria-label={SEKMELER.find((s) => s.anahtar === sekme)?.baslik}>
            {sekme === 'adimlar' && (
              <>
                {stokVar && !kapandi && <StokTamamlama emir={emir} islenir ikincil />}
                {/* Reçete ve Rota'yı okuyamayan kişi aynı tabloyu rota düzenlemesi olmadan görür; adım durumunu da okuyamayan ilerlemeyi ve üretim yerlerini (1787c). */}
                {parcalar ? parcalar.adimlar(emir.id, (g) => <IsEmriTablosu emirId={emir.id} malzemeNo={malzemeNo} satirlar={g.satirlar} ekleme={g.ekleme} ustKayit={g.ustKayit} degisti={parcalar.yenile} />)
                  : satirEki.durumOkur && malzemeNo !== null ? <IsEmriTablosu emirId={emir.id} malzemeNo={malzemeNo} ustKayit={emir.ustKayit === true} />
                    : <><Ilerleme emir={emir} ilerleme={ayrinti.data.ilerleme ?? null} /><UretimYerleri emir={emir} /></>}
                {kontrolAdimlari.length > 0 && (
                  <section className="tc-emir-bolum-adim" aria-label="Kontrol adımları">
                    <h3 className="tc-emir-bolum">Kontrol adımları</h3>
                    <AdimListesi saltOkunur adimlar={kontrolAdimlari.map((a) => ({
                      id: a.id, ad: a.ad, aciklama: a.aciklama, tamam: a.tamam,
                      not: a.tamamlayan && a.tamamlanma ? `${a.tamamlayan.ad} · ${zamanMetni(a.tamamlanma) ?? ''}` : null,
                    }))} />
                  </section>
                )}
                {stokVar && kapandi && <AcilirBolum baslik="Stok ve tamamlama" simge="pallet"><StokTamamlama emir={emir} islenir ikincil basliksiz /></AcilirBolum>}
              </>
            )}
            {sekme === 'malzeme' && (
              <>
                {/* Reçete yüzdesi malzemenindir; Reçete ve Rota'yı okuyan kişi aynı oranı malzeme ihtiyacında görür. */}
                {parcalar ? parcalar.malzeme(emir.id) : satirEki.durumOkur && <Ilerleme emir={emir} ilerleme={null} />}
                <AlternatifSecimi emirId={emir.id} />
                {/* 2907 (2912 a): refakat kartları malzemenin nerede olduğunu söyler. */}
                {emir.malzemeNo != null && <RefakatKartlari emirId={emir.id} />}
                {!parcalar && emir.malzemeNo == null && <p className="tc-emir-not">Bu emrin malzeme kartı yok.</p>}
                {fislerGorur && <EmirFisleriBolumu emirId={emir.id} emirNo={emir.emirNo} mrpGorur={mrpGorur} git={sekmeHam === 'fisler'} />}
              </>
            )}
            {sekme === 'bilgi' && <EmirBilgileri emir={emir} adimli={adimliEmir} veri={ayrinti.data} />}
            {sekme === 'kayitlar' && (
              <>
                <div className="tc-emir-ust">
                  <Dugme simge="scan" aria-pressed={iplikAcik} onClick={izle}>Parçayı izle</Dugme>
                  <Dugme simge="clock" aria-expanded={oncekiler} onClick={() => { sekmeSec(oncekiler ? 'kayitlar' : 'gecmis'); }}>Bu parçanın önceki emirleri</Dugme>
                  <GecmisDugmesi kayitlar={[{ tablo: 'uretim_emri', anahtar: { id: emir.id } }]} />
                </div>
                {oncekiler && <ParcaGecmisi malzemeNo={emir.malzemeNo ?? null} emirId={emir.id} />}
                {iplikAcik && (
                  <section className="tc-emir-bolum-iplik" aria-label="Parçanın konum akışı">
                    <div className="tc-emir-iplik-bas">
                      <h3 className="tc-emir-bolum">Parçanın konum akışı</h3>
                      <Dugme simge="x" onClick={() => setIplikAcik(false)}>Kapat</Dugme>
                    </div>
                    {akisBekleniyor ? <DurumKutusu durum="yukleniyor" /> : (
                      <>
                        {!akisGorur && <p className="tc-emir-not">Parti, rota saatleri ve sevk Akış Süresi yetkisiyle görünür.</p>}
                        {akisGorur && akis.isError && <p className="tc-emir-not">{hataIletisi(akis.error, 'Akış kaydı alınamadı.')}</p>}
                        {konumlu.length > 0
                          ? <Iplik key={oynatma} baslik={`${emir.emirNo} konum akışı`} duraklar={konumlu} />
                          : (
                            <>
                              {akisGorur && akis.data && <p className="tc-emir-not">Bu emrin konum hareketi yok; rota adımları gösteriliyor.</p>}
                              <Iplik key={oynatma} baslik={`${emir.emirNo} izlenebilirlik ipliği`}
                                duraklar={iplikDuraklari(ayrinti.data, akis.data ?? null)} />
                            </>
                          )}
                      </>
                    )}
                  </section>
                )}
                {yoneten !== null && <YonetimKayitlari emirId={emir.id} />}
                {yoneten !== null && <DevreyeKayitlari emirId={emir.id} />}
                {kayitListesiOkur ? <UretimAkisi ara="" emir={{ id: emir.id, no: emir.emirNo }} />
                  : <Tablo etiket="Kayıt defteri" sutunlar={KAYIT_SUTUNLARI} satirlar={defterSatirlari(ayrinti.data)}
                    satirAnahtari={defterAnahtari} bosMesaj="Henüz kayıt yok" />}
              </>
            )}
          </div>
        </>
      )}
    </Kart>
    {devir.pencere}
    </>
  );
}
