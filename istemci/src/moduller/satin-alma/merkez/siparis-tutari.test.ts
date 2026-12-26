import { afterEach, describe, expect, it } from 'vitest';
import { siparisEmriToplami } from '#paylasilan/satin-alma-belgeleri.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump, settings } from './store.ts';
import './ui.ts';
import { siparisKalemBilgileri } from '../ekran/SatirAyrintisi.tsx';
import { awardOrders, awardTotals, panoSayilari, quoteCalc, siparisKalemTutari, siparisListesi, spendLines } from './calc.ts';
import { siparisKalemleriHTML } from './kalem-kalem.ts';
import { odemeHucreleri, poText } from './docs.ts';
import { BOS_SIPARIS_EMRI_AYARI, siparisEmriGirdisi, siparisEmriHTML, type SiparisEmriKaynagi } from './siparis-emri.ts';
import type { PriceTier, PurchaseRequest } from './tipler.ts';
import { money } from './util.ts';

// Aynı siparişin tutarını gösteren yerler (Sipariş Emri, sipariş metni, liste ve kalem satırları) aynı sayıyı söyler.
interface Satir { fiyat: number; miktar: number; basamaklar?: PriceTier[] }
const siparis = (satirlar: readonly Satir[], ek: { iskonto?: number; nakliye?: number; dahil?: boolean; tedarikciye?: number; baskasina?: number | null } = {}): PurchaseRequest => {
  const k = (i: number) => `k${String(i)}`;
  return {
    id: 't-5264', no: 'ST-ORN-5264', title: 'ORN', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'ordered',
    items: satirlar.map((s, i) => ({ id: k(i), name: `ORN kalem ${String(i)}`, spec: '', qty: s.miktar, unit: 'adet' })),
    quotes: [{ id: 'qa', supplierId: 'f1', supplierName: 'ORN Tedarik', date: '2026-10-05', currency: 'TRY', payDays: 30, discountPct: ek.iskonto ?? 0, shipping: ek.nakliye ?? 0, deliveryIncluded: ek.dahil ?? false,
      otherCost: ek.tedarikciye ?? 0, thirdPartyCost: ek.baskasina === undefined ? 0 : ek.baskasina,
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
      const dahil = rast(2) === 1, nakliye = rast(2) ? (1 + rast(90000)) / 100 : 0, tedarikciye = rast(2) ? (1 + rast(90000)) / 100 : 0, baskasina = rast(2) ? (1 + rast(90000)) / 100 : 0;
      const r = siparis(satirlar, { iskonto: rast(3) ? rast(3000) / 100 : 0, nakliye, dahil, tedarikciye, baskasina });
      kaydet(r);
      const o = awardOrders(r)[0]!, belge = belgeToplami(r)!;
      expect(poText(r, o)).toContain(`Toplam: ${money(belge, 'TRY')} (KDV hariç)`);
      expect(o.items.reduce((t, it) => t + siparisKalemTutari(r, o, it)!, (dahil ? 0 : nakliye) + tedarikciye)).toBeCloseTo(belge, 6);
      expect(siparisListesi('2026-12-01')[0]!.tutar).toBeCloseTo(belge, 6);
      expect(panoSayilari('2026-12-01').acikSiparisTutari).toBeCloseTo(belge, 6);
      expect(spendLines().reduce((t, l) => t + l.amount, 0)).toBeCloseTo(belge + baskasina, 6);
    }
  });

  it('aynı firmanın iki teklifine bölünen siparişte her sipariş yalnız kendi tutarını taşır', () => {
    const r = siparis([{ fiyat: 10, miktar: 1 }, { fiyat: 20, miktar: 1 }]);
    r.quotes.push({ ...r.quotes[0]!, id: 'qb' });
    r.award = { ...r.award!, mode: 'split', splits: { k0: 'qa', k1: 'qb' }, orders: { qa: { orderNo: 'SA-1', orderDate: '2026-11-20' }, qb: { orderNo: 'SA-2', orderDate: '2026-11-20' } },
      lines: r.award!.lines!.map((l) => (l.itemId === 'k1' ? { ...l, quoteId: 'qb' } : l)) } as unknown as NonNullable<PurchaseRequest['award']>;
    kaydet(r);
    expect(siparisListesi('2026-12-01').map((x) => x.tutar)).toEqual([10, 20]);
    expect(panoSayilari('2026-12-01')).toMatchObject({ acikSiparis: 2, acikSiparisTutari: 30 });
  });

  it('metindeki iskonto satırı, yazılan satırlarla toplam arasındaki kuruşa yuvarlanmış farktır', () => {
    // 3 x 0,335 = 1,01; %10 iskontoyla 0,9045 -> 0,90. İskonto satırı 0,11'dir; ham farktan 0,10 çıkardı.
    const r = siparis([{ fiyat: 0.335, miktar: 3 }], { iskonto: 10 });
    kaydet(r);
    const metin = poText(r, awardOrders(r)[0]!);
    expect(metin).toContain(`İskonto %10: −${money(0.11, 'TRY')}`);
    expect(metin).toContain(`Toplam: ${money(0.9, 'TRY')} (KDV hariç)`);
  });
});

// Mal 120, tedarikçiye 50, başkasına (ör. gümrükçü) 120.
describe('5259: tedarikçiye ödenen masraf siparişin, başkasına ödenen yalnız maliyetindir', () => {
  const ORNEK = [{ fiyat: 10, miktar: 10 }, { fiyat: 5, miktar: 4 }];
  const belgesi = (r: PurchaseRequest) => { const kutu = document.createElement('div'); kutu.innerHTML = siparisEmriHTML(siparisEmriGirdisi(r, awardOrders(r)[0]!, '', '', { ...KAYNAK, ayar: { ...BOS_SIPARIS_EMRI_AYARI, kdvOrani: '20' } }), BOS_SIPARIS_EMRI_AYARI, null); return [...kutu.querySelectorAll('tfoot tr')].map((x) => [x.children[0]!.textContent, x.children[1]!.textContent]); };

  it('Sipariş Emri, metin, liste ve açık sipariş 170; teklif toplamı, onay ve harcama 290', () => {
    const r = siparis(ORNEK, { tedarikciye: 50, baskasina: 120 });
    kaydet(r);
    const o = awardOrders(r)[0]!, metin = poText(r, o);
    expect(belgesi(r)).toEqual([['Diğer masraf', '50,00'], ['Ara toplam', '170,00'], ['KDV', '34,00'], ['Genel toplam', '204,00']]);
    expect(metin).toContain(`Diğer masraf: ${money(50, 'TRY')}`);
    expect(metin).toContain(`Toplam: ${money(170, 'TRY')} (KDV hariç)`);
    expect(metin).not.toMatch(/120|290/);
    expect(siparisListesi('2026-12-01')[0]!.tutar).toBe(170);
    expect(panoSayilari('2026-11-25')).toMatchObject({ acikSiparisTutari: 170, buAyHarcama: 290 });
    expect(quoteCalc(r, r.quotes[0]!, settings())).toMatchObject({ other: 170, third: 120, total: 290 });
    expect(awardTotals(r)!.totalTRY).toBe(290);
    expect(odemeHucreleri(r, o, awardTotals(r)).tutar).toBe(money(290, 'TRY', 0));
  });

  it('onay formunun ödeme planı: avans ve vadeli yalnız tedarikçiye ödenenden, başkasına ödenen ayrı yazar; eski kayıt bütün tutardan', () => {
    const plan = (r: PurchaseRequest) => { r.quotes[0]!.advancePct = 30; kaydet(r); return odemeHucreleri(r, awardOrders(r)[0], awardTotals(r)); };
    const tl = (n: number) => money(n, 'TRY', 0);
    const yeni = plan(siparis(ORNEK, { tedarikciye: 50, baskasina: 120 }));
    expect(yeni.tutar).toBe(tl(290));
    expect(yeni.odeme).toContain(`avans ${tl(51)}`);
    expect(yeni.odeme).toContain(`vadeli ${tl(119)}`);
    expect(yeni.odeme).toContain(`başkasına ödenen ${tl(120)}`);
    const eski = plan(siparis(ORNEK, { tedarikciye: 170, baskasina: null }));
    expect([eski.tutar, eski.odeme.includes(`avans ${tl(87)}`), eski.odeme.includes(`vadeli ${tl(203)}`), eski.odeme.includes('başkasına')]).toEqual([tl(290), true, true, false]);
    // Dövizli teklifte başkasına ödenen de kurla TL'ye çevrilir.
    const doviz = siparis(ORNEK, { tedarikciye: 50, baskasina: 120 });
    Object.assign(doviz.quotes[0]!, { currency: 'USD', fxRate: 40 });
    doviz.award!.fx = { USD: 40 };
    const usd = plan(doviz);
    expect(usd.tutar).toBe(tl(11_600));
    for (const m of [`avans ${tl(2040)}`, `vadeli ${tl(4760)}`, `başkasına ödenen ${tl(4800)}`]) expect(usd.odeme).toContain(m);
    // Bölünmüş kararda pay, tedarikçinin kendi kalemleri ve kendi masrafıdır: 100 + 50 = 150.
    const bol = siparis(ORNEK, { tedarikciye: 50, baskasina: 120 });
    bol.quotes.push({ ...bol.quotes[0]!, id: 'qb', otherCost: 0, thirdPartyCost: 0 });
    bol.award = { ...bol.award!, mode: 'split', splits: { k0: 'qa', k1: 'qb' }, lines: [] } as unknown as NonNullable<PurchaseRequest['award']>;
    const pay = plan(bol);
    expect(pay.tutar).toBe(tl(270));
    expect(pay.odeme).toContain(`avans ${tl(45)}`);
    expect(pay.odeme).toContain(`vadeli ${tl(105)}`);
  });

  it('onaylanmış, siparişi verilmemiş kararın satırı da siparişin tutarını taşır', () => {
    const r = siparis(ORNEK, { tedarikciye: 50, baskasina: 120 });
    r.status = 'approval';
    r.award = { ...r.award!, orderNo: '', orderDate: '', lines: [], approvals: [{ id: 'o1', decision: 'approved', by: '1', name: 'ORN', at: 1, note: '' }] } as unknown as NonNullable<PurchaseRequest['award']>;
    kaydet(r);
    expect(siparisListesi('2026-12-01').map((x) => [x.onaylandi, x.tutar])).toEqual([[true, 170]]);
  });

  it('bölünmüş siparişte her tedarikçinin masrafı kendi siparişindedir', () => {
    const r = siparis(ORNEK, { tedarikciye: 50, baskasina: 120 });
    r.quotes.push({ ...r.quotes[0]!, id: 'qb', otherCost: 7, thirdPartyCost: 3 });
    r.award = { ...r.award!, mode: 'split', splits: { k0: 'qa', k1: 'qb' }, orders: { qa: { orderNo: 'SA-1', orderDate: '2026-11-20' }, qb: { orderNo: 'SA-2', orderDate: '2026-11-20' } },
      lines: r.award!.lines!.map((l) => (l.itemId === 'k1' ? { ...l, quoteId: 'qb' } : l)) } as unknown as NonNullable<PurchaseRequest['award']>;
    kaydet(r);
    expect(siparisListesi('2026-12-01').map((x) => x.tutar)).toEqual([150, 27]);
    expect(awardTotals(r)!.totalTRY).toBe(300);
    expect(spendLines().reduce((t, l) => t + l.amount, 0)).toBe(300);
  });

  it('eski kayıtta masrafın kime ödendiği bilinmez: belge ve metin masrafı yazmaz, öteki tutarlar değişmez; 0 yazılmış kayıt yazar', () => {
    const eski = siparis(ORNEK, { tedarikciye: 170, baskasina: null });
    kaydet(eski);
    expect(belgesi(eski)[0]).toEqual(['Ara toplam', '120,00']);
    expect(poText(eski, awardOrders(eski)[0]!)).not.toContain('masraf');
    expect([siparisListesi('2026-12-01')[0]!.tutar, awardTotals(eski)!.totalTRY]).toEqual([290, 290]);
    const bilinen = siparis(ORNEK, { tedarikciye: 170, baskasina: 0 });
    kaydet(bilinen);
    expect(belgesi(bilinen).slice(0, 2)).toEqual([['Diğer masraf', '170,00'], ['Ara toplam', '290,00']]);
  });
});
