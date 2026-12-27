import { describe } from 'node:test';
import { ASAN_KARARLARI, PARCASI_YOK_KARARLARI } from './adedi-asan-ortak.test.ts';
import { yoldakiParcaDenemeleri } from './yoldaki-parca-ortak.test.ts';

describe('adedi aşan sayımda karar: dallı (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  yoldakiParcaDenemeleri('stok_adedi_asan_karar_dalli', 'dallı', [...ASAN_KARARLARI, ...PARCASI_YOK_KARARLARI], true);
});
