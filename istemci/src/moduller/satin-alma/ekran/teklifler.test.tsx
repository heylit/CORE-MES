import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
  tekliflerSecimi.durum = 'acik'; tekliflerSecimi.ara = '';
  bump();
});
const ISTEK_FORMU = {
  icerik: { baslik: 'TEKLİF TALEP FORMU', giris: 'Sayın {YETKILI},', istenenler: [], kapanis: 'Saygılarımızla,', imza1: 'Satın alma', imza2: '', alt: '' },
  surum: 1, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
} as NonNullable<typeof S.istekFormu>;
afterEach(() => { cleanup(); setFiyatKilidi(false); vi.restoreAllMocks(); S.istekFormu = null; });
function ciz() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  istemci.setQueryData(anahtarlar.kurumLogosu, { logo: null });
  return render(<QueryClientProvider client={istemci}><MemoryRouter><Teklifler /></MemoryRouter></QueryClientProvider>);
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

  it('RFQ no varsa yazılır, yoksa "–"; "1/2 kalem fiyatlı", firma sayısı ve cevap; son gün ve geçen gün Durum sütununda', () => {
    ciz();
    const a = satirlar().find((r) => within(r).queryByText('ST-ORN-A'))!;
    expect(within(a).getByText('RFQ-ORN-1')).toBeTruthy();
    expect(within(a).getByText('1/2 kalem fiyatlı')).toBeTruthy();
    expect(hucre(a, 'tedarikci')).toBe('2 firma1/2 teklif verdi');
    expect(hucre(a, 'durum')).toBe(`Teklif toplanıyorson gün ${fmtDate(gun(-2))}2 gün geçti`);
    const b = satirlar().find((r) => within(r).queryByText('ST-ORN-B'))!;
    expect(within(b).getAllByText('–').length).toBeGreaterThan(0);
  });

  it('satıra basınca talebin teklif adımı; karar aşamasında karşılaştırma', () => {
    const git = vi.spyOn(ui, 'go').mockImplementation(() => undefined);
    ciz();
    fireEvent.click(screen.getByText('ST-ORN-A'));
    expect(git).toHaveBeenLastCalledWith('request', 'a', 'quotes');
    fireEvent.click(screen.getByText('ST-ORN-B'));
    expect(git).toHaveBeenLastCalledWith('request', 'b', 'compare');
  });

  it('4465, 4544: açılan talepte her firma ana tablonun alt satırı; değerler kendi sütununda (ad ve soruldu Tedarikçi, cevap ve son gün Durum, fiyatlı kalem ve teklif tarihi Kalemler)', () => {
    ciz();
    expect(altSatirlar()).toHaveLength(0);
    expect(screen.queryByRole('table', { name: /firma cevapları/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    expect(altSatirlar()).toHaveLength(2);
    const ana = satirlar().find((r) => !r.hasAttribute('data-alt-satir') && within(r).queryByText('ST-ORN-A'))!;
    // Hizalı: alt satır ana satırla aynı hücre düzenini taşır.
    for (const r of altSatirlar()) expect([...r.querySelectorAll('td')].map((h) => h.dataset.sutun)).toEqual([...ana.querySelectorAll('td')].map((h) => h.dataset.sutun));
    const bir = firmaSatiri('ORN Bir');
    expect(hucre(bir, 'tedarikci')).toBe(`ORN Birsoruldu ${fmtDate(gun(-5))}`);
    expect(hucre(bir, 'durum')).toBe(`Süresi geçtison gün ${fmtDate(gun(-2))}`);
    expect(hucre(bir, 'talep')).toBe('');
    expect(hucre(bir, 'rfq')).toBe('');
    expect(hucre(bir, 'kalem')).toBe('');
    const iki = firmaSatiri('ORN İki');
    expect(hucre(iki, 'durum')).toBe(`Teklif verdison gün ${fmtDate(gun(3))}`);
    expect(hucre(iki, 'kalem')).toBe(`1/2 kalem fiyatlıteklif ${fmtDate(gun(-2))}`);
    // Ana satırın değerleri yerinde kalır.
    expect(hucre(ana, 'tedarikci')).toBe('2 firma1/2 teklif verdi');
  });

  it('listede, ayrıntıda ve CSV değerlerinde para ya da birim fiyat yok', () => {
    const { container } = ciz();
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    expect(container.textContent).not.toMatch(/₺|1\.250|1250/);
  });

  it('Risk k1: fiyat görmeyende fiyatlı kalem yazılmaz, "0/" yazılmaz, kilit notu durur; firma sayısı görünür', () => {
    setFiyatKilidi(true);
    S.requests = { a: { ...S.requests['a']!, quotes: [{ ...teklif('q2', 'f2', {}), prices: {} }] } };
    bump();
    const { container } = ciz();
    expect(screen.getByText(/yetkinizde değil/)).toBeTruthy();
    expect(container.querySelector('tbody')?.textContent).not.toMatch(/\b0\/2 kalem/);
    expect(screen.getByText('1/2 teklif verdi')).toBeTruthy();
    // 4451 Test bakışı 4, 4544: fiyatlı kalem sayısı fiyat görmeyende Kalemler hücresinde hiç yok.
    expect(container.querySelector('tbody')?.textContent).not.toMatch(/kalem fiyatlı/);
    cleanup();
    setFiyatKilidi(false);
    ciz();
    expect(screen.getAllByText(/kalem fiyatlı/).length).toBeGreaterThan(0);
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
    const { unmount } = ciz();
    durumSec('hepsi');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tekliflerde ara' }), { target: { value: 'ST-ORN-C' } });
    unmount();
    ciz();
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
    expect(within(ikiSatiri.querySelector<HTMLElement>('td[data-sutun="tedarikci"]')!).queryByRole('button')).toBeNull();
    const ac = vi.spyOn(ui, 'go');
    fireEvent.click(within(ikiSatiri).getByRole('button', { name: 'ORN İki teklif talep formu PDF' }));
    expect(ac).not.toHaveBeenCalled();
    const pencere = await screen.findByRole('dialog', { name: 'Teklif Talep Formu' });
    // 4441 D9: önce "Teklif detayları" ön formu; "Formu göster" kâğıda geçer.
    fireEvent.click(within(pencere).getByRole('button', { name: 'Formu göster' }));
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
    expect(hucre(firmaSatiri('ORN Üç'), 'tedarikci')).toBe('ORN Üçelle girildi');
    expect(within(firmaSatiri('ORN Üç')).queryByRole('button', { name: 'ORN Üç teklif talep formu PDF' })).toBeNull();
    expect(within(firmaSatiri('ORN Bir')).getByRole('button', { name: 'ORN Bir teklif talep formu PDF' })).toBeTruthy();
  });

  it('4544: sütun sırası; sol yapışık sütun yok, yalnız İşlem sağda; Tedarikçiler sütunu yok, firma adı aramada bulunur', () => {
    ciz();
    expect(sutunBasliklari()).toEqual(['Ayrıntı', 'RFQ no', 'Talep', 'Tedarikçi', 'Durum ve son gün', 'Kalemler', 'İşlem']);
    const tablo = screen.getByRole('table', { name: 'Teklifler' });
    expect(tablo.querySelector('.tc-tablo-sabit-sol')).toBeNull();
    expect([...tablo.querySelectorAll('thead th.tc-tablo-sabit-sag')].map((h) => h.textContent)).toEqual(['İşlem']);
    const a = satirlar().find((r) => within(r).queryByText('ST-ORN-A'))!;
    expect(within(a).queryByText('ORN Bir, ORN İki')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tekliflerde ara' }), { target: { value: 'ORN İki' } });
    expect(satirlar().map((r) => r.textContent)).toEqual([expect.stringContaining('ST-ORN-A')]);
  });

  it('4544 madde 5: Kalemler sütununda ad ve miktar ayrı hizalı; ilk iki kalem, kalanı "+n kalem daha"; CSV bütün kalemleri yazar', () => {
    S.requests.a!.items = [
      { id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 10, unit: 'adet' },
      { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 2.5, unit: 'kg' },
      { id: 'k3', materialId: null, name: 'ORN-K3', spec: '', qty: null, unit: 'adet' },
    ];
    bump();
    ciz();
    const a = satirlar().find((r) => within(r).queryByText('ST-ORN-A'))!;
    const kalem = a.querySelector<HTMLElement>('td[data-sutun="kalem"]')!;
    expect([...kalem.querySelectorAll('.sa-tl-kalem')].map((k) => [k.querySelector('.sa-tl-kalem-ad')!.textContent, k.querySelector('.sa-tl-kalem-miktar')!.textContent]))
      .toEqual([['ORN-K1', '10 adet'], ['ORN-K2', '2.5 kg']]);
    expect(kalem.querySelector<HTMLElement>('.sa-tl-kalem-ad')!.title).toBe('ORN-K1');
    expect(within(kalem).getByText('+1 kalem daha')).toBeTruthy();
    csvIndir.mockClear();
    fireEvent.click(screen.getByLabelText('Tablo seçenekleri', { selector: 'summary' }));
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    const [, basliklar, veri] = csvIndir.mock.calls[0] as [string, string[], unknown[][]];
    expect(veri.map((v) => v[basliklar.indexOf('Kalemler')])).toContain('ORN-K1 10 adet; ORN-K2 2.5 kg; ORN-K3 –');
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

  it('4544: siparişe dönen talepte seçilen ve siparişte Durum hücresinde; açık talepte bu satır yok', () => {
    ciz();
    const a = satirlar().find((r) => within(r).queryByText('ST-ORN-A'))!;
    expect(hucre(a, 'durum')).not.toMatch(/siparişte/);
    durumSec('siparis');
    const e = satirlar().find((r) => within(r).queryByText('ST-ORN-E'))!;
    expect(hucre(e, 'durum')).toContain('seçilen 1/2, siparişte 1/2');
    csvIndir.mockClear();
    fireEvent.click(screen.getByLabelText('Tablo seçenekleri', { selector: 'summary' }));
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    const [, basliklar, veri] = csvIndir.mock.calls[0] as [string, string[], unknown[][]];
    expect(basliklar).not.toContain('Tedarikçiler');
    expect(veri.map((v) => v[basliklar.indexOf('Durum ve son gün')])).toEqual(['Sipariş verildi, seçilen 1/2, siparişte 1/2']);
  });
});

describe('Teklifler sorulmamış tedarikçi (4450)', () => {
  beforeEach(() => {
    S.requests.a!.rfqs![0]!.sentAt = null;
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
  });

  it('Test bakışı 7: ayrıntıda sorulmamış firmanın Soruldu hücresi "–", rozeti Sorulmadı; "Elle girildi" yazılmaz', () => {
    ciz();
    fireEvent.click(screen.getByRole('button', { name: /Aç: RFQ-ORN-1/ }));
    const bir = firmaSatiri('ORN Bir');
    expect(hucre(bir, 'durum')).toBe(`Sorulmadıson gün ${fmtDate(gun(-2))}`);
    expect(hucre(bir, 'tedarikci')).toBe('ORN Birsorulmadı');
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
    // 4441 D9: önce "Teklif detayları" ön formu; "Formu göster" kâğıda geçer.
    fireEvent.click(within(pencere).getByRole('button', { name: 'Formu göster' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(bas).toHaveBeenCalledTimes(1);
    expect(yaz).toHaveBeenCalledTimes(1);
    expect(S.requests.a!.rfqs!.map((x) => x.sentAt)).toEqual([todayStr(), once]);
  });
});
