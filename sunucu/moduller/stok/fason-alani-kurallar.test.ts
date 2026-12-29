import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AlanGecisi, alandakiNotlular, fasonuKalkan, type GidisKaynagi, gidisSirasi, type OrtakPay, ortakPayiBol } from './kurallar.ts';

// 5415: sevkiyat alanında fason için duran, adımı kalkmış parça. Alanlar 1 ve 2; null alan dışıdır.
const gecis = (nereden: number | null, nereye: number | null, miktar: number, ek: Partial<AlanGecisi> = {}): AlanGecisi =>
  ({ uretimEmriId: 7, statuId: null, nereden, nereye, miktar: `${String(miktar)}.000`, notlu: false, kapali: false, ...ek });
const notlu = { notlu: true, kapali: true };
const kapananlar = (l: AlanGecisi[]) => alandakiNotlular(l).map((n) => ({ uretimEmriId: n.uretimEmriId, statuId: n.statuId, miktar: fasonuKalkan(n, null) })).filter((x) => x.miktar > 0n);
const kalan = (l: AlanGecisi[]): number => Number(kapananlar(l).reduce((t, x) => t + x.miktar, 0n)) / 1000;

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
  assert.deepEqual(kapananlar([gecis(null, 1, 4, { ...notlu, statuId: 2 }), gecis(null, 1, 1, notlu), gecis(null, 2, 2, notlu), gecis(null, 1, 3, { ...notlu, uretimEmriId: 6 }), gecis(1, null, 9, { uretimEmriId: 8 })]),
    [{ uretimEmriId: 6, statuId: null, miktar: 3000n }, { uretimEmriId: 7, statuId: null, miktar: 3000n }, { uretimEmriId: 7, statuId: 2, miktar: 4000n }]);
});
test('bölünen işte adımı kalkan iş varsa açık adımların göndereceğinden fazlası kapalıdır; yoksa hiçbiri', () => {
  const n = { acik: 7000n, kapali: 2000n };
  assert.equal(fasonuKalkan({ acik: 9000n, kapali: 0n }, { gidecek: 0n, adimiKalkan: false }), 0n);
  assert.equal(fasonuKalkan(n, { gidecek: 5000n, adimiKalkan: false }), 4000n, 'taşımanın kendi adımı kalkmış');
  assert.equal(fasonuKalkan(n, { gidecek: 9000n, adimiKalkan: true }), 0n);
  assert.equal(fasonuKalkan(n, { gidecek: 5000n, adimiKalkan: true }), 4000n);
  assert.equal(fasonuKalkan(n, { gidecek: 0n, adimiKalkan: true }), 9000n);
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

test('ortak lotta aile adedine göre bölüşür: eksik kalan öteki işin artanını alır, fazlası kimseye yazılmaz', () => {
  const pay = (adim: number, p: number, ek: Partial<OrtakPay> = {}): OrtakPay => ({ adim, konumId: 1, partiId: 5, kaliteDurumu: 'serbest', serbest: 7000n, pay: BigInt(p), ...ek });
  const bol = (l: OrtakPay[], gidecekler: number[]) => ortakPayiBol(l, gidecekler.map(BigInt)).map((x) => x.map((y) => [y.konumId, y.partiId, Number(y.miktar)]));
  assert.deepEqual(bol([pay(0, 2800), pay(1, 4200)], [3000, 4000]), [[[1, 5, 3000]], [[1, 5, 4000]]]);
  assert.deepEqual(bol([pay(0, 7000)], [3000]), [[[1, 5, 3000]]], 'öteki iş kalktı: 4 sahipsiz');
  assert.deepEqual(bol([pay(0, 7000), pay(1, 7000)], [7000, 7000]), [[[1, 5, 7000]], []], 'aynı satır iki kez yazılmaz');
  assert.deepEqual(bol([pay(0, 2000), pay(0, 5000, { konumId: 2 })], [4000]), [[[1, 5, 2000], [2, 5, 2000]]], 'öndeki alan önce');
});
test('gidişin sırası: depocuda kalite önce, alamayan kişide deponun elindeki önce; gidecek adetten fazlası sayılmaz', () => {
  const k = (alanda: number, istasyonda: number, depoda: number): GidisKaynagi => ({ alanda: BigInt(alanda) * 500n, istasyonda: BigInt(istasyonda) * 500n, depoda: BigInt(depoda) * 500n });
  const sira = (l: GidisKaynagi[], alir: boolean, gidecek = 99) => gidisSirasi(l, { alir, birim: '0.5', gidecek }).map((x) => [x.istasyonda ? 'istasyon' : 'depo', x.adet]);
  const l = [k(1, 2, 3), k(4, 5, 6)];
  assert.deepEqual(sira(l, true), [['depo', 1], ['istasyon', 2], ['depo', 3], ['depo', 4], ['istasyon', 5], ['depo', 6]]);
  assert.deepEqual(sira(l, false), [['depo', 4], ['depo', 10], ['istasyon', 2], ['istasyon', 5]]);
  assert.deepEqual([sira(l, true, 2), sira(l, false, 14), sira([k(0, 0, 0)], true)], [[['depo', 1], ['istasyon', 1]], [['depo', 4], ['depo', 10]], []]);
});
