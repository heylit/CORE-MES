import { Navigate, useLocation } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import {
  DisOperasyonlarSayfasi, KokSayfasi, MalzemelerSayfasi, OnaylarSayfasi, RaporlarSayfasi, SiparislerSayfasi, TaleplerSayfasi, TedarikcilerSayfasi, TekliflerSayfasi,
} from './SatinAlma.tsx';
import { GitmeyenBelgeler } from '../logo/disari.ts';
import { TalepLogodanAl } from './ekran/TalepLogodanAl.tsx';

// 3906 b: menüden kalkan sayfaların eski adresleri (bildirim, başka modülün bağlantısı, yer imi) yeni sekmeye gider; adresteki
// öteki parametreler (Analiz'in alt sekmesi gibi) korunur.
function yonlendir(yol: string, bolum: string) {
  return function EskiAdres() {
    const { search, hash } = useLocation();
    const y = new URLSearchParams(search);
    y.set('bolum', bolum);
    return <Navigate replace to={{ pathname: yol, search: `?${y.toString()}`, hash }} />;
  };
}
// 4414: Taleplerim ayrı sayfa değil; eski adres (Ctrl K, termin takibi, üretim emri, yer imi) Talepler'e gider, adres ve taslak korunur.
function TaleplerimAdresi() {
  const { search, hash, state } = useLocation();
  return <Navigate replace to={{ pathname: '/satin-alma/talepler', search, hash }} state={state} />;
}
export const ESKI_ADRESLER: Record<string, string> = {
  '/satin-alma/tedarik-terminleri': '/satin-alma/siparisler',
  '/satin-alma/kg-fiyatlari': '/satin-alma/malzemeler?bolum=kg',
  '/satin-alma/analiz': '/satin-alma/raporlar?bolum=analiz',
};

// İkinci menüdeki her maddenin rotası (şartname: testle denetlenir).
export const rotalar: ModulRotasi[] = [
  { yol: '/satin-alma', ekran: KokSayfasi },
  { yol: '/satin-alma/talepler', ekran: TaleplerSayfasi },
  { yol: '/satin-alma/talepler/logodan-al', ekran: TalepLogodanAl },
  { yol: '/satin-alma/teklifler', ekran: TekliflerSayfasi },
  { yol: '/satin-alma/onaylar', ekran: OnaylarSayfasi },
  { yol: '/satin-alma/dis-operasyonlar', ekran: DisOperasyonlarSayfasi },
  { yol: '/satin-alma/logoya-gitmeyen', ekran: () => <GitmeyenBelgeler /> },
  { yol: '/satin-alma/malzemeler', ekran: MalzemelerSayfasi },
  { yol: '/satin-alma/tedarikciler', ekran: TedarikcilerSayfasi },
  { yol: '/satin-alma/siparisler', ekran: SiparislerSayfasi },
  { yol: '/satin-alma/raporlar', ekran: RaporlarSayfasi },
  ...Object.entries(ESKI_ADRESLER).map(([eski, yeni]) => {
    const [yol, sorgu] = yeni.split('?') as [string, string];
    return { yol: eski, ekran: yonlendir(yol, new URLSearchParams(sorgu).get('bolum')!) };
  }),
  { yol: '/taleplerim', ekran: TaleplerimAdresi },
  // 4513: sayfa.tedarikci-degerlendirme adresi Tedarikçiler'in Değerlendirme sekmesidir.
  { yol: '/tedarikci-degerlendirme', ekran: () => <Navigate replace to="/satin-alma/tedarikciler?sekme=degerlendirme" /> },
];
