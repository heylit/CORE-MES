import type { RolParcasi } from './tur.ts';

// Planlama (`plan`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const PLAN: RolParcasi = {
  bakim: ['plan.oku'],
  cam: ['plan.oku'],
  genel_mudur: [
    'plan.bedel-ayari', 'plan.canliya-al', 'plan.kilitle', 'plan.motor-ayari', 'plan.oku', 'plan.planlama-oku', 'plan.studyo', 'plan.yaz',
    'sayfa.plan',
  ],
  genel_mudur_yardimcisi: [
    'plan.bedel-ayari', 'plan.canliya-al', 'plan.kilitle', 'plan.motor-ayari', 'plan.oku', 'plan.planlama-oku', 'plan.studyo', 'plan.yaz',
    'sayfa.plan',
  ],
  kalite: ['plan.oku'],
  mudur: [
    'plan.bedel-ayari', 'plan.canliya-al', 'plan.kilitle', 'plan.motor-ayari', 'plan.oku', 'plan.planlama-oku', 'plan.studyo', 'plan.yaz',
    'sayfa.plan',
  ],
  planlama_muduru: [
    'plan.canliya-al', 'plan.kilitle', 'plan.motor-ayari', 'plan.oku', 'plan.planlama-oku', 'plan.sistem-ayari', 'plan.studyo', 'plan.yaz',
    'sayfa.plan',
  ],
  planlama_proje: ['plan.canliya-al', 'plan.kilitle', 'plan.motor-ayari', 'plan.oku', 'plan.planlama-oku', 'plan.studyo', 'plan.yaz', 'sayfa.plan'],
  proses_muhendisi: ['plan.oku'],
  uretim_muduru: ['plan.oku', 'plan.planlama-oku', 'sayfa.plan'],
  vardiya_sorumlusu: ['plan.oku'],
};
