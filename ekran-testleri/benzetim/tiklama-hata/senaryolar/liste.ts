import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import { y8 } from './y8.ts';
import { y13 } from './y13.ts';
import { y15Dar, y15Genis } from './y15.ts';
import { z2 } from './z2.ts';
import { z9 } from './z9.ts';
import { z10 } from './z10.ts';
import { z12 } from './z12.ts';
import { z16 } from './z16.ts';
import { z17 } from './z17.ts';
import { z18 } from './z18.ts';
import { z19 } from './z19.ts';
import { z20 } from './z20.ts';
import { z21 } from './z21.ts';

// Hata yapan insanın ekrandan yaptıkları; kısa turda yoktur.
export const HATA_TURU: readonly TiklamaSenaryosu[] = [z2, z9, z10, z12, z16, z17, z18, z19, z20, z21, y8, y13];

// Ayrı turdur, ötekilerden sonra koşar: sayfaları gezen altı pencere makineyi doldurur (yanında basılı tutulan düğme kaçabiliyor), listeler de o
// zaman doludur.
export const YERLESIM_TURU: readonly TiklamaSenaryosu[] = [y15Genis, y15Dar];
