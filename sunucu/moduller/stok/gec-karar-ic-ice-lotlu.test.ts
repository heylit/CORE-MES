import { describe } from 'node:test';
import { icIceDenemeleri } from './gec-karar-ortak.test.ts';

describe('stok: kabul edilen partinin içinde yeniden hatalı parçaya geç karar, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => { icIceDenemeleri('stok_gec_karar_ic_ice_lotlu', true); });
