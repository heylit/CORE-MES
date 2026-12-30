import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { balonOlcumleri, gecerliOlcumler, type SiraliOlcum } from './olcum-gecerliligi.ts';

const o = (id: number, d: Partial<SiraliOlcum & { uygun: boolean }> = {}) => ({ id, balonId: 1, zaman: '2026-12-30T08:00:00.000Z', parcaSirasi: null, parti: null, uygun: true, ...d });
const idler = (l: readonly { id: number }[]): number[] => l.map((x) => x.id).sort((a, b) => a - b);

describe('balonun geçerli ölçümleri (5682)', () => {
  test('sırası yazılı ölçüm yerini yalnız aynı sıra ve partinin sonraki ölçümüne bırakır', () => {
    assert.deepEqual(idler(gecerliOlcumler([o(1, { parcaSirasi: 1 }), o(2, { parcaSirasi: 2 }), o(3, { parcaSirasi: 1 })])), [2, 3]);
    assert.deepEqual(idler(gecerliOlcumler([o(1, { parcaSirasi: 1, parti: 1 }), o(2, { parcaSirasi: 1, parti: 2 })])), [1, 2]);
    assert.deepEqual(idler(gecerliOlcumler([o(1, { parcaSirasi: 1 }), o(2, { parcaSirasi: 1, balonId: 2 })])), [1, 2]);
  });
  test('sırası yazılmamış ölçüm sonraki her ölçüme yerini bırakır, kendisi sıralı ölçümü düşürmez', () => {
    assert.deepEqual(idler(gecerliOlcumler([o(1), o(2, { parcaSirasi: 5 })])), [2]);
    assert.deepEqual(idler(gecerliOlcumler([o(1, { parcaSirasi: 5 }), o(2)])), [1, 2]);
    assert.deepEqual(idler(gecerliOlcumler([o(1), o(2)])), [2]);
  });
  test('sonralık zamandır, zaman eşitse kimlik; giriş sırası önemsizdir', () => {
    assert.deepEqual(idler(gecerliOlcumler([o(9, { zaman: '2026-12-30T07:00:00.000Z' }), o(2)])), [2]);
    assert.deepEqual(idler(gecerliOlcumler([o(4), o(3)])), [4]);
  });
  test('balonu temsil eden ölçüm sınır dışı olandır, yoksa sonuncudur', () => {
    assert.equal(balonOlcumleri([o(1, { parcaSirasi: 1, uygun: false }), o(2, { parcaSirasi: 2 })]).get(1)?.id, 1);
    assert.equal(balonOlcumleri([o(1, { parcaSirasi: 1 }), o(2, { parcaSirasi: 2 })]).get(1)?.id, 2);
    assert.equal(balonOlcumleri([o(1, { uygun: false }), o(2)]).get(1)?.id, 2);
  });
});
