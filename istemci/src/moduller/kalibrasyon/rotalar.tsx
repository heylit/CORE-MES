import { Navigate, useLocation } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { ALETLER_YOLU, TURLER_YOLU } from './yollar.ts';

// Ölçü aletleri Kalite Merkezi'ndedir (5679); bildirimdeki, takvimdeki ve yer imindeki eski adres aynı aleti ve formu orada açar.
function EskiAdres({ yeni }: { yeni: string }) {
  const { search } = useLocation();
  return <Navigate to={`${yeni}${search}`} replace />;
}

export const rotalar: ModulRotasi[] = [
  { yol: '/kalibrasyon', ekran: () => <EskiAdres yeni={ALETLER_YOLU} /> },
  { yol: '/kalibrasyon/turler', ekran: () => <EskiAdres yeni={TURLER_YOLU} /> },
];
