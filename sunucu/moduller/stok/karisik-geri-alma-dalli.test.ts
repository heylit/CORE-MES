import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri } from './dagitilan-elle-fazlasi-ortak.test.ts';
import { KARISIK_SIRALAR } from './karisik-geri-alma-ortak.test.ts';

// Dallı rotada bir sıra ötekilerin iki katı sürer: yedinciden sonrakiler karisik-geri-alma-dalli-sonra'da, kalan sıralar
// karisik-geri-alma-dalli-ayrilan'dadır.
describe('dağıtılmış işte iki partinin geri aldığı fazla: dallı (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri('stok_karisik_geri_alma_dalli', 'dallı', KARISIK_SIRALAR.slice(0, 7));
});
