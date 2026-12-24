import { Navigate, useLocation } from 'react-router-dom';
import type { BelgeTuru } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { BelgeSayfasi } from './BelgeSayfasi.tsx';
import { Belgeler, DigerBelgeler } from './Belgeler.tsx';
import { DIGER_TURLER, belgeListesiYolu } from './gosterim.ts';
import { PdfDuzenleyici } from './duzenle/PdfDuzenleyici.tsx';

function EskiTurAdresi({ tur }: { tur: BelgeTuru }) {
  const arama = new URLSearchParams(useLocation().search);
  const [yol, sorgu] = belgeListesiYolu(tur).split('?');
  for (const [ad, deger] of new URLSearchParams(sorgu)) arama.set(ad, deger);
  return <Navigate to={`${yol}?${arama.toString()}`} replace />;
}

// Her ikinci menü adresi kendi bölümüdür (paylasilan/sayfalar/belge-merkezi.ts).
export const rotalar: ModulRotasi[] = [
  { yol: '/cizimler', ekran: () => <Belgeler /> },
  { yol: '/cizimler/teknik-resim', ekran: () => <Belgeler tur="teknik-resim" /> },
  { yol: '/cizimler/3b-model', ekran: () => <Belgeler tur="3b-model" /> },
  { yol: '/cizimler/fotograf', ekran: () => <Belgeler tur="fotograf" /> },
  { yol: '/cizimler/digerleri', ekran: DigerBelgeler },
  // Eski tür adresleri (yer imi, bildirim) sekmesine gider.
  ...DIGER_TURLER.map((t) => ({ yol: `/cizimler/${t}`, ekran: () => <EskiTurAdresi tur={t} /> })),
  { yol: '/cizimler/arsiv', ekran: () => <Belgeler arsiv /> },
  { yol: '/cizimler/belge/:id', ekran: BelgeSayfasi },
  { yol: '/cizimler/belge/:id/duzenle/:revizyonId', ekran: PdfDuzenleyici },
];
