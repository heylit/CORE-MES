import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
import type { SartSatiri } from './teklif-sartlari.ts';
import { girisAlaniGorunur, kalemKalemSatirlari, sartGirisleri, satirBicimi, teklifTablosuSatirlari } from './teklif-tablosu.ts';
import { teklifSatiri } from './teklif-listesi.ts';
import { GIRIS_ALANLARI } from './toplu-teklif.ts';

// 4418 D9 ikinci tur: tek ortak teklif tablosunun satır sırası (Test plan bakışı tur 2).
const teklif = (id: string, firma: string, ek: Partial<Quote> = {}): Quote => ({
  id, supplierId: firma, supplierName: firma, date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null,
  prices: { k1: 10, k2: 20 }, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: 'tt1', no: 'ST-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'eval',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 3, unit: 'kg' }],
  rfqs: [], quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);
const sart = (anahtar: string): SartSatiri => ({ anahtar, ad: anahtar, hucreler: {} } as SartSatiri);
const ozet = (l: ReturnType<typeof teklifTablosuSatirlari>) => l.map((x) => (x.tur === 'firma' ? 'firma' : x.tur === 'kalem' ? `${x.kalemId}:${x.olcut}` : x.tur === 'genel' ? `g:${x.sart.anahtar}` : x.anahtar));

describe('teklif tablosu satırları (4418 D9, 4451)', () => {
  const sartlar = ['toplam', 'toplam-tl', 'odeme', 'termin', 'teslim-tarihi', 'teslim-sekli', 'not', 'proforma'].map(sart);
  it('tedarikçi satırı, kalem başına fiyat-bugünkü maliyet-toplam-seçim; teklif geneli görünür beş satır, sonra kapalı Diğer ayrıntılar (T8)', () => {
    const l = teklifTablosuSatirlari(talep(), sartlar, true);
    expect(ozet(l)).toEqual(['firma',
      'k1:fiyat', 'k1:bugun', 'k1:tutar', 'k1:secim',
      'k2:fiyat', 'k2:bugun', 'k2:tutar', 'k2:secim',
      'g:toplam', 'g:termin', 'g:teslim-tarihi', 'g:teslim-sekli', 'g:odeme', 'diger']);
    expect(l.at(-1)).toMatchObject({ tur: 'diger', sayi: 3, acik: false });
    expect(new Set(l.map((x) => x.anahtar)).size).toBe(l.length);
  });
  it('Diğer ayrıntılar açıkken gizli satırlar (TL, not, proforma) altında, sayı aynı', () => {
    const l = teklifTablosuSatirlari(talep(), sartlar, true, true);
    expect(ozet(l).slice(-4)).toEqual(['diger', 'g:toplam-tl', 'g:not', 'g:proforma']);
    expect(l.find((x) => x.tur === 'diger')).toMatchObject({ sayi: 3, acik: true });
    // Gizli satır yoksa Diğer ayrıntılar satırı da yok.
    expect(ozet(teklifTablosuSatirlari(talep(), [sart('toplam')], true)).at(-1)).toBe('g:toplam');
  });
  it('fiyat görmeyende kalem bloğu yalnız seçim', () => {
    const l = teklifTablosuSatirlari(talep(), [], false);
    expect(ozet(l)).toEqual(['firma', 'k1:secim', 'k2:secim']);
  });
  it('blok başı ve sonu biçim türünde işaretli; genel bölümün yalnız ilk satırı genel-ilk', () => {
    const l = teklifTablosuSatirlari(talep(), [sart('toplam'), sart('odeme'), sart('not')], true);
    expect(l.map(satirBicimi)).toEqual(['firma',
      'kalem kalem-ilk', 'kalem', 'kalem', 'kalem kalem-son secim',
      'kalem kalem-ilk', 'kalem', 'kalem', 'kalem kalem-son secim',
      'genel genel-ilk', 'genel', 'diger']);
  });
  it('Test 5: teklifsiz firma sütun olur ve beklenir; siparişten doğan teklif sütun olmaz', () => {
    const r = talep({
      rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2026-12-20' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2026-12-10' }],
      quotes: [teklif('q1', 'f1'), teklif('qs', 'f9', { source: 'siparis' })],
    });
    const f = teklifSatiri(r, '2026-12-13', true)!.firmalar;
    expect(f.map((x) => [x.firmaId, x.cevap])).toEqual([['f1', 'fiyat'], ['f2', 'gecti']]);
  });
});

describe('teklif tablosunda giriş (4442, 4451, 5130)', () => {
  const SARTLAR = ['toplam', 'toplam-tl', 'net', 'son-alis', 'iskonto', 'nakliye', 'odeme', 'termin', 'teslim-tarihi', 'teslim-sekli', 'garanti', 'gecerlilik', 'uygun', 'gecmis', 'not', 'proforma'];
  it('her teklif alanı karşılaştırma tablosunun bir satırında bir kez girilir; para birimi tedarikçi satırındadır', () => {
    const alanlar = SARTLAR.flatMap((s) => sartGirisleri(s, 'EUR').map((x) => x.alan)).filter((x) => x !== 'leadDate');
    expect([...alanlar, 'currency'].sort()).toEqual(GIRIS_ALANLARI.map(([a]) => a).sort());
  });
  it('hesaplanan satırda kutu yok; kur yalnız döviz teklifinde sorulur', () => {
    expect(['toplam', 'net', 'son-alis', 'gecmis', 'proforma'].flatMap((s) => sartGirisleri(s, 'EUR'))).toEqual([]);
    expect(sartGirisleri('toplam-tl', 'TRY')).toEqual([]);
    expect(sartGirisleri('toplam-tl', 'EUR').map((x) => x.alan)).toEqual(['fxRate']);
  });
  it('5259: masraf iki kutudur; tutar kutularının yanında teklifin para birimi yazar', () => {
    const l = (pb: string) => sartGirisleri('nakliye', pb).map((x) => [x.alan, x.ad, x.kisa]);
    expect(l('EUR')).toEqual([['deliveryIncluded', 'Nakliye fiyata dahil', ''], ['shipping', 'Nakliye bedeli', 'nakliye, EUR'],
      ['otherCost', 'Tedarikçiye ödenen masraf', 'tedarikçiye masraf, EUR'], ['thirdPartyCost', 'Başkasına ödenen masraf', 'başkasına masraf, EUR']]);
    expect(l('TRY').at(-1)!.at(-1)).toBe('başkasına masraf, TRY');
  });
  it('gizli alandaki hata görünür sayılmaz (kutusu açılsın diye)', () => {
    expect(['fiyat', 'basamak', 'tarih', 'currency', 'leadDays', 'payDays', 'advancePct', 'deliveryTerm'].every(girisAlaniGorunur)).toBe(true);
    expect(['fxRate', 'discountPct', 'shipping', 'validUntil'].some(girisAlaniGorunur)).toBe(false);
  });
});

describe('kalem kalem görünüm satırları (4451 madde 5)', () => {
  it('kalem başına tedarikçiler alt alta, verilen sırayla', () => {
    expect(kalemKalemSatirlari(talep(), ['f2', 'f1']).map((x) => `${x.kalemId}:${x.firmaId}`)).toEqual(['k1:f2', 'k1:f1', 'k2:f2', 'k2:f1']);
  });
});
