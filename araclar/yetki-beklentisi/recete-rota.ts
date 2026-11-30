import type { RolParcasi } from './tur.ts';

// Reçete ve rota motoru (`recete-rota`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const RECETE_ROTA: RolParcasi = {
  cam: ['recete-rota.oku', 'sayfa.recete-rota'],
  genel_mudur: ['recete-rota.oku', 'recete-rota.yaz', 'sayfa.recete-rota'],
  genel_mudur_yardimcisi: ['recete-rota.oku', 'recete-rota.yaz', 'sayfa.recete-rota'],
  kalite: ['recete-rota.oku', 'sayfa.recete-rota'],
  mudur: ['recete-rota.oku', 'recete-rota.yaz', 'sayfa.recete-rota'],
  planlama_muduru: ['recete-rota.oku', 'recete-rota.yaz', 'sayfa.recete-rota'],
  planlama_proje: ['recete-rota.oku', 'recete-rota.yaz', 'sayfa.recete-rota'],
  proses_muhendisi: ['recete-rota.oku', 'sayfa.recete-rota'],
  uretim_muduru: ['recete-rota.oku', 'sayfa.recete-rota'],
};
