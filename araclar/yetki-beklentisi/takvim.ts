import type { RolParcasi } from './tur.ts';

// Takvim (`takvim`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 4426 a: Planlama ve Proje görür; her kaynak kendi modülünün okuma işlemiyle süzülür (takvim yeni veri açmaz).
export const TAKVIM: RolParcasi = {
  planlama_proje: ['sayfa.takvim', 'takvim.oku'],
};
