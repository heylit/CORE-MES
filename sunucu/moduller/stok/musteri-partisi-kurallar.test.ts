import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { musteriPaylari, musteriliRezerveSiniri, rezerveSiniri, type MusteriKaplari } from './kurallar.ts';

const A = 1, B = 2;
const kap = (toplam: number, sahipli: [number, number][], ayrilanlar: [number | null, number][] = []): MusteriKaplari => ({
  toplam: BigInt(toplam), sahipli: new Map(sahipli.map(([f, m]) => [f, BigInt(m)])), ayrilanlar: ayrilanlar.map(([musteri, m]) => ({ musteri, miktar: BigInt(m) })),
});
const sinir = (k: MusteriKaplari, musteri: number | null): number => Number(musteriliRezerveSiniri(k, musteri, 1000n));

describe('müşterinin partisi olan kartta bir işin kullanabileceği (5459)', () => {
  it('başka iş yalnız bizimkini, müşterinin işi ikisini kullanır', () => {
    const k = kap(100, [[A, 60]]);
    assert.deepEqual([sinir(k, B), sinir(k, null), sinir(k, A)], [40, 40, 100]);
  });
  it('müşterinin işine ayrılan önce onun partisinden düşer, aşan kısmı bizimkinden', () => {
    assert.equal(sinir(kap(100, [[A, 60]], [[A, 60]]), B), 40);
    assert.equal(sinir(kap(100, [[A, 60]], [[A, 80]]), B), 20);
    assert.equal(sinir(kap(100, [[A, 60]], [[A, 50]]), A), 50);
    assert.equal(sinir(kap(100, [[A, 60]], [[B, 40]]), A), 60);
  });
  it('bizimkinin eksisi müşterinin partisindeki hakkı azaltmaz', () => {
    const k = kap(40, [[A, 60]]);
    assert.deepEqual([sinir(k, A), sinir(k, B)], [60, 0]);
  });
  it('bizden alınabilen, öteki işlere düşen payı aşmaz', () => {
    assert.deepEqual(musteriPaylari(kap(100, [[A, 60]], [[B, 40]]), A), { kendi: 60n, bizden: 0n });
  });
  it('müşterinin partisi yoksa sınır bugünkü hesapla aynıdır', () => {
    for (let t = -5; t <= 20; t += 5) for (let r = 0; r <= 25; r += 5) for (const m of [A, null]) {
      assert.equal(musteriliRezerveSiniri(kap(t, [], [[m, r]]), B, 12n), rezerveSiniri(BigInt(t), BigInt(r), 12n));
    }
  });
  it('işlerin aldığı toplam, hangi sırayla alınırsa alınsın eldekini ve sahibinin kabını aşmaz', () => {
    let x = 7;
    const r = (n: number): number => { x = (x * 1103515245 + 12345) % 2147483648; return x % n; };
    for (let i = 0; i < 3000; i++) {
      const la = r(50), lb = r(50), biz = r(50), alinan: [number | null, number][] = [];
      for (let j = 0; j < 6; j++) {
        const m = [A, B, null][r(3)]!;
        const al = Number(musteriliRezerveSiniri(kap(la + lb + biz, [[A, la], [B, lb]], alinan), m, BigInt(r(60))));
        alinan.push([m, al]);
      }
      const t = (m: number | null): number => alinan.filter((y) => y[0] === m).reduce((s, y) => s + y[1], 0);
      const bizden = t(null) + Math.max(0, t(A) - la) + Math.max(0, t(B) - lb);
      assert.ok(bizden <= biz, `bizimkinden ${String(bizden)}, duran ${String(biz)}`);
    }
  });
});
