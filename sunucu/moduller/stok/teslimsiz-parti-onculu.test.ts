import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri } from './dagitilan-elle-fazlasi-ortak.test.ts';
import { FAZLA_SIRALARI, TESLIMSIZ_SIRALARI, TESLIM_SIRALARI } from './teslimsiz-parti-ortak.test.ts';

describe('teslim alınmadan sayılan parti parçası: öncüllü (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri('stok_teslimsiz_parti_onculu', 'öncüllü', [...TESLIMSIZ_SIRALARI, ...TESLIM_SIRALARI, ...FAZLA_SIRALARI]);
});
