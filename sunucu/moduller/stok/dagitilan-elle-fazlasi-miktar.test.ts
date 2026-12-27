import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri, MIKTAR_SIRALARI } from './dagitilan-elle-fazlasi-ortak.test.ts';

describe('dağıtılmış, malzemesi elle verilmiş işte geri alınan fazla: miktar, ara adım, kısmi geri alma (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri('stok_dagitim_fazlasi_miktar', 'öncüllü', MIKTAR_SIRALARI);
});
