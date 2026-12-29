import { gosterimler } from '../istemci/src/moduller/malzemeler/izle.ts';
import { test } from './ortak.ts';
import { gosterimTestleri } from './gosterim-testleri.ts';

// 5542: hammadde kartı açmanın anlatımlı gösterimi; asıl sunucudaki yürüyüşü benzetim/tiklama/kosu.tiklama-gosterim.ts.
test.use({ hesap: 'ornek.planlama' });
gosterimTestleri(gosterimler[1]!);
