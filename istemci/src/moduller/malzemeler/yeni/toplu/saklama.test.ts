import { afterEach, describe, expect, it, vi } from 'vitest';
import { eskileriTemizle, SAKLAMA_MS, SEKME_SUSMA_MS, sekmeAl, sekmeBendeMi, sekmeBirak, tabloOku, tabloSakla } from './saklama.ts';
import { satir } from './test-verisi.ts';

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe('toplu ekleme: yarım tablo', () => {
  it('yazılan satır kimliği, gerekçesi ve reddiyle geri gelir; boş ve kaydedilen satır saklanmaz', () => {
    expect(tabloSakla(7, [satir({ metin: 'ORN 1' }, { kart: 't1', ret: 'cevap yok', gerekce: 'ORN gerekçe', gerekceAd: true }), satir({}), satir({ metin: 'ORN 2' }, { kod: 'ORN-2' })])).toBe(true);
    expect(tabloOku(7)).toMatchObject([{ h: { metin: 'ORN 1' }, kart: 't1', ret: 'cevap yok', gerekce: 'ORN gerekçe', gerekceAd: true }]);
    tabloSakla(7, [satir({})]);
    expect(localStorage.length).toBe(0);
  });
  it('K14: başka kişinin tablosu görünmez ve silinmez; 7 günü dolan ve bozuk kayıt temizlenir', () => {
    tabloSakla(7, [satir({ metin: 'ORN 1' })], 1000);
    tabloSakla(8, [satir({ metin: 'ORN 2' })], 1000 + SAKLAMA_MS);
    localStorage.setItem('tmi-malzemeler-toplu-9', '{"surum":0}');
    localStorage.setItem('tmi-malzemeler-birim', '"met"');
    expect(tabloOku(8, 1000 + SAKLAMA_MS).map((s) => s.h.metin)).toEqual(['ORN 2']);
    expect(tabloOku(7, 1000 + SAKLAMA_MS)).toEqual([]);
    eskileriTemizle(1000 + SAKLAMA_MS);
    expect(Object.keys(localStorage).sort()).toEqual(['tmi-malzemeler-birim', 'tmi-malzemeler-toplu-8']);
  });
  it('kartı farklı duran satır işaretiyle geri gelir; başka sürümün kaydı okunmaz', () => {
    tabloSakla(7, [satir({ metin: 'ORN 1' }, { kart: 't1', ret: 'farklı', farkli: true })]);
    expect(tabloOku(7)).toMatchObject([{ kart: 't1', farkli: true }]);
    localStorage.setItem('tmi-malzemeler-toplu-7', JSON.stringify({ ...JSON.parse(localStorage.getItem('tmi-malzemeler-toplu-7')!) as object, surum: 99 }));
    expect(tabloOku(7)).toEqual([]);
  });
  it('K14: depo doluyken yazılamadığı bilinir, hata taşmaz', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('dolu', 'QuotaExceededError'); });
    expect(tabloSakla(7, [satir({ metin: 'ORN' })])).toBe(false);
    expect(sekmeAl(7, 'a')).toBe(true);
  });
  it('K13: tabloyu ilk açan sekme tutar; bırakınca, susunca ya da kişi isteyince öteki alır', () => {
    expect([sekmeAl(7, 'a', false, 0), sekmeAl(7, 'b', false, 1000), sekmeAl(7, 'a', false, 2000), sekmeAl(8, 'b', false, 0)]).toEqual([true, false, true, true]);
    expect(sekmeAl(7, 'b', false, 2000 + SEKME_SUSMA_MS)).toBe(true);
    expect(sekmeAl(7, 'a', true, 0)).toBe(true);
    expect([sekmeBendeMi(7, 'a'), sekmeBendeMi(7, 'b')]).toEqual([true, false]);
    sekmeBirak(7, 'b');
    expect(sekmeAl(7, 'b', false, 1)).toBe(false);
    sekmeBirak(7, 'a');
    expect(sekmeAl(7, 'b', false, 1)).toBe(true);
  });
});
