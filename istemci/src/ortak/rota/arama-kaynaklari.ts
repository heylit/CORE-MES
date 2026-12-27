import { acikModulDosyalari } from '#paylasilan/sayfalar.ts';
import { aramaKaynaklariniTopla, type AramaKaynagi } from './arama-yeri.ts';

// Listeyi uygulama verir (App.tsx); ortak parçalar `arama-yeri.ts`'yi kullanır: kaynak modülün ekranlarını tanır, ortak parça buradan
// ithal ederse ithal döngüsü olur.
export const aramaKaynaklari: readonly AramaKaynagi[] = aramaKaynaklariniTopla(
  acikModulDosyalari(import.meta.glob(['../../moduller/*/arama-kaynagi.ts', '!../../moduller/portal/**', '!../../moduller/mesaj/**'], { eager: true })),
);
