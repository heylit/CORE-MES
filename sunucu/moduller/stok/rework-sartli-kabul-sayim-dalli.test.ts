import { describe } from 'node:test';
import { sayimDenemeleri, YERLER } from './rework-sartli-kabul-ortak.test.ts';

describe('stok: yeniden işleme adımında şartlı kabul, sonraki sayım ve kararlar, birleşme (5714; gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sayimDenemeleri('stok_rework_sartli_sayim_dalli', YERLER[7]);
});
