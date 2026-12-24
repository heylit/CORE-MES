import { lazy, Suspense } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { DurumKutusu } from '../../ortak/arayuz/index.ts';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { PLANLAMA_ANAHTARLARI } from './planlama-menusu.ts';
import { ReceteRotaYeni } from './yeni/ReceteRotaYeni.tsx';
import { SEKMELER, YONLENENLER } from './yeni/sekmeler.ts';
import { EmirAyrintiSayfasi, UretimEmirleriSayfasi } from './UretimEmirleriSayfasi.tsx';
import { SARTNAMELER_YOLU, SOP_YOLU, SopSayfasi, TanimSayfasi, type TalimatYazici } from '../proses/disari.ts';

// Reçete ve Rota maddeleri yeni ekranı açar (541, 527 1 a; eski çerçeve 805 ile kalktı). Planlama plan modülünün sayfasıdır (658 b):
// eski planlama adresleri ve deneme ekranının adresi oraya yönlenir (kayıtlı bağlantılar kırılmasın).
function PlanlamayaYonlen() {
  const { gorunum } = useParams<{ gorunum?: string }>();
  return <Navigate to={gorunum === undefined || gorunum === 'plan' ? '/plan' : `/plan/${gorunum}`} replace />;
}

// 4099: Şartname ve talimatlar Proses menüsündedir; sayfa ve verisi rota tarafında kalır. Eski adres (yer imi, genel arama) yeni adrese düşer.
const ProsesSartnameleri = lazy(async () => ({ default: (await import('./yeni/sartnameler/ProsesSartnameleri.tsx')).ProsesSartnameleri }));
function SartnameSayfasi() {
  return <TanimSayfasi secili="sartnameler"><Suspense fallback={<DurumKutusu durum="yukleniyor" />}><ProsesSartnameleri /></Suspense></TanimSayfasi>;
}
// 4209 A: Parça SOP'si Proses'in sayfasıdır; talimat orada yerinde yazılır. Düzenleyici ve şartnameler rota verisidir, buradan verilir.
const SopTalimati = lazy(async () => ({ default: (await import('./yeni/rotalar/SopTalimati.tsx')).SopTalimati }));
const sopTalimatYazici: TalimatYazici = (o) => <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><SopTalimati {...o} /></Suspense>;
function ParcaSopSayfasi() {
  return <SopSayfasi talimatYazici={sopTalimatYazici} />;
}
// 4210 A: 3D Atölyesi > Talimat; rota verisidir, menü maddesi 3D Atölyesi'ndedir (geometri ile aynı kat, ADR 0006).
const TalimatCalismasi = lazy(async () => ({ default: (await import('./yeni/sahne/TalimatCalismasi.tsx')).TalimatCalismasi }));
function TalimatSayfasi() {
  return <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><TalimatCalismasi /></Suspense>;
}
// 4287: Reçete ve Rota'nın kökü bölüm değildir; Ürün ve rotalar açılır. Üretim emri burada listelenmez: eski emir bağlantısı (`?kayit=<emir>`)
// ve eski açma bağlantısı (`?yeni=1`) Üretim Emirleri'ne gider. Sayı olmayan kayıt emir sayılmaz, liste açılır.
function KokuYonlendir() {
  const [sorgu] = useSearchParams();
  const kayit = sorgu.get('kayit');
  if (kayit !== null) return <Navigate to={/^[1-9]\d{0,9}$/.test(kayit) ? `/uretim-emirleri/${kayit}` : '/uretim-emirleri'} replace />;
  if (sorgu.get('yeni') === '1') return <Navigate to="/uretim-emirleri?yeni=1" replace />;
  const kalan = sorgu.toString();
  return <Navigate to={kalan === '' ? '/recete-rota/schema' : `/recete-rota/schema?${kalan}`} replace />;
}

function SartnamelereYonlen() {
  const { search } = useLocation();
  return <Navigate to={`${SARTNAMELER_YOLU}${search}`} replace />;
}

export const rotalar: ModulRotasi[] = [
  { yol: '/recete-rota', ekran: KokuYonlendir },
  ...SEKMELER.map((s) => ({ yol: s.yol, ekran: ReceteRotaYeni })),
  // 4101-2: menüden kalkan ve içeriği başka sayfada olan bölümlerin eski adresleri.
  ...Object.entries(YONLENENLER).map(([a, hedef]) => ({ yol: `/recete-rota/${a}`, ekran: () => <Navigate to={hedef} replace /> })),
  ...PLANLAMA_ANAHTARLARI.map((a) => ({ yol: `/recete-rota/${a}`, ekran: () => <Navigate to={a === 'plan' ? '/plan' : `/plan/${a}`} replace /> })),
  { yol: SARTNAMELER_YOLU, ekran: SartnameSayfasi },
  { yol: '/proses/sartnameler', ekran: SartnamelereYonlen },
  { yol: SOP_YOLU, ekran: ParcaSopSayfasi },
  { yol: '/geometri/talimat', ekran: TalimatSayfasi },
  { yol: '/recete-rota/sartnameler', ekran: SartnamelereYonlen },
  { yol: '/recete-rota/planlama-yeni', ekran: PlanlamayaYonlen },
  { yol: '/recete-rota/planlama-yeni/:gorunum', ekran: PlanlamayaYonlen },
  // Üretim Emirleri'nin liste ve ayrıntı adresleri (3003 a): ekran o modülün, açma ve işlemler buradan verilir (UretimEmirleriSayfasi).
  { yol: '/uretim-emirleri', ekran: UretimEmirleriSayfasi },
  { yol: '/uretim-emirleri/:id', ekran: EmirAyrintiSayfasi },
];
