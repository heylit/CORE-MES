import { describe } from 'node:test';
import { sonrakiYollar } from './dalli-hatali-lotu-ortak.test.ts';

describe('stok: dallı işte hatalı parçanın lotu, iptal, kısmi karar, iki ayırma (gerçek PostgreSQL)', { timeout: 300_000 }, () => sonrakiYollar('stok_dalli_hatali_sonra'));
