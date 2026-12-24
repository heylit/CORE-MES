import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import hepsiHatali from './hata-hepsi-hatali.ts';
import ikiRework from './hata-iki-rework.ts';
import { gonderilen, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Kurulum, Sahte } from '../hata/sahte-sunucu.ts';

const biten = (k: Kurulum): number => gonderilen(k, '"done"');
// Sepet uygulamadaki gibi sıradaki istasyonu söyler; iş bitince hammadde kartında parça kalmaz.
const sunucu = (son: number, ek: { yer?: number; giren?: readonly number[]; kalan?: number } = {}): Sahte => ({
  yuruyen: true, toplam: () => 3,
  yanit: (c, n, k) => {
    if (c.yol.includes('/istasyon-sepetleri')) {
      const kod = k.cagrilar.filter((x) => x.yol === '/api/istasyonlar')[ek.yer ?? 1]?.govde?.['kod'];
      return tamam({ cikan: [{ uretimEmriId: k.emirler[0]?.id, malzemeId: 5, partiId: 900, statuId: 61, sonraki: { kod } }] });
    }
    if (c.yol.endsWith('/giren-siniri')) return tamam({ giren: (ek.giren ?? [1, 2, 3])[n - 1] });
    if (c.yontem === 'GET' && /\/malzemeler\/\d+$/.test(c.yol) && biten(k) === son) return tamam({ satir: { toplam: '3' }, bakiyeler: ek.kalan === undefined ? [] : [{ miktar: String(ek.kalan), konumKod: 'X' }] });
    return undefined;
  },
});

describe('Z2: hepsi hatalı', () => {
  it('rework ile kurtulan 3 parça depoya girerse geçer', async () => { assert.deepEqual((await sahteKos(hepsiHatali, sunucu(4))).dusen, []); });
  it('teslim yeri başka istasyonu gösterirse düşer (4755)', async () => { assert.match((await sahteKos(hepsiHatali, sunucu(4, { yer: 0 }))).dusen.join(), /^Z2: teslim yeri OP 20 frezesi/); });
  it('rework ikinci kez hammadde düşerse düşer', async () => {
    assert.match((await sahteKos(hepsiHatali, { ...sunucu(4), bakiye: () => [{ statuId: null, adet: -3 }] })).dusen.join(), /tekrar 3'er sağlam: .*ham -3/);
  });
});

describe('Z3: iki kez rework', () => {
  it('OP 20 çıkışı 1, 2, 3 olur ve açık iş kalmazsa geçer', async () => { assert.deepEqual((await sahteKos(ikiRework, sunucu(7))).dusen, []); });
  it('ikinci rework ana emre dönmezse düşer', async () => {
    assert.match((await sahteKos(ikiRework, sunucu(7, { giren: [1, 2, 2] }))).dusen.join(), /^Z3: OP 20 çıkışı 3: giren 2/);
  });
  it('kolda açık adım ya da atölyede parça kalırsa düşer', async () => {
    assert.match((await sahteKos(ikiRework, { ...sunucu(7), is: () => ({ 26: { durum: 'bekliyor' } }) })).dusen.join(), /acik 2/);
    assert.match((await sahteKos(ikiRework, sunucu(7, { kalan: 2.5 }))).dusen.join(), /atolyede 2\.5/);
  });
});
