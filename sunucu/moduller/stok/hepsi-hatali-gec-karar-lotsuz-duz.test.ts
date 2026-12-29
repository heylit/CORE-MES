import { describe } from 'node:test';
import { hepsiHataliDenemeleri } from './hepsi-hatali-gec-karar-ortak.test.ts';

describe('stok: hepsi hatalı operasyonda geç karar, lot akışı kapalı, düz rota (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  hepsiHataliDenemeleri('stok_hepsi_hatali_lotsuz_duz', false, 'duz');
});
