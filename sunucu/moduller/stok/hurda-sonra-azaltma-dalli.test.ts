import { describe } from 'node:test';
import { GRUPLAR, hurdaAzaltmaOrtami } from './hurda-sonra-azaltma-ortak.test.ts';

const [BIR, IKI, GERI] = Object.keys(GRUPLAR) as [string, string, string];
describe('5153 hurdadan sonra sağlam azaltılır, dallı rota (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  hurdaAzaltmaOrtami('stok_hurda_azaltma_dalli').dene([
    { rota: 'dallı', op: 12, elle: 0, gruplar: [BIR, IKI] }, { rota: 'dallı', op: 30, elle: 0, gruplar: [BIR] }]);
});
describe('5153 hurdadan sonra sağlam azaltılır, partilere dağıtılmış dallı iş (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  hurdaAzaltmaOrtami('stok_hurda_azaltma_partili').dene([
    { rota: 'partili', op: 12, elle: 0, gruplar: [BIR, IKI, GERI] }]);
});
describe('5153 hurdadan sonra sağlam azaltılır, partilere dağıtılmış dallı işin birleşme adımı (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  hurdaAzaltmaOrtami('stok_hurda_azaltma_partili_son').dene([
    { rota: 'partili', op: 30, elle: 0, gruplar: [BIR] }]);
});
