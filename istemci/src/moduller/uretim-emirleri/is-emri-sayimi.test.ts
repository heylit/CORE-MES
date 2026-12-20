import { describe, expect, it } from 'vitest';
import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { adimHatalisi, adimHurdasi, adimSaglami, sureOzeti } from './is-emri-sayimi.ts';

type IsEmri = AdimliEmirCevabi['emir']['isEmirleri'][number];
const temel = {
  id: 1, opNo: 10, sira: 1, tip: { id: 1, ad: 'Tornalama', kod: 'TRN' }, ad: 'Tornalama', kaynak: null, istasyon: null, ayarSuresiDk: null, birimSureDk: null,
  terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, durum: 'calisiyor', baslama: null, bitis: null, saglamAdet: null,
  bilesenler: [], adaylar: [], fason: null,
} as unknown as IsEmri;
const fason = (gonderilen: number) => ({ gonderilen, donenSaglam: gonderilen === 0 ? 0 : 7, donenHurda: gonderilen === 0 ? 0 : 1, hareketler: [] }) as unknown as IsEmri['fason'];

describe('4626 iş emri başına sayılar', () => {
  it('sayımı olmayan adımda sağlam, hurda ve hatalı null (sıfır uydurulmaz)', () => {
    expect([adimSaglami(temel), adimHurdasi(temel), adimHatalisi(temel)]).toEqual([null, null, null]);
    expect([adimSaglami({ ...temel, sayim: null }), adimHurdasi({ ...temel, sayim: null })]).toEqual([null, null]);
  });
  it('çalışan adım sayımdan, biten adım kapanış değerinden okunur', () => {
    const sayim = { saglam: 6, hurda: 2, red: 0, hatali: 1 };
    expect([adimSaglami({ ...temel, sayim }), adimHurdasi({ ...temel, sayim }), adimHatalisi({ ...temel, sayim })]).toEqual([6, 2, 1]);
    expect(adimSaglami({ ...temel, durum: 'tamam', saglamAdet: 5, sayim })).toBe(5);
  });
  it('fason adım hareketlerden okunur; gönderilmemiş fasonda null', () => {
    expect([adimSaglami({ ...temel, fason: fason(10) }), adimHurdasi({ ...temel, fason: fason(10) })]).toEqual([7, 1]);
    expect([adimSaglami({ ...temel, fason: fason(0) }), adimHurdasi({ ...temel, fason: fason(0) })]).toEqual([null, null]);
  });
  it('süre ayar ve parça başı ayrı yazılır; ikisi de yoksa null', () => {
    expect(sureOzeti(temel)).toBeNull();
    expect(sureOzeti({ ...temel, ayarSuresiDk: '30.00', birimSureDk: '4.50' })).toBe('30 dk + 4,5 dk/adet');
    expect(sureOzeti({ ...temel, birimSureDk: '2' })).toBe('2 dk/adet');
    expect(sureOzeti({ ...temel, ayarSuresiDk: '15' })).toBe('15 dk ayar');
  });
});
