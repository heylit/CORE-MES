import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri, MIKTAR_SIRALARI } from './dagitilan-elle-fazlasi-ortak.test.ts';

for (const bolum of [0, 1]) describe(`dağıtılmış, malzemesi elle verilmiş işte geri alınan fazla: miktar, ara adım, kısmi geri alma, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri(`stok_dagitim_fazlasi_miktar_${bolum}`, 'öncüllü', MIKTAR_SIRALARI.filter((_, i) => i % 2 === bolum));
});
