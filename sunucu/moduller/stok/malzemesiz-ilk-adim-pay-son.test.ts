import { describe } from 'node:test';
import { ONCULLU, ROTALAR } from './malzemesiz-ilk-adim-ortak.test.ts';
import { payDenemeleri } from './malzemesiz-ilk-adim-pay-ortak.test.ts';

// Denemeler iki dosyada: tek dosya CI'da kendi süre sınırını aşıyordu.
describe('stok: önünde malzemesiz operasyon olan işte elle verilenin payı, malzeme son operasyonda ya da öncüllü rotada (gerçek PostgreSQL)', { timeout: 400_000 }, () => { payDenemeleri('stok_malzemesiz_ilk_adim_pay_son', [ROTALAR[2]!, ONCULLU]); });
