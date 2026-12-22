import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fasondaAdet } from '../uretim-emirleri/disari.ts';
import { fasonSeferleri, sebepSec, type FasonSeferiGirdisi } from './kurallar.ts';

const h = (id: number, yon: 'gidis' | 'donus', adet: number, ek: Partial<FasonSeferiGirdisi> = {}): FasonSeferiGirdisi =>
  ({ id, kaynak: 'hareket', isEmriId: 7, yon, adet, hurdaAdet: null, zaman: `2026-12-${String(id).padStart(2, '0')}T08:00:00.000Z`, tersHareketId: null, ...ek });
const ozet = (l: ReturnType<typeof fasonSeferleri>) => l.map((x) => [x.yon, x.giden, x.donen, x.hurda, x.firmadaKalan]);

test('4708 seferler zaman sırasıyla; her satırdan sonra firmada kalan, dönüş ve hurda düşerek', () => {
  assert.deepEqual(ozet(fasonSeferleri([h(4, 'donus', 3, { hurdaAdet: 1 }), h(1, 'gidis', 6), h(3, 'gidis', 4), h(2, 'donus', 5)], new Map())), [
    ['gidis', 6, null, null, 6], ['donus', null, 5, null, 1], ['gidis', 4, null, null, 5], ['donus', null, 3, 1, 1],
  ]);
  assert.deepEqual(fasonSeferleri([], new Map()), []);
});

test('4708 depodan çıkmayan gidiş firmada kalana girmez; düzeltme eksi gidiştir; aktarım aynı kimlikli gidişin depodaki adedini almaz', () => {
  assert.deepEqual(ozet(fasonSeferleri([h(1, 'gidis', 6), h(2, 'gidis', 4)], new Map([[2, 4]]))).map((x) => x[4]), [6, 6]);
  assert.deepEqual(ozet(fasonSeferleri([h(1, 'gidis', 6), h(2, 'gidis', -2, { tersHareketId: 1 })], new Map())), [['gidis', 6, null, null, 6], ['gidis-duzeltme', -2, null, null, 4]]);
  const l = fasonSeferleri([h(1, 'gidis', 9), h(1, 'donus', 8, { kaynak: 'aktarim', hurdaAdet: 1, zaman: '2026-12-05T08:00:00.000Z' })], new Map([[1, 0]]));
  assert.deepEqual(ozet(l), [['gidis', 9, null, null, 9], ['aktarim', null, 8, 1, 0]]);
});

test('4708 firmadaki adet: giden eksi dönen, hurda ve depoda bekleyen; eksiye düşmez, okunmayan dönüş sıfır sayılır', () => {
  assert.equal(fasondaAdet({ gonderilen: 10, donen: 4, hurda: 1 }, 2), 3);
  assert.equal(fasondaAdet({ gonderilen: 2, donen: 4, hurda: 0 }, 0), 0);
});

test('4708 sebep sırası talep ve siparişte aynı: fason, satış siparişi, üretim emri, serbest', () => {
  assert.equal(sebepSec({ fason: true, satis: true, emir: true }), 'fason');
  assert.equal(sebepSec({ fason: false, satis: true, emir: true }), 'siparis');
  assert.equal(sebepSec({ fason: false, satis: false, emir: true }), 'emir');
  assert.equal(sebepSec({ fason: false, satis: false, emir: false }), 'elle');
});
