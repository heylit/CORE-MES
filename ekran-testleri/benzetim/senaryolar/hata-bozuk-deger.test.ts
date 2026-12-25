import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-bozuk-deger.ts';
import { reddet, sahteKos } from '../hata/sahte-sunucu.ts';
import type { Cagri, Sahte } from '../hata/sahte-sunucu.ts';

const miktar = (c: Cagri): unknown => (c.govde?.['satirlar'] as { miktar?: unknown; parti?: unknown }[] | undefined)?.[0];
const gecerli = (c: Cagri): boolean => (miktar(c) as { parti?: unknown }).parti !== undefined || (miktar(c) as { miktar?: unknown }).miktar === '12.5';
const sunucu = (ek: { durum?: number; virgul?: number; sayim?: number } = {}): Sahte => ({
  yuruyen: true,
  toplam: (k) => 10 + (k.cagrilar.some((c) => (miktar(c) as { miktar?: unknown } | undefined)?.miktar === '12.5') ? (ek.virgul ?? 12.5) : 0),
  yanit: (c) => {
    if (c.yol.endsWith('/mal-kabul') && !gecerli(c)) return reddet(ek.durum ?? 400, 'Geçersiz.');
    if (c.yol.endsWith('/siparisler/ekle')) return reddet(400, 'Termin geçersiz.');
    if (c.yol.endsWith('/counts/ekle')) return ek.sayim === undefined ? reddet(400, 'Adet geçersiz.') : { durum: ek.sayim, govde: { eklenen: 1, reddedilen: [] } };
    return undefined;
  },
});

describe('Y14: bozuk değer', () => {
  it('hepsi 400 alır, sayı değişmezse geçer', async () => { assert.deepEqual((await sahteKos(senaryo, sunucu())).dusen, []); });
  it('400 yerine 500 gelirse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ durum: 500 }))).dusen.join(), /^mal kabul miktarı boş/);
    assert.match((await sahteKos(senaryo, sunucu({ sayim: 500 }))).dusen.join(), /^sayım sıfır/);
  });
  it('kesirli sayım yazılırsa ya da 12.5 yerine 125 girerse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ sayim: 200 }))).dusen.join(), /hiçbir sayıyı değiştirmez/);
    assert.match((await sahteKos(senaryo, sunucu({ virgul: 125 }))).dusen.join(), /kg 135/);
  });
});
