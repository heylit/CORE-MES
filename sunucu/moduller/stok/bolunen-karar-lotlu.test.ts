import { describe } from 'node:test';
import { bolunenKararDenemeleri } from './bolunen-karar-ortak.test.ts';

describe('stok: bölünen işin partisinde hatalı parçanın kararı, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  bolunenKararDenemeleri('stok_bolunen_karar_lotlu', true);
});
