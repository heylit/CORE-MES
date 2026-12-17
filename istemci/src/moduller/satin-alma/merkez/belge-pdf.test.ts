import { afterEach, describe, expect, it, vi } from 'vitest';
import { pdfDosyaAdi } from '#paylasilan/pdf/belge-pdf.ts';
import type { PurchaseRequest, Quote, Supplier } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S } from './store.ts';
import { siparisListesi } from './calc.ts';
import { api } from '../../../ortak/veri/api.ts';
import { belgeKagidiYolu, belgePdfDosyaAdi, belgePdfYolu, belgeyiOrtakDosyayaKaydet, type BelgePdfKaynagi } from './belge-pdf.ts';
import { teklifTalepBelgesi } from './teklif-talep-belgesi.ts';
import { siparisEmriBelgesi } from '../ekran/Siparisler.tsx';

// 4441 madde 2: "Yazdır / PDF" e-postaya eklenen sunucu PDF'ini indirir; hangi belgede sunucu PDF'i olduğu ve dosya adı.
const ISTEK_FORMU = {
  icerik: { baslik: 'TEKLİF TALEP FORMU', giris: '', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '' },
  surum: 1, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
} as NonNullable<typeof S.istekFormu>;
const teklif = (id: string, firma: string): Quote => ({
  id, supplierId: firma, supplierName: `ORN ${firma}`, date: '2026-12-01', validUntil: '', currency: 'TRY', fxRate: null, prices: { k1: 100 },
  discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
});
const talep = (ek: Partial<PurchaseRequest>): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'rfq',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }], rfqs: [], quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);
const karar = (orderNo: string): PurchaseRequest['award'] => ({
  mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-12-02', orderNo, orderDate: orderNo ? '2026-12-03' : '', expectedDate: '',
  lines: [{ id: 1, itemId: 'k1', quoteId: 'q1', qty: 2, unit: 'adet' }],
} as unknown as PurchaseRequest['award']);

afterEach(() => { S.requests = {}; S.suppliers = {}; S.istekFormu = null; S.me = null; });

describe('Yazdır / PDF sunucu belgesi (4441)', () => {
  it('yol ve dosya adı sunucunun ucu ve adlandırmasıyla aynı', () => {
    const k: BelgePdfKaynagi = { tur: 'siparis-emri', talepId: 'ORN talep/1', firmaId: 12, no: 'SP:ORN*1' };
    expect(belgePdfYolu(k)).toBe('/satin-alma-talepleri/ORN%20talep%2F1/belgeler/siparis-emri/pdf?firmaId=12');
    expect(belgePdfDosyaAdi(k)).toBe(pdfDosyaAdi('Satınalma Sipariş Emri SP:ORN*1'));
    expect(belgePdfDosyaAdi({ ...k, tur: 'teklif-talebi', no: 'RFQ-ORN-1' })).toBe('Teklif-Talep-Formu-RFQ-ORN-1.pdf');
  });

  it('4532: firmasız genel form yolunda firmaId yok, adı Genel- ile başlar', () => {
    const k: BelgePdfKaynagi = { tur: 'teklif-talebi', talepId: 'ORN-1', firmaId: null, no: 'RFQ-ORN-1' };
    expect(belgePdfYolu(k)).toBe('/satin-alma-talepleri/ORN-1/belgeler/teklif-talebi/pdf');
    expect(belgeKagidiYolu(k)).toBe('/satin-alma-talepleri/ORN-1/belgeler/teklif-talebi/kagit');
    expect(belgePdfDosyaAdi(k)).toBe('Genel-Teklif-Talep-Formu-RFQ-ORN-1.pdf');
  });

  it('teklif formu: teklif istenen firmada sunucu PDF\'i (RFQ no, yoksa talep no); istenmeyen firmada yok; şablon yoksa belge yok', () => {
    S.settings = { ...DEFAULT_SETTINGS };
    S.suppliers = { 5: { id: '5', name: 'ORN Bir' } as Supplier, 6: { id: '6', name: 'ORN İki' } as Supplier };
    const r = talep({ rfqNo: 'RFQ-ORN-9', rfqs: [{ supplierId: '5', sentAt: '2026-12-01', dueDate: '2026-12-09' }] });
    expect(teklifTalepBelgesi(r, '5', null)).toBeNull();
    S.istekFormu = ISTEK_FORMU;
    expect(teklifTalepBelgesi(r, '5', null)?.pdf).toEqual({ tur: 'teklif-talebi', talepId: 't1', firmaId: 5, no: 'RFQ-ORN-9' });
    expect(teklifTalepBelgesi({ ...r, rfqNo: undefined }, '5', null)?.pdf?.no).toBe('ST-ORN-1');
    const istenmeyen = teklifTalepBelgesi(r, '6', null);
    expect(istenmeyen?.html).toContain('TEKLİF TALEP FORMU');
    expect(istenmeyen?.pdf).toBeNull();
  });

  it('4508 D2: teklif formu kâğıdı seçimli istekte yalnız o firmadan istenen kalemleri, eski istekte bütün kalemleri taşır', () => {
    S.settings = { ...DEFAULT_SETTINGS };
    S.istekFormu = ISTEK_FORMU;
    S.suppliers = { 5: { id: '5', name: 'ORN Bir' } as Supplier, 6: { id: '6', name: 'ORN İki' } as Supplier };
    const r = talep({
      items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 3, unit: 'adet' }],
      rfqs: [{ supplierId: '5', sentAt: null, dueDate: '', items: ['k2'] }, { supplierId: '6', sentAt: null, dueDate: '', items: null }],
    } as Partial<PurchaseRequest>);
    const bes = teklifTalepBelgesi(r, '5', null)!.html;
    expect([bes.includes('ORN-K1'), bes.includes('ORN-K2')]).toEqual([false, true]);
    const alti = teklifTalepBelgesi(r, '6', null)!.html;
    expect([alti.includes('ORN-K1'), alti.includes('ORN-K2')]).toEqual([true, true]);
  });

  it('Sipariş Emri: verilmiş siparişte yalnız yazana sunucu PDF\'i; onaylanmış ama verilmemiş siparişte ve okuyanda kâğıt tarayıcıda basılır', () => {
    S.settings = { ...DEFAULT_SETTINGS };
    S.istekFormu = ISTEK_FORMU;
    S.suppliers = { 5: { id: '5', name: 'ORN Bir', email: '' } as Supplier };
    S.requests = { t1: talep({ status: 'ordered', quotes: [teklif('q1', '5')], award: karar('SP-ORN-1') }) };
    const verilmis = siparisListesi().find((s) => s.talepId === 't1')!;
    expect(verilmis.onaylandi).toBe(false);
    expect(siparisEmriBelgesi(verilmis, null, true)?.pdf).toEqual({ tur: 'siparis-emri', talepId: 't1', firmaId: 5, no: 'SP-ORN-1' });
    expect(siparisEmriBelgesi(verilmis, null, false)?.pdf).toBeNull();
    expect(siparisEmriBelgesi(verilmis, null)?.html).toContain('SATINALMA SİPARİŞ EMRİ');
    // Onaylandı satırı: aynı sipariş, numarası verilmemiş (siparisListesi onaylı kararı böyle işaretler).
    expect(siparisEmriBelgesi({ ...verilmis, onaylandi: true, orderNo: '' }, null, true)?.pdf).toBeNull();
  });

  it('4441 a madde 4: ekrandaki kâğıt PDF gibi: Tedarikçi kutusunda firma kartının cari kodu (iki belgede), Teklifi isteyen oturumdaki kişi', () => {
    S.settings = { ...DEFAULT_SETTINGS };
    S.istekFormu = ISTEK_FORMU;
    S.me = { id: '7', name: 'ORN Satınalmacı', email: 'sa@orn.example' };
    S.suppliers = { 5: { id: '5', name: 'ORN Bir', email: '', cariKodu: 'ORN-CARI-5' } as Supplier };
    const kutu = (html: string, baslik: string) => {
      const d = document.createElement('div'); d.innerHTML = html;
      return [...d.querySelectorAll('.ekf-kutu')].find((k) => k.querySelector('h3')?.textContent === baslik)?.textContent ?? '';
    };
    const r = talep({ rfqNo: 'RFQ-ORN-9', rfqs: [{ supplierId: '5', sentAt: '2026-12-01', dueDate: '2026-12-09' }] });
    const form = teklifTalepBelgesi(r, '5', null)!.html;
    expect(kutu(form, 'Tedarikçi')).toContain('Cari kodu: ORN-CARI-5');
    expect(kutu(form, 'Teklifi isteyen')).toBe('Teklifi isteyenORN SatınalmacıSatın AlmaE-posta: sa@orn.example');
    S.requests = { t1: talep({ status: 'ordered', quotes: [teklif('q1', '5')], award: karar('SP-ORN-1') }) };
    const emir = siparisEmriBelgesi(siparisListesi().find((s) => s.talepId === 't1')!, null, true)!.html;
    expect(kutu(emir, 'Tedarikçi')).toContain('Cari kodu: ORN-CARI-5');
  });
});

// 4517 a + 4551: yan panelin metinleriyle indirilen form Ortak Dosyalar'a aynı metinlerle yazılır; boş taslak gövdeye girmez.
describe('belgeyiOrtakDosyayaKaydet', () => {
  it('taslak doluysa gövdede, boşsa yok', () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ kaydedildi: true });
    const k = { tur: 'teklif-talebi' as const, talepId: 'ORN-t', firmaId: 7, no: 'RFQ-ORN-1' };
    belgeyiOrtakDosyayaKaydet({ ...k, taslak: { giris: 'ORN giriş' } });
    belgeyiOrtakDosyayaKaydet({ ...k, taslak: {} });
    expect(post.mock.calls.map((c) => c[1])).toEqual([{ firmaId: 7, taslak: { giris: 'ORN giriş' } }, { firmaId: 7 }]);
    post.mockRestore();
  });
});
