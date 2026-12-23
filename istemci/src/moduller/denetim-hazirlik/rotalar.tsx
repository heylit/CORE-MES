import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { DenetimYeni } from './yeni/DenetimYeni.tsx';

// Menünün kökü (`/denetim-hazirlik`) yönlenmeden Eksikler'i açar; görünümler `/denetim-hazirlik/yeni/<görünüm>` adresindedir, `/yeni`
// Eksikler'e döner (4881). Üç yol aynı ekrandır: aralarında geçişte ekran yeniden yüklenmez.
export const rotalar: ModulRotasi[] = [
  { yol: '/denetim-hazirlik', ekran: DenetimYeni },
  { yol: '/denetim-hazirlik/yeni', ekran: DenetimYeni },
  { yol: '/denetim-hazirlik/yeni/:gorunum', ekran: DenetimYeni },
];
