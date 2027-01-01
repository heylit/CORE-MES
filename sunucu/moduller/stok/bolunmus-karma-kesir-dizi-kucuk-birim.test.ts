import { describe } from 'node:test';
import { karmaKesirOrtami } from './bolunmus-karma-kesir-ortak.test.ts';

describe('5770: bölünmüş işin kesirli kilolu parçası art arda ayrılır, 0,0143 kg', { timeout: 280_000 }, () => {
  const { dizileriDene } = karmaKesirOrtami('stok_bolunmus_karma_kesir_dk');
  dizileriDene('0.0143');
});
