import { describe } from 'node:test';
import { lotReddiPartiDenemeleri } from './lot-reddi-parti-ortak.test.ts';

for (const kisim of [0, 1]) describe(`stok: bölünmüş işte lot reddi, dallı rota, sıra, ${kisim + 1}. kısım (gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
  lotReddiPartiDenemeleri('dallı', 'sıra', [kisim, 2]);
});
