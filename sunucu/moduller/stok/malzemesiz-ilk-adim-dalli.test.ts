import { describe } from 'node:test';
import { AYRILAN, dalliDenemeler } from './malzemesiz-ilk-adim-dalli-ortak.test.ts';
import { IKI_DAL, ONCULLU } from './malzemesiz-ilk-adim-ortak.test.ts';

// Denemeler iki dosyada: tek dosya CI'da kendi süre sınırını aşıyordu.
describe('stok: dallı rotada malzemesiz dal başı (gerçek PostgreSQL)', { timeout: 300_000 }, () => { dalliDenemeler('stok_malzemesiz_dal_basi', [ONCULLU, IKI_DAL, AYRILAN]); });
