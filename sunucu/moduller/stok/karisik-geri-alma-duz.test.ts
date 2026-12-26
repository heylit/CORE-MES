import { describe } from 'node:test';
import { dagitimFazlasiDenemeleri } from './dagitilan-elle-fazlasi-ortak.test.ts';
import { ARA_ADIM_SIRALARI, AYRILAN_SIRALARI, KARISIK_SIRALAR, PARTIDE_DURAN } from './karisik-geri-alma-ortak.test.ts';

describe('dağıtılmış işte iki partinin geri aldığı fazla: düz (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  dagitimFazlasiDenemeleri('stok_karisik_geri_alma_duz', 'düz', [...KARISIK_SIRALAR, ...ARA_ADIM_SIRALARI, ...AYRILAN_SIRALARI, ...PARTIDE_DURAN.map(({ ayrilan: _, ...sira }) => sira)]);
});
