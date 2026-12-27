import { describe } from 'node:test';
import { GRUPLAR, hurdaAzaltmaOrtami } from './hurda-sonra-azaltma-ortak.test.ts';

const HEPSI = Object.keys(GRUPLAR);
describe('5153 hurda sayılmış parçadan düştükten sonra sağlam azaltılır, düz rota (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  hurdaAzaltmaOrtami('stok_hurda_azaltma').dene([
    { rota: 'düz', op: 20, elle: 0, gruplar: HEPSI.slice(0, 2) },
  ]);
});
describe('5153 hurda sayılmış parçadan düştükten sonra sağlam azaltılır, düz rota, öteki sıralar (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  hurdaAzaltmaOrtami('stok_hurda_azaltma_oteki').dene([
    { rota: 'düz', op: 20, elle: 0, gruplar: HEPSI.slice(2) },
  ]);
});
describe('5153 hurda sayılmış parçadan düştükten sonra sağlam azaltılır, düz rota, ilk adım (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  hurdaAzaltmaOrtami('stok_hurda_azaltma_ilk').dene([
    { rota: 'düz', op: 10, elle: 0, gruplar: HEPSI.slice(0, 2) },
  ]);
});
describe('5153 hurda sayılmış parçadan düştükten sonra sağlam azaltılır, düz rota, son adım (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  hurdaAzaltmaOrtami('stok_hurda_azaltma_son').dene([
    { rota: 'düz', op: 30, elle: 0, gruplar: HEPSI.slice(0, 2) },
  ]);
});
describe('5153 hurdadan sonra sağlam azaltılır, malzemesi elle verilmiş iş (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  hurdaAzaltmaOrtami('stok_hurda_azaltma_elle').dene([
    { rota: 'düz', op: 10, elle: 10, gruplar: HEPSI.slice(0, 2) },
  ]);
});
describe('5153 hurdadan sonra sağlam azaltılır, malzemesinin hepsi ya da sonraki adımı elle verilmiş iş (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  hurdaAzaltmaOrtami('stok_hurda_azaltma_elle_2').dene([
    { rota: 'düz', op: 10, elle: 45, gruplar: HEPSI.slice(0, 1) },
    { rota: 'düz', op: 20, elle: 10, gruplar: HEPSI.slice(0, 1) },
  ]);
});
