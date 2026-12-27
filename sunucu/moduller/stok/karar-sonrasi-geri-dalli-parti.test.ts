import { describe } from 'node:test';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { kararGeriDenemeleri } from './karar-sonrasi-geri-ortak.test.ts';

for (const bolum of [0, 1]) describe(`karardan sonra geri alınan fazla sağlam: dallı, rework, parti ve lot, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  kararGeriDenemeleri(`stok_karar_geri_dalli_parti_${bolum}`, ['dallı'], 'parti', bolumunTesti(bolum, 2));
});
