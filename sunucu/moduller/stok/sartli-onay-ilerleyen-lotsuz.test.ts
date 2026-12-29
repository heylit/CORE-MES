import { describe } from 'node:test';
import { sartliOnayDenemeleri } from './sartli-onay-ortak.test.ts';

describe('stok: ilk parça onayı parça ilerledikten sonra da şartı kaldırmaz, lot akışı kapalı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sartliOnayDenemeleri('stok_sartli_onay_lotsuz_i', false, 'ilerleyen');
});
