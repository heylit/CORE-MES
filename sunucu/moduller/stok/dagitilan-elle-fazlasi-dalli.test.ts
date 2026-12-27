import { describe } from 'node:test';
import { SIRALAR, dagitimFazlasiDenemeleri } from './dagitilan-elle-fazlasi-ortak.test.ts';

for (const bolum of [0, 1]) describe(`dağıtılmış, malzemesi elle verilmiş işte geri alınan fazla: dallı, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri(`stok_dagitim_fazlasi_dalli_${bolum}`, 'dallı', SIRALAR.filter((_, i) => i % 2 === bolum));
});
