import { gosterimler } from '../istemci/src/moduller/stok/izle.ts';
import { test } from './ortak.ts';
import { gosterimTestleri } from './gosterim-testleri.ts';

// 5372: işe malzeme verme ve sayımın anlatımlı gösterimi; asıl sunucudaki yürüyüşü benzetim/tiklama/kosu.tiklama-gosterim.ts.
test.use({ hesap: 'ornek.depo' });
gosterimTestleri(gosterimler[1]!);
