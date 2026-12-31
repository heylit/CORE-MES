import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ONAY_EYLEMI_PARAMETRESI } from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import {
  csvHucresi, Dugme, DurumKutusu, GorunumSekmeleri, Kart, KAYIT_IZI_BASLIGI, kayitIziSutunu, LOGO_DURUM_ADI, LogoRozetHucresi, ONAYLAYAN_BASLIGI, onaylayanSutunu, Rozet, Sekmeler, Simge, sutunSuzgeciUygula, Tablo, useBildirim,
  useLogoRozetleri, useTelefon, type LogoRozetBilgisi, type Sutun,
} from '../../../../ortak/arayuz/index.ts';
import { duzenCoz, useTabloDuzeni } from '../../../../ortak/veri/tablo-tercihi.ts';
import { kgFmt, YOK } from '../bicim.ts';
import { useKucukResimler } from '../../../cizimler/disari.ts';
import { resimliTur, SatirResmi, type KucukResimler } from '../ortak/ResimAlani.tsx';
import * as K from '../kurallar/index.ts';
import { useKuralBaglami, type KuralBaglami } from '../kurallar/index.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { bolumYolu, type EkranOzellikleri, type YeniKartSecenegi } from '../sekmeler.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import type { Siralama } from '../../../../ortak/veri/liste-durumu.ts';
import { standartAdlari } from '../standart-adlari.ts';
import { useGenis } from '../genis.ts';
import { gizliCoz, gizliDegistir, sutunlariYerlestir, useAgacAcik, useBirimSistemi, useGizliSutunlar, useKatalogGruplama, useTurGizliSutunlari, VARSAYILAN_GIZLI } from '../tercihler.ts';
import type { KatalogKarti, KartKaydi } from '../tipler.ts';
import { useKartlar } from '../veri.ts';
import { StokMiktari, StokOkumaBilgisi, useStokMiktarlari, type StokMiktarlari } from '../stok-miktari.tsx';
import { katalogCsvMetni, katalogJsonMetni } from './disa-aktarma.ts';
import { dosyaIndir } from './dosya.ts';
import { ETIKET_SECIM_SINIRI } from '../../gorunumler.ts';
import { BOSTA_BASLIGI, BostaMiktari, DEPODA_BASLIGI, ELDE_BASLIGI, ELDE_TANIMI, EldeMiktari } from './elde.tsx';
import { ExcelPenceresi } from './ExcelPenceresi.tsx';
import { Karsilastirma } from './Karsilastirma.tsx';
import { katalogDurumunuAl, katalogDurumunuSakla } from './donus.ts';
import { yerineIn } from '../ortak/yerine-in.ts';
import { useKartIslemleri } from './kart-islemleri.ts';
import {
  fasetDegerleri, karsilastirilabilir, metinListesi, secimiBuda, suzulmus, topluOnaylanabilir, type FiltreSecimi,
} from './liste.ts';
import { gitmeyenMetni, gonderilebilir, useOnayaGonder } from './onaya-gonder.ts';
import { onayAdi, OnayRozeti } from './paneller.tsx';
import { QrPenceresi, SahaGorunumu } from './Saha.tsx';
import { AktifSuzgecler } from './Suzgecler.tsx';
import { SuzgecAcilir, UstSuzgecler } from './UstSuzgecler.tsx';
import { Agac } from './Agac.tsx';
import { ListeAyarlari } from './ListeAyarlari.tsx';
import { sekmeSec, seciliSekme, seciliTur, turGizlileri, turSekmeleri, turSirasi } from './tur-sekmeleri.ts';
import { YanOzet } from './YanOzet.tsx';
import { useKatalogLogoAramasi } from './LogoAramasi.tsx';
import { LOGO_ARAMA_EN_AZ } from '../../logo-secim.ts';
import {
  dogrusalAgirlik, erpKodu, formMetni, grupSayilari, grupYolu, gruplamaMi, kaliteMetni, kategoriAdi, KATEGORISIZ, musteriKodu, resimNo,
  resimRevizyonu, tabloSirasi, turAdi, turKisa, turOf, yerlilikMetni,
} from './kategori.ts';
import { TurKunyesi, TurluKod } from '../ortak/TurKunyesi.tsx';
import './katalog.css';

type AcikPencere =
  | { tur: 'karsilastir'; kimlikler: string[] }
  | { tur: 'saha'; kimlik: string }
  | { tur: 'qr' }
  | { tur: 'excel' };

// 465/3: liste 50 satırlık sayfalarla kalır (eski ekranda tek liste).
const SAYFA_BOYU = 50;
// 3881 b: katalog veri ızgarasıdır. 4715: telefonda iki satırlı kart listesidir; ad, kod, stok ve onay görünür.
const IZGARA = 'malzeme-katalogu';
// Gruplama seçenekleri sütun başlığı menüsünden de seçilir.
const SUTUN_GRUBU: Readonly<Record<string, string>> = { tur: 'Yalnız türe göre grupla', aile: 'Tür ve kategoriye göre grupla' };
type SutunSuzgeci = Readonly<Record<string, string>>;
const BOS_SUZGEC: SutunSuzgeci = {};

// Hazır görünümler yalnız süzgeci değiştirir; sütun düzeni ve gruplama kullanıcının kalır.
const HAZIR_GORUNUMLER = [
  { ad: 'Tümü', deger: { ara: '', sec: {}, sutunSuzgeci: {} } },
  { ad: 'Onay bekleyen', deger: { ara: '', sec: { onay: ['onayda'] }, sutunSuzgeci: {} } },
  { ad: 'Taslaklar', deger: { ara: '', sec: { onay: ['taslak'] }, sutunSuzgeci: {} } },
] as const;

// Süzgeç metni yalnız CSV değerinden gelir; hücre çizimine giden seçim, resim ve Logo durumu burada boştur.
const BOS_SECIM: ReadonlySet<string> = new Set();
const BOS_GIZLI: ReadonlySet<string> = new Set();
const BOS_RESIMLER: KucukResimler = new Map();
const BOS_LOGO = { durum: () => null, hata: false };

const nesneMi = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null && !Array.isArray(d);
const metinKaydi = (d: unknown): d is Record<string, string> => nesneMi(d) && Object.values(d).every((v) => typeof v === 'string');
const siralamaMi = (d: unknown): d is Siralama => nesneMi(d) && typeof d.alan === 'string' && (d.yon === 'artan' || d.yon === 'azalan');

// 4350: katalog her kartı tek satırda gösterir; her bilgi kendi sütunundadır (iki katlı hücre yok). Uzun yazı sütun genişliğinde
// "…" ile kesilir, tamamı ipucunda; sütunlar Sütunlar menüsünden gizlenir, başlıktan sürüklenip sıralanır.
// Varsayılan sütun sırası da budur: ad, ne kadar olduğu, teknik bilgisi, en sonda kaydın durumu. Miktar adın yanındadır ki 768'de yana
// kaydırmadan görünsün; kalite ve ölçü çoğu kartta addan da okunur.
export const GIZLENEBILIR_SUTUNLAR: readonly { anahtar: string; baslik: string }[] = [
  { anahtar: 'ad', baslik: 'Malzeme adı' },
  { anahtar: 'stok', baslik: ELDE_BASLIGI },
  { anahtar: 'bosta', baslik: BOSTA_BASLIGI },
  { anahtar: 'depoda', baslik: DEPODA_BASLIGI },
  { anahtar: 'tur', baslik: 'Tür' },
  { anahtar: 'aile', baslik: 'Aile' },
  { anahtar: 'kalite', baslik: 'Kalite' },
  { anahtar: 'sinif', baslik: 'Sınıf' },
  { anahtar: 'form', baslik: 'Form' },
  { anahtar: 'olcu', baslik: 'Ölçü' },
  { anahtar: 'durum', baslik: 'Durum' },
  { anahtar: 'resim', baslik: 'Teknik resim' },
  { anahtar: 'rev', baslik: 'Revizyon' },
  { anahtar: 'musteri', baslik: 'Müşteri parça no' },
  { anahtar: 'yerlilik', baslik: 'Yerlilik' },
  { anahtar: 'erp', baslik: 'ERP kodu' },
  { anahtar: 'birim', baslik: 'Stok birimi' },
  { anahtar: 'agirlik', baslik: 'Birim ağırlık' },
  { anahtar: 'dogrusal', baslik: 'Metre / m² ağırlığı' },
  { anahtar: 'tedarikci', baslik: 'Tedarikçi' },
  { anahtar: 'logo', baslik: 'Logo' },
  { anahtar: 'kayitIzi', baslik: KAYIT_IZI_BASLIGI },
  { anahtar: 'onay', baslik: 'Onay' },
  { anahtar: 'onaylayan', baslik: ONAYLAYAN_BASLIGI },
  { anahtar: 'guncelleme', baslik: 'Güncelleme' },
  { anahtar: 'degisiklik', baslik: 'Değişiklik sayısı' },
];

const SUTUN_ANAHTARLARI = GIZLENEBILIR_SUTUNLAR.map((s) => s.anahtar);
const STOK_SUTUNLARI: readonly string[] = ['stok', 'bosta', 'depoda'];
const ONAYLAYAN = onaylayanSutunu<KatalogKarti>((k) => k.onaylar);
const KART_SUTUNLARI: readonly string[] = ['ad', 'stok', 'onay'];
// Yanda özet açıkken listede yalnız kartı ayırt eden sütunlar kalır; onay özette yazar, yeri ada verilir.
const OZET_YANINDA: readonly string[] = ['ad', 'stok', 'bosta'];
const YENI_KART_EN_AZ = 3;
const YENI_KART_LISTE_SINIRI = 8;

function metinSutunu(anahtar: string, baslik: string, deger: (x: KartKaydi) => string | null | undefined, kod = false): Sutun<KatalogKarti> {
  // Kod (resim no, müşteri, ERP) kesilmez: yalnız sonu ayrılan kodlar "…" ile ayırt edilemez; tek satırda tam görünür.
  return { anahtar, baslik, sirala: true, ...(kod ? { kirilmaz: true, mono: true } : { kes: true }), csv: (k) => deger(k.kayit) ?? '', hucre: (k) => deger(k.kayit) || YOK };
}

function sutunlar(
  b: KuralBaglami, secili: ReadonlySet<string>, sec: (k: string, acik: boolean) => void, resimler: KucukResimler,
  gizli: ReadonlySet<string>, logo: { durum: (no: number) => LogoRozetBilgisi | null; hata: boolean }, telefon = false, stok: StokMiktarlari | null = null,
  durumKalitede = false,
): Sutun<KatalogKarti>[] {
  const hepsi: Sutun<KatalogKarti>[] = [
    {
      // Anahtar `malzeme` kalır: kayıtlı sütun düzeni, sıralama ve görünümler bu adla saklıdır; süzgeç adı da aramaya
      // devam eder ki ad ile kaydedilmiş görünümler boş dönmesin. Telefonda başlık kısadır: sabit sütunun genişliğini
      // başlık belirler, kayan sütunlara yer kalsın.
      anahtar: 'malzeme', baslik: telefon ? 'Kod' : 'Malzeme kodu', sabit: 'sol', sirala: true, kirilmaz: true, csv: (k) => k.kayit.com.kod,
      suzgecMetni: (k) => `${k.kayit.com.kod} ${k.kayit.com.ad}`,
      hucre: (k) => {
        const x = k.kayit;
        const tur = turOf(x);
        return (
          <div className="tc-mk-malzeme" data-tur={tur} data-aile={x.fam}>
            <span onClick={(o) => o.stopPropagation()}>
              <label className="tc-isaret">
                <input type="checkbox" checked={secili.has(k.kimlik)} onChange={(o) => sec(k.kimlik, o.target.checked)} />
                <span className="tc-gizli-etiket">{`${x.com.kod} seç`}</span>
              </label>
            </span>
            {/* 4520 a: tür kod hücresinde tek rozetle görünür; renk şeridi ve tür simgesi yok, resimli türde küçük resim kalır. */}
            {resimliTur(x.tur) && resimler.get(k.no) && (
              <span className="tc-mk-resim"><SatirResmi tur={x.tur} no={k.no} ad={`${x.com.kod} ${x.com.ad}`.trim()} simge={K.kartIkon(x, b)} resimler={resimler} /></span>
            )}
            <TurluKod kod={x.com.kod} tur={tur} kisa={turKisa(tur, b)} ad={turAdi(tur, b)} />
          </div>
        );
      },
    },
    { ...metinSutunu('ad', 'Malzeme adı', (x) => x.com.ad), kartta: true },
    // Değer listeyle gelmez, görünen sayfa için ayrı okunur: sıralanmaz, süzülmez ve CSV'ye girmez.
    ...(stok?.okur ? [{
      anahtar: 'stok', baslik: ELDE_BASLIGI, hizala: 'sag' as const, suzgecsiz: true, csv: false as const, kartta: true,
      hucre: (k: KatalogKarti) => <EldeMiktari stok={stok} no={k.no} yer={telefon ? 'telefon' : 'tablo'} />,
    }, {
      anahtar: 'bosta', baslik: BOSTA_BASLIGI, hizala: 'sag' as const, suzgecsiz: true, csv: false as const, kartta: false,
      hucre: (k: KatalogKarti) => <BostaMiktari stok={stok} no={k.no} />,
    }, {
      anahtar: 'depoda', baslik: DEPODA_BASLIGI, hizala: 'sag' as const, suzgecsiz: true, csv: false as const, kartta: false,
      hucre: (k: KatalogKarti) => <StokMiktari stok={stok} no={k.no} />,
    }] : []),
    {
      anahtar: 'onay', baslik: 'Onay', sirala: true, kirilmaz: true, kartta: true,
      csv: (k) => [onayAdi(k.kayit, b), K.talepVar(k.kayit, b) ? 'Değişiklik talebi' : ''].filter(Boolean).join(', '),
      hucre: (k) => (
        <span className="tc-mk-rozetler">
          {/* Kartların çoğu aktiftir; rozet yalnız dikkat isteyen durumda görünür, ekran okuyucu durumu her satırda duyar. */}
          {K.onayDurum(k.kayit, b) === 'aktif' ? <span className="tc-gizli-etiket">{onayAdi(k.kayit, b)}</span> : <OnayRozeti x={k.kayit} b={b} />}
          {K.talepVar(k.kayit, b) && <Rozet ton="uyari">Değişiklik talebi</Rozet>}
        </span>
      ),
    },
    metinSutunu('resim', 'Teknik resim', resimNo, true),
    metinSutunu('rev', 'Revizyon', resimRevizyonu, true),
    metinSutunu('musteri', 'Müşteri parça no', musteriKodu, true),
    { ...metinSutunu('yerlilik', 'Yerlilik', yerlilikMetni), hizala: 'sag', kirilmaz: true, kes: false },
    metinSutunu('erp', 'ERP kodu', erpKodu, true),
    // 3839: tür ve aile kendi sütunlarında (aile: hammaddede aile, sarf, demirbaş ve hizmette kategori, yarı mamulde parça tipi).
    {
      anahtar: 'tur', baslik: 'Tür', sirala: true, kirilmaz: true, csv: (k) => turAdi(turOf(k.kayit), b),
      hucre: (k) => { const t = turOf(k.kayit); return <TurKunyesi tur={t} kisa={turKisa(t, b)} ad={turAdi(t, b)} tamAd />; },
    },
    metinSutunu('aile', 'Aile', (x) => kategoriAdi(x, b)),
    {
      ...metinSutunu('kalite', 'Kalite', (x) => kaliteMetni(x, b)?.kalite),
      // Hammadde "6082 T6" diye okunur; durum kendi sütununda açık değilse kalitenin yanındadır ve kesilmez.
      ...(durumKalitede ? {
        hucre: (k: KatalogKarti) => {
          const [kalite, durum] = [kaliteMetni(k.kayit, b)?.kalite, K.durumAdi(k.kayit, b)];
          return kalite ? <span className="tc-mk-kalite"><span>{kalite}</span>{durum && <b>{durum}</b>}</span> : YOK;
        },
      } : {}),
    },
    metinSutunu('sinif', 'Sınıf', (x) => kaliteMetni(x, b)?.sinif),
    metinSutunu('form', 'Form', (x) => formMetni(x, b)?.form),
    metinSutunu('olcu', 'Ölçü', (x) => formMetni(x, b)?.olcu),
    metinSutunu('durum', 'Durum', (x) => K.durumAdi(x, b)),
    {
      anahtar: 'agirlik', baslik: 'Birim ağırlık', hizala: 'sag', sirala: true, kirilmaz: true,
      csv: (k) => { const w = K.weight(k.kayit, b); return w ? kgFmt(w.kg, b.birim) : ''; },
      hucre: (k) => { const w = K.weight(k.kayit, b); return w ? kgFmt(w.kg, b.birim) : YOK; },
    },
    {
      anahtar: 'dogrusal', baslik: 'Metre / m² ağırlığı', hizala: 'sag', sirala: true, kirilmaz: true,
      csv: (k) => dogrusalAgirlik(k.kayit, b), hucre: (k) => dogrusalAgirlik(k.kayit, b) || YOK,
    },
    metinSutunu('birim', 'Stok birimi', (x) => K.finalBirim(x, b)),
    metinSutunu('tedarikci', 'Tedarikçi', (x) => x.com.ted),
    {
      anahtar: 'logo', baslik: 'Logo', kirilmaz: true, suzgecsiz: true,
      hucre: (k) => <LogoRozetHucresi bilgi={logo.durum(k.no)} hata={logo.hata} />,
      csv: (k) => { const d = logo.durum(k.no); return d ? LOGO_DURUM_ADI[d.durum] : ''; },
    },
    { ...kayitIziSutunu<KatalogKarti>((k) => k.iz), sirala: true }, { ...ONAYLAYAN, sirala: true },
    {
      anahtar: 'guncelleme', baslik: 'Güncelleme', hizala: 'sag', kirilmaz: true, sirala: true,
      csv: (k) => (k.kayit.updatedAt ? new Date(k.kayit.updatedAt).toLocaleDateString('tr-TR') : ''),
      hucre: (k) => (k.kayit.updatedAt ? new Date(k.kayit.updatedAt).toLocaleDateString('tr-TR') : YOK),
    },
    {
      anahtar: 'degisiklik', baslik: 'Değişiklik sayısı', hizala: 'sag', kirilmaz: true, sirala: true,
      csv: (k) => k.kayit.rev?.length ?? 0, hucre: (k) => String(k.kayit.rev?.length ?? 0),
    },
  ];
  return hepsi.filter((s) => !gizli.has(s.anahtar)).sort((x, y) => SUTUN_ANAHTARLARI.indexOf(x.anahtar) - SUTUN_ANAHTARLARI.indexOf(y.anahtar));
}

function GrupSecimi({ kartlar, secili, sec, etiket }: { kartlar: readonly KatalogKarti[]; secili: ReadonlySet<string>; sec: (l: string[], acik: boolean) => void; etiket: string }) {
  const n = kartlar.filter((k) => secili.has(k.kimlik)).length;
  return (
    <label className="tc-isaret">
      <input
        type="checkbox" checked={n > 0 && n === kartlar.length}
        ref={(el) => { if (el) el.indeterminate = n > 0 && n < kartlar.length; }}
        onChange={(o) => sec(kartlar.map((k) => k.kimlik), o.target.checked)}
      />
      <span className="tc-gizli-etiket">{`Grubu seç: ${etiket}`}</span>
    </label>
  );
}

export function Katalog({ ortam, yetki, git }: EkranOzellikleri) {
  const kartlarSorgusu = useKartlar();
  const oturum = useOturum();
  const { bildir } = useBildirim();
  const telefon = useTelefon();
  const yonlendir = useNavigate();
  // Malzeme sayfasından dönülünce liste aynı arama, süzgeç, sıra ve sayfayla açılır (3839).
  const [donus] = useState(katalogDurumunuAl);
  const [birim, birimYaz] = useBirimSistemi();
  const [adres, adresYaz] = useSearchParams();
  const [ara, araYaz] = useAdresAramasi();
  // Katalog sekmesinin adresi aramayı taşımaz; bırakılan arama ilk çizimde geri yazılır.
  const aramaBekler = useRef(donus !== null && donus.ara !== '' && ara === '');
  useLayoutEffect(() => { if (aramaBekler.current && donus) araYaz(donus.ara); }, [donus, araYaz]);
  const [sec, secYaz] = useState<FiltreSecimi>(donus?.sec ?? {});
  const [secili, seciliYaz] = useState<ReadonlySet<string>>(new Set());
  const [sayfa, sayfaYaz] = useState(donus?.sayfa ?? 1);
  const [pencere, pencereYaz] = useState<AcikPencere | null>(null);
  const [gruplama, gruplamaYaz] = useKatalogGruplama();
  const [genelGizli, genelGizliYaz] = useGizliSutunlar();
  const [turGizli, turGizliYaz] = useTurGizliSutunlari();
  const [agacAcik, agacAcikYaz] = useAgacAcik();
  const genis = useGenis();
  const [siralama, siralamaYaz] = useState<Siralama | null>(donus?.siralama ?? null);
  const tur = seciliTur(sec);
  const gizliOf = (t: string | null) => gizliCoz(t === null ? genelGizli : turGizli[t] ?? turGizlileri(t, SUTUN_ANAHTARLARI));
  const gizliListe = gizliOf(tur);
  const gizliYaz = (l: string[], t = tur) => { if (t === null) genelGizliYaz(l); else turGizliYaz({ ...turGizli, [t]: l }); };
  const [ozetKimlik, ozetYaz] = useState<string | null>(null);
  // Telefonda kartın alanları sabittir; sütun tercihi yalnız tabloyu değiştirir. Durum yalnız hammaddede doludur.
  const secilenGizli = new Set(telefon ? SUTUN_ANAHTARLARI.filter((a) => !KART_SUTUNLARI.includes(a)) : tur === 'hammadde' ? gizliListe : [...gizliListe, 'durum']);
  const [sutunSuzgeci, sutunSuzgeciYaz] = useState<SutunSuzgeci>(BOS_SUZGEC);
  const [duzen, duzenYaz] = useTabloDuzeni(IZGARA);
  useEffect(() => {
    const sira = sutunlariYerlestir(duzen.sira);
    if (sira !== duzen.sira) duzenYaz({ ...duzen, sira });
  }, [duzen, duzenYaz]);

  const kisiId = oturum.data?.id ?? 0;
  const kisiAd = oturum.data?.ad ?? '';
  const kisi = useMemo(() => ({ id: kisiId, ad: kisiAd }), [kisiId, kisiAd]);
  const kartlar = useMemo(() => kartlarSorgusu.data ?? [], [kartlarSorgusu.data]);
  const kayitlar = useMemo(() => kartlar.map((k) => k.kayit), [kartlar]);
  const b = useKuralBaglami({ ortam, kartlar, kisi, birim, yetki });
  const islem = useKartIslemleri(b);
  const onayaGonder = useOnayaGonder(b);
  const anaListe = useMemo(() => tabloSirasi(suzulmus(kartlar, ara, sec, b), b, gruplama, siralama), [kartlar, ara, sec, b, gruplama, siralama]);
  // Sütun süzgeci bütün listeye uygulanır (sayfadan önce); metin sütunun süzgeç metni, yoksa CSV değeridir, sayfaya bağlı
  // Logo sütunu süzülmez.
  const liste = useMemo(() => {
    const metinSutunlari = sutunlar(b, BOS_SECIM, () => undefined, BOS_RESIMLER, BOS_GIZLI, BOS_LOGO);
    return sutunSuzgeciUygula(metinSutunlari, anaListe, sutunSuzgeci, (s, k) => String((s.suzgecMetni ? s.suzgecMetni(k) : csvHucresi(s, k)) ?? ''));
  }, [anaListe, sutunSuzgeci, b]);
  const sayilar = useMemo(() => grupSayilari(liste, b, gruplama), [liste, b, gruplama]);
  const sayfaSatirlari = useMemo(() => liste.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU), [liste, sayfa]);
  // Kart görünen listeden çıkınca (süzgeç, arama, sayfa) özet de kalkar: yanda listede olmayan kart durmaz.
  const ozetKart = (genis ? sayfaSatirlari.find((k) => k.kimlik === ozetKimlik) : undefined) ?? null;
  const gizli = ozetKart ? new Set(SUTUN_ANAHTARLARI.filter((a) => !OZET_YANINDA.includes(a))) : secilenGizli;
  // Küçük resim yalnız görünen sayfanın yarı mamul ve mamul kartları için tek istekle okunur.
  const resimliNolar = useMemo(() => sayfaSatirlari.filter((k) => resimliTur(k.kayit.tur)).map((k) => k.no), [sayfaSatirlari]);
  const resimler = useKucukResimler('malzemeler', resimliNolar);
  const sayfaNolari = useMemo(() => sayfaSatirlari.map((k) => k.no), [sayfaSatirlari]);
  const logoRozet = useLogoRozetleri('malzeme', sayfaNolari);
  const stok = useStokMiktarlari(sayfaNolari);
  const metinTabani = useMemo(() => metinListesi(kartlar, ara, standartAdlari(ortam.malzemeAyari), b).map((k) => k.kayit), [kartlar, ara, ortam.malzemeAyari, b]);
  const turSekmeListesi = useMemo(() => turSekmeleri(metinTabani, sec, b), [metinTabani, sec, b]);
  // 4654: arama metni Logo'da da kendiliğinden aranır (yalnız metin; süzgeç ve gruplama Logo'ya gitmez). Liste beklemez.
  const logoyaGiden = ara.trim().length >= LOGO_ARAMA_EN_AZ;
  const logo = useKatalogLogoAramasi({ metin: ara, yazabilir: yetki.yaz, kartlar, kartAc: (kimlik) => git.katalog(kimlik), katalogdaVar: liste.length > 0 });

  useEffect(() => { seciliYaz((s) => secimiBuda(s, kartlar)); }, [kartlar]);
  // İlk çizimde ve bırakılan arama geri yazılınca sayfa sıfırlanmaz: dönüşte saklanan sayfa korunur.
  const ilkCizim = useRef(true);
  useEffect(() => {
    if (ilkCizim.current) { ilkCizim.current = false; return; }
    if (aramaBekler.current) { aramaBekler.current = false; return; }
    sayfaYaz(1);
  }, [ara, sec, gruplama, siralama, sutunSuzgeci]);
  // Karttan dönünce liste bırakılan yerde açılır: basılan kartın satırı görünür yere gelir. Düzen genişliğe göre değiştiği için kaydırma
  // miktarı değil satır saklanır.
  const donulen = donus?.acilan;
  const hazir = kartlarSorgusu.isSuccess;
  const donulenArandi = useRef(false);
  useEffect(() => {
    if (!hazir || aramaBekler.current || donulenArandi.current) return;
    // Bir kez aranır: satır listede yoksa istek düşer, sonradan süzgeçle gelen satıra sayfa kendiliğinden kaymaz.
    donulenArandi.current = true;
    const satir = donulen === undefined ? undefined : [...document.querySelectorAll<HTMLElement>('tr[data-satir]')].find((e) => e.dataset['satir'] === donulen);
    return satir && yerineIn(satir, satir.parentElement, 'center');
  }, [hazir, donulen, ara]);
  // Üst baştaki "QR okut" katalogu `?qr=1` ile açar; pencere açılınca adres temizlenir.
  const qrIstendi = adres.get('qr') !== null;
  useEffect(() => {
    if (!qrIstendi) return;
    pencereYaz({ tur: 'qr' });
    adresYaz((a) => { const y = new URLSearchParams(a); y.delete('qr'); return y; }, { replace: true });
  }, [qrIstendi, adresYaz]);
  // Topluca onaya gönderilen kartların e-postası buraya açılır.
  const bekleyenIstendi = adres.get('onay') === 'bekleyen';
  useEffect(() => {
    if (!bekleyenIstendi) return;
    secYaz({ onay: ['onayda'] });
    adresYaz((a) => { const y = new URLSearchParams(a); y.delete('onay'); return y; }, { replace: true });
  }, [bekleyenIstendi, adresYaz]);

  const secimDegistir = (l: readonly string[], acik: boolean) => seciliYaz((s0) => {
    const y = new Set(s0);
    for (const k of l) { if (acik) y.add(k); else y.delete(k); }
    return y;
  });
  const bul = (kimlik: string) => kartlar.find((k) => k.kimlik === kimlik);
  // Eski föy bağlantısı (`?kart=`, e-postadaki Onayla/Reddet dahil) malzeme sayfasına yönlenir (3839 a).
  const eskiKart = adres.get('kart');
  const kartAc = (kimlik: string) => {
    katalogDurumunuSakla({ ara, sec, sayfa, siralama, acilan: kimlik }, liste.map((k) => k.kimlik));
    void yonlendir(`/malzemeler/kart/${encodeURIComponent(kimlik)}`);
  };

  // Enter kartı, boşluk ve tık özeti açar; oklar satır gezer, açık özet odaktaki satırı izler.
  const listeTusu = (o: KeyboardEvent<HTMLDivElement>) => {
    const satir = o.target as HTMLElement;
    if (!genis || !satir.matches('tr[data-satir]')) return;
    if (o.key === 'Escape') { ozetYaz(null); return; }
    if (o.key === 'Enter') { o.preventDefault(); o.stopPropagation(); kartAc(satir.dataset['satir']!); return; }
    if (o.key !== 'ArrowDown' && o.key !== 'ArrowUp') return;
    const satirlar = [...o.currentTarget.querySelectorAll<HTMLElement>('tr[data-satir]')];
    const komsu = satirlar[satirlar.indexOf(satir) + (o.key === 'ArrowDown' ? 1 : -1)];
    o.preventDefault();
    if (!komsu) return;
    komsu.focus();
    if (ozetKart) ozetYaz(komsu.dataset['satir']!);
  };

  // Özet kapanınca odak kaybolmaz, kartın satırına döner.
  const listeKutusu = useRef<HTMLDivElement>(null);
  const ozetKapat = () => {
    [...(listeKutusu.current?.querySelectorAll<HTMLElement>('tr[data-satir]') ?? [])].find((s) => s.dataset['satir'] === ozetKimlik)?.focus();
    ozetYaz(null);
  };

  const topluOnayla = async () => {
    let n = 0;
    for (const k of topluOnaylanabilir(secili, kartlar, b)) {
      if (!(await islem.yaz(K.onayUygula(k.kayit, 'onayla', '', b)))) break;
      n++;
    }
    seciliYaz(new Set());
    bildir('tamam', `${n} kart onaylandı.`);
  };

  const gonderilecek = gonderilebilir(kartlar.filter((k) => secili.has(k.kimlik)), b);
  const topluGonder = async () => {
    const { giden, gitmeyen, hata } = await onayaGonder.mutateAsync(gonderilecek);
    if (giden > 0) bildir('tamam', `${String(giden)} kart onaya gönderildi.`);
    if (gitmeyen.length > 0) bildir('hata', gitmeyenMetni(gitmeyen));
    if (hata !== null) bildir('hata', hata);
    // Gitmeyenler seçili kalır; bir istek yarıda kaldıysa seçim durur, gidenler taslak olmadığından ikinci kez gitmez.
    if (hata === null) seciliYaz(new Set(gitmeyen.map((x) => x.kimlik)));
  };

  // 1288: etiket yalnız Etiket Merkezi'nde basılır; hizmet kartına etiket basılmaz (prototip).
  const etiketAc = (kimlikler: string[]) => {
    const l = kimlikler.map(bul).filter((k): k is KatalogKarti => !!k && k.kayit.tur !== 'hizmet');
    if (!l.length) { if (kimlikler.length) bildir('bilgi', 'Hizmet kartına etiket basılmaz.'); return; }
    if (!git.etiketMerkezi(l.map((k) => k.no))) bildir('bilgi', `Etiket Merkezi'nde bir seferde en çok ${ETIKET_SECIM_SINIRI} kart basılır.`);
  };

  if (eskiKart !== null) {
    const kalan = new URLSearchParams();
    const eylem = adres.get(ONAY_EYLEMI_PARAMETRESI);
    if (eylem !== null) kalan.set(ONAY_EYLEMI_PARAMETRESI, eylem);
    const sorgu = kalan.toString();
    return <Navigate replace to={`/malzemeler/kart/${encodeURIComponent(eskiKart)}${sorgu ? `?${sorgu}` : ''}`} />;
  }
  if (kartlarSorgusu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (kartlarSorgusu.isError) return <DurumKutusu durum="hata" yenile={() => void kartlarSorgusu.refetch()} />;
  // Başka modül kartın numarasını bilir, katalog kimliğini bilmez (Reçete ve Rota'daki "Malzeme kartını aç", Stok'taki "Malzeme kartı", eski Malzeme 360 adresi).
  const nodanKart = kartlar.find((k) => String(k.no) === adres.get('no'));
  if (nodanKart) {
    const sekme = adres.get('sekme');
    return <Navigate replace to={`/malzemeler/kart/${encodeURIComponent(nodanKart.kimlik)}${sekme ? `?${new URLSearchParams({ sekme }).toString()}` : ''}`} />;
  }

  const gorunenKayitlar = liste.map((k) => k.kayit);
  // Yeni sekmede görünmeyen sütunun süzgeci de kalkar: görünmeyen süzgeç listeyi sessizce daraltmaz.
  const konumaGec = (y: FiltreSecimi) => {
    const g = new Set(gizliOf(seciliTur(y)));
    secYaz(y);
    sutunSuzgeciYaz((o) => Object.fromEntries(Object.entries(o).filter(([a]) => !g.has(a))));
  };
  const bekleyen = new Map(K.fasetSayilari(metinTabani, sec, b).onay ?? []).get('onayda') ?? 0;
  const bekleyenSecili = fasetDegerleri(sec, 'onay').join() === 'onayda';
  const bekleyeniSec = () => { const { onay: _onay, ...kalan } = sec; secYaz(bekleyenSecili ? kalan : { ...kalan, onay: ['onayda'] }); };
  // Seçili sekme ve "Onay bekleyen" düğmesi kendi süzgecini zaten gösterir; ikinci kez çip çizilmez.
  // Yandaki ağaç seçili dalı gösterir.
  const agactaGorunur = genis && agacAcik && tur !== null && ['aile', 'sinif', 'tip'].every((k) => fasetDegerleri(sec, k).length <= 1);
  const cipsiz = [...(tur === null ? [] : ['tur']), ...(agactaGorunur ? ['aile', 'sinif', 'tip'] : []), ...(bekleyenSecili ? ['onay'] : [])];
  const aranan = ara.trim();
  const yeniKartAc = () => { git.yeniKart({ metin: aranan, ...(tur === null ? {} : { tur: tur as NonNullable<YeniKartSecenegi['tur']> }) }); };
  const bosKatalog = kartlar.length === 0;
  const suzgecDegistir = (a: string, v: string) => { sutunSuzgeciYaz((o) => ({ ...o, [a]: v })); };
  // Kayıtlı görünüm: arama, süzgeçler, gruplama, sıralama, gizli sütunlar ve sütun düzeni.
  const simdikiGorunum = () => ({ ara, sec, gruplama, siralama, sutunSuzgeci, gizli: gizliListe, duzen });
  const gorunumUygula = (d: unknown) => {
    if (!nesneMi(d)) return;
    if (typeof d.ara === 'string') araYaz(d.ara);
    if (nesneMi(d.sec)) secYaz(d.sec as FiltreSecimi);
    if (gruplamaMi(d.gruplama)) gruplamaYaz(d.gruplama);
    if (d.siralama === null || siralamaMi(d.siralama)) siralamaYaz(d.siralama);
    if (metinKaydi(d.sutunSuzgeci)) sutunSuzgeciYaz(d.sutunSuzgeci);
    if (Array.isArray(d.gizli)) gizliYaz(d.gizli.filter((a): a is string => typeof a === 'string'), nesneMi(d.sec) ? seciliTur(d.sec as FiltreSecimi) : tur);
    if (nesneMi(d.duzen)) duzenYaz(duzenCoz(JSON.stringify(d.duzen)));
  };
  const topluAc = () => { void yonlendir(bolumYolu('toplu')); };
  const aktarmaOgeleri = [
    // Telefonda üst satır aramaya kalır.
    ...(yetki.yaz && telefon ? [{ anahtar: 'toplu', baslik: 'Toplu ekle', simge: 'grid' as const, sec: topluAc }] : []),
    { anahtar: 'excel', baslik: 'Excel: şablon, dışa ve içe aktar', simge: 'grid' as const, sec: () => pencereYaz({ tur: 'excel' }) },
    {
      anahtar: 'csv', baslik: 'CSV dışa aktar', simge: 'download' as const, pasif: bosKatalog, pasifNedeni: 'Katalog boş',
      sec: () => dosyaIndir('malzeme-katalogu.csv', katalogCsvMetni(gorunenKayitlar, b)),
    },
    {
      anahtar: 'json', baslik: 'JSON dışa aktar', simge: 'download' as const, pasif: bosKatalog, pasifNedeni: 'Katalog boş',
      sec: () => dosyaIndir('malzeme-katalogu.json', katalogJsonMetni(gorunenKayitlar, b)),
    },
  ];
  const onaylanabilir = topluOnaylanabilir(secili, kartlar, b).length;

  const pencereler = (() => {
    if (!pencere) return null;
    const kapat = () => pencereYaz(null);
    const ogeler = 'kimlikler' in pencere ? pencere.kimlikler.map(bul).filter((k): k is KatalogKarti => !!k).map((k) => k.kayit) : [];
    switch (pencere.tur) {
      case 'karsilastir': return <Karsilastirma kayitlar={ogeler} b={b} kapat={kapat} etiket={yetki.etiketMerkezi ? etiketAc : undefined} />;
      case 'qr': return <QrPenceresi kartlar={kartlar} b={b} kapat={kapat} bulundu={(k) => pencereYaz({ tur: 'saha', kimlik: k })} />;
      case 'excel': return <ExcelPenceresi kayitlar={kayitlar} gorunen={gorunenKayitlar} yazabilir={yetki.yaz} b={b} kapat={kapat} kaydet={(g) => islem.kaydet.mutateAsync(g)} />;
      case 'saha': {
        const k = bul(pencere.kimlik);
        if (!k) return null;
        return (
          <SahaGorunumu
            kart={k} b={b} yetki={yetki} kapat={kapat} ac={(i) => pencereYaz({ tur: 'saha', kimlik: i })} tamFoy={() => kartAc(k.kimlik)}
            qr={() => pencereYaz({ tur: 'qr' })} etiketMerkezi={() => { git.etiketMerkezi([k.no]); }}
          />
        );
      }
      default: return null;
    }
  })();

  const agac = <Agac liste={metinTabani} sec={sec} degistir={konumaGec} b={b} />;
  const gorunumler = <GorunumSekmeleri etiket="Kayıtlı görünümler" tablo={IZGARA} hazir={HAZIR_GORUNUMLER} simdiki={simdikiGorunum} uygula={gorunumUygula} />;
  return (
    <Kart>
    <div className="tc-mk">
      {adres.has('no') && <p className="tc-mk-uyari" data-ton="hata" role="status">Bu bağlantının malzeme kartı bulunamadı; kart silinmiş olabilir. Listeden arayın.</p>}
      <div className="tc-mk-ust">
        <div className="tc-mk-arama">
          <Simge ad="search" />
          <input
            type="search" value={ara} onChange={(o) => araYaz(o.target.value)} aria-label="Katalogda ara"
            placeholder={telefon ? 'Örn. 6082 Ø50' : 'Malzemeyi aklındaki gibi yaz: 6082 T6 Ø50, 304 çubuk 30, resim no, ERP kodu'}
          />
          <button type="button" aria-label="QR okut" title="Etiketteki QR kodunu okut" onClick={() => pencereYaz({ tur: 'qr' })}><Simge ad="scan" /></button>
        </div>
        {yetki.yaz && <Dugme tur="birincil" simge="plus" onClick={() => git.yeniKart()}><span className="tc-mk-yeni-metin">Yeni malzeme</span></Dugme>}
        {yetki.yaz && !telefon && <Dugme simge="grid" onClick={topluAc}><span className="tc-mk-yeni-metin">Toplu ekle</span></Dugme>}
      </div>
      {bosKatalog ? (
        <DurumKutusu durum="bos" mesaj="Katalog boş.">
          {yetki.yaz && <Dugme tur="birincil" simge="plus" onClick={() => git.yeniKart()}>Yeni malzeme</Dugme>}
          {yetki.yaz && <Dugme simge="grid" onClick={topluAc}>Toplu ekle</Dugme>}
        </DurumKutusu>
      ) : (
        <div className="tc-mk-duzen" data-agac={genis && agacAcik ? '' : undefined}>
          {genis && agacAcik && agac}
          <div ref={listeKutusu} className="tc-mk-ana" onKeyDownCapture={listeTusu}>
            <Sekmeler etiket="Malzeme türü" sekmeler={turSekmeListesi} secili={seciliSekme(sec)} sec={(s) => { konumaGec(sekmeSec(sec, s)); }} />
            <div className="tc-mk-araclar">
              {/* Dar ekranda ağaç listenin üstüne açılır ve kapalı başlar; açık kalma tercihi yalnız yanda durduğu genişliktedir. */}
              {genis
                ? <Dugme className="tc-mk-suz-dugme" simge="layers" aria-expanded={agacAcik} onClick={() => { agacAcikYaz(!agacAcik); }}>Ağaç</Dugme>
                : <SuzgecAcilir etiket="Ağaç" simge="layers" ad="Malzeme ağacı">{agac}</SuzgecAcilir>}
              <UstSuzgecler liste={metinTabani} sec={sec} degistir={secYaz} b={b} haric={['tur', 'onay']} />
              {(bekleyenSecili || kayitlar.some((x) => K.onayDurum(x, b) === 'onayda')) && (
                <Dugme className="tc-mk-suz-dugme" aria-pressed={bekleyenSecili} data-secili={bekleyenSecili ? '' : undefined} onClick={bekleyeniSec}>Onay bekleyen {bekleyen}</Dugme>
              )}
              <span className="tc-mk-ara-bosluk" />
              <span className="tc-mk-sayac">{liste.length === kartlar.length ? `${kartlar.length} kart` : `${liste.length} / ${kartlar.length} kart`}</span>
              <ListeAyarlari
                gorunumler={gorunumler} siralama={telefon ? { deger: siralama, sec: siralamaYaz } : null}
                gruplama={{ deger: gruplama, sec: gruplamaYaz }} birim={{ deger: birim, sec: birimYaz }} aktarma={aktarmaOgeleri}
                sutunlar={telefon ? null : {
                  secenekler: GIZLENEBILIR_SUTUNLAR.filter((x) => (!STOK_SUTUNLARI.includes(x.anahtar) || stok.okur) && (x.anahtar !== 'durum' || tur === 'hammadde')),
                  gizli: secilenGizli,
                  degistir: (a, gorunsun) => { gizliYaz(gizliDegistir(gizliListe, a, !gorunsun)); },
                  sifirla: () => { duzenYaz(null); gizliYaz(tur === null ? [...VARSAYILAN_GIZLI] : turGizlileri(tur, SUTUN_ANAHTARLARI)); },
                }}
              />
            </div>
            <AktifSuzgecler sec={sec} adet={liste.length} degistir={secYaz} b={b} cipsiz={cipsiz} />
            {yetki.yaz && logoyaGiden && (logo.neden !== null ? <p className="tc-mk-logo-not">Logo'da aranmadı: {logo.neden}</p> : logo.serit)}
            {secili.size > 0 && (
              <div className="tc-mk-secim" role="region" aria-label="Seçili kartlar">
                <span>{secili.size} kayıt seçili</span>
                <Dugme tur="birincil" disabled={!karsilastirilabilir(secili.size)} onClick={() => pencereYaz({ tur: 'karsilastir', kimlikler: [...secili] })}>
                  {secili.size > 4 ? 'Karşılaştırma en fazla 4 kayıt' : 'Karşılaştır'}
                </Dugme>
                {/* 4364: tek kart seçiliyken kopya, kart sayfasındaki "Kopyala" ile aynı açılıştır. */}
                {yetki.yaz && secili.size === 1 && <Dugme simge="kopya" onClick={() => git.yeniKart({ kopya: [...secili][0]! })}>Kopyala</Dugme>}
                {yetki.etiketMerkezi && <Dugme simge="printer" onClick={() => etiketAc([...secili])}>Etiket Merkezi'nde bas</Dugme>}
                {yetki.yaz && gonderilecek.length > 0 && (
                  <Dugme simge="upload" yukleniyor={onayaGonder.isPending} onClick={() => void topluGonder()}>Onaya gönder ({gonderilecek.length})</Dugme>
                )}
                {yetki.yaz && onaylanabilir > 0 && (
                  <Dugme simge="check" yukleniyor={islem.kaydet.isPending} onClick={() => void topluOnayla()}>Seçilenleri onayla ({onaylanabilir})</Dugme>
                )}
                <button type="button" className="tc-mk-bag" onClick={() => seciliYaz(new Set())}>Seçimi kaldır</button>
              </div>
            )}
            {/* Özet yalnız tablonun yanındadır: üstteki sekme ve düğmeler, dolayısıyla basılan satır yerinden oynamaz. */}
            <div className="tc-mk-tablo-yan" data-ozet={ozetKart ? '' : undefined}>
              <div className="tc-mk-tablo-kutu">
                <Tablo
                  etiket="Malzeme kataloğu"
                  sutunlar={turSirasi(sutunlar(b, secili, (k, acik) => secimDegistir([k], acik), resimler, gizli, logoRozet, telefon, stok, tur === 'hammadde' && gizli.has('durum')), tur)}
                  kip="kayit"
                  izgara={{
                    anahtar: IZGARA,
                    gizle: (a) => gizliYaz(gizliDegistir(gizliListe, a, true)),
                    grupla: { secenekler: SUTUN_GRUBU, sec: (a) => gruplamaYaz(a === 'tur' ? 'tur' : 'tur-kategori') },
                    suzgec: { degerler: sutunSuzgeci, degistir: suzgecDegistir },
                  }}
                  siralama={siralama}
                  siralamaDegistir={telefon ? undefined : siralamaYaz}
                  grup={gruplama === 'yok' ? undefined : {
                    yol: (k) => grupYolu(k.kayit, b, gruplama),
                    baslik: (yol) => (yol.length === 1
                      ? <TurKunyesi tur={yol[0]!} kisa={turKisa(yol[0]!, b)} ad={turAdi(yol[0]!, b)} tamAd />
                      : <span className="tc-mk-grup-kat" data-tur={yol[0]} data-kategorisiz={yol[1] === KATEGORISIZ ? '' : undefined}>{yol[1]}</span>),
                    sayi: sayilar,
                    on: (yol) => {
                      const grupKartlari = liste.filter((k) => grupYolu(k.kayit, b, gruplama).slice(0, yol.length).join('\u001f') === yol.join('\u001f'));
                      return <GrupSecimi kartlar={grupKartlari} secili={secili} sec={secimDegistir} etiket={yol.length === 1 ? turAdi(yol[0]!, b) : yol[1]!} />;
                    },
                  }}
                  satirlar={sayfaSatirlari}
                  satirAnahtari={(k) => k.kimlik}
                  satirSec={(k) => { if (genis) ozetYaz(k.kimlik); else kartAc(k.kimlik); }}
                  satirTuru={(k) => (k === ozetKart ? 'ozet' : undefined)}
                  bosMesaj={logoyaGiden && metinTabani.length === 0 ? `"${ara.trim()}" katalogda yok.` : 'Arama ve süzgeçlerle eşleşen kart yok.'}
                  sayfalama={{ sayfa, sayfaBoyu: SAYFA_BOYU, toplam: liste.length, degistir: sayfaYaz }}
                />
              </div>
              {ozetKart && (
                <YanOzet
                  kart={ozetKart} b={b} stok={stok} yazabilir={yetki.yaz} kapat={ozetKapat} ac={() => kartAc(ozetKart.kimlik)}
                  duzenle={() => git.yeniKart({ kart: ozetKart.kimlik })} kopyala={() => git.yeniKart({ kopya: ozetKart.kimlik })}
                />
              )}
            </div>
            {yetki.yaz && aranan.length >= YENI_KART_EN_AZ && liste.length < YENI_KART_LISTE_SINIRI && (
              <button type="button" className="tc-mk-yeni-kart" onClick={yeniKartAc}>
                <Simge ad="plus" />
                <span><b>"{aranan}"</b> için yeni kart aç<small>{liste.length > 0 ? 'Aradığın yukarıda yoksa; yazdığın bilgiler dolu gelir' : 'Yazdığın bilgiler dolu gelir'}</small></span>
              </button>
            )}
            <StokOkumaBilgisi stok={stok} tanim={ELDE_TANIMI} />
          </div>
        </div>
      )}
      {pencereler}
    </div>
    </Kart>
  );
}
