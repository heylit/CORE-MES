import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri, KARAR_SIRALARI } from './dagitilan-elle-fazlasi-ortak.test.ts';

describe('dağıtılmış, malzemesi elle verilmiş işte geri alınan fazla: kısmi karar, iptal, rework, üç parti, aynı anda (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri('stok_dagitim_fazlasi_karar', 'öncüllü', KARAR_SIRALARI);
});
