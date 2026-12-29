import { describe } from 'node:test';
import { sartliOnayDenemeleri } from './sartli-onay-ortak.test.ts';

describe('stok: ilk parça onayı parça ilerledikten sonra da şartı kaldırmaz, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sartliOnayDenemeleri('stok_sartli_onay_lotlu_i', true, 'ilerleyen');
});
