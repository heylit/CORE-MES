import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { dalliElleKabulOrtami, YERLER } from './dalli-elle-kabul-ortak.test.ts';

describe('5071 dallı işte elle verilen hammadde, bütün parçalar hatalı ve karar iki parça hâlinde (gerçek PostgreSQL)', () => {
  const { kanalSec, hataliylaKolsuz, kurVer, kalaniBitir, tx, kim } = dalliElleKabulOrtami('stok_dalli_elle_kabul_kolsuz');
  before(() => { kanalSec('ret'); });

  // Bütün parçalar hatalıysa kol açılmaz; karar iki parça hâlinde verilir.
  for (const [n, once] of YERLER) for (const elle of ['0', '10', '45'] as const) test(`${String(n)} adımlı dalın OP ${String((once + 1) * 10)} adımında bütün parçalar, 4 kabul 5 şartlı kabul, elle ${elle} kg`, async () => {
    const x = await kurVer(n, elle, once);
    const h = await hataliylaKolsuz(x.id, 9);
    const c = await tx((db) => hataliKarariVer(db, kim('yonetici'), h.kayit, { karar: 'kabul', not: null, ncrKimlik: null, adet: 4, beklenenAdet: 9 }));
    assert.equal(c.kalan?.adet, 5);
    await tx((db) => hataliKarariVer(db, kim('yonetici'), c.kalan!.kayitId, { karar: 'sartli_kabul', not: 'ORN not', ncrKimlik: null, beklenenAdet: 5 }));
    await kalaniBitir(x);
  });
});
