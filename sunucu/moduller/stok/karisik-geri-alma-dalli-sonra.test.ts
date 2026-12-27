import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri } from './dagitilan-elle-fazlasi-ortak.test.ts';
import { KARISIK_SIRALAR } from './karisik-geri-alma-ortak.test.ts';

describe('dağıtılmış işte iki partinin geri aldığı fazla: dallı, yedinciden sonraki sıralar (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri('stok_karisik_geri_alma_dalli_sonra', 'dallı', KARISIK_SIRALAR.slice(7));
});
