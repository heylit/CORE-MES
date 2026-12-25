import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ayrilmisEngeli, kaynaktanSec, kendiPayindanSec, miktarinAdedi, onFarki, yerindeDegilEngeli } from './devreye-alma-kurallar.ts';

const HAREKET = { tur: 'cikis', cikisNedeni: 'sevk', zaman: '2026-12-23T08:05:00Z', miktar: '3.500', aciklama: 'ORN sevk', fisId: null, fisTuru: null } as const;
describe('devreye almanın geri alınmasını durduran nedenler (4760)', () => {
  const satir = { konum: 'ORN raf', malzeme: 'ORN flanş', birim: 'adet', miktar: '20.000', kalan: '16.500' };
  test('yerinde olmayan parçada son hareket türü, miktarı, anı ve açıklamasıyla söylenir', () => {
    assert.equal(yerindeDegilEngeli({ ...satir, cikis: HAREKET }),
      'ORN raf: devreye almanın girdiği 20 adet ORN flanş yerinde değil (kalan 16,5 adet). Son hareket: sevk · 3,5 adet · 23.12.2026 11:05 · ORN sevk. Önce onu geri alın.');
    assert.match(yerindeDegilEngeli({ ...satir, birim: null, cikis: { ...HAREKET, tur: 'transfer', cikisNedeni: null, aciklama: null } }), /20 ORN flanş .*taşıma ya da statü değişimi · 3,5 · /);
  });
  test('çıkış hareketi yoksa parça yoldaki teslime ayrılmıştır', () => {
    assert.match(yerindeDegilEngeli({ ...satir, cikis: null }), /yoldaki bir teslime ayrılmış/);
  });
  test('ayrılmış parçada ayrılmamış miktar söylenir', () => {
    assert.match(ayrilmisEngeli({ ...satir, ayrilmamis: '15.000' }), /20 adet ORN flanş emre ayrılmış; ayrılmamış 15 adet var/);
  });
});

describe('devreye alma: önündeki parça ve kaynak (4760)', () => {
  test('eksik: yazılmış devir ve elle çevrilen düşülür; elle çevrilen tek başına fazla doğurmaz', () => {
    assert.deepEqual(onFarki({ gereken: 40n, yazilmis: 0n, elle: 0n }), { yon: 'eksik', miktar: 40n, elleKapatan: 0n });
    assert.deepEqual(onFarki({ gereken: 40n, yazilmis: 15n, elle: 5n }), { yon: 'eksik', miktar: 20n, elleKapatan: 5n });
    assert.equal(onFarki({ gereken: 40n, yazilmis: 40n, elle: 0n }), null);
    assert.equal(onFarki({ gereken: 40n, yazilmis: 0n, elle: 60n }), null);
    assert.deepEqual(onFarki({ gereken: 40n, yazilmis: 0n, elle: -5n }), { yon: 'eksik', miktar: 40n, elleKapatan: 0n });
  });
  test('fazla: yazılmış devir gerekeni aşar ya da sonraki adım öncülden çok saymıştır', () => {
    assert.deepEqual(onFarki({ gereken: 15n, yazilmis: 40n, elle: 0n }), { yon: 'fazla', miktar: 25n, elleKapatan: 0n });
    assert.deepEqual(onFarki({ gereken: -25n, yazilmis: 0n, elle: 0n }), { yon: 'fazla', miktar: 25n, elleKapatan: 0n });
  });
  test('miktarın parça karşılığı planın oranıyla, en yakın tam parça; işaret korunur', () => {
    assert.equal(miktarinAdedi(5_000n, 10, 2_500n), 20);
    assert.equal(miktarinAdedi(-5_000n, 10, 2_500n), -20);
    assert.equal(miktarinAdedi(333n, 3, 1_000n), 1);
    assert.equal(miktarinAdedi(500n, 1, 0n), 0);
  });
  test('kaynak sırayla alınır, tavan aşılmaz, yetmeyen söylenir', () => {
    const l = [{ konumId: 1, partiId: 1, serbest: 20n }, { konumId: 2, partiId: 2, serbest: 30n }];
    assert.deepEqual([kaynaktanSec(l, 25n, 100n)].map((x) => [x.secilen.map((s) => s.alinan), x.eksik]), [[[20n, 5n], 0n]]);
    assert.deepEqual([kaynaktanSec(l, 70n, 100n)].map((x) => [x.secilen.map((s) => s.alinan), x.eksik]), [[[20n, 30n], 20n]]);
    assert.deepEqual([kaynaktanSec(l, 40n, 10n)].map((x) => [x.secilen.map((s) => s.alinan), x.eksik]), [[[10n], 30n]], 'başka emre ayrılan önerilmez');
    assert.deepEqual(kaynaktanSec([], 5n, 5n), { secilen: [], eksik: 5n });
  });
  test('5037: önce her satırdaki kendi payı, sonra sahipsiz kalan, en son başkasınınki; satır başına tek alım', () => {
    const sec = (istenen: bigint, ...l: [bigint, bigint, bigint][]) => {
      const { secilen, eksik } = kendiPayindanSec(l.map(([serbest, kendi, sahipsiz], konumId) => ({ konumId, partiId: null, serbest, kendi, sahipsiz })), istenen);
      return [secilen.map((x) => [x.konumId, x.alinan]), eksik];
    };
    assert.deepEqual(sec(5n, [5n, 0n, 0n], [6n, 6n, 0n]), [[[1, 5n]], 0n], 'T1');
    assert.deepEqual(sec(5n, [5n, 0n, 0n], [4n, 0n, 4n], [3n, 3n, 0n]), [[[1, 2n], [2, 3n]], 0n], 'T2');
    assert.deepEqual(sec(5n, [4n, 0n, 4n], [4n, 0n, 4n]), [[[0, 4n], [1, 1n]], 0n], 'T3: kendi parçası yoksa sıra değişmez');
    assert.deepEqual(sec(5n, [6n, 2n, 0n], [3n, 3n, 0n]), [[[0, 2n], [1, 3n]], 0n], 'T9');
    assert.deepEqual(sec(7n, [6n, 2n, 0n], [3n, 3n, 0n]), [[[0, 4n], [1, 3n]], 0n], 'yetmezse başkasınınki en son');
    assert.deepEqual(sec(5n, [2n, 9n, 0n]), [[[0, 2n]], 3n], 'pay satırdaki serbesti aşamaz');
  });
});
