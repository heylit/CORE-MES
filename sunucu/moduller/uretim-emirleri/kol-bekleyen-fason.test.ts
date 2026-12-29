import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { butunOnculler, kolBekleyenFason } from './kurallar.ts';

describe('5381 kural: hatalı parçanın kolunu bekleyen fason', () => {
  const duz = [1, 2, 3, 4].map((n) => ({ id: n, sira: n }));
  const fason = { sira: 3, baslama: '2026-01-02T10:00:00Z' };
  const kol = (isEmriId: number, kapandi: string | null = null) => ({ isEmriId, kapandi });

  test('kol fasondan önceki herhangi bir operasyonda ayrılmışsa bekler; fasonun kendisinde ya da sonrasında ayrılan beklenmez', () => {
    assert.deepEqual([1, 2, 3, 4].map((n) => kolBekleyenFason(duz, fason, [kol(n)])), [true, true, false, false]);
    assert.equal(kolBekleyenFason(duz, fason, []), false);
  });

  test('fason başlamadan kapanmış kol sayılmaz, sonradan kapanan sayılır; başlamamış fason hiç beklemez', () => {
    assert.equal(kolBekleyenFason(duz, fason, [kol(1, '2026-01-02T09:59:59Z')]), false);
    assert.equal(kolBekleyenFason(duz, fason, [kol(1, fason.baslama)]), false);
    assert.equal(kolBekleyenFason(duz, fason, [kol(1, '2026-01-02T10:00:01Z')]), true);
    assert.equal(kolBekleyenFason(duz, fason, [kol(1, '2026-01-02T09:00:00Z'), kol(2)]), true);
    assert.equal(kolBekleyenFason(duz, { ...fason, baslama: null }, [kol(1)]), false);
  });

  test('dallı rotada yalnız fasona giden dallar sayılır', () => {
    const [a, b, a2, birlesen] = [
      { id: 1, sira: 1, onculler: [] }, { id: 2, sira: 2, onculler: [] }, { id: 3, sira: 3, onculler: [{ id: 1 }] }, { id: 4, sira: 4, onculler: [{ id: 2 }, { id: 3 }] },
    ];
    const l = [a!, b!, a2!, birlesen!];
    assert.deepEqual([...butunOnculler(l, birlesen!)].sort(), [1, 2, 3]);
    assert.deepEqual([...butunOnculler(l, a2!)], [1]);
    const dal = { ...a2!, baslama: fason.baslama };
    assert.deepEqual([kolBekleyenFason(l, dal, [kol(1)]), kolBekleyenFason(l, dal, [kol(2)])], [true, false], 'öteki dalın kolu bu fasonu bekletmez');
  });
});
