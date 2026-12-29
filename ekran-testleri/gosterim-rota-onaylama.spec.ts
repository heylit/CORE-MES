import { gosterimler } from '../istemci/src/moduller/recete-rota/izle.ts';
import { test } from './ortak.ts';
import { gosterimTestleri } from './gosterim-testleri.ts';

// 5555: rota onaylama anlatımlı gösterimi; asıl sunucudaki yürüyüşü benzetim/tiklama/kosu.tiklama-gosterim.ts.
test.use({ hesap: 'ornek.mudur' });
gosterimTestleri(gosterimler[1]!);
