import { describe } from 'node:test';
import { ARA_ADIM, ASAN_SIRALARI } from './adedi-asan-ortak.test.ts';
import { yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

describe('adedi aşan sayım: düz (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri('stok_adedi_asan_duz', 'düz', [...ASAN_SIRALARI, ...ARA_ADIM]);
});
