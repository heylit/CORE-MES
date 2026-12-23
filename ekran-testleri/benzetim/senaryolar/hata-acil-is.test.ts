import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-acil-is.ts';
import { gonderilen, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

const sunucu = (dolu: boolean, ek: Partial<Sahte> = {}): Sahte => ({
  yuruyen: true, ...ek,
  yanit: (c, _, k) => (dolu && JSON.stringify(c.govde ?? null).includes('"running"') && gonderilen(k, '"running"') === 2 ? tamam({ eklenen: 0, reddedilen: [{ ileti: 'Tezgâh dolu.' }] }) : undefined),
});

describe('Z12: araya acil iş', () => {
  it("B reddedilir, A durunca biter, A 4'ten sürerse geçer", async () => { assert.deepEqual((await sahteKos(senaryo, sunucu(true))).dusen, []); });
  it('A çalışırken B de başlarsa düşer', async () => { assert.match((await sahteKos(senaryo, sunucu(false))).dusen.join(), /^A çalışırken B'yi başlatmayı dener/); });
  it("araya giren iş A'nın sayacını bozarsa düşer", async () => {
    const s = await sahteKos(senaryo, sunucu(true, { is: (k, n): Record<number, Record<string, unknown>> => (n === 0 && gonderilen(k, '"done"') === 1 ? { 10: { sayim: { saglam: 0, hurda: 0, hatali: 0 } } } : {}) }));
    assert.match(s.dusen.join(), /A'nın sayacı 4: A 0/);
  });
});
