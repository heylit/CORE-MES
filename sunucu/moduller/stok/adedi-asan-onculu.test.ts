import { describe } from 'node:test';
import { ARA_ADIM, ASAN_SIRALARI, PARCASI_YOK } from './adedi-asan-ortak.test.ts';
import { yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

describe('adedi aşan sayım: öncüllü (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri('stok_adedi_asan_onculu', 'öncüllü', [...ASAN_SIRALARI, ...PARCASI_YOK, ...ARA_ADIM]);
});
