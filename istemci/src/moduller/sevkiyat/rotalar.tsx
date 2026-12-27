import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { Araclar } from './Araclar.tsx';
import { KontrolMaddeleri } from './KontrolMaddeleri.tsx';
import { Noktalar } from './Noktalar.tsx';
import { SevkiyatGirisi } from './SevkiyatGirisi.tsx';
import { SevkiyatIsleri } from './SevkiyatIsleri.tsx';
import { SevkiyatPlani } from './SevkiyatPlani.tsx';
import { TekRota } from './TekRota.tsx';
import { Yukleme } from './Yukleme.tsx';

// Hepsi /sevkiyat sayfasının alt yollarıdır: sayfayı gören kullanıcıya açılır.
export const rotalar: ModulRotasi[] = [
  { yol: '/sevkiyat', ekran: SevkiyatGirisi },
  { yol: '/sevkiyat/tum-isler', ekran: SevkiyatIsleri },
  { yol: '/sevkiyat/hafta', ekran: SevkiyatPlani },
  { yol: '/sevkiyat/yukleme', ekran: Yukleme },
  { yol: '/sevkiyat/tek-rota', ekran: TekRota },
  { yol: '/sevkiyat/noktalar', ekran: Noktalar },
  { yol: '/sevkiyat/araclar', ekran: Araclar },
  { yol: '/sevkiyat/kontrol-listesi', ekran: KontrolMaddeleri },
];
