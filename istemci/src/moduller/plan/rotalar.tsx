import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { PLAN_ANALIZI_YOLU } from './analiz/PlanAnalizi.tsx';
import { MOTOR_AYARLARI_YOLU, MotorAyarlariYonlendirme } from './motor-ayarlari/MotorAyarlari.tsx';
import { MRP_YOLU, MrpYonlendirme } from './mrp/MrpYonlendirme.tsx';
import { PLAN_SAGLIGI_YOLU } from './plan-sagligi/PlanSagligi.tsx';
import { PLANLAMA_ROTALARI } from './planlama/yollar.ts';
import { eskiRapor } from './raporlar/EskiRapor.tsx';
import { RAPORLAR_YOLU, Raporlar } from './raporlar/Raporlar.tsx';
import { VERI_SAGLIGI_YOLU } from './veri-sagligi/VeriSagligi.tsx';

export const rotalar: ModulRotasi[] = [
  { yol: RAPORLAR_YOLU, ekran: Raporlar },
  { yol: VERI_SAGLIGI_YOLU, ekran: eskiRapor('veri-sagligi') },
  { yol: PLAN_SAGLIGI_YOLU, ekran: eskiRapor('plan-sagligi') },
  { yol: PLAN_ANALIZI_YOLU, ekran: eskiRapor('analiz') },
  { yol: MRP_YOLU, ekran: MrpYonlendirme },
  { yol: MOTOR_AYARLARI_YOLU, ekran: MotorAyarlariYonlendirme },
  ...PLANLAMA_ROTALARI,
];
