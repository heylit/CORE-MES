import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri } from './dagitilan-elle-fazlasi-ortak.test.ts';

describe('dağıtılmış, malzemesi elle verilmiş işte geri alınan fazla: öncüllü (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri('stok_dagitim_fazlasi_onculu', 'öncüllü');
});
