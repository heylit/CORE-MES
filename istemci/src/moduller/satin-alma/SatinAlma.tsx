import type { ReactNode } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { DurumKutusu, GitBaglantisi, Kart, Sekmeler, type Sekme } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { TaleplerimSayfasi } from './talep/TaleplerimSayfasi.tsx';
import { SATIN_ALMA_OKUR } from './talep/TalepListesi.tsx';
import { Vekaletler } from './onay/Vekaletler.tsx';
import { Merkez } from './ekran/Merkez.tsx';
import { OnayliListe } from './tedarikciler/OnayliListe.tsx';
import { TedarikciDegerlendirme } from './tedarikciler/degerlendirme/index.tsx';
import { DisOperasyonlar } from './dis-operasyon/DisOperasyonlar.tsx';
import { KgFiyatlari } from './kg-fiyat/KgFiyatlari.tsx';
import { SatinAlmaAnalizi } from './analiz/SatinAlmaAnalizi.tsx';
import { acilisOku } from './merkez/bagla.ts';

// 4417: kök sayfanın kendi ekranı yok ("Bugün" kalktı). Talep açan Talepler'e, yazmayan onaylayan Onaylar'a, talep
// açamayan okuyan (muhasebe) Siparişler'e gider.
// Eski Bugün bağlantısının adresi (`?talep=&bolum=`, yer imi) korunur: talep aynı adımla açılır.
export function KokSayfasi() {
  const { data: kullanici } = useOturum();
  const { search } = useLocation();
  if (!kullanici) return null;
  const var_ = (i: (typeof kullanici.islemler)[number]) => kullanici.islemler.includes(i);
  // 4513: satın alma sayfası olmayan, yalnız değerlendirmeyi gören (Kalite) Tedarikçiler'in Değerlendirme sekmesine gider.
  const yalnizDegerlendirme = !var_('sayfa.satin-alma') && !var_('sayfa.taleplerim') && var_('sayfa.tedarikci-degerlendirme');
  const yol = yalnizDegerlendirme ? '/satin-alma/tedarikciler' : !var_('satin-alma.yaz') && var_('satin-alma.onayla') ? '/satin-alma/onaylar' : var_('satin-alma.talep-ac') || new URLSearchParams(search).has('talep') ? '/satin-alma/talepler' : '/satin-alma/siparisler';
  if (yalnizDegerlendirme) return <Navigate to={{ pathname: yol, search: '?sekme=degerlendirme' }} replace />;
  return <Navigate to={{ pathname: yol, search }} replace />;
}

// 4414, 4681: Talepler herkesin tek sayfasıdır; liste ve talebin sayfası (TaleplerimSayfasi) satın almada da aynıdır. Bölümlü adres
// (`?talep=<id>&bolum=...`: RFQ ve sipariş no bağlantısı, bildirim) ve sipariş adresi satın almada merkezi açar: teklif, karar ve sipariş
// kendi sayfasına yönlenir. Bölümsüz `?talep=<id>` (arama, bağlantılar) her zaman talebin sayfasıdır.
export function TaleplerSayfasi() {
  const { data: kullanici } = useOturum();
  const [adres] = useSearchParams();
  if (!kullanici) return null;
  const satinAlma = kullanici.islemler.some((i) => (SATIN_ALMA_OKUR as readonly string[]).includes(i));
  const acilis = acilisOku(adres);
  if (satinAlma && acilis !== null && (acilis.bolum !== null || acilis.siparis)) return <Merkez rol="buyer" sayfa="requests" yol="/satin-alma/talepler" />;
  if (!kullanici.islemler.includes('satin-alma.talep-ac')) {
    return <Kart baslik="Yetkiniz yok"><DurumKutusu durum="bos" mesaj="Talepleri görme yetkiniz yok. Verilen siparişler Siparişler bölümündedir." /><GitBaglantisi to="/satin-alma/siparisler">Siparişleri aç</GitBaglantisi></Kart>;
  }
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
  const onaylar = kullanici.islemler.includes('satin-alma.onayla');
  if (!onaylar && !kullanici.islemler.includes('satin-alma.planlama-onayi')) return <Navigate to="/satin-alma" replace />;
  // 4436: Onaylar tek tablodur (bekleyen ve verilmiş, satırdan karar) ve Vekaletler; adresteki talep onayın ayrıntısını açar.
  return (
    <BolumluSayfa etiket="Onaylar" bolumler={[
      // 1. onayı veren (planlama) kararını talebin sayfasında verir; burada yalnız vekaletini tanımlar.
      { anahtar: 'onaylar', baslik: 'Onaylar', simge: 'check', gorur: onaylar, ekran: () => <OnayTablosuYaDaAyrinti /> },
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
