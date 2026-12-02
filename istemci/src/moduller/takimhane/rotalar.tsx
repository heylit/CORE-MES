import { Navigate } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { AparatSayfasi } from './Aparat.tsx';
import { ReferansKutuphane } from './ReferansKutuphane.tsx';
import { EmirTakimlariSayfasi, TakimhaneGenel } from './Ekranlar.tsx';
import { YerlesimSayfasi } from './Yerlesim.tsx';

// Çıkış ve iade, açılış ve sayım ayrı sayfa değil (4090-2): Envanter'de satırdan ve pencereden yapılır; eski adres Envanter'e döner.
function Envantere() {
  return <Navigate to="/takimhane" replace />;
}

// /takimhane (sayfa.takimhane): Envanter, yerleşim, takım kütüphanesi (referans), aparat, emir takımları (ikinci menü paylasilan/sayfalar/takimhane.ts).
export const rotalar: ModulRotasi[] = [
  { yol: '/takimhane', ekran: TakimhaneGenel },
  { yol: '/takimhane/yerlesim', ekran: YerlesimSayfasi },
  { yol: '/takimhane/kutuphane', ekran: ReferansKutuphane },
  { yol: '/takimhane/aparat', ekran: AparatSayfasi },
  { yol: '/takimhane/emirler', ekran: EmirTakimlariSayfasi },
  { yol: '/takimhane/cikis-iade', ekran: Envantere },
  { yol: '/takimhane/baslangic', ekran: Envantere },
];
