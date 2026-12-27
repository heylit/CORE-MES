import { describe } from 'node:test';
import { PARTI_SIRALARI, SILINMIS_SIRALARI, TEK_IS_SIRALARI, yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

for (const bolum of [0, 1]) describe(`yoldayken sayılan parça: öncüllü, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri(`stok_yoldaki_parca_onculu_${bolum}`, 'öncüllü', [...PARTI_SIRALARI, ...TEK_IS_SIRALARI, ...SILINMIS_SIRALARI].filter((_, i) => i % 2 === bolum));
});
