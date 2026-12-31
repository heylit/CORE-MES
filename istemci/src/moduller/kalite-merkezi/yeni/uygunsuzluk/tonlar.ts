import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import type { Asama } from './asama.ts';

export const ASAMA_TONU: Readonly<Record<Asama, RozetTonu>> = { karar: 'uyari', musteri: 'bilgi', dof: 'bilgi', kapanis: 'uyari', kapali: 'tamam' };
