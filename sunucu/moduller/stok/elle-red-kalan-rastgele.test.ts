import { describe } from 'node:test';
import { elleRedOrtami, rastgeleDiziler } from './elle-red-kalan-ortak.test.ts';

describe('5735: elle malzeme verilen işte ret, rastgele dizilerle', { timeout: 280_000 }, () => { rastgeleDiziler(elleRedOrtami('stok_elle_red_kalan_r'), 0); });
