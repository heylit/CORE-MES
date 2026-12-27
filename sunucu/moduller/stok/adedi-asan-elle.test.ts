import { describe } from 'node:test';
import { ELLE_ONCULU, ELLE_VE_FAZLA } from './adedi-asan-ortak.test.ts';
import { DALIN_ICI, dagitimFazlasiDenemeleri } from './dagitilan-elle-fazlasi-ortak.test.ts';
import { yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

for (const [rota, kod] of [['öncüllü', 'onculu'], ['dallı', 'dalli']] as const) {
  // Süre sınırına yaklaşan grup iki ayrı veritabanına bölünür.
  for (const bolum of [0, 1]) describe(`adedi aşan sayım, elle malzemeli iş: ${rota}, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
    yoldakiParcaDenemeleri(`stok_adedi_asan_elle_${kod}_${bolum}`, rota, (kod === 'onculu' ? [...ELLE_VE_FAZLA, ...ELLE_ONCULU] : ELLE_VE_FAZLA).filter((_, i) => i % 2 === bolum), true);
  });
  describe(`adedi aşan sayım, dalın içindeki adım: ${rota} (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
    dagitimFazlasiDenemeleri(`stok_adedi_asan_ara_${kod}`, rota, DALIN_ICI);
  });
}
