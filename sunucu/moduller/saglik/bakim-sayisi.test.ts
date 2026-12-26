import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { BAKIM_SAYISI_TAZELIGI_MS, bakimSayaci } from './bakim-sayisi.ts';

test('bakım sayısı dakikada bir okunur; okunamayan sayı null, sıfır değil', async () => {
  const cevaplar: (number | null)[] = [2, null, 1];
  let [saat, okuma] = [0, 0];
  const say = bakimSayaci(() => {
    const c = cevaplar[okuma];
    okuma += 1;
    return c === null || c === undefined ? Promise.reject(new Error('okunamadı')) : Promise.resolve(c);
  }, () => saat);
  const db = {} as Db;
  assert.deepEqual([await say(db), await say(db), okuma], [2, 2, 1]);
  saat = BAKIM_SAYISI_TAZELIGI_MS;
  assert.equal(await say(db), null);
  saat *= 2;
  assert.deepEqual([await say(db), okuma], [1, 3]);
});
