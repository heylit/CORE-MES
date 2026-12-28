import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { vadeIndirimCarpani } from '#paylasilan/sozlesme/finansman.ts';
import { siparisEmriToplami } from '#paylasilan/satin-alma-belgeleri.ts';
import type { Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import { onerilenPlan } from './ui.ts';
import { awardOrders, evaluate, itemCost, orderDue, payText, quoteCalc, siparisKalemTutari, teklifTermini, terminMetni } from './calc.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { odemeAyrintisi } from './karar-ayrintisi.ts';
import { degisenSatirTutari, degisiklikTaslagiKur } from './siparis-degistir.ts';
import { siparisEmriGirdisi, type SiparisEmriKaynagi } from './siparis-emri.ts';
import { taslakKur, varsayimTalebi } from './siparis-satirlari.ts';
import { talepEkrana, talepSunucuya } from './tasiyici.ts';
import type { LineTerms, PurchaseRequest, Quote } from './tipler.ts';

const teklif = (prices: Record<string, number>, lineTerms: Record<string, LineTerms> | undefined, ek: Partial<Quote> = {}): Quote => ({
  id: 'q', supplierId: 'f1', supplierName: 'ORN Tedarik', date: '2026-11-01', validUntil: '', currency: 'TRY', fxRate: null, prices, ...(lineTerms ? { lineTerms } : {}),
  discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: 'Kapıda', deliveryIncluded: true, leadDays: null, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
const talep = (quotes: Quote[], miktarlar: number[] = [10, 10, 10], ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: 't', no: 'ST-ORN-1', title: 'ORN', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'eval',
  items: miktarlar.map((qty, i) => ({ id: `k${String(i + 1)}`, materialId: null, name: `ORN kalem ${String(i + 1)}`, spec: '', qty, unit: 'adet' })), quotes, rfqs: [], log: [], award: null, ...ek,
}) as unknown as PurchaseRequest;
const siparisli = (q: Quote, miktarlar: number[], terminler: string[] = []): PurchaseRequest => talep([q], miktarlar, {
  status: 'ordered', award: { mode: 'single', quoteId: 'q', reason: '', by: '', decidedAt: '2026-12-01', approvals: [], orderNo: 'SA-ORN', orderDate: '2026-12-01', expectedDate: '2026-12-10',
    lines: miktarlar.map((qty, i) => ({ id: i + 1, itemId: `k${String(i + 1)}`, quoteId: 'q', qty, unit: 'adet', received: null, expectedDate: terminler[i] ?? '' })) } as unknown as PurchaseRequest['award'],
});
const KAYNAK = { ayar: { teslimYeri: '', kdvOrani: '' }, tedarikci: { ad: '', eposta: '' }, kurum: { unvan: '', eposta: '' } } as unknown as SiparisEmriKaynagi;
const kur = (usd: number | null = 3) => {
  S.settings = { ...DEFAULT_SETTINGS, currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: 3 }, USD: { rate: 40, monthly: usd } } };
  S.suppliers = {};
  bump();
};
beforeEach(() => { kur(); });
afterEach(() => { S.requests = {}; bump(); });

// Beklenen sayılar sunucunun kalem-vadesi-kurallar.test.ts ve hesap-kurallar.test.ts dosyalarındakilerle aynıdır.
describe('kalemin kendi koşulu hesapta sunucuyla aynıdır', () => {
  it('kalem kendi vadesiyle, nakliye genel vadeyle indirgenir; 0 peşin, boş genel', () => {
    const q = teklif({ k1: 10, k2: 10, k3: 10 }, { k2: { pay: 60 }, k3: { pay: 0 } }, { shipping: 50, deliveryIncluded: false, advancePct: 40 });
    const r = talep([q]), c = (gun: number) => 0.4 + 0.6 * vadeIndirimCarpani(3, gun);
    const x = evaluate(r).all[0]!;
    expect(r.items.map((it) => itemCost(x, it)!.toFixed(8))).toEqual([10 * c(30), 10 * c(60), 10].map((v) => v.toFixed(8)));
    expect(x.c.pvTRY).toBeCloseTo(150 * c(30) + 100 * c(60) + 100, 8);
    // Ayrı vade yoksa bugünkü hesap bit bit aynıdır.
    const tek = quoteCalc(r, teklif({ k1: 10, k2: 10, k3: 10 }, undefined, { shipping: 50, deliveryIncluded: false, advancePct: 40 }));
    expect(tek.pvTRY).toBe(tek.totalTRY * tek.factor);
  });

  it('kalem iskontosu genel iskontodan önce düşer; en az miktar alınan miktardır', () => {
    const q = teklif({ k1: 10, k2: 5 }, { k1: { disc: 20 } }, { discountPct: 10, minQty: { k2: 40 }, shipping: 15, otherCost: 2, deliveryIncluded: false });
    expect(quoteCalc(talep([q], [20, 30]), q).total).toBeCloseTo(341, 8);
  });

  it('faizi bilinmeyen parada yalnız kalemi vadeli teklif de vadeyi hesaba katmaz', () => {
    kur(null);
    const usd = teklif({ k1: 1 }, { k1: { pay: 60 } }, { currency: 'USD', fxRate: 40, payDays: 0 });
    expect(quoteCalc(talep([usd]), usd).faizYok).toBe(true);
    expect(quoteCalc(talep([usd]), { ...usd, advancePct: 100 }).faizYok).toBe(false);
    expect(quoteCalc(talep([usd]), { ...usd, lineTerms: {} }).faizYok).toBe(false);
    expect(evaluate(talep([teklif({ k1: 50 }, undefined), usd])).all.map((x) => x.c.pvTRY === x.c.totalTRY)).toEqual([true, true]);
  });

  it('teklifin termini en geç gelen kalemin günüdür; siparişte yalnız o siparişin kalemlerine bakılır', () => {
    const q = teklif({ k1: 1, k2: 1 }, { k2: { lead: 20 } }, { leadDays: 7 });
    expect([teklifTermini(q), teklifTermini(q, ['k1']), terminMetni(q, '2026-12-01')]).toEqual([20, 7, '20 gün · 21.12.2026']);
    const r = talep([q], [1, 1]);
    expect(orderDue({ q, expectedDate: '', orderDate: '2026-12-01', items: [r.items[0]!] })).toBe('2026-12-08');
  });
});

describe('vade kalemde ayrıysa tek değer yazılmaz', () => {
  it('ödeme metni aralığı yazar; kalem verilirse yalnız ona bakar', () => {
    const q = teklif({ k1: 1, k2: 1, k3: 1 }, { k2: { pay: 60 }, k3: { pay: 0 } });
    expect([payText(q), payText(q, ['k1', 'k2']), payText(q, ['k3']), payText({ ...q, advancePct: 40 }, ['k1', 'k2'])])
      .toEqual(['peşin - 60 gün vade', '30-60 gün vade', 'Peşin', '%40 avans, kalan 30-60 gün vade']);
    expect([payText(teklif({ k1: 1 }, undefined)), payText(teklif({ k1: 1 }, undefined, { payDays: 0 }))]).toEqual(['30 gün vade', 'Peşin']);
  });

  it('karar ayrıntısında vadeli ödemenin aralığı durur', () => {
    const r = talep([teklif({ k1: 1, k2: 1 }, { k2: { pay: 60 } })], [1, 1]);
    const x = evaluate(r).all[0]!;
    expect(odemeAyrintisi(r, x).kalan).toMatchObject({ aralik: '30-60 gün', vadeGun: 60 });
    expect(odemeAyrintisi(r, x, ['k2']).kalan).not.toHaveProperty('aralik');
  });
});

describe('sipariş kalemin koşuluyla', () => {
  it('Sipariş Emri sunucunun PDF iyle aynı ödeme metnini ve satır koşulunu yazar; net fiyat kalem iskontosu düşülmüştür', () => {
    const q = teklif({ k1: 100, k2: 200 }, { k2: { pay: 60, term: 'Fabrika teslim', disc: 25 } });
    const r = siparisli(q, [10, 10]), o = awardOrders(r)[0]!;
    const g = siparisEmriGirdisi(r, o, '', KAYNAK);
    expect(g.odeme).toBe('Vade kalemlerde yazdığı gibi');
    expect(g.kalemler.map((k) => [k.net, k.ek])).toEqual([[100, ['Vade: 30 gün']], [150, ['Vade: 60 gün', 'Teslimat: Fabrika teslim']]]);
    expect([siparisEmriToplami(g).ara, siparisKalemTutari(r, o, r.items[1]!)]).toEqual([2500, 1500]);
    const duz = siparisli(teklif({ k1: 100 }, undefined), [10]);
    expect([siparisEmriGirdisi(duz, awardOrders(duz)[0]!, '', KAYNAK)].map((x) => [x.odeme, x.kalemler[0]!.ek])).toEqual([['30 gün vade', []]]);
  });

  it('önerilen ödeme planı kalemlerin vadesine ve teslimine bölünür, toplam değişmez', () => {
    const q = teklif({ k1: 100, k2: 200 }, { k2: { pay: 60 } }, { shipping: 100, deliveryIncluded: false, advancePct: 10 });
    const plan = (r: PurchaseRequest) => onerilenPlan(r, awardOrders(r)[0]!, '20').map((x) => [x.tur, x.vade, x.tutar]);
    expect(plan(siparisli(q, [10, 10]))).toEqual([['avans', '2026-12-01', '372.00'], ['vade', '2027-01-09', '1188.00'], ['vade', '2027-02-08', '2160.00']]);
    expect(plan(siparisli(q, [10, 10], ['', '2026-12-05'])).map((x) => x[1])).toEqual(['2026-12-01', '2027-01-09', '2027-02-03']);
    expect(plan(siparisli({ ...q, lineTerms: {} }, [10, 10], ['', '2026-12-05']))).toEqual([['avans', '2026-12-01', '372.00'], ['vade', '2027-01-09', '3348.00']]);
  });

  it('sipariş verirken pay kalemin kendi terminiyle dolar; bölünen pay kalemin koşulunu taşır', () => {
    const q = teklif({ k1: 100 }, { k1: { disc: 10, lead: 5 } }, { leadDays: 30 });
    const r = talep([q], [10], { status: 'approval', award: { mode: 'single', quoteId: 'q', approvals: [] } as unknown as PurchaseRequest['award'] });
    const t = taslakKur(r);
    const gun = (n: number) => new Date(Date.parse(`${t.heads[0]!.orderDate}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    expect(t.pays.map((p) => p.exp)).toEqual([gun(5)]);
    t.pays = [{ ...t.pays[0]!, qty: 4 }, { ...t.pays[0]!, id: 'p2', qty: 6 }];
    const v = varsayimTalebi(r, t);
    expect(quoteCalc(v, v.quotes[0]!).total).toBeCloseTo(900, 8);
  });

  it('sipariş düzenlemede tutar kalem iskontoludur, satırın termini kalemindir', () => {
    const r = siparisli(teklif({ k1: 100 }, { k1: { disc: 25, lead: 3 } }, { leadDays: 30 }), [10]);
    r.award!.expectedDate = '';
    const t = degisiklikTaslagiKur(r, 'q')!, s = t.satirlar[0]!;
    expect([degisenSatirTutari({ qty: s.qty, price: s.price, basamaklar: s.basamaklar, iskonto: s.iskonto }, t.iskonto), s.exp]).toEqual([750, '2026-12-04']);
  });
});

it('ekranın tutmadığı koşul gönderilmez; boş ve sıfır ayrı gider', () => {
  const satir = (ek: object) => ({ kalemId: 'k1', birimFiyat: '10', ...ek });
  const t = (ek: object) => ({ id: 't', no: 'ST-ORN-1', baslik: 'ORN', kalemler: [], teklifIstekleri: [], karar: null, agirliklar: null, hareketler: [], senaryolar: [], onaylar: [], oncelik: 'normal', durum: 'degerlendirme', olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z', teklifler: [{ id: 'q', firmaId: 1, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', avansYuzdesi: '0',
    kur: null, vadeGun: 30, ilkToplam: null, revizyon: [], fiyatlar: [satir(ek)] }] }) as unknown as Talep;
  const gidis = (ek: object) => talepSunucuya(talepEkrana(t(ek))).teklifler[0]!.fiyatlar[0];
  expect(gidis({})).toEqual(satir({}));
  expect(gidis({ vadeGun: null, terminGun: null, teslimSekli: null, iskontoYuzdesi: null })).toEqual(satir({}));
  expect(gidis({ vadeGun: 0, teslimSekli: 'Fabrika teslim', iskontoYuzdesi: '12.5' })).toEqual(satir({ vadeGun: 0, teslimSekli: 'Fabrika teslim', iskontoYuzdesi: '12.5', terminGun: null }));
});
