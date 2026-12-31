import { describe } from 'node:test';
import { karisikAyrilanDenemeleri } from './sartli-urun-ortak.test.ts';

describe('stok: şartlı ile sağlam parça birlikte ayrılır, lot akışı açık, öncüllü rota (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  karisikAyrilanDenemeleri('stok_sartli_urun_karisik_onculu', 'öncüllü');
});
