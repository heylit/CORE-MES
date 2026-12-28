import { useEffect } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Kart } from '../../ortak/arayuz/index.ts';

// Widget'lardan önceki mini pano bu adresi küçük ara pencerede açıyordu. Sürüm değişirken açık kalmış ara pencere kendini kapatır,
// tarayıcı izin vermezse Ana sayfaya bağlantı kalır; adresi başka yerden açan Ana sayfaya gider.
const ESKI_PENCERE_ADI = 'tmi-mini-pano';

export function EskiMiniPano() {
  const eskiPencere = window.name === ESKI_PENCERE_ADI;
  useEffect(() => { if (eskiPencere) window.close(); }, [eskiPencere]);
  if (!eskiPencere) return <Navigate to="/" replace />;
  return (
    <Kart baslik="Mini pano widget paneline taşındı" simge="grid">
      <p className="tc-profil-soluk">Bu pencereyi kapatabilirsiniz. Widget panelindeki “Masaüstüne al” düğmesi aynı işi tek basışla yapar.</p>
      <Link to="/">Ana sayfa</Link>
    </Kart>
  );
}
