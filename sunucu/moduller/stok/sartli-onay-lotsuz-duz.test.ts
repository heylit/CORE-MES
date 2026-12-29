import { describe } from 'node:test';
import { sartliOnayDenemeleri } from './sartli-onay-ortak.test.ts';

describe('stok: ilk parça onayı önceki şartlı kabulü kaldırmaz, lot akışı kapalı, düz rota (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sartliOnayDenemeleri('stok_sartli_onay_lotsuz_duz', false, 'yerinde, düz');
});
