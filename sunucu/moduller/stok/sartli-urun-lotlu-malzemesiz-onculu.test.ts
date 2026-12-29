import { describe } from 'node:test';
import { sartliUrunDenemeleri } from './sartli-urun-ortak.test.ts';

describe('stok: şartlı parça ürüne şartlı girer, malzemesiz rota, lot akışı açık, öncüllü rota (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sartliUrunDenemeleri('stok_sartli_urun_lotlu_izsiz_onculu', true, false, 'öncüllü');
});
