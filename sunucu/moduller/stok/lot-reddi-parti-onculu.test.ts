import { describe } from 'node:test';
import { lotReddiPartiDenemeleri } from './lot-reddi-parti-ortak.test.ts';

for (const bolum of ['karar', 'sıra'] as const) describe(`stok: bölünmüş işte lot reddi, öncüllü rota, ${bolum} (gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
  lotReddiPartiDenemeleri('öncüllü', bolum);
});
