import { createElement, lazy, Suspense, type ComponentType } from 'react';
import { Navigate } from 'react-router-dom';
import { IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import { DurumKutusu } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import type { RrVerisi } from './veri.ts';
import type { RrYetkisi } from './yetki.ts';

// Yeni ekranın iç gezinmesi: ikinci menünün "Reçete ve Rota" grubunun maddeleri aynı sırayla sekme olur (menü verisinden okunur).
// Planlama grubu bu ekranda yoktur (ayrı iş). Sekmenin adresi menü maddesinin adresidir (541, 527 1 a). Parça yazarları (R1-R3) bu
// dosyaya dokunmaz; yalnız kendi klasörlerindeki ekranı doldurur.

export interface EkranOzellikleri {
  veri: RrVerisi;
  yetki: RrYetkisi;
  // Başka bölüme geçer (ör. emirden ürünün rotasına); kimlik bölümün seçili kaydıdır, adres değil bileşen durumu olarak verilir.
  git: (anahtar: SekmeAnahtari | YonlenenAnahtar, kimlik?: string) => void;
  // Başka bölümden gelen seçili kayıt (ürün, emir ya da revizyon kimliği); yoksa null.
  kimlik: string | null;
}

// Ekranlar ana pakete girmez: rotalar.tsx bu dosyayı sabit olarak ithal eder, kabuk da rotaları hevesli tarar; doğrudan ithal
// bütün bölümleri ilk açılışta indirtiyordu. Bir bölüm ilk açılınca öteki üç klasör de indirilir, sekmeler arası geçiş beklemez.
const yukleyiciler = {
  rotalar: () => import('./rotalar/index.tsx'),
  kaynaklar: () => import('./kaynaklar/index.tsx'),
  emirler: () => import('./emirler/index.tsx'),
  sartnameler: () => import('./sartnameler/index.tsx'),
  sablonlar: () => import('./sablonlar/index.tsx'),
};
let hepsi: Promise<unknown> | null = null;
// İndirilemeyen bölüm (bağlantı koptu) burada sessiz kalır: açıldığında kendi beklemesi hatayı gösterir, sonraki açılış yeniden dener.
const hepsiniYukle = (): Promise<unknown> => (hepsi ??= Promise.all(Object.values(yukleyiciler).map((y) => y())).catch(() => { hepsi = null; }));

// Bekleme bölümün içinde çizilir: kabuğun rota beklemesine düşen ekran şeridiyle birlikte kaybolurdu. Ötekiler açılan bölüm
// geldikten sonra istenir: aynı klasörü iki yerden aynı anda istemek test ortamının modül yükleyicisinde yarım modül döndürüyordu.
function tembel<M>(yukle: () => Promise<M>, sec: (m: M) => ComponentType<EkranOzellikleri>): ComponentType<EkranOzellikleri> {
  const Ekran = lazy(async () => {
    const m = await yukle();
    void hepsiniYukle();
    return { default: sec(m) };
  });
  return (ozellik) => createElement(Suspense, { fallback: createElement(DurumKutusu, { durum: 'yukleniyor' }) }, createElement(Ekran, ozellik));
}

const UretimEmirleri = tembel(yukleyiciler.emirler, (m) => m.UretimEmirleri);
const Stok = tembel(yukleyiciler.emirler, (m) => m.Stok);
const UrunVeRotalar = tembel(yukleyiciler.rotalar, (m) => m.UrunVeRotalar);
const OPERASYON_TIPLERI = '/istasyonlar/operasyon-tipleri';
const OperasyonKatalogu = tembel(yukleyiciler.rotalar, (m) => m.Operasyonlar);
// 4101-2: katalog İstasyonlar > Operasyon tipleri'ndedir; o sayfayı açamayan rol (kalite, proses mühendisi) kataloğu burada görmeye devam eder.
const Operasyonlar: ComponentType<EkranOzellikleri> = (o) => (o.yetki.istasyonSayfasi
  ? createElement(Navigate, { to: OPERASYON_TIPLERI, replace: true })
  : createElement(OperasyonKatalogu, o));
const Sureler = tembel(yukleyiciler.kaynaklar, (m) => m.Sureler);
const Malzemeler = tembel(yukleyiciler.kaynaklar, (m) => m.Malzemeler);
const Kaynaklar = tembel(yukleyiciler.kaynaklar, (m) => m.Kaynaklar);
const Ayarlar = tembel(yukleyiciler.kaynaklar, (m) => m.Ayarlar);
const SartnameTalimat = tembel(yukleyiciler.sartnameler, (m) => m.SartnameTalimat);
const RotaSablonlari = tembel(yukleyiciler.sablonlar, (m) => m.RotaSablonlari);
// Planlanabilirlik ön yüklemeye girmez: yalnız açılınca indirilir, öteki bölümlerin ilk açılışını ağırlaştırmaz.
const Planlanabilirlik = tembel(() => import('./planlanabilirlik/index.tsx'), (m) => m.Planlanabilirlik);

const menu = IKINCI_MENULER.find((m) => m.kok === '/recete-rota');
if (!menu) throw new Error('Reçete ve Rota ikinci menüsü bulunamadı');
type Madde = (typeof menu)['gruplar'][0]['maddeler'][number];

// 4101-2: menüden kalkan ama işlevi henüz sahibinin ekranına taşınmamış bölümler. Menüde görünmez; adresi ve iç bağlantıları (Takımhane,
// Plan kokpiti, rota paneli) çalışır. İşlev taşınınca madde buradan silinir ve adres YONLENENLER'e geçer.
export const GIZLI_SEKMELER = [
  { anahtar: 'ops', baslik: 'Operasyonlar', yol: '/recete-rota/ops', simge: 'edit', islem: 'sayfa.recete-rota' },
  { anahtar: 'stock', baslik: 'Stok', yol: '/recete-rota/stock', simge: 'box', islem: 'sayfa.recete-rota' },
  { anahtar: 'items', baslik: 'Malzemeler', yol: '/recete-rota/items', simge: 'cube', islem: 'sayfa.recete-rota' },
  { anahtar: 'res', baslik: 'Kaynaklar', yol: '/recete-rota/res', simge: 'cpu', islem: 'sayfa.recete-rota' },
  { anahtar: 'planlanabilirlik', baslik: 'Planlanabilirlik', yol: '/recete-rota/planlanabilirlik', simge: 'gauge', islem: 'sayfa.recete-rota' },
  { anahtar: 'ayarlar', baslik: 'Ayarlar', yol: '/recete-rota/ayarlar', simge: 'gear', islem: 'sayfa.recete-rota' },
] as const;

// 4101-2: içeriği başka sayfada olan bölümler; eski adres ve iç bağlantı oraya gider (yer imleri kırılmasın).
export const YONLENENLER = {
  kapanis: '/uretim-emirleri/kapanis',
} as const;
export type YonlenenAnahtar = keyof typeof YONLENENLER;

export type SekmeAnahtari = Madde['anahtar'] | (typeof GIZLI_SEKMELER)[number]['anahtar'];

// Sekme -> ekran ve sahibi parça. Anahtarlar bugünkü çerçevenin sekme kimlikleridir.
export const EKRANLAR: Record<SekmeAnahtari, { ekran: ComponentType<EkranOzellikleri>; parca: 'R1' | 'R2' | 'R3' }> = {
  orders: { ekran: UretimEmirleri, parca: 'R3' },
  stock: { ekran: Stok, parca: 'R3' },
  schema: { ekran: UrunVeRotalar, parca: 'R1' },
  ops: { ekran: Operasyonlar, parca: 'R1' },
  sureler: { ekran: Sureler, parca: 'R2' },
  items: { ekran: Malzemeler, parca: 'R2' },
  res: { ekran: Kaynaklar, parca: 'R2' },
  // Rota modülünün kütüphaneleri (989 a); rota tarafı olduğu için R1'in alanındadır.
  // 2779: planlanabilirlik; Plan kokpitinin "nedeni ölçülemedi" engeli buraya bağlanır (yalnız okur).
  planlanabilirlik: { ekran: Planlanabilirlik, parca: 'R3' },
  sartnameler: { ekran: SartnameTalimat, parca: 'R1' },
  // 3273 a: rota şablonları kütüphanesi (rota tarafı).
  'rota-sablonlari': { ekran: RotaSablonlari, parca: 'R1' },
  ayarlar: { ekran: Ayarlar, parca: 'R2' },
};

export interface YeniSekme {
  anahtar: SekmeAnahtari;
  baslik: string;
  simge: SimgeAdi;
  islem: string;
  yol: string;
}
// Kök adres ilk maddedir (Üretim emirleri). Gizli bölümler menüde yoktur ama adresle açılır.
const maddeler: readonly { anahtar: SekmeAnahtari; baslik: string; simge: string; islem: string; yol: string }[] = [...menu.gruplar[0].maddeler, ...GIZLI_SEKMELER];
export const SEKMELER: readonly YeniSekme[] = maddeler.map((m) => ({
  anahtar: m.anahtar, baslik: m.baslik, simge: m.simge as SimgeAdi, islem: m.islem, yol: m.yol,
}));
// Bölümün ya da yönlenen eski bölümün adresi; bilinmeyen anahtar null.
export const sekmeAdresi = (anahtar: SekmeAnahtari | YonlenenAnahtar): string | null =>
  anahtar in YONLENENLER ? YONLENENLER[anahtar as YonlenenAnahtar] : SEKMELER.find((s) => s.anahtar === anahtar)?.yol ?? null;
// Sondaki `/` aynı adrestir (yönlendirici de öyle eşler).
export const sekmeBul = (adres: string): YeniSekme | undefined => SEKMELER.find((s) => s.yol === adres.replace(/(.)\/+$/, '$1'));
