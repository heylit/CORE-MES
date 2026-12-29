import { describe } from 'node:test';
import { TAKAS_SIRALARI } from './hurda-takasi-ortak.test.ts';
import { yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

describe('fazla hurda ve kardeşin parçası: öncüllü (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri('stok_hurda_takasi_onculu', 'öncüllü', TAKAS_SIRALARI.slice(0, 16));
});
