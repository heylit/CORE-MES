import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useBildirim } from '../../ortak/arayuz/Bildirim.tsx';
import { Sekmeler, type Sekme } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { OnTalepKarti } from './OnTalepKarti.tsx';
import { TaleplerimSayfasi } from './talep/TaleplerimSayfasi.tsx';
import { SATIN_ALMA_OKUR } from './talep/TalepListesi.tsx';
import { Vekaletler } from './onay/Vekaletler.tsx';
import { FIYAT_GOREN_ISLEMLER, biriVarMi } from './fiyat-yetkisi.ts';
import { MerkezEkrani } from './ekran/MerkezEkrani.tsx';
import { OnayliListe } from './tedarikciler/OnayliListe.tsx';
import { DisOperasyonlar } from './dis-operasyon/DisOperasyonlar.tsx';
import { KgFiyatlari } from './kg-fiyat/KgFiyatlari.tsx';
import { TedarikTerminleri } from './tedarik-termin/TedarikTerminleri.tsx';
import { TeslimPerformansiEkrani } from '../../ortak/arayuz/TeslimPerformansi.tsx';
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
  // 3401-1 a: yalnız satin-alma.oku (planlama) tam görür ama fiyatsız; merkez tutar yerine kilit çizer.
  const fiyatGorur = kullanici === undefined || kullanici === null ? true : biriVarMi(kullanici.islemler, FIYAT_GOREN_ISLEMLER);
  // Merkezin bildirimi ve geri al'ı kabuğun ortak bildirimidir.
  const { bildir, kaldir } = useBildirim();
  // Ortak parçalarla çizilen ekranlar (2412-2) merkezin iskeletindeki #sa-ekran'a taşınır; iskelet her bağlamada yeniden kurulur.
  const [ekranYeri, ekranYeriYaz] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const k = kok.current;
    if (!k) return undefined;
    const coz = merkeziBagla(k, { rol, sayfa, yol, onaylayabilir, basamakYazar, fiyatGorur, git: (y, yerine) => { void git(y, { replace: yerine === true }); }, bildirim: { bildir, kaldir } });
    ekranYeriYaz(k.querySelector<HTMLElement>('#sa-ekran'));
    return () => { ekranYeriYaz(null); coz(); };
  }, [rol, sayfa, yol, onaylayabilir, basamakYazar, fiyatGorur, git, bildir, kaldir]);
  // Adresteki talep (Ctrl K 1237, geri ve ileri tuşu; 2412) ayrıntıyı açar; adreste talep kalmayınca ayrıntı kapanır.
  useEffect(() => { merkezAdresi(acilisOku(adres)); }, [adres]);
  return <><div ref={kok} className="sa-kok" />{ekranYeri && createPortal(<MerkezEkrani />, ekranYeri)}</>;
}

// Kök sayfa iş kutusudur (satın alma). İş kutusunu görmeyen kişi kendi maddesine gider: onaylayan onaylara, okuyan taleplere.
export function IsKutusuSayfasi() {
  const { data: kullanici } = useOturum();
  if (!kullanici) return null;
  const var_ = (i: (typeof kullanici.islemler)[number]) => kullanici.islemler.includes(i);
  if (!var_('satin-alma.yaz')) {
    if (var_('satin-alma.onayla')) return <Navigate to="/satin-alma/onaylar" replace />;
    // 4414: okuyan da yalnız talep açan da Satın Alma'ya Talepler'den girer.
    return <Navigate to="/satin-alma/talepler" replace />;
  }
  return (
    <div className="sa-is-kutusu">
      <Merkez rol="buyer" sayfa="dash" yol="/satin-alma" />
      {/* Merkezin altında: üstte kalınca sayfa başlığının ve aramanın önüne geçiyordu (2400, kullanıcı ekran görüntüsü). */}
      <OnTalepKarti />
    </div>
  );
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

export function SiparislerSayfasi() {
  return (
    <BolumluSayfa etiket="Siparişler" bolumler={[
      { anahtar: 'siparisler', baslik: 'Siparişler', simge: 'cart', ekran: () => <Merkez rol="buyer" sayfa="orders" yol="/satin-alma/siparisler" /> },
      // 2433: plandaki ihtiyaç, açık talep ve sipariş kalemi başına termin durumu (534 2 a, 533 a).
      { anahtar: 'termin', baslik: 'Termin takibi', simge: 'calendar', ekran: () => <TedarikTerminleri /> },
      // 4324 D2: tedarikçi OTD / In-Full / OTIF; satış siparişleriyle aynı parça. Satır siparişin talebini sipariş bölümünde açar.
      { anahtar: 'performans', baslik: 'Teslim performansı', simge: 'chart', ekran: () => (
        <TeslimPerformansiEkrani uc="/satin-alma/teslim-performansi" anahtar={(q) => ['satin-alma', 'teslim-performansi', q]} firmaBasligi="Tedarikçi"
          belgeAdresi={(x) => `/satin-alma/talepler?talep=${String(x.belgeId)}&bolum=order`} yazmaIslemi="satin-alma.yaz" />
      ) },
    ]} />
  );
}
// Kabuk yalnız sayfa düzeyinde rota keser; adresle açılan Onaylar, onay işlemi olmayana Onayla/Reddet çizmesin diye kökle döner.
export function OnaylarSayfasi() {
  const { data: kullanici } = useOturum();
  if (!kullanici) return null;
  if (!kullanici.islemler.includes('satin-alma.onayla')) return <Navigate to="/satin-alma" replace />;
  // 4421 a: Bekleyenler (merkez), Tüm onaylar (merkezin verisinden) ve Vekaletler sekmeleri; adresteki talep Bekleyenler'de açılır.
  return (
    <BolumluSayfa etiket="Onaylar" bolumler={[
      { anahtar: 'bekleyen', baslik: 'Bekleyenler', simge: 'clock', ekran: () => <Merkez rol="approver" sayfa="dash" yol="/satin-alma/onaylar" /> },
      { anahtar: 'tum', baslik: 'Tüm onaylar', simge: 'list', ekran: () => <Merkez rol="approver" sayfa="approvals" yol="/satin-alma/onaylar" /> },
      { anahtar: 'vekalet', baslik: 'Vekaletler', simge: 'users', ekran: () => <Vekaletler /> },
    ]} />
  );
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
const TEDARIKCI_SEKMELERI: Sekme<'tedarikciler' | 'onayli'>[] = [{ anahtar: 'tedarikciler', baslik: 'Tedarikçiler', simge: 'building' }, { anahtar: 'onayli', baslik: 'Onaylı liste', simge: 'clipboard-check' }];
export function TedarikcilerSayfasi() {
  const [adres, adresYaz] = useSearchParams();
  const sekme = adres.get('sekme') === 'onayli' ? 'onayli' : 'tedarikciler';
  const sec = (s: 'tedarikciler' | 'onayli') => adresYaz((a) => { const y = new URLSearchParams(a); if (s === 'onayli') y.set('sekme', s); else y.delete('sekme'); return y; });
  return (
    <div className="sa-tedarikci-sekmeli sa-bolumlu" data-sekmeli="">
      <Sekmeler etiket="Tedarikçiler" sekmeler={TEDARIKCI_SEKMELERI} secili={sekme} sec={sec} />
      {sekme === 'onayli' ? <OnayliListe /> : <Merkez rol="buyer" sayfa="suppliers" yol="/satin-alma/tedarikciler" />}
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
