import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { Araclar } from './Araclar.tsx';
import { KontrolMaddeleri } from './KontrolMaddeleri.tsx';
import { Noktalar } from './Noktalar.tsx';
import { SevkiyatPlani } from './SevkiyatPlani.tsx';
import { TekRota } from './TekRota.tsx';
import { TumIsler } from './TumIsler.tsx';
import { Yukleme } from './Yukleme.tsx';

// Hepsi /sevkiyat sayfasının alt yollarıdır: sayfayı gören kullanıcıya açılır.
export const rotalar: ModulRotasi[] = [
  { yol: '/sevkiyat', ekran: SevkiyatPlani },
  { yol: '/sevkiyat/tum-isler', ekran: TumIsler },
  { yol: '/sevkiyat/yukleme', ekran: Yukleme },
  { yol: '/sevkiyat/tek-rota', ekran: TekRota },
  { yol: '/sevkiyat/noktalar', ekran: Noktalar },
  { yol: '/sevkiyat/araclar', ekran: Araclar },
  { yol: '/sevkiyat/kontrol-listesi', ekran: KontrolMaddeleri },
];
