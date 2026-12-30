import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { PurchaseRequest, Quote, Settings, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, bump } from '../merkez/store.ts';
import * as ui from '../merkez/ui.ts';
import * as karari from '../merkez/karar-matrisi.ts';
import { onayaGonderilenleriUnut } from '../merkez/karar-onayi.ts';
import { awardTotals } from '../merkez/calc.ts';
import { firmaKartAdi } from '../merkez/teklif-kaydi.ts';
import { teklifSatiri } from '../merkez/teklif-listesi.ts';
import { addDays, setFiyatKilidi, todayStr } from '../merkez/util.ts';
import { TeklifKarsilastirma, tabloOturumu, type KarsilastirmaRolu } from './TeklifKarsilastirma.tsx';
import { bas, ciz, ikili, islem, islemler, K1, K2, karar, kur, kutu, menu, merkeziTaklitEt, tablo, talep, teklif, telefonda } from './teklif-deneme.tsx';

// Karşılaştırma tablosu: kalem satırda, tedarikçi sütunda; öneri işaretlidir, seçim kişinindir.
let yaz: ReturnType<typeof merkeziTaklitEt>;
beforeEach(() => { yaz = merkeziTaklitEt(); });
afterEach(() => { tabloOturumu.hedef = 'TRY'; cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); setFiyatKilidi(false); karari.taslagiBirak(); onayaGonderilenleriUnut(); });

const ac = (r: PurchaseRequest, rol: KarsilastirmaRolu = 'alici', digerleri: Record<string, PurchaseRequest> = {}, ayar: object = {}) => {
  kur(r, digerleri);
  S.settings = { ...DEFAULT_SETTINGS, ...ayar };
  bump();
  return ciz(() => { const x = S.requests.t1!; return <TeklifKarsilastirma r={x} rol={rol} firmalar={teklifSatiri(x, todayStr(), rol !== 'fiyatsiz', firmaKartAdi)!.firmalar} />; });
};
const KURLAR = { currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: 3 }, EUR: { rate: 40, monthly: 1 }, USD: { rate: null, monthly: 1 } } };
const eur = (id: string, firma: string, fiyat: Record<string, number>, ek: Partial<Quote> = {}) => teklif(id, firma, fiyat, { currency: 'EUR', fxRate: 40, ...ek });
const adi = (kalem: string, firma: string) => kutu(kalem, firma)?.getAttribute('aria-label') ?? '';
const satir = (ad: string) => within(tablo()).getAllByRole('row').find((x) => x.textContent?.startsWith(ad))!;
/** Tablonun ilk satırı: tedarikçi kutuları. */
const firmaSatiri = () => within(tablo()).getAllByRole('row')[1]!.textContent;
const ozet = () => document.querySelector('dl[aria-label="Karar özeti"]')!.textContent;
const cubuk = () => screen.getByRole('region', { name: 'Seçim ve onay' });
const kosul = (ad: string): string[] => { const t = document.querySelector('table[aria-label="Diğer teklif koşulları"]')!; return [...[...t.querySelectorAll('tbody tr')].find((x) => x.querySelector('th,td')?.textContent === ad)!.querySelectorAll('th,td')].slice(1).map((x) => x.textContent ?? ''); };

describe('kutular', () => {
  it('fiyat teklifin para biriminde; tutar vade düşülmeden ödenecek TL, bugünkü değeri ipucunda; ortak termin ve vade başlıkta, son alış yoksa yüzde yok', () => {
    ac(ikili({ quotes: [eur('q1', 'f1', { k1: 10 }, { payDays: 60 }), teklif('q2', 'f2', { k1: 380 })] }), 'alici', {}, KURLAR);
    expect(kutu('ORN-K1', 'ORN Bir')!.textContent).toMatch(/^10,00 €\/adetToplam20,00 € \(800 ₺\)$/);
    expect(kutu('ORN-K1', 'ORN Bir')!.querySelector('.tk-toplam')!.getAttribute('title')).toBe('Toplam 20,00 €: ödenecek tutar, KDV hariç; peşin değeri 785 ₺');
    expect(kutu('ORN-K1', 'ORN İki')!.textContent).toMatch(/^380,00 ₺\/adetÖneriToplam760 ₺$/);
    expect(firmaSatiri()).toMatch(/ORN Bir1\/\d kalem · EUR10 gün teslim · 60 gün vade.*ORN İki1\/\d kalem · TL10 gün teslim · peşin/);
    expect(satir('ORN-K1').textContent).toContain('alış yok');
  });

  it('5497: özet, seçilen, teklifin tamamı, çubuk ve gönderme penceresi ödenecek tutarı yazar; başkasına ödenen ve peşin değer adıyla yanındadır', () => {
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 1000, k2: 2000 }, { payDays: 60, thirdPartyCost: 700 }), teklif('q2', 'f2', { k1: 1200, k2: 1800 })] }));
    for (const it of ['ORN-K1', 'ORN-K2']) fireEvent.click(screen.getByRole('button', { name: `${it}: ORN Bir seç` }));
    const not = /başkasına ödenen 700 ₺ dahil.*peşin değeri 8\.\d{3} ₺/, dip = satir('Seçtikleriniz');
    expect(cubuk().textContent).toMatch(/2\/2 kalem · 8\.700 ₺/);
    expect(cubuk().querySelector('b[title]')?.getAttribute('title')).toMatch(not);
    expect(ozet()).toMatch(/^Ödenecek tutar8\.700 ₺KDV hariç, nakliye ve masraf 700 ₺ dahil, /);
    expect(ozet()).toMatch(not);
    expect(within(dip).getByText('8.700 ₺').closest('[title]')?.getAttribute('title')).toMatch(not);
    expect(kosul('Teklifin tamamı')[0]).toMatch(/^8\.700,00 ₺/);
    const gerekce = within(cubuk()).queryByRole('textbox', { name: /^Gerekçe/ });
    if (gerekce) fireEvent.change(gerekce, { target: { value: 'ORN' } });
    fireEvent.click(within(cubuk()).getByRole('button', { name: 'Hepsini onaya gönder' }));
    expect(screen.getByRole('dialog').textContent).toMatch(/2 kalem, 8\.700 ₺/);
    expect(screen.getByRole('dialog').textContent).toMatch(not);
  });

  it('5497: ödenecek tutarı düşük ama vadesiz seçimde gerekçe peşin değere bakıldığını söyler', () => {
    ac(ikili({ items: [K1], quotes: [teklif('q1', 'f1', { k1: 1000 }, { payDays: 90 }), teklif('q2', 'f2', { k1: 980 })] }), 'alici', {}, { minQuotes: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'ORN-K1: ORN İki seç' }));
    expect(cubuk().textContent).toMatch(/1\.960 ₺/);
    expect(within(cubuk()).getByRole('textbox', { name: 'Gerekçe (zorunlu: peşin değeri öneriden yüksek)' })).toBeTruthy();
    expect(cubuk().textContent).toContain('Öneri, vadesi de sayılan peşin değere göre karşılaştırılır.');
  });

  it('5671: hepsinde aynı olan koşul kutuda yinelenmez', () => {
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 380, k2: 100 }, { payDays: 60 }), teklif('q2', 'f2', { k1: 390, k2: 110 }, { lineTerms: { k2: { lead: 25, pay: null, term: null, disc: null } } } as unknown as Partial<Quote>)] }));
    expect(kutu('ORN-K1', 'ORN Bir')!.textContent).not.toMatch(/teslim|vade/);
    expect(kutu('ORN-K2', 'ORN İki')!.textContent).toContain('25 gün teslim');
    expect(kutu('ORN-K2', 'ORN İki')!.textContent).not.toContain('Peşin');
  });

  it('5671: kalemlerin koşulu farklıysa başlıkta yazmaz, çoğu aynı olsa da her kutu kendi teslimini ve vadesini yazar', () => {
    const K3 = { ...K2, id: 'k3', name: 'ORN-K3' }, r = ikili({ quotes: [teklif('q1', 'f1', { k1: 380, k2: 100, k3: 50 }, { leadDays: 6, payDays: 45, lineTerms: { k3: { lead: 3, pay: 60, term: null, disc: null } } } as unknown as Partial<Quote>)] });
    ac({ ...r, items: [...r.items, K3] });
    expect(firmaSatiri()).not.toMatch(/gün teslim|gün vade/);
    expect(kutu('ORN-K1', 'ORN Bir')!.textContent).toMatch(/6 gün.*45 gün vade/);
    expect(kutu('ORN-K2', 'ORN Bir')!.textContent).toMatch(/6 gün.*45 gün vade/);
    expect(kutu('ORN-K3', 'ORN Bir')!.textContent).toMatch(/3 gün.*60 gün vade/);
  });

  it('5671: net bugünkü maliyet yalnız seçilen kalemlerindir, seçim yokken çizgi durur; hepsi tek tedarikçideyse diğer teklif koşullarındaki değere eşittir ve dövizde de TL yazar', () => {
    ac(ikili({ quotes: [eur('q1', 'f1', { k1: 1000, k2: 200 }, { payDays: 60, shipping: 50, deliveryIncluded: false }), teklif('q2', 'f2', { k1: 390, k2: 110 }, { payDays: 45 })] }), 'alici', {}, KURLAR);
    const net = () => [...satir('Net bugünkü maliyet').querySelectorAll('td')].slice(1).map((x) => /^–|[\d.]+\s₺/.exec(x.textContent!)?.[0].replace(/\s/g, ' ') ?? '').filter(Boolean);
    const sayi = (x: string) => Number(x.replace(/\D/g, ''));
    const kosulda = kosul('Net bugünkü maliyet').map((x) => /[\d.]+\s₺/.exec(x)![0].replace(/\s/g, ' '));
    expect(net()).toEqual(['–', '–']);
    bas('ORN-K1: ORN Bir seç');
    expect(net()[1]).toBe('–');
    expect(sayi(net()[0]!)).toBeGreaterThan(0);
    expect(sayi(net()[0]!)).toBeLessThan(sayi(kosulda[0]!));
    bas('ORN-K2: ORN Bir seç');
    expect(net()).toEqual([kosulda[0], '–']);
  });

  it('5671: seçilenler satırındaki gecikme yalnız seçilen kalemindir; aynı teklifin seçilmeyen geç kalemi sayılmaz', () => {
    const r = ikili({ quotes: [teklif('q1', 'f1', { k1: 380, k2: 100 }, { leadDays: 1, lineTerms: { k2: { lead: 400, pay: null, term: null, disc: null } } } as unknown as Partial<Quote>)] });
    ac({ ...r, needDate: addDays(todayStr(), 30) });
    bas('ORN-K1: ORN Bir seç');
    expect(satir('Seçtikleriniz').textContent).not.toContain('geç');
    bas('ORN-K2: ORN Bir seç');
    expect(satir('Seçtikleriniz').textContent).toMatch(/370 gün geç/);
  });

  it('5670: toplam kendi parasında kalır, seçilen para parantezdedir; kuru olmayan seçilemez; kur silinirse parantez kalkar', () => {
    const r = ikili({ quotes: [eur('q1', 'f1', { k1: 10 }), teklif('q2', 'f2', { k1: 380 })] });
    ac(r, 'alici', {}, KURLAR);
    expect(menu('Karşılaştırma işlemleri').find((x) => x.textContent?.includes('USD'))!.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('menuitem', { name: /EUR/ }));
    expect(kutu('ORN-K1', 'ORN İki')!.textContent).toMatch(/^380,00 ₺\/adet.*Toplam760 ₺ \(19,00 €\)/);
    expect(tabloOturumu.hedef).toBe('EUR');
    cleanup();
    ac(r, 'alici', {}, { currencies: { ...KURLAR.currencies, EUR: { rate: null, monthly: 1 } } });
    expect(kutu('ORN-K1', 'ORN İki')!.textContent).toMatch(/^380,00 ₺\/adet.*Toplam760 ₺(?! \()/);
  });

  it('kuru olmayan teklif "kur yok" yazar ve seçilemez; faizi girilmemiş para birimi söylenir', () => {
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10 }, { currency: 'USD' }), eur('q2', 'f2', { k1: 1 }, { payDays: 30 })] }), 'alici', {}, { currencies: { ...KURLAR.currencies, EUR: { rate: 40, monthly: null } } });
    expect(kutu('ORN-K1', 'ORN Bir')!.textContent).toContain('kur yok');
    expect((screen.getByRole('button', { name: 'ORN-K1: ORN Bir seçilemez, USD kuru yok' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/^EUR faizi Finans’ta girilmemiş/)).toBeTruthy();
  });

  it('5513: faizi bilinmeyen para biriminde vade hiçbir teklifte sayılmaz, öneri ucuz olandır ve eksik faiz yazar', () => {
    const r = ikili({ items: [K1], quotes: [teklif('q1', 'f1', { k1: 10 }, { currency: 'USD', fxRate: 40, payDays: 60 }), teklif('q2', 'f2', { k1: 415 }, { payDays: 60 })] });
    ac(r, 'alici', {}, { minQuotes: 1, currencies: { TRY: { rate: 1, monthly: 3 } } as Settings['currencies'] });
    expect(kutu('ORN-K1', 'ORN Bir')!.parentElement!.textContent).toContain('Öneri');
    expect(kutu('ORN-K1', 'ORN İki')!.parentElement!.textContent).not.toContain('Öneri');
    expect(screen.getByText(/^USD faizi Finans’ta girilmemiş; bu yüzden vade hiçbir teklifte/)).toBeTruthy();
  });

  it('etiketler: kademe fiyatı ve en az miktar tutara işlenir, onaysız alternatif ve değişen talep seçilemez', () => {
    const q1 = teklif('q1', 'f1', { k1: 10, k2: 20 }, { tiers: { k1: [{ min: 1, price: 10 }, { min: 2, price: 8 }] }, minQty: { k2: 5 } });
    const q2 = teklif('q2', 'f2', { k1: 9, k2: 18 }, { altResults: { k1: { sonuc: 'onaysiz' } } as unknown as Quote['altResults'], talepDegisimi: { k2: 'fiyat' } } as Partial<Quote>);
    ac(ikili({ quotes: [q1, q2] }));
    expect(kutu('ORN-K1', 'ORN Bir')!.textContent).toMatch(/^8,00 ₺\/adet.*Toplam16,00 ₺.*Kademeli/);
    expect(kutu('ORN-K2', 'ORN Bir')!.textContent).toMatch(/^20,00 ₺\/kg.*Toplam100 ₺.*En az 5/);
    expect(adi('ORN-K1', 'ORN İki')).toContain('Alternatif');
    expect(adi('ORN-K2', 'ORN İki')).toContain('Talep değişti');
    expect(screen.getByRole('button', { name: 'ORN-K2: ORN İki seçilemez, Talep değişti; fiyatı yenileyin' })).toBeTruthy();
  });

  it('yalnız ihtiyaç tarihi değiştiyse "Tarih değişti" yazar, teklif seçilir', () => {
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10 }, { talepDegisimi: { k1: 'termin' } } as Partial<Quote>)] }));
    expect(adi('ORN-K1', 'ORN Bir')).toContain('Tarih değişti');
    expect(screen.getByRole('button', { name: 'ORN-K1: ORN Bir seç' })).toBeTruthy();
  });

  it('istenmeyen kalem "istenmedi" yazar ve girilmez; kaç kalem istendiği sütunda yazar', () => {
    ac(talep({ items: [K1, K2], rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01', items: ['k1'] }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2099-01-01' }] as PurchaseRequest['rfqs'] }));
    expect(within(satir('ORN-K2')).getAllByText('istenmedi')).toHaveLength(1);
    expect(kutu('ORN-K2', 'ORN Bir')).toBeNull();
    expect(kutu('ORN-K1', 'ORN Bir')!.getAttribute('aria-label')).toBe('ORN-K1: ORN Bir teklif gir');
    expect(firmaSatiri()).toContain('1/2 kalem istendi');
  });

  it('aynı firmanın iki teklifi iki sütundur; siparişten doğan teklif sütun açmaz', () => {
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10 }), eur('q3', 'f1', { k1: 1 }), teklif('q4', 'f3', { k1: 5 }, { source: 'siparis' } as Partial<Quote>)] }), 'alici', {}, KURLAR);
    expect(within(tablo()).getAllByRole('columnheader').map((x) => x.textContent)).toEqual(['Kalem', 'Son alış', 'ORN Bir (1)', 'ORN Bir (2)', 'ORN İki']);
  });

  it('kalemin bağlı parçası ve karşılığı kalem adının altındadır', () => {
    ac(ikili({ items: [{ ...K1, karsilik: '5 m', parca: { no: 9, kod: 'ORN-9', ad: 'ORN flanş', revizyon: 'B' } }, K2] as PurchaseRequest['items'] }));
    expect(satir('ORN-K1').textContent).toContain('2 adet (5 m)');
    expect(satir('ORN-K1').textContent).toContain('ORN flanş');
  });
});

describe('dörtten çok tedarikçi', () => {
  it('seçilenin adı duran sütunda da yazar; dört tedarikçide yazmaz', () => {
    const r = (n: number) => ikili({ rfqs: [], quotes: Array.from({ length: n }, (_, i) => teklif(`q${String(i)}`, '', { k1: 10 + i }, { supplierName: `ORN Firma ${String(i)}` })) });
    ac(r(5));
    bas('ORN-K1: ORN Firma 4 seç');
    expect(satir('ORN-K1').querySelector('.tk-kalem')!.textContent).toContain('ORN Firma 4');
    cleanup(); karari.taslagiBirak();
    ac(r(4));
    bas('ORN-K1: ORN Firma 3 seç');
    expect(satir('ORN-K1').querySelector('.tk-kalem')!.textContent).not.toContain('ORN Firma');
  });
});

describe('son alış', () => {
  const malzemeli = (ek: Partial<PurchaseRequest> = {}) => ikili({ items: [{ ...K1, materialId: 'm1' }, K2], quotes: [teklif('q1', 'f1', { k1: 12 }), teklif('q2', 'f2', { k1: 80 })], ...ek });
  const eski = (id: string, fiyat: number, gun: string, birim = 'adet', ek: Partial<PurchaseRequest> = {}) => talep({ id, no: `ST-${id}`, status: 'received', items: [{ id: 'e1', materialId: 'm1', name: 'ORN-K1', spec: '', qty: 1, unit: birim }],
    quotes: [teklif(`q-${id}`, 'f2', { e1: fiyat }, { date: gun })], award: { mode: 'single', quoteId: `q-${id}`, reason: '', by: '', decidedAt: gun, approvals: [{ id: 'o', at: 1, by: '9', name: 'ORN', decision: 'approved', note: '' }] }, ...ek });
  const hazirla = (digerleri: PurchaseRequest[], r = malzemeli()) => {
    kur(r, Object.fromEntries(digerleri.map((x) => [x.id, x])));
    S.materials = { m1: { id: 'm1', name: 'ORN-K1', aliases: [] } as never };
    bump();
    ciz(() => <TeklifKarsilastirma r={S.requests.t1!} rol="alici" firmalar={teklifSatiri(S.requests.t1!, todayStr(), true, firmaKartAdi)!.firmalar} />);
  };

  it('en son alışın fiyatı yazar, kutuda farkı; basınca bütün alışlar yeniden eskiye açılır', () => {
    hazirla([eski('b', 10, '2026-08-01'), eski('c', 8, '2026-09-01')]);
    expect(kutu('ORN-K1', 'ORN Bir')!.textContent).toContain('+%50');
    bas(/^ORN-K1: son alış 8,00 ₺, son satın almaları aç/);
    const p = screen.getByRole('dialog', { name: 'Son satın almalar: ORN-K1' });
    expect(within(p).getAllByRole('row').slice(1).map((x) => /ST-./.exec(x.textContent ?? '')?.[0])).toEqual(['ST-c', 'ST-b']);
  });

  it('on kat sapan fiyat "Fiyatı kontrol edin" der; seçmeyi engellemez', () => {
    hazirla([eski('b', 8, '2026-08-01')]);
    expect(adi('ORN-K1', 'ORN İki')).toContain('Fiyatı kontrol edin');
    expect(adi('ORN-K1', 'ORN Bir')).not.toContain('Fiyatı kontrol edin');
    expect(screen.getByRole('button', { name: 'ORN-K1: ORN İki seç' })).toBeTruthy();
  });

  it('başka birimden alınmışsa kıyaslanmaz: yüzde ve uyarı yok, nedeni yazar', () => {
    hazirla([eski('b', 1, '2026-08-01', 'kg')]);
    expect(satir('ORN-K1').textContent).toContain('karşılaştırılamaz');
    expect(kutu('ORN-K1', 'ORN İki')!.textContent).not.toMatch(/%|kontrol/);
    expect(screen.getByRole('button', { name: /karşılaştırılamaz, kg birimiyle alınmış/ })).toBeTruthy();
  });

  it('aynı talepten ayrılan parçanın siparişi son alış sayılmaz', () => {
    hazirla([eski('b', 5, '2026-12-20', 'adet', { ayrilma: { ayrildigi: { id: 't1', no: 'ST-ORN-1' }, ayrilanlar: [] } } as unknown as Partial<PurchaseRequest>)],
      malzemeli({ ayrilma: { ayrildigi: null, ayrilanlar: [{ id: 'b', no: 'ST-b' }] } } as unknown as Partial<PurchaseRequest>));
    expect(satir('ORN-K1').textContent).toContain('alış yok');
  });
});

describe('seçim ve gönderme', () => {
  it('kalemler ayrı tedarikçiye seçilir; tutar kararın hesabıyla aynıdır, pencerede her tedarikçi yazar ve karar öyle kaydedilir', () => {
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), eur('q2', 'f2', { k1: 0.2, k2: 1 })] }), 'alici', {}, KURLAR);
    expect(cubuk().textContent).toContain('Kalemlere tedarikçi seçin');
    bas('ORN-K1: ORN İki seç');
    bas('ORN-K2: ORN Bir seç');
    expect(cubuk().textContent).toContain('2/2 kalem · 76 ₺');
    expect(cubuk().textContent).toContain('2 tedarikçi, 2 ayrı sipariş');
    bas('Hepsini onaya gönder');
    const p = screen.getByRole('dialog', { name: 'Onaya gönder' });
    expect(within(p).getAllByRole('listitem').map((x) => x.textContent)).toEqual(expect.arrayContaining(['ORN Bir1 kalem · 60,00 ₺', 'ORN İki1 kalem · 0,40 € (16,00 ₺)']));
    fireEvent.click(within(p).getByRole('button', { name: 'Onaya gönder' }));
    const r = yaz.mock.calls.at(-1)![2] as PurchaseRequest;
    expect([r.status, r.award!.mode, r.award!.splits]).toEqual(['approval', 'split', { k1: 'q2', k2: 'q1' }]);
    expect(awardTotals(r)!.totalTRY).toBeCloseTo(76, 2);
  });

  it('kaynağa bağlı kalemi olan talep bölünmez: bir kısmı seçiliyken gönderilmez, neden yazar', () => {
    ac(ikili({ items: [K1, { ...K2, sabit: 'kaynak' }] as PurchaseRequest['items'] }));
    bas('ORN-K1: ORN Bir seç');
    expect((screen.getByRole('button', { name: '1 kalemi onaya gönder' }) as HTMLButtonElement).disabled).toBe(true);
    bas('ORN-K2: ORN İki seç');
    expect((screen.getByRole('button', { name: 'Hepsini onaya gönder' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('telefonda kalem kartından da tek başına gönderilir; geniş ekranda alttaki düğme yalnız seçili kalemi gönderir', () => {
    const r = ikili({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), teklif('q2', 'f2', { k1: 12, k2: 18 })] });
    ac(r);
    bas('ORN-K1: ORN Bir seç');
    expect(screen.queryByRole('button', { name: /yalnız bunu/ })).toBeNull();
    bas('1 kalemi onaya gönder');
    expect(screen.getByRole('dialog', { name: 'Onaya gönder' }).textContent).toContain('Kalan 1 kalem aynı numaranın ekiyle burada kalır');
    bas('Vazgeç');
    // Hepsi seçiliyken biri menüden gönderilir; ötekinin seçimi durur.
    bas('ORN-K2: ORN İki seç');
    menu('Karşılaştırma işlemleri');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Tek kalem gönder' }));
    bas('ORN-K2: yalnız bunu onaya gönder');
    expect(screen.getByRole('dialog', { name: 'Onaya gönder' }).textContent).toMatch(/1 kalem, 54 ₺.*ORN İki.*Kalan 1 kalem/);
    expect(adi('ORN-K1', 'ORN Bir')).toContain('seçili');
    cleanup(); karari.taslagiBirak(); telefonda();
    ac(r);
    for (const k of ['ORN-K1: ORN Bir seç', 'ORN-K2: ORN İki seç', 'ORN-K1: yalnız bunu onaya gönder']) bas(k);
    expect(screen.getByRole('dialog', { name: 'Onaya gönder' }).textContent).toContain('Kalan 1 kalem aynı numaranın ekiyle burada kalır');
  });

  it('teknik uygun olmayan teklif seçilemez, nedeni düğmede ve sütunda yazar', () => {
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10 }), teklif('q2', 'f2', { k1: 5 }, { compliant: false })] }));
    expect((screen.getByRole('button', { name: 'ORN-K1: ORN İki seçilemez, Teknik şartlara uygun değil' }) as HTMLButtonElement).disabled).toBe(true);
    expect(firmaSatiri()).toContain('Teknik şartlara uygun değil');
  });

  describe('onaylayanın önerisi (5499)', () => {
    const ret = (id: string, atama: Record<string, string>) => [{ id, at: 1, by: '9', name: 'ORN Onaylayan', decision: 'rejected', note: 'ORN termin', oneri: { atama, gerekce: 'ORN termin' } }];
    it('(b, c) seçim kendiliğinden değişmez; mor kutuda kimin seçtiği yazar, "Seçimlerini al" yalnız farklı kalemi değiştirir', () => {
      ac(ikili({ award: karar({ approvals: ret('u1', { k1: 'q2' }) }) }));
      expect(screen.getByText('ORN Onaylayan 1 kalemde başka teklif seçti')).toBeTruthy();
      expect(screen.getByText(/“ORN termin”/)).toBeTruthy();
      expect(adi('ORN-K1', 'ORN Bir')).toContain('seçili');
      expect(adi('ORN-K1', 'ORN İki')).toMatch(/ORN Onaylayan seçti/);
      expect(adi('ORN-K1', 'ORN İki')).not.toContain('seçili');
      expect(adi('ORN-K2', 'ORN İki')).not.toContain('ORN Onaylayan');
      // Satın almacı bu arada öteki kalemi kendisi değiştirdi (n).
      bas('ORN-K2: ORN İki seç');
      bas('Seçimlerini al');
      expect(adi('ORN-K1', 'ORN İki')).toMatch(/seçili, ORN Onaylayan seçti/);
      expect(adi('ORN-K2', 'ORN İki')).toContain('seçili');
      expect(screen.getByText('ORN Onaylayan önerisi seçildi')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Seçimlerini al' })).toBeNull();
    });
    it('tek tek dairesinden alınır; "Kapat" bandı ve işareti kaldırır, seçim durur', () => {
      ac(ikili({ award: karar({ approvals: ret('u2', { k1: 'q2', k2: 'q2' }) }) }));
      bas('ORN-K1: ORN İki seç, ORN Onaylayan seçti');
      expect(screen.getByText('ORN Onaylayan 2 kalemde başka teklif seçti')).toBeTruthy();
      bas('Kapat');
      expect(screen.queryByText(/ORN Onaylayan/)).toBeNull();
      expect(adi('ORN-K1', 'ORN İki')).toContain('seçili');
      expect(adi('ORN-K2', 'ORN Bir')).toContain('seçili');
    });
    it('(d) seçilemez olan öneride işaret çıkmaz, bant nedenini yazar', () => {
      ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), teklif('q2', 'f2', { k1: 12, k2: 18 }, { compliant: false })], award: karar({ approvals: ret('u3', { k1: 'q2' }) }) }));
      expect(screen.getByText('ORN Onaylayan gerekçesiyle geri gönderdi')).toBeTruthy();
      expect(screen.getByText(/İşaretlenemeyen öneri: ORN-K1: teknik şartlara uygun değil\./)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Seçimlerini al' })).toBeNull();
      expect(adi('ORN-K1', 'ORN İki')).not.toContain('ORN Onaylayan');
    });
    it('(l) onaylayan kayıttaki iki sözü "Gerekçe" başlığıyla okur', () => {
      ac(ikili({ status: 'approval', award: karar({ reason: 'ORN Onaylayan önerdi (ORN-K1): ORN termin\nORN Alıcı: ORN stokta' }) }), 'onaylayan');
      expect(document.querySelector('.tk-gerekce')!.textContent).toBe('Gerekçe: ORN Onaylayan önerdi (ORN-K1): ORN termin\nORN Alıcı: ORN stokta');
    });
  });

  it('en az teklif sayısının altında uyarı yazar, sayı dolunca yazmaz', () => {
    ac(ikili(), 'alici', {}, { minQuotes: 3 });
    expect(screen.getByText('2 geçerli teklif var; en az 3 önerilir.')).toBeTruthy();
    cleanup();
    ac(ikili(), 'alici', {}, { minQuotes: 2 });
    expect(screen.queryByText(/geçerli teklif var/)).toBeNull();
  });
});

describe('menüler', () => {
  it('tablo menüsü: ağırlık kaydedilir ve seçili yazar; paylaştırma, onay formu ve dışa aktarma kendi işlemini açar', () => {
    ac(ikili());
    expect(menu('Karşılaştırma işlemleri').map((x) => x.textContent).filter((x) => !/^(Öneri|Karşılık)/.test(x ?? ''))).toEqual(['Miktarı böl', 'Tek kalem gönderÖnce tedarikçi seçin', 'Paylaştırmayı dene', 'Onay formu', 'Dışa aktar (CSV)']);
    const agirlik = screen.getAllByRole('menuitem').filter((x) => x.textContent?.startsWith('Öneri'));
    expect(agirlik.filter((x) => x.textContent?.endsWith('(seçili)'))).toHaveLength(1);
    fireEvent.click(agirlik.find((x) => !x.textContent!.endsWith('(seçili)'))!);
    expect(yaz.mock.calls.at(-1)![2]).toMatchObject({ weights: expect.any(Object) as object });
    const eylem = vi.spyOn(ui, 'eylemCalistir').mockImplementation(() => undefined), dene = vi.spyOn(karari, 'paylastirmaDenemesi').mockImplementation(() => undefined), form = vi.spyOn(karari, 'secimFormu').mockImplementation(() => undefined);
    for (const [ad, f] of [['Paylaştırmayı dene', dene], ['Onay formu', form]] as const) { menu('Karşılaştırma işlemleri'); fireEvent.click(screen.getByRole('menuitem', { name: ad })); expect(f, ad).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' })); }
    menu('Karşılaştırma işlemleri'); fireEvent.click(screen.getByRole('menuitem', { name: 'Dışa aktar (CSV)' }));
    expect(eylem).toHaveBeenCalledWith('csv');
  });

  it('tedarikçi menüsü: alıcı bütün işlemleri, okuyan yalnız hesabı görür; "Tüm kalemlerini seç" verebildiği kalemleri seçer', () => {
    const r = ikili({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), teklif('q2', 'f2', { k1: 12 })] });
    const eylem = vi.spyOn(ui, 'eylemCalistir').mockImplementation(() => undefined);
    ac(r);
    expect(islemler('ORN Bir')).toEqual(['Teklif koşulları', 'Toplu gir', 'Tüm kalemlerini seç', 'PDF’ten oku', 'Kademe ve alternatif', 'Hesabı göster']);
    islem('ORN İki', 'Tüm kalemlerini seç');
    expect(cubuk().textContent).toContain('1/2 kalem');
    islem('ORN Bir', 'Hesabı göster');
    expect(eylem).toHaveBeenLastCalledWith('calc', { qid: 'q1' });
    islem('ORN Bir', 'Kademe ve alternatif');
    expect(eylem).toHaveBeenLastCalledWith('edit-quote', { qid: 'q1' });
    cleanup();
    ac(r, 'okur');
    expect(islemler('ORN Bir')).toEqual(['Hesabı göster']);
    expect(menu('Karşılaştırma işlemleri').map((x) => x.textContent).filter((x) => !x?.startsWith('Karşılık'))).toEqual(['Onay formu', 'Dışa aktar (CSV)']);
    expect(screen.queryByRole('button', { name: /seç$|onaya gönder|teklif gir/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Seçim ve onay' })).toBeNull();
  });
});

describe('fiyat görmeyen', () => {
  it('tutar, son alış, öneri, seçim ve para birimi yoktur; kimin teklif verdiği, termini ve vadesi vardır', () => {
    setFiyatKilidi(true);
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10 }, { payDays: 45 })] }), 'fiyatsiz');
    expect(document.body.textContent).not.toMatch(/₺|10,00|alış|Öneri|Seçilenler/);
    expect(satir('ORN-K1').textContent).toContain('Teklif verdi');
    expect(firmaSatiri()).toContain('10 gün teslim · 45 gün vade');
    expect(screen.queryByRole('button', { name: /Karşılaştırma|işlemleri|seç/ })).toBeNull();
    expect(screen.getByText(/satın alma fiyatı yetkisi olan görür/)).toBeTruthy();
  });
});

describe('ayrılan parçalar', () => {
  const kok = (ek: Partial<PurchaseRequest> = {}) => talep({ status: 'eval', no: 'ST-ORN-1-2', items: [K1], quotes: [teklif('q1', 'f1', { k1: 10 }, { deliveryIncluded: false })], ayrilma: { ayrildigi: { id: 'p', no: 'ST-ORN-1' }, ayrilanlar: [] }, ...ek } as unknown as Partial<PurchaseRequest>);
  const parca = (ek: Partial<PurchaseRequest> = {}) => talep({ id: 'p', status: 'approval', items: [{ ...K2, id: 'x2' }], quotes: [teklif('p1', 'f1', { x2: 20 }, { deliveryIncluded: false, shipping: 90 })], award: karar({ quoteId: 'p1' }), ayrilma: { ayrildigi: null, ayrilanlar: [{ id: 't1', no: 'ST-ORN-1-2' }] }, ...ek } as unknown as Partial<PurchaseRequest>);

  it('aynı talepten ayrılan kalem aynı tabloda durumu ve numarasıyla okunur, seçilmez', () => {
    ac(kok(), 'alici', { p: parca() });
    expect(within(tablo()).getByText('Ayrı giden kalemler (1)')).toBeTruthy();
    expect(satir('ORN-K2').textContent).toContain('Onayda');
    expect(satir('ORN-K2').textContent).toContain('20,00 ₺');
    expect(within(satir('ORN-K2')).getAllByRole('button').map((x) => x.getAttribute('aria-label'))).toEqual(['ST-ORN-1 talebini aç']);
  });

  it('masrafı öteki parçada olan teklif bunu söyler; oradaki karar iptal olunca uyarı bandı çıkar', () => {
    ac(kok(), 'alici', { p: parca() });
    expect(firmaSatiri()).toContain('Nakliyesi ve masrafı ST-ORN-1 talebinde');
    cleanup();
    ac(kok({ status: 'approval', award: karar() }), 'okur', { p: parca({ status: 'cancelled' }) });
    expect(screen.getByText('ORN Bir: Nakliyesi ve masrafı ST-ORN-1 talebinde kaldı, oradaki karar kalktı; bu tutara girmedi')).toBeTruthy();
  });
});

describe('diğer teklif koşulları', () => {
  it('teslimat türü kalem kalem farklıysa sayısıyla yazar; uyarılar sütunda tek tek okunur', () => {
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }, { deliveryTerm: 'ORN depo', lineTerms: { k2: { disc: null, lead: null, pay: null, term: 'ORN kargo' } } }), teklif('q2', 'f2', { k1: 12 }, { validUntil: '2026-01-01', compliant: false })] }));
    expect(kosul('Teslimat türü')).toEqual(['1 kalem: ORN depo; 1 kalem: ORN kargo', 'belirtilmedi']);
    expect(kosul('Uyarılar')).toEqual(['–', 'Teknik şartlara uygun değilTeklifin süresi doldu']);
  });
  it('askıdaki tedarikçi işaretlidir, seçimi engellenmez', () => {
    ac(ikili());
    S.suppliers['f2'] = { ...S.suppliers['f2'], status: 'suspended' } as Supplier;
    cleanup(); bump();
    ciz(() => <TeklifKarsilastirma r={S.requests.t1!} rol="alici" firmalar={teklifSatiri(S.requests.t1!, todayStr(), true, firmaKartAdi)!.firmalar} />);
    expect(firmaSatiri()).toContain('Askıda');
    expect(screen.getByRole('button', { name: 'ORN-K1: ORN İki seç' })).toBeTruthy();
  });
});
