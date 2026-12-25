import { describe } from 'node:test';
import { cokluTekrarDenemeleri } from './coklu-tekrar-ortak.test.ts';

describe('5068 dallı rotada art arda tekrar işleme (gerçek PostgreSQL)', () => {
  cokluTekrarDenemeleri('stok_coklu_tekrar_dal', [{ op: 100, dal: 'A', oncul: [], ham: '5' }, { op: 200, dal: 'A', oncul: [100] }, { op: 400, dal: 'B', oncul: [], ikinci: '2' }, { op: 600, oncul: [200, 400] }]);
});
