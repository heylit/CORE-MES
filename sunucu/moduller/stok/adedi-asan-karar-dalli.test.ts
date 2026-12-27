import { describe } from 'node:test';
import { ASAN_KARARLARI, PARCASI_YOK_KARARLARI } from './adedi-asan-ortak.test.ts';
import { yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

// Süre sınırına yaklaşan grup iki ayrı veritabanına bölünür.
for (const bolum of [0, 1]) describe(`adedi aşan sayımda karar: dallı, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri(`stok_adedi_asan_karar_dalli_${bolum}`, 'dallı', [...ASAN_KARARLARI, ...PARCASI_YOK_KARARLARI].filter((_, i) => i % 2 === bolum), true);
});
