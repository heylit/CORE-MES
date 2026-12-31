import { describe } from 'node:test';
import { karmaKesirOrtami } from './bolunmus-karma-kesir-ortak.test.ts';

describe('5753: bölünmüş işin kesirli kilolu parçası hatalı ayrılır, öteki birimler, 2,1234 kg', { timeout: 280_000 }, () => {
  const { birimiDene } = karmaKesirOrtami('stok_bolunmus_karma_kesir_ob');
  birimiDene('2.1234');
});
