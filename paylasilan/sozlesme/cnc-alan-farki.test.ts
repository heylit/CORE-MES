import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alanFarki, alanOku, alanYaz, ayniMi, hesapGirdisiMi } from './cnc-alan-farki.ts';

test('fark kayıt düzeyinde bulunur; anahtar sırası ve tanımsız alan fark değildir', () => {
  assert.ok(ayniMi({ a: 1, b: [{ c: 2, d: 3 }] }, { b: [{ d: 3, c: 2 }], a: 1, e: undefined }));
  assert.deepEqual(alanFarki({ inv: { T1: { qty: 1 }, T2: { qty: 2 } }, custom: [1], x: 1 }, { inv: { T1: { qty: 1 }, T3: { qty: 3 } }, custom: [1, 2] }),
    [['inv', 'T2'], ['inv', 'T3'], ['custom'], ['x']]);
});

test('hiç yazılmamış liste boş liste sayılır: ilk kalem de kalem olarak bulunur', () => {
  assert.deepEqual(alanFarki({}, { inv: { T1: 1 }, mo: {} }), [['inv', 'T1']]);
  assert.deepEqual(alanFarki({ inv: { T1: 1 } }, {}), [['inv', 'T1']]);
  assert.deepEqual(alanFarki({ x: null }, { x: 3 }), [['x']]);
});

test('alan okunur, yazılır ve kaldırılır; kaynak nesne değişmez', () => {
  const d = { inv: { T1: 1 } };
  assert.deepEqual(alanYaz(d, ['inv', 'T2'], 2), { inv: { T1: 1, T2: 2 } });
  assert.deepEqual(alanYaz(d, ['inv', 'T1'], undefined), { inv: {} });
  assert.deepEqual(alanYaz(d, ['mo', 'm1'], 3), { inv: { T1: 1 }, mo: { m1: 3 } });
  assert.deepEqual([alanOku(d, ['inv', 'T1']), alanOku(d, ['mo', 'm1']), d], [1, undefined, { inv: { T1: 1 } }]);
});

test('hesap girdileri çakışmaz; takım ömrü kalibrasyonu ortak bilgidir', () => {
  assert.deepEqual([hesapGirdisiMi(['stock', 'ax']), hesapGirdisiMi(['life', 'vc']), hesapGirdisiMi(['life', 'cal']), hesapGirdisiMi(['inv', 'T1'])], [true, true, false, false]);
});
