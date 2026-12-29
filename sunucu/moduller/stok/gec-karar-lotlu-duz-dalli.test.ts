import { describe } from 'node:test';
import { lotluGecKararDenemeleri } from './gec-karar-lotlu-ortak.test.ts';

describe('stok: ana iş ilerledikten sonra gelen karar, lot akışı açık, düz ve dallı rota (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  lotluGecKararDenemeleri('stok_gec_karar_lotlu_duz_dalli', 'duz-dalli');
});
