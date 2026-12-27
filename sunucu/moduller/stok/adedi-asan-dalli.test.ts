import { describe } from 'node:test';
import { ASAN_SIRALARI, PARCASI_YOK } from './adedi-asan-ortak.test.ts';
import { yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

describe('adedi aşan sayım: dallı (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri('stok_adedi_asan_dalli', 'dallı', [...ASAN_SIRALARI, ...PARCASI_YOK], true);
});
