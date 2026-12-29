import { describe } from 'node:test';
import { dalliDenemeler, GEC, YAN_DAL } from './malzemesiz-ilk-adim-dalli-ortak.test.ts';

// Denemeler iki dosyada: tek dosya CI'da kendi süre sınırını aşıyordu.
describe('stok: dallı rotada malzemesiz dal başı, malzeme geç ya da dal sonra (gerçek PostgreSQL)', { timeout: 300_000 }, () => { dalliDenemeler('stok_malzemesiz_dal_gec', [GEC, YAN_DAL]); });
