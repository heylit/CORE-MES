import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri, KESIR_SIRALARI } from './dagitilan-elle-fazlasi-ortak.test.ts';

for (const bolum of [0, 1]) describe(`dağıtılmış, malzemesi elle verilmiş işte geri alınan fazla: kesirli kilo, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri(`stok_dagitim_fazlasi_kesir_${bolum}`, 'öncüllü', KESIR_SIRALARI.filter((_, i) => i % 2 === bolum));
});
