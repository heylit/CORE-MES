import { describe } from 'node:test';
import { adimDenemeleri } from './dalli-hatali-lotu-ortak.test.ts';

describe('stok: dallı işte hatalı parçanın lotu, SmartES onayı ve kendi kartı (gerçek PostgreSQL)', { timeout: 300_000 }, () => adimDenemeleri('stok_dalli_hatali_smartes', ['SmartES', 'kendi kartı'], ['rework', 'red']));
