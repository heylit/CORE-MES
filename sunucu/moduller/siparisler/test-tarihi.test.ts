import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kaydir } from './test-tarihi.ts';

test('3869: test tarihi yazıldığı hafta aynen döner; sonra tam hafta kayar, aralık ve haftanın günü korunur', () => {
  assert.equal(kaydir('2026-10-19', '2026-11-29'), '2026-10-19');
  assert.equal(kaydir('2026-10-19', '2026-12-05'), '2026-10-19');
  assert.equal(kaydir('2026-10-19', '2026-12-06'), '2026-10-26');
  const bugun = '2028-12-01';
  const a = kaydir('2026-10-19', bugun);
  const b = kaydir('2026-11-15', bugun);
  assert.equal((Date.parse(b) - Date.parse(a)) / 86_400_000, 27);
  assert.equal(new Date(a).getUTCDay(), new Date('2026-10-19').getUTCDay());
  const uzaklik = (Date.parse(bugun) - Date.parse(kaydir('2026-11-29', bugun))) / 86_400_000;
  assert.ok(uzaklik >= 0 && uzaklik < 7, String(uzaklik));
});
