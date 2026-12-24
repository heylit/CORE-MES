import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ogeSemasi, type Oge } from './formlar.ts';
import { ogeSorunu } from './formlar-oge-siniri.ts';

const ortak = { anahtar: 'a', baslik: 'ORN', ipucu: null };
const alan = { ...ortak, tur: 'alan', tip: 'secim', zorunlu: false, birim: null, secenekler: ['ORN'] } as Oge;
const madde = { ...ortak, tur: 'kontrol-maddeleri', maddeler: ['ORN'], udVar: true } as Oge;
const puan = { ...ortak, tur: 'puan-tablosu', olcutler: [{ ad: 'ORN', agirlik: 1 }], olcek: 5, esik: null } as Oge;
const tablo = { ...ortak, tur: 'tablo', sutunlar: [{ ad: 'ORN', tur: 'metin' }], satirEnCok: 200 } as Oge;
const metin = { ...ortak, tur: 'sabit-metin', metin: 'ORN' } as Oge;
const imza = { ...ortak, tur: 'imza-kutulari', roller: ['ORN'] } as Oge;
const x = (n: number): string => 'x'.repeat(n);
const cok = <T>(n: number, d: T): T[] => Array.from({ length: n }, () => d);

// Her sınırın tam üstü geçer, bir fazlası iki yerde de geçmez: ekranın dediği ile sunucunun yaptığı ayrışmaz.
test('öğe sınırı sözleşmeyle aynı yerde keser', () => {
  const sinirlar: [string, (n: number) => object, Oge, number][] = [
    ['ad', (n) => ({ baslik: x(n) }), alan, 120], ['ipucu', (n) => ({ ipucu: x(n) }), madde, 200], ['birim', (n) => ({ birim: x(n) }), alan, 12],
    ['seçenek sayısı', (n) => ({ secenekler: cok(n, 'a') }), alan, 20], ['seçenek', (n) => ({ secenekler: [x(n)] }), alan, 60],
    ['madde sayısı', (n) => ({ maddeler: cok(n, 'a') }), madde, 60], ['madde', (n) => ({ maddeler: [x(n)] }), madde, 200],
    ['ölçüt sayısı', (n) => ({ olcutler: cok(n, { ad: 'a', agirlik: 1 }) }), puan, 30], ['ölçüt', (n) => ({ olcutler: [{ ad: x(n), agirlik: 1 }] }), puan, 120],
    ['sütun sayısı', (n) => ({ sutunlar: cok(n, { ad: 'a', tur: 'metin' }) }), tablo, 20], ['sütun', (n) => ({ sutunlar: [{ ad: x(n), tur: 'metin' }] }), tablo, 80],
    ['basılı satır', (n) => ({ sabitSatirlar: cok(n, ['a']) }), tablo, 100], ['hücre', (n) => ({ sabitSatirlar: [[x(n)]] }), tablo, 300],
    ['yazı', (n) => ({ metin: x(n) }), metin, 4000], ['imza sayısı', (n) => ({ roller: cok(n, 'a') }), imza, 6], ['imza', (n) => ({ roller: [x(n)] }), imza, 40],
  ];
  for (const [ad, ek, oge, sinir] of sinirlar) {
    for (const [n, gecer] of [[sinir, true], [sinir + 1, false]] as const) {
      const o = { ...oge, ...ek(n) } as Oge;
      assert.deepEqual([ogeSorunu(o) === null, ogeSemasi.safeParse(o).success], [gecer, gecer], `${ad} ${String(n)}`);
    }
  }
  for (const o of [{ ...alan, baslik: ' ' }, { ...madde, maddeler: [] }, { ...imza, roller: [' '] }, { ...metin, metin: ' ' }, { ...puan, olcutler: [] }] as Oge[]) {
    assert.deepEqual([ogeSorunu(o) === null, ogeSemasi.safeParse(o).success], [false, false], JSON.stringify(o));
  }
});
