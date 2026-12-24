import { Navigate, useLocation } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { KesmeDegerleriSayfasi } from './KesmeDegerleriSayfasi.tsx';
import { NcSayfasi } from './NcSayfasi.tsx';
import { OnRotaSayfasi } from './OnRotaSayfasi.tsx';
import { OperasyonKurallariSayfasi } from './OperasyonKurallariSayfasi.tsx';
import { ParcaDosyasi } from './ParcaDosyasi.tsx';
import { PfmeaSayfasi } from './PfmeaSayfasi.tsx';
import { PfmeaYazdir } from './PfmeaYazdir.tsx';
import { ProsesPanosu } from './ProsesPanosu.tsx';
import { TanimSayfasi } from './TanimSayfasi.tsx';
import { KESME_DEGERLERI_YOLU, NC_YOLU, ON_ROTA_YOLU, OPERASYON_KURALLARI_YOLU, PANO_YOLU, PARCA_DOSYASI_YOLU, PFMEA_YAZDIR_YOLU, PFMEA_YOLU } from './yollar.ts';

// Parça dosyası 3923-1'e kadar kökteydi: parçalı eski adres (yer imi) parça dosyasına düşer, parçasız kök panoyu açar.
function Kok() {
  const { search } = useLocation();
  return new URLSearchParams(search).has('malzemeNo') ? <Navigate to={`${PARCA_DOSYASI_YOLU}${search}`} replace /> : <ProsesPanosu />;
}

// Parça SOP'si (SOP_YOLU) Reçete ve Rota'nın rotalarındadır: talimat düzenleyicisini o verir (4209 A).
export const rotalar: ModulRotasi[] = [
  { yol: PANO_YOLU, ekran: Kok },
  { yol: PARCA_DOSYASI_YOLU, ekran: ParcaDosyasi },
  { yol: PFMEA_YOLU, ekran: PfmeaSayfasi },
  { yol: PFMEA_YAZDIR_YOLU, ekran: PfmeaYazdir },
  { yol: NC_YOLU, ekran: NcSayfasi },
  { yol: ON_ROTA_YOLU, ekran: OnRotaSayfasi },
  { yol: OPERASYON_KURALLARI_YOLU, ekran: () => <TanimSayfasi secili="kurallar"><OperasyonKurallariSayfasi /></TanimSayfasi> },
  { yol: KESME_DEGERLERI_YOLU, ekran: () => <TanimSayfasi secili="kesme"><KesmeDegerleriSayfasi /></TanimSayfasi> },
  // Tanımlar tek maddede toplanmadan önceki adresler (yer imi).
  { yol: '/proses/operasyon-kurallari', ekran: () => <Navigate to={OPERASYON_KURALLARI_YOLU} replace /> },
  { yol: '/proses/kesme-degerleri', ekran: () => <Navigate to={KESME_DEGERLERI_YOLU} replace /> },
];
