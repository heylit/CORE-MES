import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri } from './dagitilan-elle-fazlasi-ortak.test.ts';
import { ARA_ADIM_SIRALARI, AYRILAN_SIRALARI, PARTIDE_DURAN } from './karisik-geri-alma-ortak.test.ts';

for (const bolum of [0, 1]) describe(`dağıtılmış işte iki partinin geri aldığı fazla: dallı, ara adım ve ayrılan, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri(`stok_karisik_geri_dalli_ayrilan_${bolum}`, 'dallı', [...ARA_ADIM_SIRALARI, ...AYRILAN_SIRALARI, ...PARTIDE_DURAN].filter((_, i) => i % 2 === bolum));
});
