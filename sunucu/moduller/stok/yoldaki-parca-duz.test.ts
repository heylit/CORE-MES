import { describe } from 'node:test';
import { PARTI_SIRALARI, TEK_IS_SIRALARI, yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

describe('yoldayken sayılan parça: düz (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri('stok_yoldaki_parca_duz', 'düz', [...PARTI_SIRALARI, ...TEK_IS_SIRALARI]);
});
