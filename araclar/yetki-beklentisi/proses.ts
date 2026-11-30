import type { RolParcasi } from './tur.ts';

// Proses (`proses`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const PROSES: RolParcasi = {
  kalite: ['proses.oku', 'proses.pfmea-yaz', 'sayfa.proses'],
  mudur: ['proses.oku', 'sayfa.proses'],
  planlama_proje: ['proses.oku', 'sayfa.proses'],
  proses_muhendisi: ['proses.oku', 'proses.nc-yaz', 'proses.pfmea-yaz', 'sayfa.proses'],
  uretim_muduru: ['proses.oku', 'proses.pfmea-yaz', 'proses.nc-yaz', 'proses.nc-onayla', 'sayfa.proses'],
};
