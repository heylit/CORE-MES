import { describe } from 'node:test';
import { dalBolmeDenemeleri } from './dal-bolme-fason-ortak.test.ts';

describe('5068 bölünmüş dallı işte elle verilen malzeme fasonda: dal içindeki adım, bir kısmı elle (gerçek PostgreSQL)', () => {
  dalBolmeDenemeleri('stok_dal_bol_dal_kismi', false, '4');
});
