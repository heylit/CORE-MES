import { describe, expect, it } from 'vitest';
import type { MakineCanliDurumlariCevabi, MakinelerCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { duranKalemi, makineKutulari, makineOlcusu } from './pano-kaynaklari.tsx';

const SAYILAR = { toplam: 12, calisiyor: 9, duruyor: 1, bos: 0, ariza: 0, bakim: 0 };

describe('istasyonlar pano kaynaklari (kart 1585)', () => {
  it('ariza varsa gecikmis, yalniz bakim varsa bekliyor; duran yoksa kalem yok', () => {
    expect(duranKalemi({ ...SAYILAR, ariza: 1, bakim: 1 }, '/x')[0]).toMatchObject({ baslik: '2 makine arızalı ya da bakımda', adet: 2, aciliyet: 'gecikmis', yol: '/x' });
    expect(duranKalemi({ ...SAYILAR, bakim: 2 }, '/x')[0]?.aciliyet).toBe('bekliyor');
    expect(duranKalemi(SAYILAR, '/x')).toEqual([]);
  });
  it('calisan makine toplam makineye karsi', () => {
    expect(makineOlcusu({ ...SAYILAR, ariza: 1, bakim: 1 })[0]).toMatchObject({ deger: 9, plan: 12 });
  });
});

describe('makine durumu grafigi (kart 1773)', () => {
  it('4970: durum sunucudan gelir; once ariza, bakim ve duran, sonra calisan, en sonda bos; listede olmayan makine cizilmez', () => {
    const makineler = [1, 2, 3, 4, 5, 6].map((id) => ({ id, kod: `T-${id === 6 ? 10 : id}`, ad: 'Torna', aktif: true })) as unknown as MakinelerCevabi['makineler'];
    const durumlar = [
      { makineId: 6, durum: 'calisiyor', aciklama: null }, { makineId: 1, durum: 'bos', aciklama: null }, { makineId: 2, durum: 'calisiyor', aciklama: null },
      { makineId: 3, durum: 'duruyor', aciklama: null }, { makineId: 4, durum: 'bakim', aciklama: null }, { makineId: 5, durum: 'ariza', aciklama: 'Mil' }, { makineId: 99, durum: 'bos', aciklama: null },
    ] satisfies MakineCanliDurumlariCevabi['durumlar'];
    expect(makineKutulari(makineler, durumlar).map((k) => [k.kod, k.ton, k.aciklama])).toEqual([
      ['T-5', 'ariza', 'Mil'], ['T-4', 'bakim', null], ['T-3', 'duruyor', null], ['T-2', 'calisiyor', null], ['T-10', 'calisiyor', null], ['T-1', 'bos', null],
    ]);
  });
});
