import { describe } from 'node:test';
import { PARTI_SIRALARI, SILINMIS_SIRALARI, TEK_IS_SIRALARI, yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

describe('yoldayken sayılan parça: öncüllü (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri('stok_yoldaki_parca_onculu', 'öncüllü', [...PARTI_SIRALARI, ...TEK_IS_SIRALARI, ...SILINMIS_SIRALARI]);
});
