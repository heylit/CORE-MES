import { describe } from 'node:test';
import { adimDenemeleri } from './dalli-hatali-lotu-ortak.test.ts';

describe('stok: dallı işte hatalı parçanın lotu, kart verilerek (gerçek PostgreSQL)', { timeout: 300_000 }, () => adimDenemeleri('stok_dalli_hatali_kart', ['öteki dalın kartı']));
