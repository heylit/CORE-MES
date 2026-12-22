import { Navigate } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { ImzaYetkileri } from './ImzaYetkileri.tsx';

export const rotalar: ModulRotasi[] = [
  { yol: '/onaylar/imza-yetkileri', ekran: ImzaYetkileri },
  // sayfa.imza-yetkileri işleminin kısa adresi; sayfa Onaylar ve Vekaletler'in maddesidir.
  { yol: '/imza-yetkileri', ekran: () => <Navigate replace to="/onaylar/imza-yetkileri" /> },
];
