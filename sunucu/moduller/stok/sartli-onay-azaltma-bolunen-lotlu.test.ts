import { describe } from 'node:test';
import { sartliOnayDenemeleri } from './sartli-onay-ortak.test.ts';

describe('stok: bölünen işte bekleyenden parça parça azaltma, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sartliOnayDenemeleri('stok_sartli_onay_lotlu_e', true, 'bölünen azaltma');
});
