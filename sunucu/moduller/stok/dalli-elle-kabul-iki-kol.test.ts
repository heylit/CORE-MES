import { before, describe, test } from 'node:test';
import { dalliElleKabulOrtami, YERLER } from './dalli-elle-kabul-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';

describe('5071 dallı işte elle verilen hammadde, iki kol da kabul edilir (gerçek PostgreSQL)', () => {
  const { kanalSec, karar, hataliylaBitir, kurVer, kalaniBitir } = dalliElleKabulOrtami('stok_dalli_elle_kabul_iki_kol');
  before(() => { kanalSec('ret'); });

  for (const [n, once] of YERLER) test(`${String(n)} adımlı dalın OP ${String((once + 1) * 10)} adımında 2 ve 3 parça, kabul ve şartlı kabul`, async () => {
    const x = await kurVer(n, '45', once);
    const [a, b] = await hataliylaBitir(x.id, 4, 2, 3) as [Ayrilan, Ayrilan];
    await karar(b, 'kabul'); await karar(a, 'sartli_kabul');
    await kalaniBitir(x);
  });
});
