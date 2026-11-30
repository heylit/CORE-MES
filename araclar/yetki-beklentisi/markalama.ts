import type { RolParcasi } from './tur.ts';

// Markalama (`markalama`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const MARKALAMA: RolParcasi = {
  markalama_gorevlisi: ['markalama.seri-ver', 'markalama.tanim-yaz', 'sayfa.markalama'],
};
