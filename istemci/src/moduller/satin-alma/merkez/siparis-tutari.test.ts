import { afterEach, describe, expect, it } from 'vitest';
import { siparisEmriToplami } from '#paylasilan/satin-alma-belgeleri.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import './ui.ts';
import { siparisKalemBilgileri } from '../ekran/SatirAyrintisi.tsx';
import { awardOrders, siparisKalemTutari, siparisListesi } from './calc.ts';
import { poText } from './docs.ts';
import { siparisKalemleriHTML } from './kalem-kalem.ts';
import { siparisEmriGirdisi, type SiparisEmriKaynagi } from './siparis-emri.ts';
import type { PriceTier, PurchaseRequest } from './tipler.ts';
import { money } from './util.ts';

// Aynı siparişin tutarını gösteren yerler (Sipariş Emri, sipariş metni, liste ve kalem satırları) aynı sayıyı söyler.
interface Satir { fiyat: number; miktar: number; basamaklar?: PriceTier[] }
const siparis = (satirlar: readonly Satir[], ek: { iskonto?: number; nakliye?: number; dahil?: boolean } = {}): PurchaseRequest => {
  const k = (i: number) => `k${String(i)}`;
  return {
    id: 't-5264', no: 'ST-ORN-5264', title: 'ORN', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'ordered',
    items: satirlar.map((s, i) => ({ id: k(i), name: `ORN kalem ${String(i)}`, spec: '', qty: s.miktar, unit: 'adet' })),
    quotes: [{ id: 'qa', supplierId: 'f1', supplierName: 'ORN Tedarik', date: '2026-10-05', currency: 'TRY', payDays: 30, discountPct: ek.iskonto ?? 0, shipping: ek.nakliye ?? 0, deliveryIncluded: ek.dahil ?? false, otherCost: 0,
      prices: Object.fromEntries(satirlar.map((s, i) => [k(i), s.fiyat])), tiers: Object.fromEntries(satirlar.flatMap((s, i) => (s.basamaklar ? [[k(i), s.basamaklar]] : []))) }],
    award: { mode: 'single', quoteId: 'qa', reason: '', by: '', decidedAt: '2026-10-06', approvals: [], orderNo: 'SA-ORN', orderDate: '2026-11-20', expectedDate: '2026-12-01',
      lines: satirlar.map((s, i) => ({ id: i + 1, itemId: k(i), quoteId: 'qa', qty: s.miktar, unit: 'adet', received: null })) },
    rfqs: [], log: [],
  } as unknown as PurchaseRequest;
};
const KAYNAK = { ayar: { teslimYeri: '', kdvOrani: '' }, tedarikci: { ad: '', eposta: '' }, kurum: { unvan: '', eposta: '' } } as unknown as SiparisEmriKaynagi;
const belgeToplami = (r: PurchaseRequest): number | null => siparisEmriToplami(siparisEmriGirdisi(r, awardOrders(r)[0]!, '', '', KAYNAK)).ara;
const kaydet = (...l: PurchaseRequest[]) => { S.requests = Object.fromEntries(l.map((r) => [r.id, r])); bump(); };

afterEach(() => { S.requests = {}; bump(); });

describe('5264: siparişin tutarı tek hesaptan', () => {
  it('kalem listesinde satır tutarı iskontoludur ve kademeden gelir', () => {
    const r = siparis([{ fiyat: 10, miktar: 10, basamaklar: [{ min: 5, price: 8 }] }], { iskonto: 5 });
    kaydet(r);
    expect(siparisKalemBilgileri(r.id, `${r.id}:qa`).map((x) => [x.fiyat, x.tutar])).toEqual([[8, 76]]);
  });

  it('sipariş sayfasının kalem tablosunda satır ve toplam iskontoludur', () => {
    const r = siparis([{ fiyat: 10, miktar: 10, basamaklar: [{ min: 5, price: 8 }] }, { fiyat: 4, miktar: 4 }], { iskonto: 5 });
    kaydet(r);
    const kutu = document.createElement('div');
    kutu.innerHTML = siparisKalemleriHTML(r, { ilerleme: true, teklifId: 'qa' });
    expect([...kutu.querySelectorAll('[data-l="Birim fiyat"], [data-l="Tutar"]')].map((x) => x.textContent)).toEqual([money(8), money(76), money(4), money(15.2)]);
    expect(kutu.querySelector('[data-l="Toplam tutar"]')!.textContent).toBe(money(91.2));
  });

  it('sipariş metninin toplamı Sipariş Emri ile aynıdır: 3 x 0,335 = 1,01; iki satır 2,02 (yuvarlanmadan 2,01)', () => {
    const r = siparis([{ fiyat: 0.335, miktar: 3 }, { fiyat: 0.335, miktar: 3 }]);
    kaydet(r);
    expect(belgeToplami(r)).toBe(2.02);
    expect(poText(r, awardOrders(r)[0]!)).toContain(`Toplam: ${money(2.02, 'TRY')} (KDV hariç)`);
  });

  it('rastgele siparişlerde belge, metin, liste ve satırların toplamı eşittir', () => {
    let tohum = 5264;
    const rast = (n: number) => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return tohum % n; };
    for (let i = 0; i < 200; i++) {
      const satirlar = Array.from({ length: 1 + rast(5) }, (): Satir => {
        const fiyat = (1 + rast(900000)) / 10000, miktar = (1 + rast(50000)) / 1000;
        return { fiyat, miktar, ...(rast(2) ? { basamaklar: [{ min: 10, price: fiyat * 0.9 }] } : {}) };
      });
      const dahil = rast(2) === 1, nakliye = rast(2) ? (1 + rast(90000)) / 100 : 0;
      const r = siparis(satirlar, { iskonto: rast(3) ? rast(3000) / 100 : 0, nakliye, dahil });
      kaydet(r);
      const o = awardOrders(r)[0]!, belge = belgeToplami(r)!;
      expect(poText(r, o)).toContain(`Toplam: ${money(belge, 'TRY')} (KDV hariç)`);
      expect(o.items.reduce((t, it) => t + siparisKalemTutari(r, o, it)!, dahil ? 0 : nakliye)).toBeCloseTo(belge, 6);
      expect(siparisListesi('2026-12-01')[0]!.tutar).toBeCloseTo(belge, 6);
    }
  });

  it('aynı firmanın iki teklifine bölünen siparişte her sipariş yalnız kendi tutarını taşır', () => {
    const r = siparis([{ fiyat: 10, miktar: 1 }, { fiyat: 20, miktar: 1 }]);
    r.quotes.push({ ...r.quotes[0]!, id: 'qb' });
    r.award = { ...r.award!, mode: 'split', splits: { k0: 'qa', k1: 'qb' }, orders: { qa: { orderNo: 'SA-1', orderDate: '2026-11-20' }, qb: { orderNo: 'SA-2', orderDate: '2026-11-20' } },
      lines: r.award!.lines!.map((l) => (l.itemId === 'k1' ? { ...l, quoteId: 'qb' } : l)) } as unknown as NonNullable<PurchaseRequest['award']>;
    kaydet(r);
    expect(siparisListesi('2026-12-01').map((x) => x.tutar)).toEqual([10, 20]);
  });
});
