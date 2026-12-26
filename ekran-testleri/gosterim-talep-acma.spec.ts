import { gosterimler } from '../istemci/src/moduller/satin-alma/izle.ts';
import { test } from './ortak.ts';
import { gosterimTestleri } from './gosterim-testleri.ts';

// 5207: malzeme istemenin anlatımlı gösterimi; asıl sunucudaki yürüyüşü benzetim/tiklama/kosu.tiklama-gosterim.ts.
test.use({ hesap: 'ornek.depo' });
gosterimTestleri(gosterimler[0]!);
