import { describe, expect, it } from 'vitest';
import type { OkutCozCevabi, SepetSatiri } from '#paylasilan/sozlesme/stok.ts';
import type { OkutHedefi } from './okut-akisi.ts';
import { bilinenHedefler, birakmaBasi, okutarakSec, okutulanSatirlar } from './birakma-secimi.ts';

// Okutarak bırakma (1919 a): sentetik kayıtlar.
const satir = (id: number, malzemeId: number, partiId: number | null, refakat: number | null = null): SepetSatiri => ({
  id, malzemeId, malzemeAd: `Deneme ${malzemeId}`, malzemeKod: `HM-${malzemeId}`, kaynakKonumId: 5, kaynakKonumKod: 'KABUL', partiId, partiEtiketi: partiId ? `LT-${partiId}` : null,
  miktar: '1', mevcut: '1', eklenme: '2026-11-03T08:00:00+03:00', refakat: refakat ? { id: refakat, etiket: `UE-000001-P${refakat}` } : null,
});
const SEPET = [satir(1, 10, 7), satir(2, 10, 8), satir(3, 20, null), satir(4, 30, 9, 4)];
const ORN_RAF: OkutHedefi = { konumId: 30, kod: 'ORN-R-1', ad: null, tur: 'raf_gozu', istasyonId: null };
const ORN_TORNA: OkutHedefi = { konumId: 21, kod: 'ORN-T1', ad: 'ORN Torna', tur: 'istasyon', istasyonId: 1 };
const giden = (id: number, h: Pick<OkutHedefi & { konumId: number }, 'konumId'> & { istasyonId: number | null; kod: string; ad: string | null }): SepetSatiri => ({ ...satir(id, 10 * id, null), hedef: h });
const mlz = (id: number, parti: number | null, refakat?: number) =>
  ({ tur: 'malzeme', malzeme: { id, kod: null, ad: null, birim: null }, parti: parti ? { id: parti, etiket: `LT-${parti}` } : null, yerler: [], baskaSepetler: [],
    ...(refakat ? { refakat: { id: refakat } } : {}) }) as unknown as OkutCozCevabi;

describe('okutarak birakma secimi', () => {
  it('lot o lotu, malzeme o malzemenin satirlarini, refakat karti kartin satirini secer; baska kod secmez', () => {
    expect(okutulanSatirlar(SEPET, mlz(10, 8))).toEqual([2]);
    expect(okutulanSatirlar(SEPET, mlz(10, null))).toEqual([1, 2]);
    expect(okutulanSatirlar(SEPET, mlz(30, 9, 4))).toEqual([4]);
    expect(okutulanSatirlar(SEPET, mlz(99, null))).toEqual([]);
    expect(okutulanSatirlar(SEPET, { tur: 'eski-kart', kod: 'UE:1', uretimEmriId: 1 })).toEqual([]);
  });
  it('ilk okutma hepsi secili durumu birakir, sonrakiler ekler; eslesmeyen okutma secimi bozmaz', () => {
    let d = birakmaBasi(SEPET, ORN_RAF);
    expect([...d.secili]).toEqual([1, 2, 3, 4]);
    d = okutarakSec(d, []);
    expect(d.okutuldu).toBe(false);
    d = okutarakSec(d, [2]);
    expect([...d.secili]).toEqual([2]);
    d = okutarakSec(d, [4]);
    expect([...d.secili]).toEqual([2, 4]);
  });
  it('5768: gidecegi yer baska olan satir isaretsiz baslar; hedefsiz ve hedefi bu yer olan isaretli; tek satir hep isaretli', () => {
    const buraya = giden(1, { konumId: 21, kod: 'ORN-T1', ad: 'ORN Torna', istasyonId: 1 }), baska = giden(2, { konumId: 22, kod: 'ORN-T2', ad: 'ORN Freze', istasyonId: 2 });
    const secili = (l: SepetSatiri[], h: OkutHedefi) => [...birakmaBasi(l, h).secili];
    expect(secili([buraya, baska, satir(3, 30, null)], ORN_TORNA)).toEqual([1, 3]);
    expect(secili([buraya, baska, satir(3, 30, null)], ORN_RAF)).toEqual([3]);
    expect(secili([baska], ORN_TORNA)).toEqual([2]);
    // Kişiye verilen, kişinin istasyonuna gider.
    expect(secili([buraya, baska], { alici: { kod: 'KSI-1', ad: 'ORN Kişi' }, istasyon: { id: 2, kod: 'ORN-T2', ad: 'ORN Freze' } } as unknown as OkutHedefi)).toEqual([2]);
  });
  it('5768: bilinen hedefler yer basina bir kez, kalem sirasiyla; hedefsiz satir katilmaz, yerin turu dogru', () => {
    const t = { konumId: 21, kod: 'ORN-T1', ad: 'ORN Torna', istasyonId: 1 }, a = { konumId: 40, kod: 'ORN-ARA', ad: null, istasyonId: null }, r = { konumId: 30, kod: 'ORN-R-1', ad: null, istasyonId: null };
    const l = bilinenHedefler([giden(1, a), giden(2, t), satir(3, 30, null), giden(4, a), giden(5, r)], { araAlanlar: [{ id: 40, kod: 'ORN-ARA', ad: 'ORN ara alan' }] });
    expect(l).toMatchObject([{ hedef: { konumId: 40, tur: 'ara_alan' }, ids: [1, 4] }, { hedef: { konumId: 21, tur: 'istasyon' }, ids: [2] }, { hedef: { konumId: 30, tur: 'raf_gozu' }, ids: [5] }]);
  });
});
