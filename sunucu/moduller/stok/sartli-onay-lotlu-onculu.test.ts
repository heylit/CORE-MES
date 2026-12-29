import { describe } from 'node:test';
import { sartliOnayDenemeleri } from './sartli-onay-ortak.test.ts';

describe('stok: ilk parça onayı önceki şartlı kabulü kaldırmaz, lot akışı açık, öncüllü rota (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sartliOnayDenemeleri('stok_sartli_onay_lotlu_onculu', true, 'yerinde, öncüllü');
});
