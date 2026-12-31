import { describe, expect, it } from 'vitest';
import type { AdimMatrisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { adimOzeti } from './adim-ozeti.ts';

type MatrisEmri = AdimMatrisiCevabi['emirler'][number];
type Adim = MatrisEmri['adimlar'][number];
const adim = (opNo: number, sistemStatusu: Adim['sistemStatusu'], elle: Adim['elle'] = null) =>
  ({ isEmriId: opNo, opNo, ad: `Adım ${String(opNo)}`, durum: 'bekliyor', hedef: 10, yapilan: 0, yuzde: 0, sistemStatusu, elle, sablondanFark: 0, maddeler: [] }) as Adim;
const emir = (adimlar: Adim[]) => ({ emirId: 1, emirNo: 'E', urun: { kod: 'K', ad: 'A' }, durum: 'basladi', teslim: null, adimlar }) as MatrisEmri;

describe('4626 listede adım durumu özeti', () => {
  it('ilk bitmemiş adım ve statüsü; biten / toplam', () => {
    expect(adimOzeti(emir([adim(10, 'bitti'), adim(20, 'uretimde'), adim(30, 'onceki')]))).toEqual({ is: expect.objectContaining({ opNo: 20 }), opNo: 20, ad: 'Adım 20', statu: 'uretimde', elle: false, biten: 1, toplam: 3 });
  });
  it('elle yazılan statü sistemin önündedir; iptal adım sayılmaz', () => {
    const e = emir([adim(10, 'iptal'), adim(20, 'baslayabilir', { statu: 'malzeme', not: null, kisiAdi: 'K', zaman: '2026-12-19T10:00:00Z' })]);
    expect(adimOzeti(e)).toMatchObject({ opNo: 20, statu: 'malzeme', elle: true, biten: 0, toplam: 1 });
  });
  it('bütün adımlar bittiyse adım yok', () => {
    expect(adimOzeti(emir([adim(10, 'bitti')]))).toMatchObject({ opNo: null, statu: null, biten: 1, toplam: 1 });
  });
});
