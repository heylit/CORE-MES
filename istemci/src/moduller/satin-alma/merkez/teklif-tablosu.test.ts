import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
import type { SartSatiri } from './teklif-sartlari.ts';
import { girisAlaniGorunur, girisSatirlari, kalemKalemSatirlari, satirBicimi, teklifTablosuSatirlari } from './teklif-tablosu.ts';
import { teklifSatiri } from './teklif-listesi.ts';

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

describe('teklif tablosunun giriş kipi (4442, 4451)', () => {
  it('kalem başına fiyat; görünür şartlar para birimi, teslim süresi ve tarihi, teslim şekli, vade; toplam; öteki alanlar Diğer ayrıntılar altında (T8)', () => {
    const l = girisSatirlari(talep());
    expect(l.map((x) => x.anahtar)).toEqual(['firma', 'gk-k1', 'gk-k2',
      'gs-currency', 'gs-leadDays', 'gs-leadDate', 'gs-deliveryTerm', 'gs-payDays', 'gr-toplam', 'diger']);
    expect(l.at(-1)).toMatchObject({ tur: 'diger', sayi: 13 });
    expect(l.flatMap((x) => (x.tur === 'giris-sart' ? [x.ad] : []))).toEqual(['Para birimi', 'Teslim süresi (gün)', 'Teslim tarihi', 'Teslim şekli', 'Vade (gün)']);
    const acik = girisSatirlari(talep(), true);
    expect(acik.map((x) => x.anahtar).slice(10)).toEqual(['gs-fxRate', 'gs-discountPct', 'gs-advancePct', 'gs-deliveryIncluded', 'gs-shipping',
      'gs-otherCost', 'gs-warrantyMonths', 'gs-date', 'gs-validUntil', 'gs-compliant', 'gs-note', 'gr-tl', 'gr-net']);
    expect(l.map(satirBicimi).filter((x) => x.includes('-ilk'))).toEqual(['kalem kalem-ilk kalem-son giris', 'kalem kalem-ilk kalem-son giris', 'genel genel-ilk giris', 'genel genel-ilk sonuc']);
  });
  it('gizli alandaki hata görünür sayılmaz (kutusu açılsın diye)', () => {
    expect(['fiyat', 'basamak', 'tarih', 'currency', 'leadDays', 'payDays', 'deliveryTerm'].every(girisAlaniGorunur)).toBe(true);
    expect(['fxRate', 'discountPct', 'advancePct', 'shipping', 'validUntil'].some(girisAlaniGorunur)).toBe(false);
  });
});

describe('kalem kalem görünüm satırları (4451 madde 5)', () => {
  it('kalem başına tedarikçiler alt alta, verilen sırayla', () => {
    expect(kalemKalemSatirlari(talep(), ['f2', 'f1']).map((x) => `${x.kalemId}:${x.firmaId}`)).toEqual(['k1:f2', 'k1:f1', 'k2:f2', 'k2:f1']);
  });
});
