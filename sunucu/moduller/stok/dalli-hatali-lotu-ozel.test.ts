import { describe } from 'node:test';
import { ozelDenemeler } from './dalli-hatali-lotu-ortak.test.ts';

describe('stok: dallı işte hatalı parçanın lotu, muayene, iki lot, bölünmüş iş (gerçek PostgreSQL)', { timeout: 300_000 }, () => ozelDenemeler('stok_dalli_hatali_ozel'));
