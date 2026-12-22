import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ONAY_EYLEMI_PARAMETRESI } from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import {
  csvHucresi, Dugme, DurumKutusu, GorunumSekmeleri, Kart, LOGO_DURUM_ADI, LogoRozetHucresi, Menu, Rozet, Simge, sutunSuzgeciUygula, Tablo, useBildirim,
  useLogoRozetleri, useTelefon, type LogoRozetBilgisi, type Sutun,
} from '../../../../ortak/arayuz/index.ts';
import { duzenCoz, useTabloDuzeni } from '../../../../ortak/veri/tablo-tercihi.ts';
import { kgFmt, YOK } from '../bicim.ts';
import { useKucukResimler } from '../../../cizimler/disari.ts';
import { resimliTur, SatirResmi, type KucukResimler } from '../ortak/ResimAlani.tsx';
import * as K from '../kurallar/index.ts';
import { useKuralBaglami, type KuralBaglami } from '../kurallar/index.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import type { Siralama } from '../../../../ortak/veri/liste-durumu.ts';
import { standartAdlari } from '../standart-adlari.ts';
import { useBirimSistemi, useGizliSutunlar, useKatalogGruplama, VARSAYILAN_GIZLI } from '../tercihler.ts';
import type { KatalogKarti, KartKaydi } from '../tipler.ts';
import { useKartlar } from '../veri.ts';
import { StokMiktari, StokOkumaBilgisi, useStokMiktarlari, type StokMiktarlari } from '../stok-miktari.tsx';
import { katalogCsvMetni, katalogJsonMetni } from './disa-aktarma.ts';
import { dosyaIndir } from './dosya.ts';
import { ETIKET_SECIM_SINIRI } from '../../gorunumler.ts';
import { ExcelPenceresi } from './ExcelPenceresi.tsx';
import { Karsilastirma } from './Karsilastirma.tsx';
import { katalogDurumunuAl, katalogDurumunuSakla } from './donus.ts';
import { useKartIslemleri } from './kart-islemleri.ts';
import {
  karsilastirilabilir, metinListesi, secimiBuda, suzulmus, topluOnaylanabilir, type FiltreSecimi,
} from './liste.ts';
import { onayAdi, OnayRozeti } from './paneller.tsx';
import { QrPenceresi, SahaGorunumu } from './Saha.tsx';
import { AktifSuzgecler } from './Suzgecler.tsx';
import { UstSuzgecler } from './UstSuzgecler.tsx';
import { useKatalogLogoAramasi } from './LogoAramasi.tsx';
import { LOGO_ARAMA_EN_AZ } from '../../logo-secim.ts';
import {
  dogrusalAgirlik, erpKodu, formMetni, GRUPLAMALAR, grupSayilari, grupYolu, gruplamaMi, kaliteMetni, kategoriAdi, KATEGORISIZ, musteriKodu, resimNo,
  resimRevizyonu, tabloSirasi, turAdi, turKisa, turOf,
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
export const GIZLENEBILIR_SUTUNLAR: readonly { anahtar: string; baslik: string }[] = [
  { anahtar: 'ad', baslik: 'Malzeme adı' },
  { anahtar: 'stok', baslik: 'Stok' },
  { anahtar: 'onay', baslik: 'Onay' },
  { anahtar: 'resim', baslik: 'Teknik resim' },
  { anahtar: 'rev', baslik: 'Revizyon' },
  { anahtar: 'musteri', baslik: 'Müşteri kodu' },
  { anahtar: 'erp', baslik: 'ERP kodu' },
  { anahtar: 'tur', baslik: 'Tür' },
  { anahtar: 'aile', baslik: 'Aile' },
  { anahtar: 'kalite', baslik: 'Kalite' },
  { anahtar: 'sinif', baslik: 'Sınıf' },
  { anahtar: 'form', baslik: 'Form' },
  { anahtar: 'olcu', baslik: 'Ölçü' },
  { anahtar: 'agirlik', baslik: 'Birim ağırlık' },
  { anahtar: 'dogrusal', baslik: 'Metre / m² ağırlığı' },
  { anahtar: 'birim', baslik: 'Stok birimi' },
  { anahtar: 'tedarikci', baslik: 'Tedarikçi' },
  { anahtar: 'logo', baslik: 'Logo' },
  { anahtar: 'guncelleme', baslik: 'Güncelleme' },
  { anahtar: 'degisiklik', baslik: 'Değişiklik sayısı' },
];

function metinSutunu(anahtar: string, baslik: string, deger: (x: KartKaydi) => string | null | undefined, kod = false): Sutun<KatalogKarti> {
  // Kod (resim no, müşteri, ERP) kesilmez: yalnız sonu ayrılan kodlar "…" ile ayırt edilemez; tek satırda tam görünür.
  return { anahtar, baslik, sirala: true, ...(kod ? { kirilmaz: true, mono: true } : { kes: true }), csv: (k) => deger(k.kayit) ?? '', hucre: (k) => deger(k.kayit) || YOK };
}

function sutunlar(
  b: KuralBaglami, secili: ReadonlySet<string>, sec: (k: string, acik: boolean) => void, resimler: KucukResimler,
  gizli: ReadonlySet<string>, logo: { durum: (no: number) => LogoRozetBilgisi | null; hata: boolean }, telefon = false, stok: StokMiktarlari | null = null,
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
      anahtar: 'stok', baslik: 'Stok', hizala: 'sag' as const, suzgecsiz: true, csv: false as const, kartta: true,
      hucre: (k: KatalogKarti) => <StokMiktari stok={stok} no={k.no} />,
    }] : []),
    // 4520 a: Onay addan hemen sonra; son görünen sütun dar kalır, telefonda kod sütunu yapışık kalır (son sütun sığmazsa akar, 4015).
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
    metinSutunu('musteri', 'Müşteri kodu', musteriKodu, true),
    metinSutunu('erp', 'ERP kodu', erpKodu, true),
    // 3839: tür ve aile kendi sütunlarında (aile: hammaddede aile, sarf, demirbaş ve hizmette kategori, yarı mamulde parça tipi).
    {
      anahtar: 'tur', baslik: 'Tür', sirala: true, kirilmaz: true, csv: (k) => turAdi(turOf(k.kayit), b),
      hucre: (k) => { const t = turOf(k.kayit); return <TurKunyesi tur={t} kisa={turKisa(t, b)} ad={turAdi(t, b)} tamAd />; },
    },
    metinSutunu('aile', 'Aile', (x) => kategoriAdi(x, b)),
    metinSutunu('kalite', 'Kalite', (x) => kaliteMetni(x, b)?.kalite),
    metinSutunu('sinif', 'Sınıf', (x) => kaliteMetni(x, b)?.sinif),
    metinSutunu('form', 'Form', (x) => formMetni(x, b)?.form),
    metinSutunu('olcu', 'Ölçü', (x) => formMetni(x, b)?.olcu),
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
  return hepsi.filter((s) => !gizli.has(s.anahtar));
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
  // Malzeme sayfasının geri bağlantısıyla dönülünce liste aynı arama, süzgeç, sıra ve sayfayla açılır (3839).
  const [donus] = useState(katalogDurumunuAl);
  const [birim, birimYaz] = useBirimSistemi();
  const [adres, adresYaz] = useSearchParams();
  const [ara, araYaz] = useState(donus?.ara ?? '');
  const [sec, secYaz] = useState<FiltreSecimi>(donus?.sec ?? {});
  const [secili, seciliYaz] = useState<ReadonlySet<string>>(new Set());
  const [sayfa, sayfaYaz] = useState(donus?.sayfa ?? 1);
  const [pencere, pencereYaz] = useState<AcikPencere | null>(null);
  const [gruplama, gruplamaYaz] = useKatalogGruplama();
  const [sutunlarAcik, sutunlarAcikYaz] = useState(false);
  const [gizliListe, gizliYaz] = useGizliSutunlar();
  const [siralama, siralamaYaz] = useState<Siralama | null>(donus?.siralama ?? null);
  const gizli = useMemo(() => new Set(gizliListe), [gizliListe]);
  const [sutunSuzgeci, sutunSuzgeciYaz] = useState<SutunSuzgeci>(BOS_SUZGEC);
  const [duzen, duzenYaz] = useTabloDuzeni(IZGARA);

  const kisiId = oturum.data?.id ?? 0;
  const kisiAd = oturum.data?.ad ?? '';
  const kisi = useMemo(() => ({ id: kisiId, ad: kisiAd }), [kisiId, kisiAd]);
  const kartlar = useMemo(() => kartlarSorgusu.data ?? [], [kartlarSorgusu.data]);
  const kayitlar = useMemo(() => kartlar.map((k) => k.kayit), [kartlar]);
  const b = useKuralBaglami({ ortam, kartlar, kisi, birim, yetki });
  const islem = useKartIslemleri(b);
  const anaListe = useMemo(() => tabloSirasi(suzulmus(kartlar, ara, sec, b), b, gruplama, siralama), [kartlar, ara, sec, b, gruplama, siralama]);
  // Sütun süzgeci bütün listeye uygulanır (sayfadan önce); metin sütunun süzgeç metni, yoksa CSV değeridir, sayfaya bağlı
  // Logo sütunu süzülmez.
  const liste = useMemo(() => {
    const metinSutunlari = sutunlar(b, BOS_SECIM, () => undefined, BOS_RESIMLER, BOS_GIZLI, BOS_LOGO);
    return sutunSuzgeciUygula(metinSutunlari, anaListe, sutunSuzgeci, (s, k) => String((s.suzgecMetni ? s.suzgecMetni(k) : csvHucresi(s, k)) ?? ''));
  }, [anaListe, sutunSuzgeci, b]);
  const sayilar = useMemo(() => grupSayilari(liste, b, gruplama), [liste, b, gruplama]);
  const sayfaSatirlari = useMemo(() => liste.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU), [liste, sayfa]);
  // Küçük resim yalnız görünen sayfanın yarı mamul ve mamul kartları için tek istekle okunur.
  const resimliNolar = useMemo(() => sayfaSatirlari.filter((k) => resimliTur(k.kayit.tur)).map((k) => k.no), [sayfaSatirlari]);
  const resimler = useKucukResimler('malzemeler', resimliNolar);
  const sayfaNolari = useMemo(() => sayfaSatirlari.map((k) => k.no), [sayfaSatirlari]);
  const logoRozet = useLogoRozetleri('malzeme', sayfaNolari);
  const stok = useStokMiktarlari(sayfaNolari);
  const metinTabani = useMemo(() => metinListesi(kartlar, ara, standartAdlari(ortam.malzemeAyari), b).map((k) => k.kayit), [kartlar, ara, ortam.malzemeAyari, b]);
  // 4654: arama metni Logo'da da kendiliğinden aranır (yalnız metin; süzgeç ve gruplama Logo'ya gitmez). Liste beklemez.
  const logoyaGiden = ara.trim().length >= LOGO_ARAMA_EN_AZ;
  const logo = useKatalogLogoAramasi({ metin: ara, yazabilir: yetki.yaz, kartlar, kartAc: (kimlik) => git.katalog(kimlik), katalogdaVar: liste.length > 0 });

  useEffect(() => { seciliYaz((s) => secimiBuda(s, kartlar)); }, [kartlar]);
  // İlk çizimde sayfa sıfırlanmaz: geri dönüşte saklanan sayfa korunur.
  const ilkCizim = useRef(true);
  useEffect(() => {
    if (ilkCizim.current) { ilkCizim.current = false; return; }
    sayfaYaz(1);
  }, [ara, sec, gruplama, siralama, sutunSuzgeci]);
  // Üst baştaki "QR okut" katalogu `?qr=1` ile açar; pencere açılınca adres temizlenir.
  const qrIstendi = adres.get('qr') !== null;
  useEffect(() => {
    if (!qrIstendi) return;
    pencereYaz({ tur: 'qr' });
    adresYaz((a) => { const y = new URLSearchParams(a); y.delete('qr'); return y; }, { replace: true });
  }, [qrIstendi, adresYaz]);

  const secimDegistir = (l: readonly string[], acik: boolean) => seciliYaz((s0) => {
    const y = new Set(s0);
    for (const k of l) { if (acik) y.add(k); else y.delete(k); }
    return y;
  });
  const bul = (kimlik: string) => kartlar.find((k) => k.kimlik === kimlik);
  // Eski föy bağlantısı (`?kart=`, e-postadaki Onayla/Reddet dahil) malzeme sayfasına yönlenir (3839 a).
  const eskiKart = adres.get('kart');
  const kartAc = (kimlik: string) => {
    katalogDurumunuSakla({ ara, sec, sayfa, siralama });
    void yonlendir(`/malzemeler/kart/${encodeURIComponent(kimlik)}`);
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

  const gorunenKayitlar = liste.map((k) => k.kayit);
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
    if (Array.isArray(d.gizli)) gizliYaz(d.gizli.filter((a): a is string => typeof a === 'string'));
    if (nesneMi(d.duzen)) duzenYaz(duzenCoz(JSON.stringify(d.duzen)));
  };
  const aktarmaOgeleri = [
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

  const ustSag = (
    <div className="tc-mk-ust-sag">
      <input
        className="tc-alan-kutu tc-mk-ara" type="search" value={ara} onChange={(o) => araYaz(o.target.value)}
        placeholder="Kod, ad, ERP kodu, açıklama ara" aria-label="Katalogda ara"
      />
      <Dugme simge="scan" aria-label="QR okut" title="Etiketteki QR kodunu okut" onClick={() => pencereYaz({ tur: 'qr' })} />
      <div className="tc-myeni-araclar" role="group" aria-label="Birim sistemi">
        <button type="button" aria-pressed={birim === 'met'} onClick={() => birimYaz('met')}>mm, kg</button>
        <button type="button" aria-pressed={birim === 'imp'} onClick={() => birimYaz('imp')}>in, lb</button>
      </div>
      <Menu etiket="Dışa aktar" ipucu="Dışa aktar: Excel, CSV, JSON" simge="download" ogeler={aktarmaOgeleri} />
      {yetki.yaz && <Dugme tur="birincil" simge="plus" onClick={() => git.yeniKart()}>Yeni malzeme</Dugme>}
    </div>
  );
  return (
    <Kart baslik="Malzeme Kataloğu" baslikEki={<span className="tc-mk-sayac">{liste.length === kartlar.length ? `${kartlar.length} kart` : `${liste.length} / ${kartlar.length} kart`}</span>} sag={ustSag}>
    <div className="tc-mk">
      {!bosKatalog && (
        <GorunumSekmeleri etiket="Kayıtlı görünümler" tablo={IZGARA} hazir={HAZIR_GORUNUMLER} simdiki={simdikiGorunum} uygula={gorunumUygula} />
      )}
      {bosKatalog ? (
        <DurumKutusu durum="bos" mesaj="Katalog boş.">
          {yetki.yaz && <Dugme tur="birincil" simge="plus" onClick={() => git.yeniKart()}>Yeni malzeme</Dugme>}
        </DurumKutusu>
      ) : (
        <div className="tc-mk-duzen">
          <div className="tc-mk-ana">
            <div className="tc-mk-araclar">
              <UstSuzgecler liste={metinTabani} sec={sec} degistir={secYaz} b={b} />
              <span className="tc-mk-ara-bosluk" />
              <label className="tc-mk-grupla">
                <span className="tc-mk-dar-gizli">Grupla</span>
                <select className="tc-alan-kutu" aria-label="Grupla" value={gruplama} onChange={(o) => { if (gruplamaMi(o.target.value)) gruplamaYaz(o.target.value); }}>
                  {GRUPLAMALAR.map((g) => <option key={g.deger} value={g.deger}>{g.ad}</option>)}
                </select>
              </label>
              {/* Telefonda liste karttır; sütun seçimi yalnız tabloyu değiştirir. */}
              {!telefon && <details className="tc-mk-sutunlar" open={sutunlarAcik} onToggle={(o) => sutunlarAcikYaz(o.currentTarget.open)}>
                <summary title="Sütunlar"><Simge ad="grid" boyut="k" /><span className="tc-mk-dar-gizli">Sütunlar</span></summary>
                {sutunlarAcik && <fieldset>
                  <legend className="tc-gizli-etiket">Görünen sütunlar</legend>
                  {GIZLENEBILIR_SUTUNLAR.filter((s) => s.anahtar !== 'stok' || stok.okur).map((s) => (
                    <label key={s.anahtar} className="tc-isaret tc-mk-sutun">
                      <input
                        type="checkbox" checked={!gizli.has(s.anahtar)}
                        onChange={(o) => gizliYaz(o.target.checked ? gizliListe.filter((a) => a !== s.anahtar) : [...gizliListe, s.anahtar])}
                      />
                      <span>{s.baslik}</span>
                    </label>
                  ))}
                  <button type="button" className="tc-mk-bag" onClick={() => { duzenYaz(null); gizliYaz([...VARSAYILAN_GIZLI]); }}>Sütun düzenini sıfırla</button>
                </fieldset>}
              </details>}
            </div>
            <AktifSuzgecler sec={sec} adet={liste.length} degistir={secYaz} b={b} />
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
                {yetki.yaz && onaylanabilir > 0 && (
                  <Dugme simge="check" yukleniyor={islem.kaydet.isPending} onClick={() => void topluOnayla()}>Seçilenleri onayla ({onaylanabilir})</Dugme>
                )}
                <button type="button" className="tc-mk-bag" onClick={() => seciliYaz(new Set())}>Seçimi kaldır</button>
              </div>
            )}
            <Tablo
              etiket="Malzeme kataloğu"
              sutunlar={sutunlar(b, secili, (k, acik) => secimDegistir([k], acik), resimler, gizli, logoRozet, telefon, stok)}
              kip="kayit"
              izgara={{
                anahtar: IZGARA,
                gizle: (a) => gizliYaz([...gizliListe.filter((g) => g !== a), a]),
                grupla: { secenekler: SUTUN_GRUBU, sec: (a) => gruplamaYaz(a === 'tur' ? 'tur' : 'tur-kategori') },
                suzgec: { degerler: sutunSuzgeci, degistir: suzgecDegistir },
              }}
              siralama={siralama}
              siralamaDegistir={siralamaYaz}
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
              satirSec={(k) => kartAc(k.kimlik)}
              bosMesaj={logoyaGiden && metinTabani.length === 0 ? `"${ara.trim()}" katalogda yok.` : 'Arama ve süzgeçlerle eşleşen kart yok.'}
              sayfalama={{ sayfa, sayfaBoyu: SAYFA_BOYU, toplam: liste.length, degistir: sayfaYaz }}
            />
            <StokOkumaBilgisi stok={stok} />
          </div>
        </div>
      )}
      {pencereler}
    </div>
    </Kart>
  );
}
