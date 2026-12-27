import { describe } from 'node:test';
import { ARA_ADIM, ASAN_SIRALARI, PARCASI_YOK } from './adedi-asan-ortak.test.ts';
import { yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

// Süre sınırına yaklaşan grup iki ayrı veritabanına bölünür.
for (const bolum of [0, 1]) describe(`adedi aşan sayım: öncüllü, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri(`stok_adedi_asan_onculu_${bolum}`, 'öncüllü', [...ASAN_SIRALARI, ...PARCASI_YOK, ...ARA_ADIM].filter((_, i) => i % 2 === bolum));
});
