import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { PLAN_ANALIZI_YOLU } from './analiz/PlanAnalizi.tsx';
import { MRP_YOLU, MrpYonlendirme } from './mrp/MrpYonlendirme.tsx';
import { PLAN_SAGLIGI_YOLU } from './plan-sagligi/PlanSagligi.tsx';
import { PLANLAMA_ROTALARI } from './planlama/yollar.ts';
import { eskiAdres } from './raporlar/EskiAdres.tsx';
import { VERI_SAGLIGI_YOLU } from './veri-sagligi/VeriSagligi.tsx';

export const rotalar: ModulRotasi[] = [
  { yol: VERI_SAGLIGI_YOLU, ekran: eskiAdres('eksik') },
  { yol: PLAN_SAGLIGI_YOLU, ekran: eskiAdres('saglik') },
  { yol: PLAN_ANALIZI_YOLU, ekran: eskiAdres('analiz') },
  { yol: MRP_YOLU, ekran: MrpYonlendirme },
  { yol: '/plan/motor-ayarlari', ekran: eskiAdres('motor') },
  ...PLANLAMA_ROTALARI,
];
