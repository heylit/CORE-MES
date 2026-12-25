import { dirtyUsage, state } from './cekirdek.ts';

// Eskiden "Örnek verileri yükle" ile yazılmış kayıtlar `demo: 1` taşır: sunucuya takım olayı olarak gitmez, buradan yalnız onlar silinir.
export function clearDemo(): void {
  Object.keys(state.wear).forEach((mid) => {
    const W0 = state.wear[mid]!;
    Object.keys(W0).forEach((p) => { if (W0[p]!.demo) delete W0[p]; });
  });
  Object.keys(state.inv).forEach((k) => { if (state.inv[k]!.demo) delete state.inv[k]; });
  state.lifeDemo = 'cleared';
  dirtyUsage();
}
