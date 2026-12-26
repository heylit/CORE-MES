import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { BASLIK_AD_ENCOK, izleriTopla, kisaFirmaAdi, teklifListesi, teklifSatiri } from './teklif-listesi.ts';

// 4418 madde 2-3: Teklifler listesinde talep başına tek satır; sayılar teklif ve isteklerden, "bugün" parametreyle sabit.
const BUGUN = '2026-12-10';
const teklif = (id: string, firma: string, fiyatlar: Record<string, number>, ek: Partial<Quote> = {}): Quote => ({
  id, supplierId: firma, supplierName: `ORN ${firma}`, date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null,
  prices: fiyatlar, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: null, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'rfq',
  items: [
    { id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 1, unit: 'adet' },
    { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 1, unit: 'adet' },
    { id: 'k3', materialId: null, name: 'ORN-K3', spec: '', qty: 1, unit: 'adet' },
  ],
  rfqs: [], quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);
const istek = (firma: string, son: string) => ({ supplierId: firma, sentAt: '2026-12-01', dueDate: son });

describe('izleriTopla (5047)', () => {
  const iz = (acan: string | null, gun: string | null, duzenleyen?: [string, string]) => ({
    acan: { ad: acan, zaman: gun && `2026-12-${gun}T08:00:00Z` }, duzenleyen: duzenleyen ? { ad: duzenleyen[0], zaman: `2026-12-${duzenleyen[1]}T08:00:00Z` } : null,
  });
  const adlar = (...l: ReturnType<typeof iz>[]) => { const t = izleriTopla(l); return t && [t.acan.ad, t.duzenleyen?.ad ?? null]; };

  it('ilk açılan teklifin açanı; sonraki açılış da düzenlemedir, en yenisi yazılır', () => {
    expect(adlar(iz('B', '05'), iz('A', '03', ['C', '04']))).toEqual(['A', 'B']);
    expect(adlar(iz('B', '05'), iz('A', '03', ['C', '06']))).toEqual(['A', 'C']);
  });
  it('aynı kayıtta girilen iki teklif düzenleme sayılmaz; teklif yoksa iz yok', () => {
    expect(adlar(iz('A', '03'), iz('A', '03'))).toEqual(['A', null]);
    expect(adlar()).toBeNull();
  });
  it('defterden eski teklif varsa ilk açan bilinmez, uydurulmaz', () => {
    expect(adlar(iz('B', '05'), iz(null, null))).toEqual([null, 'B']);
  });
});

describe('teklifSatiri (4418)', () => {
  it('fiyat alınan, cevaplayan/sorulan ve elle girilen teklif; siparişten doğan teklif sayılmaz', () => {
    const s = teklifSatiri(talep({
      rfqs: [istek('f1', '2026-12-12'), istek('f2', '2026-12-12'), istek('f3', '2026-12-12')],
      quotes: [teklif('q1', 'f1', { k1: 10, k2: 0 }), teklif('q4', 'f4', { k3: 5 }), teklif('qs', 'f5', { k2: 7 }, { source: 'siparis' })],
    }), BUGUN, true)!;
    expect(s.fiyatAlinan).toBe(2);
    expect([s.cevaplayan, s.sorulan]).toEqual([2, 4]);
    expect(s.firmalar.find((f) => f.firmaId === 'f4')?.soruldu).toBeNull();
    expect(s.firmalar.some((f) => f.firmaId === 'f5')).toBe(false);
    expect(s.firmalar.find((f) => f.firmaId === 'f1')?.fiyatKalem).toBe(1);
  });

  it('4450 (T9, T10): eklenip sorulmamış firma "sorulmadi"; sorulan sayılmaz, son günü ve süresi geçti yok; liste tarihi yalnız sorulandan', () => {
    const s = teklifSatiri(talep({
      rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '2026-12-05' }, { ...istek('f2', '2026-12-12'), sentAt: '2026-12-03' }],
    }), BUGUN, true)!;
    expect(s.firmalar.map((f) => [f.firmaId, f.cevap, f.soruldu])).toEqual([['f1', 'sorulmadi', null], ['f2', 'bekleniyor', '2026-12-03']]);
    expect([s.sorulan, s.cevaplayan, s.sonGun, s.gecenGun, s.tarih]).toEqual([1, 0, '2026-12-12', null, '2026-12-03']);
  });

  it('seçilen: tek teklifte fiyatlı kalem, kalem bazlı kararda bölünen kalem; siparişte yalnız siparişe dönen talepte', () => {
    const tek = teklifSatiri(talep({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 })], award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-12-06' } }), BUGUN, true)!;
    expect([tek.secilen, tek.sipariste]).toEqual([2, 0]);
    const bol = teklifSatiri(talep({
      status: 'ordered', quotes: [teklif('q1', 'f1', { k1: 10 }), teklif('q2', 'f2', { k2: 9, k3: 4 })],
      award: { mode: 'split', quoteId: null, splits: { k1: 'q1', k2: 'q2', k3: 'q2' }, reason: '', by: '', decidedAt: '2026-12-06' },
    }), BUGUN, true)!;
    expect([bol.secilen, bol.sipariste]).toEqual([3, 3]);
    expect(teklifSatiri(talep({ quotes: [teklif('q1', 'f1', { k1: 1 })] }), BUGUN, true)!.secilen).toBe(0);
  });

  it('Son gün: cevapsız isteğin en yakını; cevaplanan istek hariç; geçtiyse gün sayısı; iptalde boş', () => {
    const r = talep({ rfqs: [istek('f1', '2026-12-08'), istek('f2', '2026-12-07'), istek('f3', '2026-12-15')], quotes: [teklif('q2', 'f2', { k1: 1 })] });
    const s = teklifSatiri(r, BUGUN, true)!;
    expect([s.sonGun, s.gecenGun]).toEqual(['2026-12-08', 2]);
    expect(s.firmalar.map((f) => f.cevap)).toEqual(['gecti', 'fiyat', 'bekleniyor']);
    const iptal = teklifSatiri({ ...r, status: 'cancelled' }, BUGUN, true)!;
    expect([iptal.sonGun, iptal.gecenGun, iptal.grup]).toEqual([null, null, 'iptal']);
    expect(iptal.firmalar.map((f) => f.cevap)).toEqual(['bekleniyor', 'fiyat', 'bekleniyor']);
  });

  it('listede yalnız teklif istenmiş ya da teklifi olan talep; istekli taslak listede', () => {
    const liste = teklifListesi([
      talep({ id: 'bos', status: 'draft' }),
      talep({ id: 'taslak', status: 'draft', rfqs: [istek('f1', '2026-12-20')] }),
      talep({ id: 'yalniz-siparis', status: 'ordered', quotes: [teklif('qs', 'f1', { k1: 1 }, { source: 'siparis' })] }),
    ], BUGUN, true);
    expect(liste.map((s) => s.talepId)).toEqual(['taslak']);
  });

  it('iptali geri alınan talep önceki durumunun süzgecine düşer (durum grubu talebin bugünkü durumundan)', () => {
    const r = talep({ rfqs: [istek('f1', '2026-12-20')] });
    expect(teklifSatiri({ ...r, status: 'cancelled' }, BUGUN, true)!.grup).toBe('iptal');
    expect(teklifSatiri({ ...r, status: 'eval' }, BUGUN, true)!.grup).toBe('acik');
    expect(teklifSatiri({ ...r, status: 'received' }, BUGUN, true)!.grup).toBe('siparis');
  });

  it('Risk k1: fiyat görmeyen (fiyatlar boş gelir) fiyat alınan ve tek teklifli seçilen boş; cevaplayan ve siparişte dolu', () => {
    const fiyatsiz = (q: Quote): Quote => ({ ...q, prices: {} });
    const r = talep({
      status: 'ordered', rfqs: [istek('f1', '2026-12-08'), istek('f2', '2026-12-08')],
      quotes: [fiyatsiz(teklif('q1', 'f1', { k1: 10, k2: 20 }))],
      award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-12-06', lines: [{ id: 1, quoteId: 'q1', itemId: 'k1' }, { id: 2, quoteId: 'q1', itemId: 'k2' }] },
    });
    const s = teklifSatiri(r, BUGUN, false)!;
    expect([s.fiyatAlinan, s.secilen, s.sipariste]).toEqual([null, null, 2]);
    expect(s.firmalar[0]?.fiyatKalem).toBeNull();
    expect([s.cevaplayan, s.sorulan]).toEqual([1, 2]);
    const bol = teklifSatiri({ ...r, quotes: [fiyatsiz(teklif('q1', 'f1', {})), fiyatsiz(teklif('q2', 'f2', {}))], award: { mode: 'split', quoteId: null, splits: { k1: 'q1', k2: 'q2' }, reason: '', by: '', decidedAt: '2026-12-06' } }, BUGUN, false)!;
    expect([bol.secilen, bol.sipariste]).toEqual([2, 2]);
  });
});

// 4538: tedarikçi sütun başlığında uzun unvan kısalır; sondaki şirket türü düşer, kalan uzunsa kelime sınırında "…".
describe('kisaFirmaAdi', () => {
  it('sondaki şirket türü ve sanayi ticaret kalıbı düşer', () => {
    expect(kisaFirmaAdi('ORN Metal Kaplama Sanayi ve Ticaret Limited Şirketi')).toBe('ORN Metal Kaplama');
    expect(kisaFirmaAdi('ORN TEKNİK SAN. VE TİC. LTD. ŞTİ.')).toBe('ORN TEKNİK');
    expect(kisaFirmaAdi('ORN Döküm A.Ş.')).toBe('ORN Döküm');
  });
  it('kısa ad olduğu gibi kalır; tek kelime silinmez', () => {
    expect(kisaFirmaAdi('ORN Serbest Atölye')).toBe('ORN Serbest Atölye');
    expect(kisaFirmaAdi('Ticaret')).toBe('Ticaret');
    // Şirket türüyle bitmeyen ad kısalmaz.
    expect(kisaFirmaAdi('ORN Takım Sanayi')).toBe('ORN Takım Sanayi');
  });
  it('kalan ad uzunsa kelime sınırında kesilir', () => {
    const k = kisaFirmaAdi('ORN UZUN ADLI METAL KAPLAMA BOYA İMALAT TAŞIMACILIK SANAYİ TİCARET LİMİTED ŞİRKETİ');
    expect(k).toBe('ORN UZUN ADLI METAL KAPLAMA BOYA İMALAT…');
    expect(k.length).toBeLessThanOrEqual(BASLIK_AD_ENCOK + 1);
  });
});
