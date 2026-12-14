import { describe, expect, it } from 'vitest';
import { satinAlmaFormPdf } from '#paylasilan/satin-alma-form-pdf.ts';
import { siparisDosyaAdi, siparisKagidi, type KagitVerisi } from './siparis-pdf.ts';
import { kagitMetinleri } from './teklif-pdf.ts';
import { testFormYaziTipleri } from './test-yazi-tipi.ts';

const VERI: KagitVerisi = {
  no: 'SS-2026-0007', firma: 'ORN Musteri A', musteriSiparisNo: 'ORN-PO-1', siparisTarihi: '2026-11-30', termin: '2026-12-20',
  paraBirimi: 'try', kdvOrani: '20', odemeKosulu: 'Havale', odemeVadesiGun: '30', aciklama: '',
  kalemler: [
    { kod: 'ORN-001', ad: 'Deneme mil', miktar: '1200', birim: 'adet', birimFiyat: '1234,5', termin: null, aciklama: 'Rev B' },
    { kod: null, ad: 'Deneme burç', miktar: '4', birim: null, birimFiyat: '', termin: '2026-12-10', aciklama: '' },
  ],
  ozet: { kalemSayisi: 2, fiyatsiz: 1, araToplam: '12345.00', kdvTutari: '2469.00', genelToplam: '14814.00' },
  fiyatGorur: true,
};
const KURUM = { unvan: 'ORN Kurum A.Ş.', adres: 'ORN adres', telefon: '0000', eposta: 'satis@ornek.invalid', vergi: 'ORN VD 1' };
const kutuBasliklari = (b: ReturnType<typeof siparisKagidi>['giris']) => b.flatMap((x) => (x.tur === 'kutular' ? x.kutular.map((k) => k.baslik) : []));

describe('Sipariş onayı kâğıdı (4457)', () => {
  it('referans form düzeni: başlık, künye, müşteri / siparişi alan, ödeme / teslimat, kalemler, toplamlar, üç imza', () => {
    const k = siparisKagidi(VERI, KURUM);
    expect(k.baslik).toBe('SİPARİŞ ONAYI');
    expect(k.kunye).toEqual([['Sipariş no', 'SS-2026-0007'], ['Sipariş tarihi', '30.11.2026'], ['Müşteri sipariş no', 'ORN-PO-1']]);
    expect(kutuBasliklari(k.giris)).toEqual(['Müşteri', 'Siparişi alan', 'Ödeme ve fiyat', 'Teslimat ve referans']);
    expect(kagitMetinleri(k)).toEqual(expect.arrayContaining(['ORN Musteri A', 'ORN Kurum A.Ş.', 'Havale', '30 gün', 'TRY', '20.12.2026']));
    expect(k.sutunlar.map((s) => s.baslik)).toEqual(['No', 'Açıklama / Kod', 'Miktar', 'Birim', 'Birim fiyat', 'KDV %', 'Tutar', 'Termin']);
    expect(k.sutunlar.reduce((t, s) => t + s.genislik, 0)).toBe(100);
    // Kalem termini yoksa sipariş termini; açıklama tanımın altına.
    expect(k.satirlar[0]?.hucreler).toEqual(['1', { ad: 'Deneme mil', kod: 'ORN-001', ek: ['Rev B'] }, '1.200', 'ADET', '1.234,50', '20', '1.481.400,00', '20.12.2026']);
    expect(k.satirlar[1]?.hucreler[7]).toBe('10.12.2026');
    expect(k.satirlar[1]?.hucreler[4]).toBe('—');
    expect(k.toplamEtiketSutunu).toBe(6);
    expect(k.toplamlar.map((t) => [t.etiket, ...t.degerler])).toEqual([
      ['Toplam (KDV hariç)', '12.345,00', 'TRY'], ['KDV (%20)', '2.469,00', 'TRY'], ['Genel toplam', '14.814,00', 'TRY']]);
    expect(k.tabloAlti).toBe('1 kalem fiyatsız; toplama girmedi.');
    const imzalar = k.alt.flatMap((x) => (x.tur === 'kutular' ? x.kutular.map((y) => y.baslik) : []));
    expect(imzalar).toEqual(['Hazırlayan', 'Onaylayan', 'Müşteri onayı']);
    expect(k.bant).toMatchObject({ dokNo: '', gizlilik: 'TASNİF DIŞI', uyari: 'Bu doküman ORN Kurum A.Ş. tarafından oluşturulmuştur. SS-2026-0007 · KONTROLSÜZ KOPYA' });
    expect(siparisDosyaAdi(VERI)).toBe('Satış siparişi SS-2026-0007');
  });

  it('sipariş açıklaması altta "Açıklama" kutusunda; boş müşteri sipariş no künyeye girmez; firmasız taslakta "Müşteri seçilmedi"', () => {
    const k = siparisKagidi({ ...VERI, aciklama: '  ORN teslim yeri depo  ', musteriSiparisNo: ' ', firma: null }, KURUM);
    const aciklama = k.alt.flatMap((x) => (x.tur === 'kutular' ? x.kutular : [])).find((x) => x.baslik === 'Açıklama');
    expect(aciklama?.ogeler).toEqual([{ tur: 'satir', metin: 'ORN teslim yeri depo' }]);
    expect(k.kunye).toEqual([['Sipariş no', 'SS-2026-0007'], ['Sipariş tarihi', '30.11.2026']]);
    const musteri = k.giris.flatMap((x) => (x.tur === 'kutular' ? x.kutular : [])).find((x) => x.baslik === 'Müşteri');
    expect(musteri?.ogeler[0]).toEqual({ tur: 'ad', metin: 'Müşteri seçilmedi' });
    // Açıklama boşsa kutu basılmaz.
    expect(siparisKagidi(VERI, KURUM).alt.flatMap((x) => (x.tur === 'kutular' ? x.kutular.map((y) => y.baslik) : []))).not.toContain('Açıklama');
  });

  it('birim fiyat tutarlarla aynı biçimde: binlik ayraçlı, kuruş altı kesilmez; okunamayan metin olduğu gibi', () => {
    const fiyat = (birimFiyat: string) => siparisKagidi({ ...VERI, kalemler: [{ ...VERI.kalemler[0]!, birimFiyat }] }).satirlar[0]?.hucreler[4];
    expect(fiyat('18.40')).toBe('18,40');
    expect(fiyat('0,1255')).toBe('0,1255');
    expect(fiyat('1.250')).toBe('1.250');
    expect(fiyat('abc')).toBe('abc');
  });

  it('fiyat yetkisi olmayanda fiyat, KDV, tutar, toplam ve vade yok; kayıtsız taslakta numara "Taslak"; firma bilgisi yoksa kutusu ve cümlesi yok', () => {
    const k = siparisKagidi({ ...VERI, no: null, fiyatGorur: false });
    expect(k.kunye[0]).toEqual(['Sipariş no', 'Taslak']);
    expect(k.sutunlar.map((s) => s.baslik)).toEqual(['No', 'Açıklama / Kod', 'Miktar', 'Birim', 'Termin']);
    expect(k.toplamlar).toEqual([]);
    expect(k.tabloAlti).toBeUndefined();
    const metin = kagitMetinleri(k);
    expect(metin).not.toContain('Vade');
    expect(kutuBasliklari(k.giris)).not.toContain('Siparişi alan');
    expect(k.bant.uyari).toBe('Taslak · KONTROLSÜZ KOPYA');
    expect(siparisDosyaAdi({ ...VERI, no: null })).toBe('Satış siparişi taslak');
  });

  it('A4 PDF olarak Carlito ile basılır', async () => {
    const pdf = await satinAlmaFormPdf(siparisKagidi(VERI, KURUM), testFormYaziTipleri());
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
  });
});
