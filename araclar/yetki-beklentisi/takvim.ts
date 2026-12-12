import type { RolParcasi } from './tur.ts';

// Takvim (`takvim`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 4426 a, b: Planlama ve Proje ile Planlama Müdürü görür; her kaynak kendi modülünün okuma işlemiyle süzülür (takvim yeni veri açmaz).
export const TAKVIM: RolParcasi = {
  planlama_muduru: ['sayfa.takvim', 'takvim.oku'],
  planlama_proje: ['sayfa.takvim', 'takvim.oku'],
};
