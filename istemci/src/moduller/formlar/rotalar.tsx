import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { FormListesi, FormSayfasi } from './Formlar.tsx';

export const rotalar: ModulRotasi[] = [
  { yol: '/formlar', ekran: FormListesi },
  { yol: '/formlar/:id', ekran: FormSayfasi },
];
