import { describe } from 'node:test';
import { yanDenemeleri, YERLER } from './rework-sartli-kabul-ortak.test.ts';

describe('stok: yeniden işleme adımında şartlı kabul, yan yollar, birleşme (5714; gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  yanDenemeleri('stok_rework_sartli_yan_dalli', YERLER[7]);
});
