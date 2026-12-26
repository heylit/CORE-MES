import { gosterimler } from '../istemci/src/moduller/kalite-merkezi/izle.ts';
import { test } from './ortak.ts';
import { gosterimTestleri } from './gosterim-testleri.ts';

// 5207: hatalı parça kararının anlatımlı gösterimi; asıl sunucudaki yürüyüşü benzetim/tiklama/kosu.tiklama-gosterim.ts.
test.use({ hesap: 'ornek.kalite' });
gosterimTestleri(gosterimler[0]!);
