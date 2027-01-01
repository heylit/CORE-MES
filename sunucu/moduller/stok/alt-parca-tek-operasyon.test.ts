// 5838: tek operasyonlu üst iş alt parçayı sarfla alır. Sayımı azaltılınca sarfın kalanı, parçanın karar beklediğini unutmaz.
import { altParcaDizileri } from './alt-parca-dizi-ortak.test.ts';

const DIZILER = [
  ['a+5 u6 u-1', '1/0/4/0'], ['a+5 u6 u-2 kR', '1/0/0/3'], ['a+5 u6 u-2 kO', '4/0/0/0'], ['a+5 u6 u-2 u2 kR', '1/0/0/5'], ['a+5 u6 u-6 u6 kR', '1/0/0/5'],
  ['a+5 u3 u-1 u-1 u5 kR', '1/0/0/5'], ['a+5 u6 kR u-2', '0/0/0/4'], ['a+5 kR u6 u-2', '0/0/0/4'], ['a+5 u6 u-2 G kR', '1/0/0/3'], ['a+5 G u6 u-2 kR', '1/0/0/3'],
] as const;
for (const lotlu of [true, false]) altParcaDizileri(lotlu, 'tek operasyonlu üst iş azaltır', 1, DIZILER);
