import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AlanGecisi, alandakiKapananlar } from './kurallar.ts';

// 5415: sevkiyat alanında fason için duran, adımı kalkmış parça. Alanlar 1 ve 2; null alan dışıdır.
const gecis = (nereden: number | null, nereye: number | null, miktar: number, ek: Partial<AlanGecisi> = {}): AlanGecisi =>
  ({ uretimEmriId: 7, statuId: null, nereden, nereye, miktar: `${String(miktar)}.000`, notlu: false, kapali: false, ...ek });
const notlu = { notlu: true, kapali: true };
const kalan = (l: AlanGecisi[]): number => Number(alandakiKapananlar(l).reduce((t, x) => t + x.miktar, 0n)) / 1000;

test('notlu parça elle geçişte notunu taşır; geri alınınca kayıt biter', () => {
  assert.equal(kalan([gecis(null, 1, 5, notlu)]), 5);
  assert.equal(kalan([gecis(null, 1, 5, notlu), gecis(1, 2, 5)]), 5);
  assert.equal(kalan([gecis(null, 1, 5, notlu), gecis(1, 2, 5), gecis(2, null, 5)]), 0);
  assert.equal(kalan([gecis(null, 1, 5, notlu), gecis(1, 2, 2), gecis(1, null, 3)]), 2);
});
test('elle konmuş parça ancak fason için taşınınca sayılır; önce çıkan, sonra geleni silmez', () => {
  assert.equal(kalan([gecis(1, 2, 7)]), 0);
  assert.equal(kalan([gecis(1, 2, 7, notlu)]), 7);
  assert.equal(kalan([gecis(1, 2, 7, notlu), gecis(null, 1, 3, notlu), gecis(1, 2, 1, notlu), gecis(2, null, 2)]), 8);
  assert.equal(kalan([gecis(1, null, 5), gecis(null, 1, 7, notlu)]), 7);
});
test('adımı açık olan parça sayılmaz ve önce o çıkar; iş ve hâl ayrı izlenir', () => {
  const acik = { notlu: true };
  assert.equal(kalan([gecis(null, 1, 4, acik)]), 0);
  assert.equal(kalan([gecis(null, 1, 4, acik), gecis(null, 1, 3, notlu), gecis(1, null, 5)]), 2);
  assert.deepEqual(alandakiKapananlar([gecis(null, 1, 4, { ...notlu, statuId: 2 }), gecis(null, 1, 1, notlu), gecis(null, 2, 2, notlu), gecis(null, 1, 3, { ...notlu, uretimEmriId: 6 }), gecis(1, null, 9, { uretimEmriId: 8 })]),
    [{ uretimEmriId: 6, statuId: null, miktar: 3000n }, { uretimEmriId: 7, statuId: null, miktar: 3000n }, { uretimEmriId: 7, statuId: 2, miktar: 4000n }]);
});
test('rastgele geçişlerde parça parça izlemeyle aynı sonucu verir', () => {
  let tohum = 5415;
  const rastgele = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor(tohum / 65536) % n; };
  const ONCE = ['acik', 'kapali', 'notsuz'];
  for (let i = 0; i < 4000; i += 1) {
    const alanlar: Record<number, string[]> = { 1: [], 2: [], 3: [] };
    const l: AlanGecisi[] = [];
    for (let k = 0; k < 10; k += 1) {
      const nereden = [null, 1, 2, 3][rastgele(4)]!;
      const nereye = [null, 1, 2, 3][rastgele(4)]!;
      const isaret = ONCE[rastgele(3)]!;
      const adet = 1 + rastgele(5);
      if (nereden === nereye || (nereden !== null && alanlar[nereden]!.length < adet) || (nereye === null && isaret !== 'notsuz')) continue;
      const parcalar = nereden === null ? Array.from({ length: adet }, () => 'notsuz') : alanlar[nereden]!.sort((x, y) => ONCE.indexOf(x) - ONCE.indexOf(y)).splice(0, adet);
      if (nereye !== null) alanlar[nereye]!.push(...parcalar.map((p) => (isaret === 'notsuz' ? p : isaret)));
      // Alan dışından notsuz giren sorguda yoktur.
      if (nereden !== null || isaret !== 'notsuz') l.push(gecis(nereden, nereye, adet, { notlu: isaret !== 'notsuz', kapali: isaret === 'kapali' }));
    }
    assert.equal(kalan(l), Object.values(alanlar).flat().filter((x) => x === 'kapali').length, JSON.stringify(l));
  }
});
