import { describe } from 'node:test';
import { yenidenHataliDenemeleri } from './rework-yeniden-hatali-ortak.test.ts';

describe('5596 rework adımında yine hatalı parça, lot akışı kapalı (gerçek PostgreSQL)', () => {
  yenidenHataliDenemeleri('stok_rework_yeniden_lotsuz', false);
});
