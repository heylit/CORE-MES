import { describe } from 'node:test';
import { sartliUrunDenemeleri } from './sartli-urun-ortak.test.ts';

describe('stok: şartlı parça ürüne şartlı girer, malzemeli rota, lot akışı kapalı, düz ve dallı rota (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sartliUrunDenemeleri('stok_sartli_urun_lotsuz_izli_duz', false, true, 'düz');
});
