import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { Personel } from './Personel.tsx';
import { Raci } from './Raci.tsx';
import { SistemYetkileri } from './SistemYetkileri.tsx';

export const rotalar: ModulRotasi[] = [{ yol: '/personel', ekran: Personel }, { yol: '/personel/raci', ekran: Raci },
  { yol: '/personel/sistem-yetkileri', ekran: SistemYetkileri }];
