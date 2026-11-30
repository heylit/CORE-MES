import type { RolParcasi } from './tur.ts';

// Terminal (`terminal`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const TERMINAL: RolParcasi = {
  depo: ['terminal.uret'],
  genel_mudur: ['sayfa.terminal', 'terminal.uret'],
  genel_mudur_yardimcisi: ['sayfa.terminal', 'terminal.uret'],
  kalite: ['sayfa.terminal', 'terminal.uret'],
  mudur: ['sayfa.terminal', 'terminal.uret'],
  operator: ['sayfa.terminal', 'terminal.uret'],
  planlama_muduru: ['sayfa.terminal'],
  planlama_proje: ['sayfa.terminal'],
  uretim_muduru: ['sayfa.terminal', 'terminal.uret'],
  vardiya_sorumlusu: ['sayfa.terminal', 'terminal.uret'],
};
