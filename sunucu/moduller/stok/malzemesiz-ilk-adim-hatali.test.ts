import { describe } from 'node:test';
import { hataliParcaDenemeleri } from './malzemesiz-ilk-adim-hatali-ortak.test.ts';

// Denemeler iki dosyada: tek dosya CI'da kendi süre sınırını aşıyordu.
describe('stok: önünde malzemesiz operasyon olan işte hatalı parça (gerçek PostgreSQL)', { timeout: 400_000 }, () => { hataliParcaDenemeleri('stok_malzemesiz_ilk_adim_hatali', [undefined], true); });
