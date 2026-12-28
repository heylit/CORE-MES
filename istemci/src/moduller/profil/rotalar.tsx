import { Navigate } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { GeriBildirimKategorileri } from './GeriBildirimKategorileri.tsx';
import { GeriBildirimMerkezi } from './GeriBildirimMerkezi.tsx';
import { GeriBildirimOzeti } from './GeriBildirimOzeti.tsx';
import { EskiMiniPano } from './EskiMiniPano.tsx';
import { Profil } from './Profil.tsx';
import { TANITIM_YOLU, Tanitim } from './Tanitim.tsx';

function EskiGelenler() {
  return <Navigate to="/geri-bildirim" replace />;
}

// Profilim her rolün menü sayfasıdır (sayfa.profil, 2192-4 b); veri yetkisi uçlardadır, her hesap yalnız kendi profilini görür.
// Geri Bildirim Merkezi menü sayfasıdır (kart 2192); ikinci menüdeki her maddenin rotası vardır. Eski "gelenler" adresi oraya gider.
export const rotalar: ModulRotasi[] = [
  { yol: '/profil', ekran: Profil },
  { yol: '/profil/gelenler', ekran: EskiGelenler },
  { yol: '/profil/mini-pano', ekran: EskiMiniPano },
  // Tanıtım (3535 a): konu listesi ve seçilen konunun anlatımı; konu adreste (?konu=) durur. Profilim'in altındadır; konular kişinin yetkisiyle süzülür,
  // ayrı sayfa yetkisi istemez (her menü sayfası kendi sayfa.<yol> işlemini ister). Hesap menüsündeki Tanıtım maddesi açar.
  { yol: TANITIM_YOLU, ekran: Tanitim },
  { yol: '/geri-bildirim', ekran: GeriBildirimMerkezi },
  { yol: '/geri-bildirim/ozet', ekran: GeriBildirimOzeti },
  { yol: '/geri-bildirim/kategoriler', ekran: GeriBildirimKategorileri },
];
