import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, bump } from '../merkez/store.ts';
import * as ui from '../merkez/ui.ts';
import { fmtDate, setFiyatKilidi, todayStr } from '../merkez/util.ts';
import { tekliflerSecimi } from '../merkez/teklif-listesi.ts';
import { transport } from '../merkez/tasiyici.ts';
import * as gorunum from '../merkez/views.ts';
import * as docs from '../merkez/docs.ts';
import { Teklifler } from './Teklifler.tsx';

const csvIndir = vi.hoisted(() => vi.fn());
vi.mock('../../../ortak/veri/csv.ts', async (asil) => ({ ...(await asil<object>()), csvIndir }));

// 4418 madde 2-4, 7: Teklifler listesi talep başına tek satır, fiyatsız; Durum seçimi sayılı; satıra basınca talebin teklif adımı.
const gun = (fark: number) => { const d = new Date(`${todayStr()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + fark); return d.toISOString().slice(0, 10); };
const teklif = (id: string, firma: string, fiyatlar: Record<string, number>): Quote => ({
  id, supplierId: firma, supplierName: firma, date: gun(-2), validUntil: '', currency: 'TRY', fxRate: null,
  prices: fiyatlar, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: null, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
});
const talep = (ek: Partial<PurchaseRequest>): PurchaseRequest => ({
  id: 't', no: 'ST-ORN', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'rfq',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 1, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 1, unit: 'adet' }],
  rfqs: [], quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);

beforeEach(() => {
  S.requests = {
    a: talep({ id: 'a', no: 'ST-ORN-A', rfqNo: 'RFQ-ORN-1', rfqs: [{ supplierId: 'f1', sentAt: gun(-5), dueDate: gun(-2) }, { supplierId: 'f2', sentAt: gun(-5), dueDate: gun(3) }], quotes: [teklif('q2', 'f2', { k1: 1250.5 })] }),
    b: talep({ id: 'b', no: 'ST-ORN-B', status: 'eval', rfqs: [{ supplierId: 'f1', sentAt: gun(-4), dueDate: gun(4) }], quotes: [teklif('q1', 'f1', { k1: 3, k2: 4 })] }),
    c: talep({ id: 'c', no: 'ST-ORN-C', status: 'cancelled', rfqs: [{ supplierId: 'f1', sentAt: gun(-9), dueDate: gun(-8) }] }),
    d: talep({ id: 'd', no: 'ST-ORN-D', status: 'draft' }),
  };
  S.suppliers = { f1: { id: 'f1', name: 'ORN Bir' } as Supplier, f2: { id: 'f2', name: 'ORN İki' } as Supplier };
  S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list';
  tekliflerSecimi.durum = 'acik';
  bump();
});
const ISTEK_FORMU = {
  icerik: { baslik: 'TEKLİF TALEP FORMU', giris: 'Sayın {YETKILI},', istenenler: [], kapanis: 'Saygılarımızla,', imza1: 'Satın alma', imza2: '', alt: '' },
  surum: 1, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
} as NonNullable<typeof S.istekFormu>;
afterEach(() => { cleanup(); setFiyatKilidi(false); vi.restoreAllMocks(); S.istekFormu = null; });
function ciz(liste: ReactNode = <Teklifler />) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  istemci.setQueryData(anahtarlar.kurumLogosu, { logo: null });
  return render(<QueryClientProvider client={istemci}><MemoryRouter>{liste}</MemoryRouter></QueryClientProvider>);
}
// 4547: Durum açılır liste değil, sayılı çip grubudur (Talepler gibi).
const DURUM_ADI: Record<string, string> = { 'acik': 'Açık', 'gecen': 'Süresi geçen', 'siparis': 'Siparişe dönen', 'iptal': 'İptal', 'hepsi': 'Tümü' };
const durumGrubu = () => screen.getByRole('group', { name: 'Durum' });
const secenekler = () => within(durumGrubu()).getAllByRole('button').map((b) => b.textContent?.trim() ?? '');
const durumDugmesi = (d: string) => within(durumGrubu()).getAllByRole('button').find((b) => (b.textContent?.trim() ?? '').replace(/ \d+$/, '') === DURUM_ADI[d])!;
const durumSec = (d: string) => fireEvent.click(durumDugmesi(d));
const seciliDurum = () => Object.keys(DURUM_ADI).find((d) => durumDugmesi(d)?.getAttribute('aria-pressed') === 'true');
const satirlar = () => screen.getAllByRole('row').slice(1);
// 4465: açılan talebin firmaları ana tablonun alt satırlarıdır; hücre sütun anahtarıyla bulunur.
const altSatirlar = () => [...screen.getByRole('table', { name: 'Teklifler' }).querySelectorAll<HTMLElement>('tr[data-alt-satir]')];
const firmaSatiri = (ad: string) => altSatirlar().find((r) => within(r).queryByText(ad) !== null)!;
const sutunBasliklari = () => within(screen.getByRole('table', { name: 'Teklifler' })).getAllByRole('columnheader').map((h) => h.textContent?.trim() ?? '').filter(Boolean);
const csvAl = () => {
  csvIndir.mockClear();
  fireEvent.click(screen.getByLabelText('Tablo seçenekleri', { selector: 'summary' }));
  fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
  const [, basliklar, veri] = csvIndir.mock.calls[0] as [string, string[], unknown[][]];
  return { basliklar, veri };
};
const hucre = (r: HTMLElement, sutun: string) => r.querySelector<HTMLElement>(`td[data-sutun="${sutun}"]`)!.textContent ?? '';

describe('Teklifler (4418)', () => {
  it('Durum seçimi sayılı; açıkta iki talep, Süresi geçen bir, İptal bir; taslak ve teklifsiz talep listede yok', () => {
    ciz();
    expect(secenekler()).toEqual(['Açık 2', 'Süresi geçen 1', 'Siparişe dönen 0', 'İptal 1', 'Tümü 3']);
    expect(screen.getByText('ST-ORN-A')).toBeTruthy();
    expect(screen.queryByText('ST-ORN-D')).toBeNull();
    durumSec('gecen');
    expect(satirlar().map((r) => within(r).queryByText(/ST-ORN-/)?.textContent)).toEqual(['ST-ORN-A']);
  });

  it('4813: her bilgi kendi sütununda, hücrede tek değer; RFQ no yoksa "–"', () => {
    ciz();
    const deger = (no: string) => { const r = satirlar().find((x) => within(x).queryByText(no))!; return ['rfq', 'tarih', 'durum', 'konu', 'talep', 'son', 'gecikme', 'tedarikci', 'firma', 'cevap', 'kalem', 'miktar', 'fiyatli', 'teklifTarihi'].map((k) => hucre(r, k)); };
    expect(deger('ST-ORN-A')).toEqual(['RFQ-ORN-1', fmtDate(gun(-5)), 'Teklif toplanıyor', 'ORN talep', 'ST-ORN-A', fmtDate(gun(-2)), '2 gün geçti', 'ORN Bir, ORN İki', '2', '1', 'ORN-K1, ORN-K2', '2 kalem', '1', fmtDate(gun(-2))]);
    expect(deger('ST-ORN-B').slice(0, 2)).toEqual(['–', fmtDate(gun(-4))]);
  });

  it('5050: teklif satırı talebinin kaynağını taşır; Logo süzgeci yalnız Logo\'dan gelen talebinkini bırakır; açılan firma satırında kaynak yazılmaz', () => {
    S.requests['a'] = { ...S.requests['a']!, logodanAlindi: true };
    bump();
    ciz();
    const kaynak = (no: string) => hucre(satirlar().find((x) => within(x).queryByText(no))!, 'kaynak');
    expect([kaynak('ST-ORN-A'), kaynak('ST-ORN-B')]).toEqual(["Logo'dan", 'CORE']);
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    expect(hucre(firmaSatiri('ORN Bir'), 'kaynak')).toBe('');
    fireEvent.click(within(screen.getByRole('group', { name: 'Kaynak' })).getByRole('button', { name: "CORE'da açılan" }));
    expect([screen.queryByText('ST-ORN-A'), screen.queryByText('ST-ORN-B') !== null]).toEqual([null, true]);
  });

  it('satıra basınca talebin teklif adımı; karar aşamasında karşılaştırma', () => {
    const git = vi.spyOn(ui, 'go').mockImplementation(() => undefined);
    ciz();
    fireEvent.click(screen.getByText('ST-ORN-A'));
    expect(git).toHaveBeenLastCalledWith('request', 'a', 'quotes');
    fireEvent.click(screen.getByText('ST-ORN-B'));
    expect(git).toHaveBeenLastCalledWith('request', 'b', 'compare');
  });

  it('4465, 4544: açılan talepte her firma ana tablonun alt satırı; değerler kendi sütununda (4813: ad, soruldu, cevap, son gün, fiyatlı kalem, teklif tarihi)', () => {
    ciz();
    expect(altSatirlar()).toHaveLength(0);
    expect(screen.queryByRole('table', { name: /firma cevapları/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    expect(altSatirlar()).toHaveLength(2);
    const ana = satirlar().find((r) => !r.hasAttribute('data-alt-satir') && within(r).queryByText('ST-ORN-A'))!;
    // Hizalı: alt satır ana satırla aynı hücre düzenini taşır.
    for (const r of altSatirlar()) expect([...r.querySelectorAll('td')].map((h) => h.dataset.sutun)).toEqual([...ana.querySelectorAll('td')].map((h) => h.dataset.sutun));
    const bir = firmaSatiri('ORN Bir');
    const deger = (r: HTMLElement) => ['rfq', 'tarih', 'durum', 'son', 'fiyatli', 'teklifTarihi'].map((k) => hucre(r, k));
    expect(deger(bir)).toEqual(['ORN Bir', fmtDate(gun(-5)), 'Süresi geçti', fmtDate(gun(-2)), '', '']);
    expect(deger(firmaSatiri('ORN İki'))).toEqual(['ORN İki', fmtDate(gun(-5)), 'Teklif verdi', fmtDate(gun(3)), '1', fmtDate(gun(-2))]);
    // Talebin değerleri firma satırında tekrarlanmaz.
    for (const k of ['talep', 'konu', 'tedarikci', 'gecikme', 'firma', 'cevap', 'kalem', 'miktar']) expect(hucre(bir, k)).toBe('');
    // Ana satırın değerleri yerinde kalır.
    expect([hucre(ana, 'tedarikci'), hucre(ana, 'cevap')]).toEqual(['ORN Bir, ORN İki', '1']);
  });

  it('listede, ayrıntıda ve CSV değerlerinde para ya da birim fiyat yok', () => {
    const { container } = ciz();
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    expect(container.textContent).not.toMatch(/₺|1\.250|1250/);
  });

  it('Risk k1: fiyat görmeyende Fiyatlı kalem sütunu hiç yok, kilit notu durur; firma ve teklif veren sayısı görünür', () => {
    setFiyatKilidi(true);
    S.requests = { a: { ...S.requests['a']!, quotes: [{ ...teklif('q2', 'f2', {}), prices: {} }] } };
    bump();
    ciz();
    expect(screen.getByText(/yetkinizde değil/)).toBeTruthy();
    expect(sutunBasliklari()).not.toContain('Fiyatlı kalem');
    expect(['firma', 'cevap'].map((k) => hucre(satirlar()[0]!, k))).toEqual(['2', '1']);
    cleanup();
    setFiyatKilidi(false);
    ciz();
    expect(sutunBasliklari()).toContain('Fiyatlı kalem');
  });

  it('boş liste metinleri', () => {
    S.requests = {}; bump();
    ciz();
    expect(screen.getByText('Henüz teklif istenmiş talep yok.')).toBeTruthy();
    cleanup();
    S.requests = { c: talep({ id: 'c', status: 'cancelled', rfqs: [{ supplierId: 'f1', sentAt: gun(-9), dueDate: gun(-8) }] }) }; bump();
    ciz();
    expect(screen.getByText('Bu süzgece uyan talep yok.')).toBeTruthy();
  });

  it('Test bakışı 4: talebe gidip dönünce (liste yeniden kurulur) seçili Durum ve arama korunur', () => {
    let goster: (acik: boolean) => void = () => {};
    function Sayfa() { const [acik, acikYaz] = useState(true); goster = acikYaz; return acik ? <Teklifler /> : null; }
    ciz(<Sayfa />);
    durumSec('hepsi');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tekliflerde ara' }), { target: { value: 'ST-ORN-C' } });
    act(() => { goster(false); });
    expect(screen.queryByRole('searchbox')).toBeNull();
    act(() => { goster(true); });
    expect(seciliDurum()).toBe('hepsi');
    expect((screen.getByRole('searchbox', { name: 'Tekliflerde ara' }) as HTMLInputElement).value).toBe('ST-ORN-C');
    expect(satirlar()).toHaveLength(1);
  });

  it('4451 T11, 4544 madde 1: PDF kendi sütununda, düğme ayrıntıdaki firma satırında; form o firmayla açılır, satırı açmaz; şablon yoksa sütun ve düğme yok', async () => {
    ciz();
    expect(sutunBasliklari()).not.toContain('PDF');
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    expect(screen.queryByRole('button', { name: /teklif talep formu PDF/ })).toBeNull();
    cleanup();
    S.istekFormu = ISTEK_FORMU;
    ciz();
    // PDF sütunu Tedarikçi'nin hemen yanında; talep satırında düğme yok.
    const b = sutunBasliklari();
    expect(b.indexOf('PDF')).toBe(b.indexOf('Tedarikçi') + 1);
    expect(screen.queryByRole('button', { name: /teklif talep formu PDF/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    const ikiSatiri = firmaSatiri('ORN İki');
    expect(within(ikiSatiri.querySelector<HTMLElement>('td[data-sutun="pdf"]')!).getByRole('button', { name: 'ORN İki teklif talep formu PDF' })).toBeTruthy();
    expect(within(ikiSatiri.querySelector<HTMLElement>('td[data-sutun="rfq"]')!).queryByRole('button')).toBeNull();
    const ac = vi.spyOn(ui, 'go');
    fireEvent.click(within(ikiSatiri).getByRole('button', { name: 'ORN İki teklif talep formu PDF' }));
    expect(ac).not.toHaveBeenCalled();
    const pencere = await screen.findByRole('dialog', { name: 'Teklif Talep Formu' });
    // 4551 a: kâğıt düzenleme paneliyle birlikte hemen açılır.
    await vi.waitFor(() => { expect(pencere.querySelector('.doc-istek')).not.toBeNull(); });
    expect(pencere.querySelector('.doc-istek')!.textContent).toContain('ORN İki');
    expect(pencere.querySelector('.doc-istek')!.textContent).not.toContain('ORN Bir');
    expect(within(firmaSatiri('ORN Bir')).getByRole('button', { name: 'ORN Bir teklif talep formu PDF' })).toBeTruthy();
    // 4451 Test bakışı 5: istek satırı olmayan (elle girilmiş teklifli) firmada form düğmesi yok.
    cleanup();
    S.requests.a!.quotes!.push(teklif('q9', 'f3', { k1: 1 }));
    S.suppliers.f3 = { id: 'f3', name: 'ORN Üç' } as Supplier;
    bump();
    ciz();
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    expect(['rfq', 'tarih'].map((k) => hucre(firmaSatiri('ORN Üç'), k))).toEqual(['ORN Üç', 'Elle girildi']);
    expect(within(firmaSatiri('ORN Üç')).queryByRole('button', { name: 'ORN Üç teklif talep formu PDF' })).toBeNull();
    expect(within(firmaSatiri('ORN Bir')).getByRole('button', { name: 'ORN Bir teklif talep formu PDF' })).toBeTruthy();
  });

  it('4813: sütun sırası; RFQ no solda, İşlem sağda yapışık; firma adı aramada bulunur', () => {
    ciz();
    expect(sutunBasliklari()).toEqual(['Ayrıntı', 'RFQ no', 'Kaynak', 'RFQ tarihi', 'Durum', 'Konu', 'Son gün', 'Gecikme', 'Firma', 'Teklif veren', 'Talep no', 'Tedarikçi', 'Kalemler', 'Miktar', 'Fiyatlı kalem', 'Son teklif', 'Açan / düzenleyen', 'İşlem']);
    const tablo = screen.getByRole('table', { name: 'Teklifler' });
    expect([...tablo.querySelectorAll('thead th.tc-tablo-sabit-sag')].map((h) => h.textContent)).toEqual(['İşlem']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tekliflerde ara' }), { target: { value: 'ORN İki' } });
    expect(satirlar().map((r) => hucre(r, 'talep'))).toEqual(['ST-ORN-A']);
  });

  it('5047: talep satırında tekliflerin ilk açanı ve son değiştireni, firma satırında o firmanınki; teklifsiz firmada çizgi', () => {
    S.teklifIzleri = new Map([['a:q2', { acan: { ad: 'Örnek Açan', zaman: '2026-11-20T08:00:00Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-11-21T08:00:00Z' } }]]);
    bump();
    ciz();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tekliflerde ara' }), { target: { value: 'ORN İki' } });
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const izler = [...document.querySelectorAll('td[data-baslik="Açan / düzenleyen"]')].map((td) => td.textContent ?? '');
    expect(izler).toHaveLength(3);
    expect(izler[0]).toMatch(/Örnek Açan.*Örnek Düzenleyen/);
    expect(izler[1]).toBe('—');
    expect(izler[2]).toMatch(/Örnek Açan.*Örnek Düzenleyen/);
    S.teklifIzleri = undefined;
  });
});

describe('4813: Teklifler sıralaması', () => {
  // Metin gibi sıralanınca ters düşen değerler: RFQ 9, 10, 100; tarih 31.01, 10.02, 02.11; miktar 5, 40, 1.200; ç, ı, z harfleri.
  const DUZEN = [
    ['a', 'RFQ-ORN-9', '2026-02-10', 'ORN çelik', 40, ['f1']], ['b', 'RFQ-ORN-10', '2026-11-02', 'ORN cıvata', 1200, ['f1', 'f2']], ['c', 'RFQ-ORN-100', '2026-01-31', 'ORN zımba', 5, ['f2', 'f1', 'f3']],
  ] as const;
  const sirala = (baslik: string) => {
    S.requests = Object.fromEntries(DUZEN.map(([id, rfqNo, tarih, title, qty, firmalar]) => [id, talep({
      id, no: `ST-${rfqNo}`, rfqNo, title, items: [{ id: 'k1', materialId: null, name: title, spec: '', qty, unit: 'adet' }], rfqs: firmalar.map((supplierId) => ({ supplierId, sentAt: tarih, dueDate: tarih })),
    })]));
    // Miktarı ve tarihi olmayan talep: boş değer iki yönde de sonda.
    S.requests.d = talep({ id: 'd', no: 'ST-RFQ-ORN-101', rfqNo: 'RFQ-ORN-101', title: 'ORN zz', items: [{ id: 'k1', materialId: null, name: 'ORN zz', spec: '', qty: null, unit: 'adet' }], rfqs: [1, 2, 3, 4].map((n) => ({ supplierId: `x${String(n)}`, sentAt: null, dueDate: null })) } as never);
    bump();
    ciz();
    const oku = () => satirlar().map((r) => DUZEN.find((x) => x[1] === hucre(r, 'rfq'))?.[0] ?? 'd').join('');
    const bas = () => { fireEvent.click(screen.getByRole('button', { name: baslik })); return oku(); };
    return [bas(), bas()];
  };

  it.each([
    ['RFQ no', 'abcd', 'dcba'], ['RFQ tarihi', 'cabd', 'bacd'], ['Konu', 'bacd', 'dcab'], ['Son gün', 'cabd', 'bacd'], ['Gecikme', 'bacd', 'cabd'], ['Firma', 'abcd', 'dcba'], ['Miktar', 'cabd', 'bacd'],
  ])('%s: sayı büyüklüğe, tarih zamana, metin Türkçe harfe göre; boş değer iki yönde de sonda', (baslik, artan, azalan) => {
    expect(sirala(baslik)).toEqual([artan, azalan]);
  });

  it('PDF ve İşlem dışında her sütun sıralanır', () => {
    S.istekFormu = ISTEK_FORMU;
    ciz();
    const siralanmayan = [...document.querySelectorAll<HTMLElement>('thead th')].filter((h) => !h.hasAttribute('aria-sort')).map((h) => h.textContent?.trim()).filter(Boolean);
    expect(siralanmayan).toEqual(['Ayrıntı', 'PDF', 'İşlem']);
  });

  it('Miktar tek kalemde miktar (Türkçe sayı), çok kalemde kalem sayısı; Kalemler adları, ipucunda ve CSV\'de her kalemin miktarı; tarih CSV\'de ISO', () => {
    S.requests.a!.items = [
      { id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 1000, unit: 'adet' },
      { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 2.5, unit: 'kg' },
      { id: 'k3', materialId: null, name: 'ORN-K3', spec: '', qty: null, unit: 'adet' },
    ];
    S.requests.b!.items = [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 1200.5, unit: 'kg' }];
    bump();
    ciz();
    const a = satirlar().find((r) => within(r).queryByText('ST-ORN-A'))!;
    expect(['kalem', 'miktar'].map((k) => hucre(a, k))).toEqual(['ORN-K1, ORN-K2, ORN-K3', '3 kalem']);
    const tek = satirlar().find((r) => within(r).queryByText('ST-ORN-B'))!;
    expect(hucre(tek, 'miktar')).toBe('1.200,5 kg');
    const { basliklar, veri } = csvAl();
    const satir = veri.find((v) => v[basliklar.indexOf('Talep no')] === 'ST-ORN-A')!;
    expect(['Kalemler', 'Miktar', 'RFQ tarihi', 'Son gün', 'Gecikme'].map((b) => satir[basliklar.indexOf(b)])).toEqual(['ORN-K1 1.000 adet; ORN-K2 2,5 kg; ORN-K3 –', '3 kalem', gun(-5), gun(-2), 2]);
  });
});

// 4450: tabloya eklenip sorulmamış firma alt satırda "sorulmadı" ve "Sorulmadı"; Teklifler'den form basılınca o firma bugün sorulur.
describe('Teklifler seçilen / siparişte (4465 b)', () => {
  beforeEach(() => {
    S.requests.e = talep({
      id: 'e', no: 'ST-ORN-E', status: 'ordered', rfqs: [{ supplierId: 'f1', sentAt: gun(-9), dueDate: gun(-8) }], quotes: [teklif('q1', 'f1', { k1: 3, k2: 4 })],
      award: { mode: 'split', quoteId: null, splits: { k1: 'q1' }, reason: '', by: '', decidedAt: gun(-7) },
    });
    bump();
  });

  it('4813: siparişe dönen talepte seçilen ve siparişteki kalem kendi sütununda; açık listede bu sütunlar çizilmez', () => {
    ciz();
    expect(sutunBasliklari().filter((b) => /Seçilen|Siparişteki/.test(b))).toEqual([]);
    durumSec('siparis');
    const e = satirlar().find((r) => within(r).queryByText('ST-ORN-E'))!;
    expect(['durum', 'secilen', 'sipariste', 'miktar'].map((k) => hucre(e, k))).toEqual(['Sipariş verildi', '1', '1', '2 kalem']);
    const { basliklar, veri } = csvAl();
    expect(veri.map((v) => ['Durum', 'Seçilen kalem', 'Siparişteki kalem'].map((b) => v[basliklar.indexOf(b)]))).toEqual([['Sipariş verildi', 1, 1]]);
  });
});

describe('Teklifler sorulmamış tedarikçi (4450)', () => {
  beforeEach(() => {
    S.requests.a!.rfqs![0]!.sentAt = null;
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
  });

  it('Test bakışı 7: ayrıntıda sorulmamış firmanın RFQ tarihi boş, rozeti Sorulmadı; "Elle girildi" yazılmaz', () => {
    ciz();
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    const bir = firmaSatiri('ORN Bir');
    expect(['durum', 'son', 'tarih', 'rfq'].map((k) => hucre(bir, k))).toEqual(['Sorulmadı', fmtDate(gun(-2)), '', 'ORN Bir']);
    expect(altSatirlar().some((r) => /elle girildi/i.test(r.textContent ?? ''))).toBe(false);
  });

  it('Test bakışı 4: Teklifler\'den form yazdırılınca o firma bugün sorulur, öteki değişmez', async () => {
    const yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    S.istekFormu = ISTEK_FORMU;
    const once = S.requests.a!.rfqs![1]!.sentAt;
    ciz();
    // 4451, 4465: form düğmesi firmanın alt satırındadır.
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    fireEvent.click(within(firmaSatiri('ORN Bir')).getByRole('button', { name: 'ORN Bir teklif talep formu PDF' }));
    const pencere = await screen.findByRole('dialog', { name: 'Teklif Talep Formu' });
    // 4551 a: kâğıt düzenleme paneliyle birlikte hemen açılır.
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(bas).toHaveBeenCalledTimes(1);
    expect(yaz).toHaveBeenCalledTimes(1);
    expect(S.requests.a!.rfqs!.map((x) => x.sentAt)).toEqual([todayStr(), once]);
  });
});
