import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { S, bump } from './store.ts';
import { evaluate, requiredApprover } from './calc.ts';
import { kararAyrintisiHTML, kurFarkiMetni, odemeAyrintisi, onaylayanOzeti } from './karar-ayrintisi.ts';
import { money } from './util.ts';
import { onayFormuHTML } from './onay-formu.ts';
import { guncelKurFarki } from './calc.ts';

const q = (id: string, o: Partial<Quote> = {}): Quote => ({
  id, supplierId: id, supplierName: `ORN- ${id}`, date: '2026-11-01', validUntil: '', currency: 'TRY', fxRate: null, prices: { k1: 100 },
  discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
  ...o,
});
const talep = (o: Partial<PurchaseRequest>): PurchaseRequest => ({
  id: 't', no: 'ST-ORN-1', status: 'approval', needDate: '2026-12-01', items: [{ id: 'k1', materialId: null, name: 'ORN- kalem', spec: '', qty: 10, unit: 'adet' }], ...o,
} as unknown as PurchaseRequest);
function ayar(): void {
  S.settings = { ...DEFAULT_SETTINGS, currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: 3 }, EUR: { rate: 40, monthly: 1 } } };
  S.suppliers = {};
  bump();
}

describe('karar ve onayda ödeme, kur ve faiz', () => {
  it('avans sipariş günü, kalan teslim + vade gününde; yöntem tekliften, yoksa belirtilmedi', () => {
    ayar();
    const r = talep({ quotes: [q('a', { advancePct: 40, payMethod: 'cek' }), q('b', { leadDays: null })], award: { mode: 'single', quoteId: 'a', reason: '', by: '', decidedAt: '2026-11-10', orderDate: '2026-11-20' } });
    const ev = evaluate(r);
    const a = odemeAyrintisi(r, ev.all.find((x) => x.q.id === 'a')!);
    expect(a.avans).toEqual({ yuzde: 40, tl: 400, gun: '2026-11-20' });
    expect(a.kalan).toMatchObject({ tl: 600, vadeGun: 30, gun: '2026-12-30', baslangic: 'teslim' });
    expect(a.yontem).toBe('Çek');
    expect(a.aylikFaiz).toBe(3);
    // Termin yoksa ihtiyaç tarihinden sayılır; avans yoksa avans satırı yok.
    const b = odemeAyrintisi(r, ev.all.find((x) => x.q.id === 'b')!);
    expect(b.avans).toBeNull();
    expect(b.kalan?.gun).toBe('2026-12-31');
    expect(b.yontem).toBe('Belirtilmedi');
  });

  it('5259: avans ve vadeli tedarikçiye ödenenden; başkasına ödenen kendi satırında, yoksa satır yok', () => {
    ayar();
    const r = talep({ quotes: [q('a', { advancePct: 40, otherCost: 100, thirdPartyCost: 500 }), q('b')], award: { mode: 'single', quoteId: 'a', reason: '', by: '', decidedAt: '2026-11-10' } });
    const ev = evaluate(r), a = ev.all.find((x) => x.q.id === 'a')!;
    expect(a.c.totalTRY).toBe(1600);
    expect(odemeAyrintisi(r, a)).toMatchObject({ baskasina: 500, avans: { tl: 440 }, kalan: { tl: 660 } });
    const satir = (h: string) => { const k = document.createElement('div'); k.innerHTML = h; return [...k.querySelectorAll('tbody tr')].map((x) => [...x.children].map((y) => y.textContent)).find(([ad]) => ad === 'Başkasına ödenen masraf'); };
    expect(satir(kararAyrintisiHTML(r, ev.all, new Set(['a'])))).toEqual(['Başkasına ödenen masraf', money(500, 'TRY', 0), '–']);
    expect(satir(kararAyrintisiHTML(r, ev.all.filter((x) => x.q.id === 'b'), new Set()))).toBeUndefined();
  });

  it('onaydaki kararda TL karşılığı onaya gönderimde sabitlenen kurla; bugünkü kurla karşılığı yalnız not (3799)', () => {
    ayar();
    const r = talep({
      quotes: [q('e', { currency: 'EUR', fxRate: 38 })],
      award: { mode: 'single', quoteId: 'e', reason: '', by: '', decidedAt: '2026-11-10', fx: { EUR: 39 }, kurKilidi: '2026-11-10T08:00:00Z', sabitFaiz: { EUR: 0.8 } },
    });
    const x = evaluate(r).all[0]!;
    expect(x.c.rate).toBe(39);
    expect(x.c.totalTRY).toBe(39000);
    const d = odemeAyrintisi(r, x);
    // Vade faizi de onaya gönderimde sabitlenendir (sunucunun kararKurlari'yla aynı).
    expect(d).toMatchObject({ kur: 39, kurKaynagi: 'kilit', kararKuru: 39, aylikFaiz: 0.8, kararFaizi: 0.8 });
    expect(kurFarkiMetni(r, x)).toBe(`Bugünkü kurla ${money(40000)} (+%2,6)`);
    const h = kararAyrintisiHTML(r, [x], new Set(['e']));
    expect(h).toContain('onaya gönderimde sabit, ');
    expect(h).not.toContain('karar anında 39');
    expect(h).toContain('teklif günü 38');
    expect(h).toContain('Bugünkü kurla');
    expect(h).not.toContain('karar anında %0,8');
    expect(h).not.toContain('sipariş için yeniden onay gerekir');
    // Kur sipariş sınırından (%3) çok oynadıysa uyarı fark notunun üstünde.
    const cok = talep({ ...r, award: { ...r.award!, fx: { EUR: 38 } } });
    bump();
    expect(kararAyrintisiHTML(cok, [evaluate(cok).all[0]!], new Set(['e']))).toContain("Kur %3'ten çok oynadı: sipariş için yeniden onay gerekir");
  });

  it('kilitsiz onaydaki eski kararda güncel kur kalır; kur aynıysa fark notu çıkmaz', () => {
    ayar();
    const r = talep({ quotes: [q('e', { currency: 'EUR', fxRate: 38 })], award: { mode: 'single', quoteId: 'e', reason: '', by: '', decidedAt: '2026-11-10', fx: { EUR: 39 } } });
    const x = evaluate(r).all[0]!;
    expect(odemeAyrintisi(r, x)).toMatchObject({ kur: 40, kurKaynagi: 'guncel', kararKuru: null });
    expect(kurFarkiMetni(r, x)).toBeNull();
    const ayni = talep({ quotes: [q('e', { currency: 'EUR' })], award: { mode: 'single', quoteId: 'e', reason: '', by: '', decidedAt: '2026-11-10', fx: { EUR: 40 }, kurKilidi: '2026-11-10T08:00:00Z' } });
    expect(kurFarkiMetni(ayni, evaluate(ayni).all[0]!)).toBeNull();
    // Binde yarımdan küçük fark not çıkarmaz.
    const yakin = talep({ quotes: [q('e', { currency: 'EUR' })], award: { mode: 'single', quoteId: 'e', reason: '', by: '', decidedAt: '2026-11-10', fx: { EUR: 39.99 }, kurKilidi: '2026-11-10T08:00:00Z' } });
    expect(kurFarkiMetni(yakin, evaluate(yakin).all[0]!)).toBeNull();
  });

  it('kilitli onayda sabit faizi boş para birimi faiz girilmedi sayılır', () => {
    ayar();
    const r = talep({ quotes: [q('e', { currency: 'EUR' })], award: { mode: 'single', quoteId: 'e', reason: '', by: '', decidedAt: '2026-11-10', fx: { EUR: 39 }, kurKilidi: '2026-11-10T08:00:00Z', sabitFaiz: { EUR: null } } });
    expect(evaluate(r).all[0]!.c.faizYok).toBe(true);
  });

  it('değerlendirmeye dönen talepte kilit kalsa da güncel kur kullanılır', () => {
    ayar();
    const r = talep({ status: 'eval', quotes: [q('e', { currency: 'EUR' })], award: { mode: 'single', quoteId: 'e', reason: '', by: '', decidedAt: '2026-11-10', fx: { EUR: 39 }, kurKilidi: '2026-11-10T08:00:00Z' } });
    expect(evaluate(r).all[0]!.c.rate).toBe(40);
    const x = evaluate(r).all[0]!;
    expect(guncelKurFarki(r, x.q, x.c, S.settings!)).toBeNull();
  });

  it('onay formu kilitli kurda "onaya gönderimde sabitlenen kurla" yazar, güncel kur demez', () => {
    ayar();
    const r = talep({ title: 'ORN- talep', quotes: [q('e', { currency: 'EUR' })], award: { mode: 'single', quoteId: 'e', reason: 'ORN-', by: '', decidedAt: '2026-11-10', fx: { EUR: 39 }, kurKilidi: '2026-11-10T08:00:00Z' } });
    const h = onayFormuHTML(r, { bant: null, logo: null });
    expect(h).toContain('onaya gönderimde sabitlenen kurla');
    expect(h).not.toContain('güncel kurla');
    expect(h).toContain('(onaya gönderimde sabit)');
    expect(h).not.toContain('(teklif günü)');
  });

  it('sipariş verilmiş kararda kur sipariş günü sabit kurdur', () => {
    ayar();
    const r = talep({ status: 'ordered', quotes: [q('e', { currency: 'EUR', fxRate: 38 })], award: { mode: 'single', quoteId: 'e', reason: '', by: '', decidedAt: '2026-11-10', fx: { EUR: 39 } } });
    expect(odemeAyrintisi(r, evaluate(r).all[0]!)).toMatchObject({ kur: 39, kurKaynagi: 'sabit', kararKuru: null });
  });

  it('onaylayan: onaylandıysa kişi ve zaman, beklerken bekleniyor; karar yoksa boş', () => {
    ayar();
    expect(onaylayanOzeti(talep({}), null)).toBeNull();
    const bekleyen = talep({ award: { mode: 'single', quoteId: 'a', reason: '', by: '', decidedAt: '2026-11-10', approvals: [] } });
    expect(onaylayanOzeti(bekleyen, 1000)?.baslik).toBe('Bekleniyor');
    const onayli = talep({ award: { mode: 'single', quoteId: 'a', reason: '', by: '', decidedAt: '2026-11-10', approvals: [{ id: 'o1', at: Date.parse('2026-11-11T09:00:00Z'), by: '', name: 'ORN- Yönetici', decision: 'approved', note: '' }] } });
    expect(onaylayanOzeti(onayli, 1000)).toMatchObject({ baslik: 'ORN- Yönetici' });
    expect(onaylayanOzeti(onayli, 1000)?.ayrinti).toContain('onayladı');
  });
});

// 3442-6 Test T2 ve T3 (3442-5 ile): faizsiz hal ve vade gününün öteki kaynakları.
describe('karar ayrıntısı: faizsiz finans ve vade günü', () => {
  it('finansta faiz yoksa faiz "girilmedi", vade etkisi "hesaba katılmadı"; sıfır uydurulmaz', () => {
    S.settings = { ...DEFAULT_SETTINGS, currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: null as unknown as number } } };
    S.suppliers = {};
    bump();
    const r = talep({ quotes: [q('a')], award: { mode: 'single', quoteId: 'a', reason: '', by: '', decidedAt: '2026-11-10' } });
    const x = evaluate(r).all[0]!;
    expect(odemeAyrintisi(r, x).aylikFaiz).toBeNull();
    const h = kararAyrintisiHTML(r, [x], new Set(['a']));
    expect(h).toContain('girilmedi');
    expect(h).toContain('hesaba katılmadı');
  });

  it('siparişin beklenen teslimi vade günü tabanıdır; vade sipariş tarihinden sayılabilir; tam avansta vadeli kısım yoktur', () => {
    ayar();
    const r = talep({ quotes: [q('a')], award: { mode: 'single', quoteId: 'a', reason: '', by: '', decidedAt: '2026-11-10', orderDate: '2026-11-20', expectedDate: '2026-12-05' } });
    const x = () => evaluate(r).all[0]!;
    expect(odemeAyrintisi(r, x()).kalan).toMatchObject({ gun: '2027-01-04', baslangic: 'teslim' });
    r.award!.vadeBaslangici = 'siparis';
    bump();
    expect(odemeAyrintisi(r, x()).kalan).toMatchObject({ gun: '2026-12-20', baslangic: 'siparis' });
    bump();
    const tam = talep({ quotes: [q('b', { advancePct: 100 })], award: { mode: 'single', quoteId: 'b', reason: '', by: '', decidedAt: '2026-11-10', orderDate: '2026-11-20' } });
    const d = odemeAyrintisi(tam, evaluate(tam).all[0]!);
    expect(d.kalan).toBeNull();
    expect(d.avans).toMatchObject({ yuzde: 100, gun: '2026-11-20' });
  });

  it('bekleyen onayda alt satır yalnız beklenen basamağı söyler (Arayüz 3442-6 a)', () => {
    ayar();
    const bekleyen = talep({ award: { mode: 'single', quoteId: 'a', reason: '', by: '', decidedAt: '2026-11-10', approvals: [] } });
    // Kişi listesi "Gereken onay" kutusundadır; burada tekrarlanmaz.
    expect(onaylayanOzeti(bekleyen, 1000)?.ayrinti).toBe(`${requiredApprover(1000)!.role} onayı bekleniyor`);
  });
});
