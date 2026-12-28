import { describe } from 'node:test';
import { HAMSIZ, TAKAS_KARARLARI, TAKAS_SIRALARI } from './hurda-takasi-ortak.test.ts';
import { yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

// Sıraların ilk on altısı hurda-takasi-onculu.test.ts'tedir; tek dosyada süre sınırını aşıyordu.
describe('fazla hurda ve kardeşin parçası, devamı: öncüllü (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri('stok_hurda_takasi_onculu_devam', 'öncüllü', [...TAKAS_SIRALARI.slice(16), ...TAKAS_KARARLARI, ...HAMSIZ]);
});
