import { describe } from 'node:test';
import { malzemeDenemeleri } from './dalli-hatali-lotu-ortak.test.ts';

describe('stok: dallı işte hatalı parçanın lotu, malzeme yok ya da değişmiş (gerçek PostgreSQL)', { timeout: 300_000 }, () => malzemeDenemeleri('stok_dalli_hatali_malzeme'));
