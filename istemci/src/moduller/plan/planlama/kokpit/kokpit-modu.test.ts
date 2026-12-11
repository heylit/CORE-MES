import { afterEach, describe, expect, it, vi } from 'vitest';
import { ILK_MOD, MOD_ANAHTARI, modCoz, modOku, modYaz } from './kokpit-modu.ts';

afterEach(() => { vi.restoreAllMocks(); localStorage.removeItem(MOD_ANAHTARI); });

describe('Kokpit mod tercihi (4395)', () => {
  it('kayıt yoksa, bozuksa ya da tanınmayan değer taşıyorsa ilgili görünüm Gantt açılır', () => {
    expect(modCoz(null)).toEqual(ILK_MOD);
    expect(modCoz('{bozuk')).toEqual(ILK_MOD);
    expect(modCoz('[]')).toEqual({ tezgah: 'gantt', siparis: 'gantt' });
    expect(modCoz('"zaman"')).toEqual(ILK_MOD);
    expect(modCoz(JSON.stringify({ tezgah: 'zaman', siparis: 'tablo' }))).toEqual({ tezgah: 'zaman', siparis: 'gantt' });
    expect(modCoz(JSON.stringify({ tezgah: 'karma', siparis: 'zaman', emir: 'karma' }))).toEqual({ tezgah: 'karma', siparis: 'zaman' });
  });

  it('yazılan tercih geri okunur', () => {
    modYaz({ tezgah: 'karma', siparis: 'zaman' });
    expect(modOku()).toEqual({ tezgah: 'karma', siparis: 'zaman' });
  });

  it('depo hata verirse okuma Gantt döner, yazma sessizce geçer', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('kapalı depo'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('kapalı depo'); });
    expect(modOku()).toEqual(ILK_MOD);
    expect(() => { modYaz({ tezgah: 'zaman', siparis: 'gantt' }); }).not.toThrow();
  });
});
