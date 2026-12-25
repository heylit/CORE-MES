import { describe } from 'node:test';
import { dalBolmeDenemeleri } from './dal-bolme-fason-ortak.test.ts';

describe('5068 bölünmüş dallı işte elle verilen malzeme fasonda: dalların birleştiği adım, bir kısmı elle (gerçek PostgreSQL)', () => {
  dalBolmeDenemeleri('stok_dal_bol_birlesme_kismi', true, '4');
});
