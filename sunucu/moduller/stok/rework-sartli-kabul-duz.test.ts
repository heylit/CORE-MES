import { describe } from 'node:test';
import { kararDenemeleri, YERLER } from './rework-sartli-kabul-ortak.test.ts';

describe('stok: yeniden işleme adımında karar, düz ve öncüllü iş (5714; gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  kararDenemeleri('stok_rework_sartli_duz', YERLER.slice(0, 4));
});
