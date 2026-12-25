import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-iki-yol.ts';
import { reddet, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

const sunucu = (ek: { terminal?: boolean; elle?: boolean; bakiye?: Sahte['bakiye'] } = {}): Sahte => ({
  yuruyen: true, ...(ek.bakiye === undefined ? {} : { bakiye: ek.bakiye }),
  yanit: (c) => {
    const g = JSON.stringify(c.govde ?? null);
    if (ek.terminal !== false && c.yol.endsWith('/counts/ekle') && g.includes('"scrap"') && !g.includes('"reason"')) return tamam({ eklenen: 0, reddedilen: [{ ileti: 'Hurda nedeni seçin.' }] });
    if (ek.elle !== false && c.yol.endsWith('/elle-hareket') && g.includes('"hurdaNedeniId":null')) return reddet(400, 'Hurda nedeni zorunlu.');
    return undefined;
  },
});

describe('Y12: aynı iş üç yoldan', () => {
  it('üç yolda da aynı sayı, iki yolda da aynı ret varsa geçer', async () => {
    const s = await sahteKos(senaryo, sunucu());
    assert.deepEqual(s.dusen, []);
    assert.equal(s.adimlar.filter((x) => x.adim.startsWith('Y12: ')).length, 3);
  });
  it('yan yol nedensiz hurdayı kabul ederse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ terminal: false }))).dusen.join(), /^nedensiz hurda \(terminal\)/);
    assert.match((await sahteKos(senaryo, sunucu({ elle: false }))).dusen.join(), /^nedensiz hurda \(elle giriş\)/);
  });
  it('ret başka bir nedenden gelirse düşer', async () => {
    const baska = (yol: string, c: ReturnType<typeof tamam>) => sahteKos(senaryo, { yuruyen: true, yanit: (i, ...kalan) => {
      const g = JSON.stringify(i.govde ?? null);
      return i.yol.endsWith(yol) && ((g.includes('"scrap"') && !g.includes('"reason"')) || g.includes('"hurdaNedeniId":null')) ? c : sunucu().yanit?.(i, ...kalan);
    } });
    assert.match((await baska('/counts/ekle', tamam({ eklenen: 0, reddedilen: [{ ileti: 'İş çalışmıyor.' }] }))).dusen.join(), /^nedensiz hurda \(terminal\)/);
    assert.match((await baska('/elle-hareket', reddet(400, 'Adım başlamadı.'))).dusen.join(), /^nedensiz hurda \(elle giriş\)/);
  });
  // İkinci yolun istasyonu, açılan üçüncü istasyondur.
  it('elle girişte malzeme bir kez daha düşerse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ bakiye: () => [{ ist: 2, statuId: null, adet: -1 }] }))).dusen.join(), /^Y12: elle giriş.*ham -1/);
  });
});
