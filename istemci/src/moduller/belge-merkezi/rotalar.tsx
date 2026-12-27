import { Navigate, useLocation } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { BelgeSayfasi } from './BelgeSayfasi.tsx';
import { Belgeler } from './Belgeler.tsx';
import { PdfDuzenleyici } from './duzenle/PdfDuzenleyici.tsx';
import { ESKI_YOLLAR, LISTE_YOLU, tekListeAdresi } from './liste-adresi.ts';

function EskiAdres() {
  const { pathname, search } = useLocation();
  return <Navigate to={tekListeAdresi(pathname, search)} replace />;
}
// Eski listenin kullanım süzgeci aynı adresteydi (`/cizimler?kullanim=kalite`).
function BelgeListesi() {
  return new URLSearchParams(useLocation().search).has('kullanim') ? <EskiAdres /> : <Belgeler />;
}

export const rotalar: ModulRotasi[] = [
  { yol: LISTE_YOLU, ekran: BelgeListesi },
  // Türler ayrı sayfa değildir (5361); yer imi ve eski bildirim aynı listeyi süzgeciyle açar.
  ...ESKI_YOLLAR.map((yol) => ({ yol, ekran: EskiAdres })),
  { yol: '/cizimler/belge/:id', ekran: BelgeSayfasi },
  { yol: '/cizimler/belge/:id/duzenle/:revizyonId', ekran: PdfDuzenleyici },
];
