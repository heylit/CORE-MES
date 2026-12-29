import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { bekleyenHataliMetni, emrinParcaRevYazisi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { EmirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { AdetDegisimiOlayi, BekleyenHatali, Bekletme, BekletmeOlayi, EmirAyrintiCevabi, EmirIlerlemesi, UretimKaydi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AdimListesi, Dugme, DurumKutusu, Kart, Menu, Rozet, Sekmeler, Simge, Tablo, type MenuOgesi, type Sutun } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { KucukResimKutusu, useKucukResimler } from '../belge-merkezi/disari.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { DevreyeKayitlari, useSmartesDevri, YonetimKayitlari } from '../smartes/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { RefakatKartlari } from './RefakatKartlari.tsx';
import { StokTamamlama } from './StokTamamlama.tsx';
import { TeslimBagi } from './TeslimBagi.tsx';
import { BeslemeBagi } from './BeslemeBagi.tsx';
import { EmrinTerminOnerisi } from './TerminOnerisi.tsx';
import { EmirFisleri } from './EmirFisleri.tsx';
import { stokOkur } from './refakat.ts';
import { UretimYerleri } from './UretimYerleri.tsx';
import { useAdimSatirEki, type AdimSatirEki } from './AdimSatiri.tsx';
import { AdimTablosu, type AdimTablosuYuvasi } from './AdimTablosu.tsx';
import { SmartesEmirBasligi, emriYoneten } from './SmartesRozeti.tsx';
import { Ilerleme } from './Ilerleme.tsx';
import { Iplik } from './Iplik.tsx';
import { SonDurumOzeti } from './SonDurum.tsx';
import { BeklemeSeridi, BekletPenceresi, KatilanHurdaSeridi, MusteriOnayiSeridi, beklemeNedeni, beklemeSuresi, useBekletOgesi } from './Bekletme.tsx';
import { RotaBekliyorSeridi } from './RotaBekliyor.tsx';
import { BilgiSeridi } from './BilgiSeridi.tsx';
import { EmirBilgileri } from './EmirBilgileri.tsx';
import { EmirDuzenle } from './EmirDuzenle.tsx';
import { ParcaRevizyonuSeridi } from './ParcaRevizyonuSeridi.tsx';
import { GecmisGirisPenceresi, GecmisGirisSeridi, useGecmisGirisOgesi, useSonGecmisGiris } from './GecmisGiris.tsx';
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
import { ADIMLI_OKUMA_ISLEMLERI, OLAY_ETIKETI, bitenUrun, durumRozetleri, farkMetni, kayitAdedi, kayitKisisi, kayitNedeni, zamanMetni, type ListedenGelis } from './gorunum.ts';
import { AlternatifSecimi } from './AlternatifSecimi.tsx';
import './uretim-emirleri.css';
import './emir-sayfasi.css';

type Emir = EmirAyrintiCevabi['emir'];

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

// Emir sayfası (3039, 4710): üstte kimlik, bilgi şeridi, yaşam döngüsü ve ilerleme; altta uyarılar ve sekmeler. Her bilgi tek yerde durur: adımlar yalnız "Adımlar"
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
  // 4710: emir bu modülde düzenlenince üstteki modülün aynı emri okuyan önbelleği yenilenir.
  yenile?: () => void;
  // Emre bağlı iş açma penceresinin bu modülde çizilemeyen parçaları (ek adım, rework adımı).
  isAcma?: IsAcmaYuvalari;
}
const PARCASIZ: IsAcmaYuvalari = {};

type SekmeAdi = 'adimlar' | 'malzeme' | 'fisler' | 'stok' | 'kayitlar' | 'gecmis' | 'bilgi';
const SEKME_ADLARI: readonly SekmeAdi[] = ['adimlar', 'malzeme', 'fisler', 'stok', 'kayitlar', 'gecmis', 'bilgi'];

// Yaşam döngüsü: emir bu sırayla ilerler; iptal yan yoldur. "Kapanış onayı" üretimi biten emrin kalite ve müdür onayıdır (1082 a).
type AsamaAdi = 'taslak' | 'planli' | 'uretimde' | 'bitti' | 'kapanis' | 'kapandi';
const ASAMALAR: readonly { ad: AsamaAdi; baslik: string; simge: SimgeAdi }[] = [
  { ad: 'taslak', baslik: 'Taslak', simge: 'edit' },
  { ad: 'planli', baslik: 'Planlı', simge: 'calendar' },
  { ad: 'uretimde', baslik: 'Üretimde', simge: 'play' },
  { ad: 'bitti', baslik: 'Üretimi bitti', simge: 'flag' },
  { ad: 'kapanis', baslik: 'Kapanış onayı', simge: 'clipboard-check' },
  { ad: 'kapandi', baslik: 'Kapandı', simge: 'check' },
];

// Şu anki aşamanın sırası; kapanmış emirde hepsi geçilmiştir (ASAMALAR.length).
export function asamaSirasi(e: Pick<Emir, 'durum'> & { kapanisSonucu?: string | null } & { bekleyenHatali?: BekleyenHatali | undefined }): number {
  switch (e.durum) {
    case 'taslak': return 0;
    case 'planli': return 1;
    case 'basladi': return 2;
    // Hatalı parçası sonuçlanmamış emir kapanış onayına düşmez.
    case 'bitti': return e.kapanisSonucu ? ASAMALAR.length : e.bekleyenHatali ? 3 : 4;
    case 'iptal': return -1;
  }
}

function YasamSeridi({ emir, bekleme }: { emir: Emir; bekleme: Bekletme | null }) {
  const simdi = asamaSirasi(emir);
  const iptal = emir.durum === 'iptal';
  // Birleşen emir de iptal durumuyla kapanır; işi yapılmıştır, şerit iptal göstermez.
  const son = emir.birlestigiEmir ? { ad: 'Birleşti', hal: 'gecti', simge: 'check' as const } : { ad: 'İptal', hal: 'iptal', simge: 'x' as const };
  // Dar ekranda şerit yatay kayar: şu anki aşama görünür kalsın.
  const serit = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const ol = serit.current;
    const li = ol?.querySelector<HTMLElement>('[aria-current="step"]');
    if (ol && li && ol.scrollWidth > ol.clientWidth) ol.scrollLeft = Math.max(0, li.offsetLeft - ol.offsetLeft - li.offsetWidth / 2);
  }, [simdi, iptal]);
  const tarih = (a: AsamaAdi): string | null => (a === 'taslak' ? zamanMetni(emir.acilma) : a === 'uretimde' ? zamanMetni(emir.baslama)
    : a === 'bitti' ? zamanMetni(emir.bitis) : null);
  const gecerli = iptal ? null : ASAMALAR[Math.min(simdi, ASAMALAR.length - 1)];
  return (
    <>
    {/* Telefonda şerit kaymaz: yalnız geçerli aşama ve sırası yazılır. */}
    <p className="tc-emir-yasam-kisa" aria-hidden="true">
      {iptal ? son.ad : gecerli ? `${simdi >= ASAMALAR.length ? 'Kapandı' : gecerli.baslik}${bekleme ? ' · Beklemede' : ''} · Aşama ${String(Math.min(simdi + 1, ASAMALAR.length))}/${String(ASAMALAR.length)}` : ''}
    </p>
    <ol ref={serit} className="tc-emir-yasam" aria-label="Emrin yaşam döngüsü">
      {ASAMALAR.map((a, i) => {
        const hal = iptal ? 'pasif' : i < simdi ? 'gecti' : i === simdi ? 'simdi' : 'bekliyor';
        return (
          <li key={a.ad} data-hal={hal} aria-current={hal === 'simdi' ? 'step' : undefined}>
            <span className="tc-emir-yasam-nokta"><Simge ad={hal === 'gecti' ? 'check' : a.simge} boyut="k" /></span>
            <span className="tc-emir-yasam-ad">{a.baslik}</span>
            {hal === 'simdi' && bekleme ? <small className="tc-emir-yasam-bekleme">Beklemede</small> : hal !== 'bekliyor' && tarih(a.ad) && <small>{tarih(a.ad)}</small>}
          </li>
        );
      })}
      {iptal && (
        <li data-hal={son.hal} aria-current="step">
          <span className="tc-emir-yasam-nokta"><Simge ad={son.simge} boyut="k" /></span>
          <span className="tc-emir-yasam-ad">{son.ad}</span>
          {zamanMetni(emir.iptal) && <small>{zamanMetni(emir.iptal)}</small>}
        </li>
      )}
    </ol>
    </>
  );
}

// 4282: üst kaydın adedi partilerindedir ("2 parti, 100 adet"); özet gelmediyse yalnız "Partilerde".
const partiMetni = (o: EmirAyrintiCevabi['partiOzeti']): string => (o ? `${String(o.parti)} parti, ${String(o.adet)} adet` : 'Partilerde');

// Şu an hangi adımda: çalışan adım, yoksa sıradaki bekleyen. Adımı olmayan emirde null.
function suAnkiAdim(il: EmirIlerlemesi | null) {
  const a = il?.adimlar ?? [];
  return a.find((x) => x.durum === 'calisiyor') ?? a.find((x) => x.durum === 'bekliyor') ?? null;
}

// Dar sütunda ayraç satır başına düşmez: önündeki kelimeye bağlıdır.
const ayracBagli = (m: ReactNode): ReactNode => (typeof m === 'string' ? m.replaceAll(' · ', '\u00a0· ') : m);

function Ozet({ baslik, simge, deger, alt, cubuk, ton }: { baslik: string; simge: SimgeAdi; deger: ReactNode; alt?: ReactNode; cubuk?: number | null; ton?: 'uyari' | 'hata' }) {
  return (
    <div className="tc-emir-ozet" data-ton={ton}>
      <span className="tc-emir-ozet-baslik"><Simge ad={simge} boyut="k" /> {baslik}</span>
      <b className="tc-emir-ozet-deger">{deger}</b>
      {cubuk !== undefined && cubuk !== null && <progress max={100} value={cubuk} aria-label={`${baslik} yüzde ${String(cubuk)}`} />}
      {alt && <small className="tc-emir-ozet-alt">{ayracBagli(alt)}</small>}
    </div>
  );
}

function OzetKutulari({ emir, veri, kayitlariAc, statu, bekleme, sonDurum }: {
  emir: Emir; veri: EmirAyrintiCevabi; kayitlariAc: () => void; statu: AdimSatirEki['statu']; bekleme: Bekletme | null;
  sonDurum: { gorur: boolean; yazar: boolean };
}) {
  const canli = emir.canli ?? null;
  const il = veri.ilerleme ?? null;
  const urun = bitenUrun(veri.emir);
  const biten = il ? il.adimlar.filter((a) => a.durum === 'tamam').length : null;
  const adim = suAnkiAdim(il);
  const son = veri.kayitlar.reduce<UretimKaydi | null>((s, k) => (s === null || k.zaman > s.zaman ? k : s), null);
  const gecmis = useSonGecmisGiris(emir.id, emir.malzemeNo != null);
  const gecmisSon = gecmis !== null && (son === null || gecmis.zaman > son.zaman) ? gecmis : null;
  const fark = emir.durum === 'bitti' ? farkMetni(emir.adet, emir.saglamAdet) : null;
  const durdu = canli?.durusNedeni ?? null;
  const st = adim ? statu(adim.opNo) : null;
  const statuMetni = st ? `${st.ad}${st.kisi ? ` · ${st.kisi}` : ''}` : null;
  const ust = emir.ustKayit === true;
  const suAn: { deger: ReactNode; alt: ReactNode; ton?: 'uyari' | 'hata' } = ust && (emir.durum === 'planli' || emir.durum === 'basladi')
    ? { deger: 'Partilerde üretilir', alt: emir.durum === 'basladi' ? 'Partilerden biri başladı' : 'Partiler henüz başlamadı' }
    : bekleme ? { deger: 'Beklemede', alt: [beklemeNedeni(bekleme), bekleme.kisi.ad, beklemeSuresi(bekleme)].filter(Boolean).join(' · '), ton: 'uyari' }
    : emir.birlestigiEmir ? { deger: `${emir.birlestigiEmir.emirNo} emriyle birleşti`, alt: 'Adedi o emre geçti' }
    : emir.durum === 'iptal' ? { deger: 'İptal edildi', alt: null }
    : emir.durum === 'bitti' && emir.bekleyenHatali ? { deger: bekleyenHataliMetni(emir.bekleyenHatali), alt: 'Emir hepsi sonuçlanınca kapanır', ton: 'uyari' }
    : emir.durum === 'bitti' ? { deger: 'Bütün adımlar bitti', alt: fark }
      : emir.durum === 'taslak' ? { deger: 'Plana alınmadı', alt: 'Plana alınınca terminale gider.' }
        : adim ? {
          deger: <>OP {adim.opNo} {adim.ad}</>,
          alt: durdu ? `Durdu: ${durdu.ad}${canli?.durusBaslangic ? ` · ${zamanMetni(canli.durusBaslangic) ?? ''}` : ''}`
            : adim.durum === 'calisiyor' ? `${statuMetni ?? 'Çalışıyor'} · ${String(adim.yapilan)} / ${String(adim.hedef)}` : st?.hazirlikDurusu ?? `Sırada · ${statuMetni ?? 'başlamadı'}`,
          ton: durdu || st?.ton === 'hata' ? 'hata' : canli?.calisma === 'durakli' || st?.ton === 'uyari' ? 'uyari' : undefined,
        } : { deger: 'Adım yok', alt: null };
  return (
    <div className="tc-emir-ozetler" role="group" aria-label="Emrin özeti">
      {ust ? (
        <>
          <Ozet baslik="Biten ürün" simge="layers" deger="Partilerde" alt="Sağlam sayımı partilerde" />
          <Ozet baslik="Rota ilerlemesi" simge="route" deger="Partilerde" alt="Adımlar partilerde yürür" />
        </>
      ) : (
        <>
          <Ozet baslik="Biten ürün" simge="check" deger={`${urun.adet === null ? '—' : String(urun.adet)} / ${String(emir.adet)}`}
            cubuk={urun.adet === null || emir.adet === 0 ? null : Math.min(100, Math.floor((urun.adet / emir.adet) * 100))}
            alt={[urun.opNo === null ? null : `OP ${String(urun.opNo)} çıkışı`, canli ? `Hurda ${String(canli.hurda)}` : null,
              veri.kolHurdasi != null ? `Kollardaki hurda ${String(veri.kolHurdasi)}` : null].filter(Boolean).join(' · ') || null} />
          <Ozet baslik="Rota ilerlemesi" simge="route" deger={il ? `%${String(il.rota)}` : '—'} cubuk={il?.rota ?? null}
            alt={il && biten !== null ? `${String(biten)} / ${String(il.adimlar.length)} adım bitti` : 'İş emri yok'} />
        </>
      )}
      <Ozet baslik="Şu an" simge="gauge" deger={suAn.deger} alt={suAn.alt} ton={suAn.ton} />
      <div className="tc-emir-ozet">
        <span className="tc-emir-ozet-baslik"><Simge ad="clock" boyut="k" /> Son hareket</span>
        <b className="tc-emir-ozet-deger">{gecmisSon ? 'Geçmiş giriş' : son ? OLAY_ETIKETI[son.olay] : 'Henüz kayıt yok'}</b>
        {gecmisSon && <small className="tc-emir-ozet-alt"><span>{gecmisSon.giren}</span> <span>{zamanMetni(gecmisSon.zaman)}</span></small>}
        {!gecmisSon && son && <small className="tc-emir-ozet-alt"><span>{kayitKisisi(son)}</span> <span>{zamanMetni(son.zaman)}</span></small>}
        {son && <Dugme simge="next" onClick={kayitlariAc}>Bütün kayıtlar</Dugme>}
      </div>
      {sonDurum.gorur && <SonDurumOzeti emirId={emir.id} emirNo={emir.emirNo} yazabilir={sonDurum.yazar} />}
    </div>
  );
}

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
  const sekmeHam = adres.get('sekme');
  // Açılış sekmesi emrin durumuna göre: üretimi biten emirde iş stok ve kapanıştadır, öncesinde adımlardadır.
  const acilis: SekmeAdi = emir?.durum === 'bitti' ? 'stok' : 'adimlar';
  // Eski "Hazırlık durumu" sekmesi Adımlar ve hazırlık'a katıldı (3581): yer imi ve eski bağlantılar oraya gider.
  const sekme: SekmeAdi = SEKME_ADLARI.find((s) => s === (sekmeHam === 'hazirlik' ? 'adimlar' : sekmeHam)) ?? acilis;
  const sekmeSec = (s: SekmeAdi) => {
    adresYaz((a) => { const y = new URLSearchParams(a); if (s === acilis) y.delete('sekme'); else y.set('sekme', s); y.delete('islem'); y.delete('yer'); return y; }, { replace: true });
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
  const sekmeler = [
    { anahtar: 'adimlar', baslik: 'İş emirleri', simge: 'route' },
    { anahtar: 'malzeme', baslik: 'Malzeme', simge: 'box' },
    ...(fislerGorur ? [{ anahtar: 'fisler', baslik: 'Fişler', simge: 'file' } as const] : []),
    { anahtar: 'stok', baslik: 'Stok ve kapanış', simge: 'pallet' },
    { anahtar: 'kayitlar', baslik: 'Kayıtlar', simge: 'list' },
    { anahtar: 'gecmis', baslik: 'Parça geçmişi', simge: 'clock' },
    { anahtar: 'bilgi', baslik: 'Emir bilgileri', simge: 'file' },
  ] as const;

  return (
    <>
    <nav className="tc-emir-yol" aria-label="Emrin bağlantıları">
      <Dugme simge="chev-left" onClick={() => { void yonlendir(`/uretim-emirleri${listeAdresi}`); }}>Üretim emirleri</Dugme>
    </nav>
    <Kart baslik={emir ? undefined : 'Üretim emri'}>
      {ayrinti.isPending && <DurumKutusu durum="yukleniyor" />}
      {ayrinti.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(ayrinti.error, 'Emir alınamadı.')} yenile={() => { void ayrinti.refetch(); }} />}
      {emir && ayrinti.data && (
        <>
          <header className="tc-emir-bas">
            {malzemeNo !== null && <KucukResimKutusu resim={emrinResmi} ad={emir.parcaAd} boy="orta" />}
            <div className="tc-emir-bas-metin">
              <div className="tc-emir-bas-no">
                <h2>{emir.emirNo}</h2>
                {durumRozetleri(emir).map((d) => <Rozet key={d.etiket} ton={d.ton}>{d.etiket}</Rozet>)}
                {bekleme && <Rozet ton="uyari">Beklemede</Rozet>}
                {emir.rotaBekliyor === true && <Rozet ton="uyari">Rota bekliyor</Rozet>}
                {satirEki.smartes.gorunur && <SmartesEmirBasligi bilgi={satirEki.smartes.bilgi} hata={satirEki.smartes.hata} />}
              </div>
              <span className="tc-emir-bas-parca">
                <b>{emir.parcaNo}</b> {emir.parcaAd}
                {emir.parcaRevizyonu !== undefined && <> <span className="tc-emir-rev" data-bos={emir.parcaRevizyonu === null ? '' : undefined}>{emrinParcaRevYazisi(emir)}</span></>}
                {emir.ustKayit === true && <small>Üst kayıt, partilerde üretilir</small>}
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
          <BilgiSeridi emir={emir} adimli={adimliEmir} oncelikGorur={satirEki.adimliOkur && malzemeNo !== null} partiler={emir.ustKayit === true ? partiMetni(ayrinti.data.partiOzeti) : null} />
          <YasamSeridi emir={emir} bekleme={bekleme} />
          <OzetKutulari emir={emir} veri={ayrinti.data} statu={satirEki.statu} bekleme={bekleme} kayitlariAc={() => { sekmeSec('kayitlar'); }} sonDurum={sonDurum} />
          <TeslimBagi emirId={emir.id} />
          <BeslemeBagi emirId={emir.id} />
          <TelafiBagi emir={emir} />
          <EmrinTerminOnerisi emirId={emir.id} />
          {emir.parcaKalmadi === 'hepsi' && (
            <ParcaKalmadiSeridi telafi={telafiOgesi[0]}>
              {adimliEmir && <EmriKapat emir={adimliEmir} eksik={telafiEksigi} telafiAcilir={telafiOgesi[0] !== undefined && telafiOgesi[0].pasif !== true} yenile={parcalar?.yenile} />}
            </ParcaKalmadiSeridi>
          )}
          {bekleme && <BeklemeSeridi emirId={emir.id} bilgi={bekleme} />}
          {(ayrinti.data.katilanHurda ?? []).length > 0 && <KatilanHurdaSeridi liste={ayrinti.data.katilanHurda ?? []} />}
          {(ayrinti.data.musteriOnayiBekleyen ?? []).length > 0 && <MusteriOnayiSeridi liste={ayrinti.data.musteriOnayiBekleyen ?? []} />}
          {emir.rotaBekliyor === true && <RotaBekliyorSeridi emirId={emir.id} />}
          {emir.malzemeNo != null && emir.parcaRevizyonu !== undefined && (
            <ParcaRevizyonuSeridi
              emirId={emir.id} emirNo={emir.emirNo} malzemeNo={emir.malzemeNo} surum={emir.surum}
              parcaRevizyonu={emir.parcaRevizyonu} secimGerekli={emir.parcaRevizyonuSecimGerekli === true}
              acik={emir.durum === 'taslak' || emir.durum === 'planli' || emir.durum === 'basladi'}
            />
          )}
          {emir.malzemeNo != null && <GecmisGirisSeridi emirId={emir.id} />}
          {emir.malzemeNo != null && <EmirDersSeridi emirId={emir.id} gecmisAc={() => { sekmeSec('gecmis'); }} />}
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

          <Sekmeler etiket="Emrin bölümleri" sekmeler={sekmeler} secili={sekme} sec={sekmeSec} />
          <div className="tc-emir-sekme" role="tabpanel" aria-label={sekmeler.find((s) => s.anahtar === sekme)?.baslik}>
            {sekme === 'adimlar' && (
              <>
                {/* Reçete ve Rota'yı okuyamayan kişi bugünkü salt okunur görünümü alır: ilerleme ve adımların durumu (1787c). */}
                {parcalar ? parcalar.adimlar(emir.id, (g) => <AdimTablosu emirId={emir.id} malzemeNo={malzemeNo} satirlar={g.satirlar} ekleme={g.ekleme} ustKayit={g.ustKayit} duzenleme={{ degisti: parcalar.yenile }} />)
                  : (
                    <>
                      <Ilerleme emir={emir} ilerleme={ayrinti.data.ilerleme ?? null} />
                      {satirEki.durumOkur && malzemeNo !== null ? <AdimTablosu emirId={emir.id} malzemeNo={malzemeNo} duzenleme={{}} ustKayit={emir.ustKayit === true} /> : <UretimYerleri emir={emir} />}
                    </>
                  )}
                {kontrolAdimlari.length > 0 && (
                  <section className="tc-emir-bolum-adim" aria-label="Kontrol adımları">
                    <h3 className="tc-emir-bolum">Kontrol adımları</h3>
                    <AdimListesi saltOkunur adimlar={kontrolAdimlari.map((a) => ({
                      id: a.id, ad: a.ad, aciklama: a.aciklama, tamam: a.tamam,
                      not: a.tamamlayan && a.tamamlanma ? `${a.tamamlayan.ad} · ${zamanMetni(a.tamamlanma) ?? ''}` : null,
                    }))} />
                  </section>
                )}
              </>
            )}
            {sekme === 'malzeme' && (
              <>
                {parcalar ? parcalar.malzeme(emir.id) : null}
                <AlternatifSecimi emirId={emir.id} />
                {/* 2907 (2912 a): refakat kartları malzemenin nerede olduğunu söyler. */}
                {emir.malzemeNo != null && <RefakatKartlari emirId={emir.id} />}
                {!parcalar && emir.malzemeNo == null && <p className="tc-emir-not">Bu emrin malzeme kartı yok.</p>}
              </>
            )}
            {sekme === 'bilgi' && <EmirBilgileri emir={emir} />}
            {sekme === 'fisler' && fislerGorur && <EmirFisleri emirId={emir.id} emirNo={emir.emirNo} mrpGorur={mrpGorur} />}
            {sekme === 'stok' && (
              <>
                {emir.durum !== 'bitti' && <p className="tc-emir-not">Üretimi biten emir burada stoğa işlenir; kapanış onayı başlıktaki "Kapanış onayları" ile verilir.</p>}
                <StokTamamlama emir={emir} islenir ikincil />
              </>
            )}
            {sekme === 'gecmis' && <ParcaGecmisi malzemeNo={emir.malzemeNo ?? null} emirId={emir.id} />}
            {sekme === 'kayitlar' && (
              <>
                <div className="tc-emir-ust">
                  <Dugme simge="scan" aria-pressed={iplikAcik} onClick={izle}>Parçayı izle</Dugme>
                  <GecmisDugmesi kayitlar={[{ tablo: 'uretim_emri', anahtar: { id: emir.id } }]} />
                </div>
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
