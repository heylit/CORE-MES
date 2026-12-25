import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { Navigate, useLocation } from 'react-router-dom';
import { EtiketBas } from './EtiketBas.tsx';
import { YaziciSayfasi } from './Yazicilar.tsx';

// Eski adresler (yer imi, başka modülün düğmesi) seçimiyle tek sayfaya taşınır.
const Tasi = ({ basilan = false }: { basilan?: boolean }) => {
  const a = new URLSearchParams(useLocation().search);
  if (basilan) a.set('liste', 'basilan');
  const s = a.toString();
  return <Navigate replace to={`/etiket-merkezi${s === '' ? '' : `?${s}`}`} />;
};
const Yazicilara = () => <Navigate replace to="/etiket-merkezi/yazicilar" />;

export const rotalar: ModulRotasi[] = [
  { yol: '/etiket-merkezi', ekran: EtiketBas },
  { yol: '/etiket-merkezi/yazicilar', ekran: YaziciSayfasi },
  { yol: '/etiket-merkezi/bas', ekran: () => <Tasi /> },
  { yol: '/etiket-merkezi/etiketler', ekran: () => <Tasi /> },
  { yol: '/etiket-merkezi/baskilar', ekran: () => <Tasi basilan /> },
  { yol: '/etiket-merkezi/otomatik', ekran: Yazicilara },
  { yol: '/etiket-merkezi/sablonlar', ekran: Yazicilara },
  { yol: '/etiket-merkezi/deneme', ekran: Yazicilara },
];
