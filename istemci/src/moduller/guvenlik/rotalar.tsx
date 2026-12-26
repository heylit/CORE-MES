import { Navigate, useLocation } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { MerkezDurum } from './Merkez.tsx';
import { LogoGitmeyenSayfasi, SmartesGitmeyenSayfasi } from './MerkezBolumleri.tsx';
import {
  BakimBaglantilar, BakimDisBaglantilar, BakimGunluk, BakimKapanmalar, BakimKurulumlar, PerformansAcilmayan, PerformansEkranlar, PerformansOlculer, PerformansSuAn, PerformansUclar,
  PerformansVeritabani, PerformansYuk, SistemAlarmlar, SistemBakim, SistemGirisler, SistemGuvenlik, SistemKoruma, SistemKurallar, SistemOturumlar, SistemReddedilen, SistemSorunlar,
  SistemTestler, SistemYoneticiIslemleri,
} from './Sayfalar.tsx';

function EskiAdres({ yeni }: { yeni: string }) {
  const { search } = useLocation();
  return <Navigate to={`${yeni}${search}`} replace />;
}

// 5110'dan önceki adresler: gönderilmiş bildirim bağlantıları ve yer imleri doğru bölüme gider.
const ESKI_ADRESLER: Readonly<Record<`/guvenlik${string}`, string>> = {
  '/guvenlik': '/sistem', '/guvenlik/baglantilar': '/sistem/bakim/baglantilar',
  '/guvenlik/alarmlar': '/sistem/guvenlik/alarmlar', '/guvenlik/girisler': '/sistem/guvenlik/girisler', '/guvenlik/oturumlar': '/sistem/guvenlik/oturumlar',
  '/guvenlik/reddedilen': '/sistem/guvenlik/reddedilen', '/guvenlik/koruma': '/sistem/guvenlik/koruma', '/guvenlik/kurallar': '/sistem/guvenlik/kurallar',
  '/guvenlik/yonetici-islemleri': '/sistem/guvenlik/yonetici-islemleri',
};

// /sistem altındaki her yol paylasilan/sayfalar/guvenlik.ts ikinci menüsünün bir maddesi ya da bölümüdür.
export const rotalar: ModulRotasi[] = [
  { yol: '/sistem', ekran: MerkezDurum },
  { yol: '/sistem/sorunlar', ekran: SistemSorunlar },
  { yol: '/sistem/testler', ekran: SistemTestler },
  { yol: '/sistem/performans', ekran: PerformansEkranlar },
  { yol: '/sistem/performans/uclar', ekran: PerformansUclar },
  { yol: '/sistem/performans/yuk', ekran: PerformansYuk },
  { yol: '/sistem/performans/su-an', ekran: PerformansSuAn },
  { yol: '/sistem/performans/veritabani', ekran: PerformansVeritabani },
  { yol: '/sistem/performans/olculer', ekran: PerformansOlculer },
  { yol: '/sistem/performans/acilmayan', ekran: PerformansAcilmayan },
  { yol: '/sistem/guvenlik', ekran: SistemGuvenlik },
  { yol: '/sistem/guvenlik/alarmlar', ekran: SistemAlarmlar },
  { yol: '/sistem/guvenlik/girisler', ekran: SistemGirisler },
  { yol: '/sistem/guvenlik/oturumlar', ekran: SistemOturumlar },
  { yol: '/sistem/guvenlik/reddedilen', ekran: SistemReddedilen },
  { yol: '/sistem/guvenlik/koruma', ekran: SistemKoruma },
  { yol: '/sistem/guvenlik/kurallar', ekran: SistemKurallar },
  { yol: '/sistem/guvenlik/yonetici-islemleri', ekran: SistemYoneticiIslemleri },
  { yol: '/sistem/bakim', ekran: SistemBakim },
  { yol: '/sistem/bakim/kurulumlar', ekran: BakimKurulumlar },
  { yol: '/sistem/bakim/kapanmalar', ekran: BakimKapanmalar },
  { yol: '/sistem/bakim/dis-baglantilar', ekran: BakimDisBaglantilar },
  { yol: '/sistem/bakim/baglantilar', ekran: BakimBaglantilar },
  { yol: '/sistem/bakim/gunluk', ekran: BakimGunluk },
  ...Object.entries(ESKI_ADRESLER).map(([yol, yeni]) => ({ yol: yol as `/${string}`, ekran: () => <EskiAdres yeni={yeni} /> })),
  // 3737 a: Logo ve SmartES sayfasının Gitmeyen maddesi; ekran bu modülün, menü o sayfanındır.
  { yol: '/logo/gitmeyen', ekran: LogoGitmeyenSayfasi },
  { yol: '/smartes/gitmeyen', ekran: SmartesGitmeyenSayfasi },
];
