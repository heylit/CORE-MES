import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-fason-hurda.ts';
import { gonderilen, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

const sunucu = (son: { firmada?: number; durum?: string; bekleyen?: number; siradaki?: number } = {}): Sahte => {
  const dondu = (k: Parameters<NonNullable<Sahte['bakiye']>>[0]): boolean => gonderilen(k, '"hasarAdet":2') > 0;
  return {
    bakiye: (k) => [{ konum: 'YLD-1', statuId: 61, adet: dondu(k) ? son.firmada ?? 0 : 10 }],
    is: (k) => ({ 20: { durum: gonderilen(k, 'fason-tamamla') > 0 ? son.durum ?? 'tamam' : 'calisiyor', fason: { gonderilen: 10, donenSaglam: dondu(k) ? 8 : 0, donenHurda: dondu(k) ? 2 : 0 } } }),
    yanit: (c, _, k) => (c.yol.endsWith('/giren-siniri') ? tamam({ giren: son.siradaki ?? 8 }) : c.yol.includes('/stok/fason-isleri') ? tamam({ isler: gonderilen(k, 'fason-tamamla') > 0 && son.bekleyen === undefined ? [] : [{ isEmriId: Number(c.yol.split('=')[1]), donenKart: { malzemeId: 5 } }] }) : undefined),
  };
};

describe('Y16: firmada hurda', () => {
  it('10 = 8 + 2 + 0 ve satır kapandıysa geçer; kayıp yolu bağlanmamış yazılır', async () => {
    const s = await sahteKos(senaryo, sunucu());
    assert.deepEqual(s.dusen, []);
    assert.deepEqual(s.adimlar.filter((x) => x.sonuc === 'baglanmamis').map((x) => x.adim), ['Y16: firmada kayıp']);
  });
  it('hurda firmada kalan sayılırsa, iş kapanmazsa ya da listede beklerse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ firmada: 2 }))).dusen.join(), /firmada 2/);
    assert.match((await sahteKos(senaryo, sunucu({ durum: 'calisiyor' }))).dusen.join(), /durum calisiyor/);
    assert.match((await sahteKos(senaryo, sunucu({ bekleyen: 1 }))).dusen.join(), /donecek 1/);
    assert.match((await sahteKos(senaryo, sunucu({ siradaki: 10 }))).dusen.join(), /siradakiBekler 10/);
  });
});
