import { Navigate, useLocation } from 'react-router-dom';
import { RAPORLAR_YOLU, type RaporSekmesi } from './Raporlar.tsx';

// Eski rapor adresi (`/plan/plan-sagligi?x=1`) Raporlar'ın sekmesine yönlenir; adresteki öteki sorgu korunur.
export function eskiRapor(sekme: RaporSekmesi) {
  return function EskiRapor() {
    const { search, hash } = useLocation();
    const q = new URLSearchParams(search);
    q.set('bolum', sekme);
    return <Navigate to={`${RAPORLAR_YOLU}?${q.toString()}${hash}`} replace />;
  };
}
