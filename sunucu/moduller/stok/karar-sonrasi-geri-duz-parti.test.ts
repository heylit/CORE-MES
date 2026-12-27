import { describe } from 'node:test';
import { kararGeriDenemeleri } from './karar-sonrasi-geri-ortak.test.ts';

describe('karardan sonra geri alınan fazla sağlam: düz, rework, parti ve lot (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  kararGeriDenemeleri('stok_karar_geri_duz_parti', ['düz'], 'parti');
});
