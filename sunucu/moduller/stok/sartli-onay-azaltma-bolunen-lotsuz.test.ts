import { describe } from 'node:test';
import { sartliOnayDenemeleri } from './sartli-onay-ortak.test.ts';

describe('stok: bölünen işte bekleyenden parça parça azaltma, lot akışı kapalı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sartliOnayDenemeleri('stok_sartli_onay_lotsuz_e', false, 'bölünen azaltma');
});
