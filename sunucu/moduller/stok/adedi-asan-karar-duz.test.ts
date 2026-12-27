import { describe } from 'node:test';
import { ASAN_KARARLARI } from './adedi-asan-ortak.test.ts';
import { yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

describe('adedi aşan sayımda karar: düz (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri('stok_adedi_asan_karar_duz', 'düz', ASAN_KARARLARI);
});
