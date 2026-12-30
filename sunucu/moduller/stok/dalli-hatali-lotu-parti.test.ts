import { describe } from 'node:test';
import { partiDenemeleri } from './dalli-hatali-lotu-ortak.test.ts';

describe('stok: dallı işte hatalı parçanın lotu, yeniden işlenen parti (gerçek PostgreSQL)', { timeout: 300_000 }, () => partiDenemeleri('stok_dalli_hatali_parti'));
