import { describe, expect, it } from 'vitest';
import { rfqFormuOzeti } from './rfq-formu-ozeti.ts';

const D = { firma: { ad: 'Örnek Makina Sanayi ve Ticaret Ltd. Şti.' }, musteriRfqNo: 'ORN-MRFQ-1', konu: 'Örnek braket', istenenTarih: '', sonTarih: '2027-01-15' };
const kur = (p: Partial<Parameters<typeof rfqFormuOzeti>[0]> = {}) => rfqFormuOzeti({ d: D, kalemSayisi: 2, hatalar: {}, ...p });
const eksikler = (o: ReturnType<typeof kur>) => o.satirlar.filter((x) => x.zorunlu === true && x.deger === null).map((x) => x.ad);

describe('5502 yeni satış RFQ formunun özeti', () => {
  it('zorunlu alanlar eksik sayılır, isteğe bağlı tarihler sayılmaz', () => {
    expect(eksikler(kur({ d: { firma: null, musteriRfqNo: ' ', konu: '', istenenTarih: '', sonTarih: '' } }))).toEqual(['Müşteri', 'Müşteri RFQ no', 'Konu']);
    expect(eksikler(kur())).toEqual([]);
  });

  it('aynı kalemin iki hatası bir kalemdir; hatasız kalem sayısı yazar', () => {
    const o = kur({ hatalar: { 'kalemler.1.tanim': 'x', 'kalemler.1.miktar': 'x' } });
    expect(eksikler(o)).toEqual(['Kalemler (1/2 tamam)']);
    expect(o.sonuc).toBe('2 kalem');
  });
});
