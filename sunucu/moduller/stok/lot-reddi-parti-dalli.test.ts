import { describe } from 'node:test';
import { lotReddiPartiDenemeleri } from './lot-reddi-parti-ortak.test.ts';

for (const kisim of [0, 1, 2]) describe(`stok: bölünmüş işte lot reddi, dallı rota, karar, ${kisim + 1}. kısım (gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
  lotReddiPartiDenemeleri('dallı', 'karar', [kisim, 3]);
});
