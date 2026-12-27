import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri, KESIR_SIRALARI } from './dagitilan-elle-fazlasi-ortak.test.ts';

describe('dağıtılmış, malzemesi elle verilmiş işte geri alınan fazla: kesirli kilo (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri('stok_dagitim_fazlasi_kesir', 'öncüllü', KESIR_SIRALARI);
});
