import { describe } from 'node:test';
import { sartliUrunDenemeleri } from './sartli-urun-ortak.test.ts';

describe('stok: şartlı parça ürüne şartlı girer, malzemeli rota, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sartliUrunDenemeleri('stok_sartli_urun_lotlu_izli', true, true);
});
