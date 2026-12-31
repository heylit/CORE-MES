import { describe } from 'node:test';
import { ONCULLU } from './gec-karar-ortak.test.ts';
import { lotDizileri } from './bolunen-lot-dizileri-ortak.test.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';

describe('5500: bölünen işin lotu da bölünür, öncüllü rota', { timeout: 280_000 }, () => {
  lotDizileri(bolunenLotOrtami('stok_bolunen_lot_onculu'), ONCULLU, 'terminal');
});
