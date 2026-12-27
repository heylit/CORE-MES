import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri, KARAR_SIRALARI } from './dagitilan-elle-fazlasi-ortak.test.ts';

for (const bolum of [0, 1]) describe(`dağıtılmış, malzemesi elle verilmiş işte geri alınan fazla: kısmi karar, iptal, rework, üç parti, aynı anda, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri(`stok_dagitim_fazlasi_karar_${bolum}`, 'öncüllü', KARAR_SIRALARI.filter((_, i) => i % 2 === bolum));
});
