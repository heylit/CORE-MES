import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { KayitSayfasi } from './FormDoldur.tsx';
import { FormListesi, FormSayfasi, KayitListesi } from './Formlar.tsx';

export const rotalar: ModulRotasi[] = [
  { yol: '/formlar', ekran: FormListesi },
  { yol: '/formlar/kayitlar', ekran: KayitListesi },
  { yol: '/formlar/kayitlar/:id', ekran: KayitSayfasi },
  { yol: '/formlar/:id', ekran: FormSayfasi },
];
