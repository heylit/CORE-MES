import { describe, expect, it } from 'vitest';
import { cikisMiktariOku, cikistanKalan, gonderilenMiktar, miktarGirdisi } from './cikis-miktari.ts';

describe('çıkışta yazılan miktar (4935)', () => {
  it('adetle sayılan tam sayıdır; birimi bilinmeyen adet sayılır', () => {
    for (const birim of [null, 'adet', 'Adet', ' ']) {
      expect([cikisMiktariOku('4', 10, birim), cikisMiktariOku('10', 10, birim)].map((x) => x.deger)).toEqual([4, 10]);
      for (const m of ['', '0', '-1', '2,5', '11', '1.000']) expect(cikisMiktariOku(m, 10, birim)).toEqual({ deger: null, hata: '1 ile 10 arasında tam sayı yazın.' });
    }
  });
  it('öteki birimde virgül ya da nokta, en çok üç ondalık; binlik gibi yazılan sorulur', () => {
    expect([cikisMiktariOku('33,333', 100, 'kg').deger, cikisMiktariOku('2.5', 100, 'kg').deger, cikisMiktariOku('100', 100, 'kg').deger]).toEqual([33.333, 2.5, 100]);
    for (const m of ['', '0', '0,0', '33,3333', '100,1', '1.234,5']) expect(cikisMiktariOku(m, 100, 'kg').hata).toBe('En çok 100 kg, en çok üç ondalıkla yazın.');
    expect(cikisMiktariOku('1.500', 2000, 'kg')).toEqual({ deger: null, hata: 'Binlik ayracı yazmayın; ondalık için virgül kullanın.' });
  });
  it('birimi boş kartın kesirli kalemi bütünüyle çıkar, bölünmez; dört ondalıklı kalem miktarsız gönderilir', () => {
    expect([cikisMiktariOku('2,5', 2.5, null).deger, cikisMiktariOku('1,5', 2.5, null).deger, cikisMiktariOku('0,3333', 0.3333, 'kg').deger]).toEqual([2.5, null, 0.3333]);
    expect([gonderilenMiktar(2.5), gonderilenMiktar(33.333), gonderilenMiktar(0.3333)]).toEqual([{ adet: 2.5 }, { adet: 33.333 }, {}]);
  });
  it('kalan ondalık hatası taşımaz', () => {
    expect([cikistanKalan(33.333, 100), cikistanKalan(100, 100), cikistanKalan(null, 100)]).toEqual([66.667, null, null]);
    expect(miktarGirdisi(66.667)).toBe('66,667');
  });
});
