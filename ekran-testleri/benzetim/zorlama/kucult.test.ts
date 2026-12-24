import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ayniIhlal, dogrula, kucult } from './kucult.ts';
import type { Adim } from './uretici.ts';

const a = (islem: string, ...secim: number[]): Adim => ({ islem, secim });
const DIZI = [a('x', 7), a('bol', 3, 9), a('y', 1), a('say', 4, 2), a('z', 5), a('gonder', 8, 8), a('w', 2), a('x', 1)];
// Hata yalnız bölme sayımdan, sayım gönderimden önceyse ve sayımın ikinci seçimi 2 ise çıkar.
const bozar = (d: readonly Adim[]): boolean => {
  const s = d.map((x) => x.islem);
  const say = d.find((x) => x.islem === 'say');
  return s.includes('bol') && s.indexOf('bol') < s.indexOf('say') && s.indexOf('say') < s.indexOf('gonder') && say?.secim[1] === 2;
};

for (const isci of [1, 3]) {
  test(`dizi hatayı veren en kısa hâline iner, gereken seçim korunur (${String(isci)} işçi)`, async () => {
    const k = await kucult(DIZI, { isci, bozarMi: (d) => Promise.resolve(bozar(d)) });
    assert.deepEqual(k.dizi, [a('bol', 0, 0), a('say', 0, 2), a('gonder', 0, 0)]);
    assert.equal(k.tamam, true);
  });
}

test('T30: başka kuralı ya da başka satırı bozan kısa dizi kabul edilmez', () => {
  const hedef = { kural: 'K1', yer: 'IST-7, statü OP 10' };
  const i = (kural: string, yer: string) => ({ kural, yer, beklenen: '', gelen: '' });
  assert.equal(ayniIhlal(hedef, [i('K6', 'IST-7, statü OP 10')]), false);
  assert.equal(ayniIhlal(hedef, [i('K1', 'IST-8, statü OP 20')]), false);
  assert.equal(ayniIhlal(hedef, [i('K6', 'IST-7'), i('K1', 'IST-7, statü OP 10')]), true);
});

test('süre dolunca eldeki en kısa hâl döner ve tamam denmez', async () => {
  let saat = 0;
  const k = await kucult(DIZI, { sureMs: 3, simdi: () => saat, bozarMi: (d) => { saat += 1; return Promise.resolve(bozar(d)); } });
  assert.equal(k.tamam, false);
  assert.ok(bozar(k.dizi));
});

test('kararsız dizi üç tekrarın kaçında bozduğunu söyler', async () => {
  let n = 0;
  assert.equal(await dogrula(DIZI, { bozarMi: () => Promise.resolve((n += 1) !== 2) }), 2);
});
