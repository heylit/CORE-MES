import { describe } from 'node:test';
import { karmaKesirOrtami } from './bolunmus-karma-kesir-ortak.test.ts';

describe('5753: bölünmüş işin kesirli kilolu parçası hatalı ayrılır, öteki birimler', { timeout: 280_000 }, () => {
  const { birimiDene } = karmaKesirOrtami('stok_bolunmus_karma_kesir_o');
  birimiDene('0.0175');
});
