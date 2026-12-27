import { describe } from 'node:test';
import { yenidenAyrilanOrtami } from './hatali-parca-yeniden-ortak.test.ts';

describe('5091 kolunda yeniden hatalı ayrılan parça (gerçek PostgreSQL)', () => {
  yenidenAyrilanOrtami('stok_hatali_yeniden_rework').kolundaYenidenAyrilir('rework');
});
