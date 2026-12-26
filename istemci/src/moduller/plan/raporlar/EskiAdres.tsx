import { Navigate, useLocation } from 'react-router-dom';
import { KOK, type AyarYeri } from '../planlama/gorunumler.ts';

// Eski rapor ve motor ayarı adresleri Ayarlar ve raporlar'daki yerine yönlenir; adresin öteki sorgusu ve # bölümü korunur.
export function eskiAdres(yer: AyarYeri) {
  return function EskiAdres() {
    const { search, hash } = useLocation(); const q = new URLSearchParams(search);
    q.delete('bolum'); q.set('yer', yer);
    return <Navigate to={`${KOK}/ayarlar?${q.toString()}${hash}`} replace />;
  };
}
