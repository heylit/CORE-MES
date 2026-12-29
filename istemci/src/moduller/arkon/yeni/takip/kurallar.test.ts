import { describe, expect, it } from 'vitest';
import { planMetni, aramayaUyar, eylemAdi, isStatusu, malzemeSozu, malzemeYerleri, adimdaDuran, terminMetni } from './kurallar.ts';
import { ornekAdim, ornekIs, ornekMalzeme } from './test-ortak.ts';

const satir = (d: Partial<Parameters<typeof malzemeYerleri>[0][number]>) =>
  ({ malzemeId: 5, kod: 'ORN-HM', ad: 'Çubuk', birim: 'kg', birAdet: '2', elde: '0', gelecek: '0', tasinan: false, istek: null, yerler: [], ...d });

describe('iş panosunun ekran kuralları (4705)', () => {
  it('bekleyen işin durumu sütunundan okunur; çalışanınki kendi durumudur', () => {
    expect(isStatusu({ durum: 'bekliyor', sutun: 'malzeme' })).toBe('malzeme');
    expect(isStatusu({ durum: 'bekliyor', sutun: 'onceki' })).toBe('onceki');
    expect(isStatusu({ durum: 'bekliyor', sutun: 'baslayabilir' })).toBe('baslayabilir');
    expect(isStatusu({ durum: 'durdu', sutun: 'simdi' })).toBe('durdu');
  });

  it('malzeme sözü: eksik, istendi, önceki adımda, yolda ve yeter ayrılır; okunmayan malzeme için söz yok', () => {
    const soz = (m: Parameters<typeof ornekMalzeme>[0], sutun: 'malzeme' | 'onceki' | 'baslayabilir' = 'malzeme') => malzemeSozu({ malzeme: ornekMalzeme(m), kalan: 10, sutun })?.metin;
    expect(soz({ elde: 6, eksik: 4 })).toBe('4 eksik');
    expect(soz({ elde: 6, eksik: 4, acikIstek: { id: 1, no: 'ORN-IST-1', durum: 'acik' } })).toBe('4 istendi');
    expect(soz({ elde: 0, eksik: 10 }, 'onceki')).toBe('10 önceki adımda');
    expect(soz({ elde: 6, gelecek: 4 })).toBe('Kalanı yolda');
    expect(soz({ elde: 10 }, 'baslayabilir')).toBe('Elde yeter');
    expect(soz({ durum: 'okunamadi', elde: null, eksik: null })).toBe('Malzeme okunamadı');
    expect(malzemeSozu({ malzeme: null, kalan: 10, sutun: 'malzeme' })).toBeNull();
  });

  it('düğme adı adedi söyler; bir parçaya yetmeyen gelen miktarda "0" yazılmaz', () => {
    const is = ornekIs({ isEmriId: 1, eylemler: ['teslim-al'], malzeme: ornekMalzeme({ gelecek: 0, gelenSayisi: 1 }) });
    expect(eylemAdi('teslim-al', is)).toBe('Teslim al');
    expect(eylemAdi('teslim-al', { ...is, malzeme: ornekMalzeme({ gelecek: 6, gelenSayisi: 1 }) }, true)).toBe('Teslim al: 6 adet');
    expect(eylemAdi('ac', is, true)).toBe('OP 20 · Frezeleme işini aç');
  });

  it('malzemenin yerleri: elde, yolda, başka yerde; önceki adımın parçası iki kez yazılmaz ve başka emrinki sayılmaz', () => {
    const yer = (l: ReturnType<typeof malzemeYerleri>) => l.map((x) => [x.tur, x.yer, x.miktar]);
    expect(yer(malzemeYerleri([satir({ elde: '2.5', gelecek: '1' })], null))).toEqual([['elde', 'Elde', '2,5'], ['yolda', 'Yolda', '1']]);
    const parca = satir({ tasinan: true, gelecek: '6', yerler: [{ konum: 'Torna', miktar: '6', buEmrin: true }, { konum: 'Raf', miktar: '9', buEmrin: false }] });
    expect(yer(malzemeYerleri([parca], 10))).toEqual([['baska', 'Torna', '6']]);
    const cubuktan = { tasinan: true, birim: 'adet', birAdet: '0.0175' };
    expect(yer(malzemeYerleri([satir({ ...cubuktan, elde: '0.438', gelecek: '1.313', yerler: [{ konum: 'Torna', miktar: '1.313', buEmrin: true }] })], 10)), 'çubuktan kesilen parça').toEqual([['elde', 'Elde', '25'], ['baska', 'Torna', '75']]);
    expect(yer(malzemeYerleri([satir({ ...cubuktan, tasinan: false, elde: '1.75' })], null)), 'çubuğun kendisi').toEqual([['elde', 'Elde', '1,75']]);
    expect(yer(malzemeYerleri([satir({ tasinan: true })], 10))).toEqual([['yok', 'OP 10 bitince gelir', null]]);
    expect(yer(malzemeYerleri([satir({})], null))).toEqual([['yok', 'Stokta yok', null]]);
    expect(yer(malzemeYerleri([satir({ istek: { id: 1, no: 'ORN-IST-1', durum: 'acik' } })], null))).toEqual([['yok', 'İstendi · ORN-IST-1', null]]);
  });

  it('adımda duran parça bilinmeyen sayıyla uydurulmaz; termin gün olarak yazılır', () => {
    expect(adimdaDuran(ornekAdim({ isEmriId: 1, opNo: 10, giren: 10, hatali: 1, cikan: 6 }))).toBe(3);
    expect(adimdaDuran(ornekAdim({ isEmriId: 1, opNo: 10, giren: 10, cikan: null }))).toBeNull();
    expect(terminMetni('2026-04-05')).toBe('05/04');
    expect(terminMetni(null)).toBe('—');
    expect(planMetni('2026-12-22T09:00:00', '2026-12-22T12:40:00')).toBe(`${terminMetni('2026-12-22')} 09:00 – 12:40`);
    expect(planMetni('2026-12-22T09:00:00', '2026-12-23T12:40:00')).toMatch(/09:00 – 23\D12 12:40$/);
    expect(planMetni('2026-12-22T09:00:00', null)).toBe('Planda yeri yok');
  });

  it('arama Türkçe küçük harfe çevrilerek emir, parça ve makinede yapılır', () => {
    const is = ornekIs({ isEmriId: 1, parcaAd: 'Isıtıcı İğne' });
    expect(aramayaUyar(is, ' ISITICI iğne ')).toBe(true);
    expect(aramayaUyar(is, 's1-m1')).toBe(true);
    expect(aramayaUyar(is, 'yok böyle')).toBe(false);
  });
});
