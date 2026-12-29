import { describe } from 'node:test';
import { sartliOnayDenemeleri } from './sartli-onay-ortak.test.ts';

describe('stok: iki ilk parça birlikte karar beklerken bekleyenden azalan, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sartliOnayDenemeleri('stok_sartli_onay_lotlu_c', true, 'iç içe');
});
