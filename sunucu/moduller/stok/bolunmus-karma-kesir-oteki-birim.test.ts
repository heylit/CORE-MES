import { describe } from 'node:test';
import { karmaKesirOrtami } from './bolunmus-karma-kesir-ortak.test.ts';

describe('5753: bölünmüş işin kesirli kilolu parçası hatalı ayrılır, öteki birimler', { timeout: 280_000 }, () => {
  const { birimiDene } = karmaKesirOrtami('stok_bolunmus_karma_kesir_o');
  for (const birim of ['0.0175', '2.1234']) birimiDene(birim);
});
