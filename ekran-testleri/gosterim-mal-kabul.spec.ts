import { gosterimler } from '../istemci/src/moduller/stok/izle.ts';
import { test } from './ortak.ts';
import { gosterimTestleri } from './gosterim-testleri.ts';

// 5207: mal kabulün anlatımlı gösterimi; asıl sunucudaki yürüyüşü benzetim/tiklama/kosu.tiklama-gosterim.ts.
test.use({ hesap: 'ornek.depo' });
gosterimTestleri(gosterimler[0]!);
