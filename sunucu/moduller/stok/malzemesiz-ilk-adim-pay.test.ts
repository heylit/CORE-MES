import { describe } from 'node:test';
import { ROTALAR } from './malzemesiz-ilk-adim-ortak.test.ts';
import { payDenemeleri } from './malzemesiz-ilk-adim-pay-ortak.test.ts';

// Denemeler iki dosyada: tek dosya CI'da kendi süre sınırını aşıyordu.
describe('stok: önünde malzemesiz operasyon olan işte elle verilenin payı (gerçek PostgreSQL)', { timeout: 400_000 }, () => { payDenemeleri('stok_malzemesiz_ilk_adim_pay', [ROTALAR[0]!, ROTALAR[1]!]); });
