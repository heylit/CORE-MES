import { describe } from 'node:test';
import { kararDenemeleri, YERLER } from './rework-sartli-kabul-ortak.test.ts';

describe('stok: yeniden işleme adımında karar, dallı iş (5714; gerçek PostgreSQL), kalan yerler', { timeout: 300_000 }, () => {
  kararDenemeleri('stok_rework_sartli_dalli_2', YERLER.slice(6));
});
