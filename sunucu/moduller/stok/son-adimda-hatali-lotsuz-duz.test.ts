import { describe } from 'node:test';
import { sonAdimdaHataliDenemeleri } from './son-adimda-hatali-ortak.test.ts';

describe('stok: son operasyonda hepsi hatalıyken sonradan gelen parça, lot akışı kapalı, düz rota (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  sonAdimdaHataliDenemeleri('stok_son_adimda_lotsuz_duz', false, 'duz');
});
