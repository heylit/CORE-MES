import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useBildirim } from '../../ortak/arayuz/Bildirim.tsx';
import { DurumKutusu, Sekmeler, type Sekme } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { TaleplerimSayfasi } from './talep/TaleplerimSayfasi.tsx';
import { SATIN_ALMA_OKUR } from './talep/TalepListesi.tsx';
import { Vekaletler } from './onay/Vekaletler.tsx';
import { FIYAT_GOREN_ISLEMLER, biriVarMi } from './fiyat-yetkisi.ts';
import { MerkezEkrani } from './ekran/MerkezEkrani.tsx';
import { BelgeEpostasiPenceresi, useBelgeEpostasiAcik, type BelgeEpostasiIstegi } from './ekran/BelgeEpostasiPenceresi.tsx';
import { KopruBelgePenceresi } from './ekran/KopruBelgePenceresi.tsx';
import type { BelgePenceresiAcilisi } from './merkez/belge-epostasi-kopru.ts';
import { KayitsizFirmaPenceresi } from './ekran/KayitsizFirmaPenceresi.tsx';
import { kayitsizFirmaKur, type KayitsizFirmaAcilisi } from './merkez/kayitsiz-firma-kopru.ts';
import { OnayliListe } from './tedarikciler/OnayliListe.tsx';
import { TedarikciDegerlendirme } from './tedarikciler/degerlendirme/index.tsx';
import { DisOperasyonlar } from './dis-operasyon/DisOperasyonlar.tsx';
import { KgFiyatlari } from './kg-fiyat/KgFiyatlari.tsx';
import { SatinAlmaAnalizi } from './analiz/SatinAlmaAnalizi.tsx';
import { acilisOku, merkezAdresi, merkeziBagla, type MerkezSayfasi } from './merkez/bagla.ts';
import type { Role } from './merkez/roles.ts';

// Her ikinci menü maddesi Satın Alma Merkezi'nin bir ekranını açar; arayüz prototipin kendisidir, menüyü kabuk çizer.
function Merkez({ rol, sayfa, yol }: { rol: Role; sayfa: MerkezSayfasi; yol: string }) {
  const kok = useRef<HTMLDivElement>(null);
  const git = useNavigate();
  const [adres] = useSearchParams();
  const { data: kullanici } = useOturum();
  const onaylayabilir = kullanici?.islemler.includes('satin-alma.onayla') ?? false;
  const basamakYazar = kullanici?.islemler.includes('ayarlar.yaz') ?? false;
  const yazar = kullanici?.islemler.includes('satin-alma.yaz') ?? false;
  // 3401-1 a: yalnız satin-alma.oku (planlama) tam görür ama fiyatsız; merkez tutar yerine kilit çizer.
  const fiyatGorur = kullanici === undefined || kullanici === null ? true : biriVarMi(kullanici.islemler, FIYAT_GOREN_ISLEMLER);
  // Merkezin bildirimi ve geri al'ı kabuğun ortak bildirimidir.
  const { bildir, kaldir } = useBildirim();
  // Ortak parçalarla çizilen ekranlar (2412-2) merkezin iskeletindeki #sa-ekran'a taşınır; iskelet her bağlamada yeniden kurulur.
  const [ekranYeri, ekranYeriYaz] = useState<HTMLElement | null>(null);
  // 4441 madde 8 ve D9 (kullanıcı 17:31Z madde 7): merkezin ve React pencerelerinin E-posta düğmesi yazana her zaman bu pencereyi
  // açar (doğrudan gönderim, ekli PDF); özellik ya da hesap eksikse pencere nedenini ve düzeltileceği yeri yazar, taslağa düşmez.
  const epostaGorunur = useBelgeEpostasiAcik();
  const [eposta, epostaYaz] = useState<BelgeEpostasiIstegi | null>(null);
  // 4441: merkezin ekranları belge penceresini (Teklif Talep Formu, Sipariş Emri) köprüyle açar.
  const [belge, belgeYaz] = useState<BelgePenceresiAcilisi | null>(null);
  // 4661 a: kayıtlı olmayan firmaya sipariş verilmez; merkezin karar ve sipariş düğmeleri firmaya bağlama penceresini köprüyle açar.
  const [kayitsiz, kayitsizYaz] = useState<KayitsizFirmaAcilisi | null>(null);
  useEffect(() => { if (!yazar) return undefined; kayitsizFirmaKur(kayitsizYaz); return () => { kayitsizFirmaKur(null); }; }, [yazar]);
  useEffect(() => {
    const k = kok.current;
    if (!k) return undefined;
    const coz = merkeziBagla(k, {
      rol, sayfa, yol, onaylayabilir, yazar, basamakYazar, fiyatGorur, git: (y, yerine) => { void git(y, { replace: yerine === true }); }, bildirim: { bildir, kaldir },
      ...(epostaGorunur ? { belgeEpostasi: epostaYaz } : {}), belgePenceresi: belgeYaz,
    });
    ekranYeriYaz(k.querySelector<HTMLElement>('#sa-ekran'));
    return () => { ekranYeriYaz(null); coz(); };
  }, [rol, sayfa, yol, onaylayabilir, yazar, basamakYazar, fiyatGorur, git, bildir, kaldir, epostaGorunur]);
  // Adresteki talep (Ctrl K 1237, geri ve ileri tuşu; 2412) ayrıntıyı açar; adreste talep kalmayınca ayrıntı kapanır.
  useEffect(() => { merkezAdresi(acilisOku(adres)); }, [adres]);
  return (
    <>
      <div ref={kok} className="sa-kok" />{ekranYeri && createPortal(<MerkezEkrani />, ekranYeri)}
      <KopruBelgePenceresi istek={belge} kapat={() => { belgeYaz(null); }} eposta={epostaGorunur ? epostaYaz : undefined} />
      <BelgeEpostasiPenceresi istek={eposta} kapat={() => { epostaYaz(null); }} />
      {yazar && <KayitsizFirmaPenceresi acilis={kayitsiz} kapat={() => { kayitsizYaz(null); }} />}
    </>
  );
}

// 4417: kök sayfanın kendi ekranı yok ("Bugün" kalktı). Satın almacı, okuyan ve talep açan Talepler'e; yazmayan onaylayan Onaylar'a gider.
// Eski Bugün bağlantısının adresi (`?talep=&bolum=`, yer imi) korunur: talep aynı adımla açılır.
export function KokSayfasi() {
  const { data: kullanici } = useOturum();
  const { search } = useLocation();
  if (!kullanici) return null;
  const var_ = (i: (typeof kullanici.islemler)[number]) => kullanici.islemler.includes(i);
  // 4513: satın alma sayfası olmayan, yalnız değerlendirmeyi gören (Kalite) Tedarikçiler'in Değerlendirme sekmesine gider.
  const yalnizDegerlendirme = !var_('sayfa.satin-alma') && !var_('sayfa.taleplerim') && var_('sayfa.tedarikci-degerlendirme');
  const yol = yalnizDegerlendirme ? '/satin-alma/tedarikciler' : !var_('satin-alma.yaz') && var_('satin-alma.onayla') ? '/satin-alma/onaylar' : '/satin-alma/talepler';
  if (yalnizDegerlendirme) return <Navigate to={{ pathname: yol, search: '?sekme=degerlendirme' }} replace />;
  return <Navigate to={{ pathname: yol, search }} replace />;
}

// 4414: Talepler herkesin tek sayfasıdır (TaleplerimSayfasi, tek tablo). Satın almanın teklif, karar ve sipariş işi (merkezin talep ayrıntısı)
// bölümlü adresle açılır (`?talep=<id>&bolum=...`: RFQ ve sipariş no bağlantısı, iş tuşu, bildirim); ayrıntıdan dönünce adres temizlenir, tablo gelir.
// 4417: bölümsüz `?talep=<id>` (arama, bağlantılar) talebin sayfasını açar. Merkez açıldıktan sonra kendi adresini bölümsüz yazar; adreste
// talep kaldıkça merkez açık kalır (merkezde), yoksa ilk yazışta talebin sayfasına düşerdi.
export function TaleplerSayfasi() {
  const { data: kullanici } = useOturum();
  const [adres] = useSearchParams();
  const [merkezde, merkezdeYaz] = useState(false);
  const satinAlma = kullanici?.islemler.some((i) => (SATIN_ALMA_OKUR as readonly string[]).includes(i)) === true;
  const acilis = acilisOku(adres);
  const merkez = satinAlma && acilis !== null && (acilis.bolum !== null || merkezde);
  if (merkez !== merkezde) merkezdeYaz(merkez);
  if (!kullanici) return null;
  if (merkez) return <Merkez rol="buyer" sayfa="requests" yol="/satin-alma/talepler" />;
  return <TaleplerimSayfasi />;
}
export const TekliflerSayfasi = () => <Merkez rol="buyer" sayfa="rfqs" yol="/satin-alma/teklifler" />;
// 3906 b: menüden kalkan sayfalar ana sayfanın ikinci sekmesidir; seçili sekme adreste "bolum" ile durur (geri tuşu, paylaşılan
// bağlantı). "sekme" adı kullanılmaz: Analiz kendi alt sekmesini o adla adreste tutar. Görmeyen kişiye sekme çizilmez.
type BolumSekmesi = Sekme<string> & { ekran: () => ReactNode; gorur?: boolean };
function BolumluSayfa({ etiket, bolumler }: { etiket: string; bolumler: BolumSekmesi[] }) {
  const [adres, adresYaz] = useSearchParams();
  const gorunen = bolumler.filter((b) => b.gorur !== false);
  const ilk = gorunen[0]!;
  const secili = gorunen.find((b) => b.anahtar === adres.get('bolum')) ?? ilk;
  const sec = (a: string) => adresYaz((eski) => {
    const y = new URLSearchParams();
    if (a !== ilk.anahtar) y.set('bolum', a);
    // Analiz'in alt sekmesi yalnız Analiz'de anlamlıdır; bölüm değişince düşer.
    if (a === secili.anahtar) for (const [k, v] of eski) y.set(k, v);
    return y;
  });
  return (
    <div className="sa-tedarikci-sekmeli sa-bolumlu" data-sekmeli={gorunen.length > 1 ? '' : undefined}>
      {gorunen.length > 1 && <Sekmeler etiket={etiket} sekmeler={gorunen.map(({ anahtar, baslik, simge }) => ({ anahtar, baslik, simge }))} secili={secili.anahtar} sec={sec} />}
      {secili.ekran()}
    </div>
  );
}
const fiyatOkur = (islemler: readonly string[] | undefined) => islemler?.includes('satin-alma.fiyat-oku') ?? false;

// Siparişler tek liste (4435): plandaki malzeme terminleri Planlama'da (Malzeme ve fason terminleri), tedarikçinin teslim performansı
// tedarikçi kartında görünür; burada ikinci kez sekme olmaz.
export function SiparislerSayfasi() {
  return <Merkez rol="buyer" sayfa="orders" yol="/satin-alma/siparisler" />;
}
// Kabuk yalnız sayfa düzeyinde rota keser; adresle açılan Onaylar, onay işlemi olmayana Onayla/Reddet çizmesin diye kökle döner.
export function OnaylarSayfasi() {
  const { data: kullanici } = useOturum();
  if (!kullanici) return null;
  if (!kullanici.islemler.includes('satin-alma.onayla')) return <Navigate to="/satin-alma/talepler" replace />;
  // 4436: Onaylar tek tablodur (bekleyen ve verilmiş, satırdan karar) ve Vekaletler; adresteki talep onayın ayrıntısını açar.
  return (
    <BolumluSayfa etiket="Onaylar" bolumler={[
      { anahtar: 'onaylar', baslik: 'Onaylar', simge: 'check', ekran: () => <OnayTablosuYaDaAyrinti /> },
      { anahtar: 'vekalet', baslik: 'Vekaletler', simge: 'users', ekran: () => <Vekaletler /> },
    ]} />
  );
}
function OnayTablosuYaDaAyrinti() {
  const [adres] = useSearchParams();
  return acilisOku(adres) !== null
    ? <Merkez rol="approver" sayfa="dash" yol="/satin-alma/onaylar" />
    : <Merkez rol="approver" sayfa="approvals" yol="/satin-alma/onaylar" />;
}
// 3401-1 a: Kg fiyatları bütünüyle fiyattır; fiyat görmeyen (planlama) sekmeyi görmez, adresle de açamaz.
export function MalzemelerSayfasi() {
  const { data: kullanici } = useOturum();
  return (
    <BolumluSayfa etiket="Malzemeler" bolumler={[
      { anahtar: 'malzemeler', baslik: 'Malzemeler', simge: 'box', ekran: () => <Merkez rol="buyer" sayfa="materials" yol="/satin-alma/malzemeler" /> },
      { anahtar: 'kg', baslik: 'Kg fiyatları', simge: 'lira', gorur: fiyatOkur(kullanici?.islemler), ekran: () => <KgFiyatlari /> },
    ]} />
  );
}
// 3279 a: Onaylı liste menü maddesi değil, Tedarikçiler'in sekmesidir; seçili sekme adreste durur (geri tuşu ve paylaşılan bağlantı).
type TedarikciSekmesi = 'tedarikciler' | 'onayli' | 'degerlendirme';
const TEDARIKCI_SEKMELERI: Sekme<TedarikciSekmesi>[] = [
  { anahtar: 'tedarikciler', baslik: 'Tedarikçiler', simge: 'building' }, { anahtar: 'onayli', baslik: 'Onaylı liste', simge: 'clipboard-check' },
  { anahtar: 'degerlendirme', baslik: 'Değerlendirme', simge: 'check' },
];
export function TedarikcilerSayfasi() {
  const [adres, adresYaz] = useSearchParams();
  const { data: kullanici } = useOturum();
  // 4513 (Risk T5-1): satin-alma.oku olmayan (Kalite) yalnız Değerlendirme sekmesini görür; sekme kalite-merkezi.tedarikci-gor ister.
  const okur = kullanici?.islemler.includes('satin-alma.oku') ?? false;
  const degerlendirmeyiGorur = kullanici?.islemler.includes('kalite-merkezi.tedarikci-gor') ?? false;
  const sekmeler = TEDARIKCI_SEKMELERI.filter((s) => (s.anahtar === 'degerlendirme' ? degerlendirmeyiGorur : okur));
  const istenen = adres.get('sekme');
  const sekme: TedarikciSekmesi = sekmeler.find((s) => s.anahtar === istenen)?.anahtar ?? sekmeler[0]?.anahtar ?? 'tedarikciler';
  if (!kullanici) return <DurumKutusu durum="yukleniyor" />;
  const sec = (s: TedarikciSekmesi) => adresYaz((o) => { const y = new URLSearchParams(o); if (s !== 'tedarikciler') y.set('sekme', s); else y.delete('sekme'); return y; });
  return (
    <div className="sa-tedarikci-sekmeli sa-bolumlu" data-sekmeli="">
      <Sekmeler etiket="Tedarikçiler" sekmeler={sekmeler} secili={sekme} sec={sec} />
      {sekme === 'degerlendirme' ? <TedarikciDegerlendirme /> : sekme === 'onayli' ? <OnayliListe /> : <Merkez rol="buyer" sayfa="suppliers" yol="/satin-alma/tedarikciler" />}
    </div>
  );
}
// 2151-1 b: Analiz tedarikçi başarımı, harcama, fiyat ve tüketim tahminidir (sunucuda hesaplanır).
export function RaporlarSayfasi() {
  return (
    <BolumluSayfa etiket="Raporlar" bolumler={[
      { anahtar: 'raporlar', baslik: 'Raporlar', simge: 'chart', ekran: () => <Merkez rol="buyer" sayfa="reports" yol="/satin-alma/raporlar" /> },
      { anahtar: 'analiz', baslik: 'Analiz', simge: 'chart', ekran: () => <SatinAlmaAnalizi /> },
    ]} />
  );
}
export const DisOperasyonlarSayfasi = DisOperasyonlar;
// Ayarlar yalnız Sistem Ayarları'nda açılır (ayar-ekranlari.tsx).
export const AyarlarSayfasi = () => <Merkez rol="buyer" sayfa="settings" yol="/ayarlar" />;
