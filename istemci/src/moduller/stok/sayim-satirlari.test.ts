import { describe, expect, it } from 'vitest';
import type { BakiyeSatiri } from '#paylasilan/sozlesme/stok.ts';
import { birlikteEksikler, sayilacakGoz, sayimGovdesiKur } from './sayim-satirlari.ts';

const satir = (o: Partial<BakiyeSatiri>): BakiyeSatiri => ({
  id: 1, malzemeId: 1, malzemeAd: 'Deneme mil', konumId: 41, konumKod: 'A-01-1', partiId: null, partiEtiketi: null, miktar: '5.000', ilkGiris: '2026-11-01T09:00:00+03:00', ambalaj: null, statuId: null, kaliteDurumu: 'serbest', ...o,
});
const goz = (tur: string, ...bakiyeler: BakiyeSatiri[]) => sayilacakGoz({ bakiyeler, sonHareketId: 90, konum: { id: 41, tur } });

describe('5013: eksiye düşmüş işlem görmüş satır', () => {
  it('nedeni olan satır listeye girmez ve istenmez; nedeni yazılır', () => {
    const g = goz('istasyon', satir({ statuId: 3, miktar: '-3.000', sayilmazNedeni: 'UE-7 açık; OP 10 sayımı bu satırı kapatır.' }), satir({ id: 2, statuId: 4 }));
    expect(g.satirlar.map((s) => s.statuId)).toEqual([4]);
    expect(g.sayilmayanlar).toEqual([{ malzemeId: 1, malzemeAd: 'Deneme mil', partiId: null, statuId: 3, kaliteDurumu: 'serbest', neden: 'UE-7 açık; OP 10 sayımı bu satırı kapatır.' }]);
    expect(birlikteEksikler([g.satirlar[0]!], g)).toEqual([]);
  });

  it('sayılabilen satır listeye girer, ötekiyle birlikte istenir; gövde okunan eksi miktarı taşır', () => {
    const g = goz('istasyon', satir({ statuId: 3, miktar: '-3.000', sayilmazNedeni: null }), satir({ id: 2, statuId: 4 }));
    expect(g.satirlar.map((s) => [s.statuId, s.eksiSayilir])).toEqual([[3, true], [4, undefined]]);
    expect(g.sayilmayanlar).toEqual([]);
    expect(birlikteEksikler([g.satirlar[1]!], g).map((s) => s.statuId)).toEqual([3]);
    expect(sayimGovdesiKur(g, g.satirlar.map((s) => ({ ...s, sayilanMiktar: '0' }))).satirlar.map((s) => s.beklenenMiktar)).toEqual(['-3.000', '5.000']);
  });

  it('eksi serbest satır bugünkü gibi sayılır; firmada işlem görmüş eksi satır sayılmaz', () => {
    const g = goz('istasyon', satir({ miktar: '-2.000' }));
    expect(g.satirlar.map((s) => s.eksiSayilir)).toEqual([undefined]);
    expect(goz('fason', satir({ statuId: 3, miktar: '-3.000', sayilmazNedeni: null })).satirlar).toEqual([]);
  });
});
