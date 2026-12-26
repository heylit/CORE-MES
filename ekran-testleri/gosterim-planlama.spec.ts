import { gosterimler } from '../istemci/src/moduller/plan/izle.ts';
import { test } from './ortak.ts';
import { gosterimTestleri } from './gosterim-testleri.ts';

// 5207: yeni işi plana alıp planı canlıya almanın anlatımlı gösterimi.
test.use({ hesap: 'ornek.planlama' });
gosterimTestleri(gosterimler[0]!);
