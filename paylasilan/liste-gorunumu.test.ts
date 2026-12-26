import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saklanabilirMi } from './liste-gorunumu.ts';

test('saklanamayan karakter anahtarda ve iç içe değerde de bulunur; Türkçe harf, emoji ve kaçışlı yazı geçer', () => {
  for (const d of [null, 3, 'ç', {}, ['a'], { a: [1, null, { b: 'ğ \u{1F600} \\u0000' }] }]) assert.equal(saklanabilirMi(d), true, JSON.stringify(d));
  for (const d of ['\u0000', { a: [{ b: 'x\u0000' }] }, { 'a\u0000': 1 }, { a: '\udc00' }, ['\ud800a']]) assert.equal(saklanabilirMi(d), false, JSON.stringify(d));
});
