import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, backend, bump } from '../merkez/store.ts';
import * as bagla from '../merkez/bagla.ts';
import * as ui from '../merkez/ui.ts';
import { setFiyatKilidi } from '../merkez/util.ts';
import { TeklifToplama } from './TeklifToplama.tsx';

// 4418 D4: teklif toplama sayfası; ana düğme aşamaya göre, eylemler merkezin bugünkü işlemlerini açar.
const yetki = vi.hoisted(() => ({ yazar: true }));
vi.mock('../../../ortak/veri/yetki.ts', () => ({ useYetki: () => ({ var: (islem: string) => islem !== 'satin-alma.yaz' || yetki.yazar }) }));

const teklif = (id: string, firma: string, fiyatlar: Record<string, number>): Quote => ({
  id, supplierId: firma, supplierName: firma, date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null,
  prices: fiyatlar, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
});
const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', rfqNo: 'RFQ-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'rfq',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }],
  rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2099-01-01' }],
  quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);
function kur(r: PurchaseRequest) {
  S.requests = { t1: r };
  S.suppliers = { f1: { id: 'f1', name: 'ORN Bir' } as Supplier, f2: { id: 'f2', name: 'ORN İki' } as Supplier };
  S.settings = { ...DEFAULT_SETTINGS };
  V.page = 'request'; V.id = 't1';
  bump();
}
function ciz() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  istemci.setQueryData(anahtarlar.kurumLogosu, { logo: null });
  return render(<QueryClientProvider client={istemci}><MemoryRouter><TeklifToplama /></MemoryRouter></QueryClientProvider>);
}
const ISTEK_FORMU = {
  icerik: { baslik: 'TEKLİF TALEP FORMU', giris: 'Sayın {YETKILI},', istenenler: [], kapanis: 'Saygılarımızla,', imza1: 'Satın alma', imza2: '', alt: '' },
  surum: 1, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
} as NonNullable<typeof S.istekFormu>;
let eylem: ReturnType<typeof vi.spyOn>;
let adim: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  yetki.yazar = true;
  eylem = vi.spyOn(ui, 'eylemCalistir').mockImplementation(() => undefined);
  adim = vi.spyOn(bagla, 'talepAdiminaGit').mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); setFiyatKilidi(false); vi.restoreAllMocks(); S.istekFormu = null; });

describe('TeklifToplama (4418 D4)', () => {
  it('hiç tedarikçi yok: sırada "Tedarikçi seç", ana düğme Tedarikçi ekle (teklif isteme), tablo yerine boş metin', () => {
    kur(talep({ status: 'draft', rfqs: [], quotes: [] }));
    ciz();
    const sirada = within(screen.getByRole('list', { name: 'Teklif toplama aşaması' })).getAllByRole('listitem').find((l) => l.querySelector('[aria-current="step"]') !== null || l.getAttribute('aria-current') === 'step');
    expect(sirada?.textContent).toContain('Tedarikçi seç');
    const tedarikciEkle = screen.getAllByRole('button', { name: 'Tedarikçi ekle' });
    expect(tedarikciEkle).toHaveLength(1);
    fireEvent.click(tedarikciEkle[0]!);
    expect(eylem).toHaveBeenLastCalledWith('rfq');
    expect(screen.queryByRole('button', { name: 'Yeni teklif' })).toBeNull();
    expect(screen.getByText(/Henüz tedarikçi eklenmedi/)).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Kalem ve tedarikçi teklifleri' })).toBeNull();
  });
  it('teklif bekleniyor: ana düğme Yeni teklif (teklif girme penceresi); Tedarikçi ekle ve kartta Form, Proforma', () => {
    kur(talep());
    ciz();
    expect(screen.getByRole('heading', { name: /RFQ-ORN-1 · ORN talep/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni teklif' }));
    expect(eylem).toHaveBeenLastCalledWith('new-quote');
    fireEvent.click(screen.getByRole('button', { name: 'Tedarikçi ekle' }));
    expect(eylem).toHaveBeenLastCalledWith('rfq');
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir proforma' }));
    expect(eylem).toHaveBeenLastCalledWith('new-quote', { sid: 'f1' });
  });

  it('değerlendirmede ana düğme talebin karşılaştırma adımını açar; teklifi olan firmada Proforma teklifi düzenler', () => {
    kur(talep({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10 })] }));
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Karşılaştır ve seç' }));
    expect(adim).toHaveBeenLastCalledWith('t1', 'compare');
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir proforma' }));
    expect(eylem).toHaveBeenLastCalledWith('edit-quote', { qid: 'q1' });
    expect(screen.queryByText('En iyi')).toBeNull();
  });

  it('onayda kilit notu ve ana düğme yok; onaylıda Siparişi ver sipariş adımını açar', () => {
    kur(talep({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10 })], award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [] } }));
    ciz();
    expect(screen.getByText('Onayda: fiyat ve seçim kilitli.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Karşılaştır ve seç' })).toBeNull();
    expect(screen.getByText('Seçildi')).toBeTruthy();
  });

  it('iptal salt okunur; bilinmeyen talep "Talep bulunamadı"', () => {
    kur(talep({ status: 'cancelled' }));
    ciz();
    expect(screen.getByText('Talep iptal edildi; teklifler salt okunur.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeni teklif|Tedarikçi ekle|proforma/ })).toBeNull();
    cleanup();
    V.id = 'yok';
    ciz();
    expect(screen.getByText('Talep bulunamadı')).toBeTruthy();
  });

  it('Test 3-1: fiyat görmeyen okuyucu: fiyat ve tutar yok, "0" yazılmaz, kilit notu; yazma düğmeleri yok', () => {
    yetki.yazar = false;
    setFiyatKilidi(true);
    kur(talep({ status: 'eval', quotes: [{ ...teklif('q1', 'f1', {}), prices: {} }] }));
    const { container } = ciz();
    expect(container.textContent).not.toMatch(/₺|Toplam/);
    expect(screen.getByText('Teklif verdi', { selector: '.sa-tt-hucre span' })).toBeTruthy();
    expect(screen.getByText(/yetkinizde değil/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Karşılaştır|Yeni teklif|Tedarikçi ekle|proforma|formu/ })).toBeNull();
  });

  it('D5b Form: teklif istenen firmanın kartında Teklif Talep Formu penceresi o firmayla açılır; şablon yoksa düğme yok', async () => {
    kur(talep());
    ciz();
    expect(screen.queryByRole('button', { name: 'ORN Bir teklif talep formu' })).toBeNull();
    cleanup();
    S.istekFormu = ISTEK_FORMU;
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN İki teklif talep formu' }));
    const pencere = await screen.findByRole('dialog', { name: 'Teklif Talep Formu' });
    await vi.waitFor(() => { expect(pencere.querySelector('.doc-istek')).not.toBeNull(); });
    const belge = pencere.querySelector('.doc-istek')!.textContent ?? '';
    expect(belge).toContain('ORN İki');
    expect(belge).toContain('RFQ-ORN-1');
    expect(belge).toContain('ORN-K1');
    expect(eylem).not.toHaveBeenCalled();
  });
});

// 4418 D9: teklif ayrıntıları yan yana (Test plan bakışı D9 1-5).
describe('TeklifToplama teklif ayrıntıları (4418 D9)', () => {
  const satiri = (ad: string): HTMLElement[] => {
    const tablo = screen.getByRole('table', { name: 'Teklif ayrıntıları' });
    const tr = within(tablo).getAllByRole('row').find((x) => x.querySelector('th, td')?.textContent?.startsWith(ad));
    if (!tr) throw new Error(`satır yok: ${ad}`);
    return [...tr.querySelectorAll<HTMLElement>('th, td')].slice(1);
  };
  const q1 = (): Quote => ({ ...teklif('q1', 'f1', { k1: 100 }), discountPct: 10, shipping: 30, deliveryIncluded: false });
  let ekler: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { ekler = vi.spyOn(backend, 'teklifEkleri').mockResolvedValue([]); });

  it('teklif vermeyen firma Bekleniyor yazar ve en iyi sayılmaz; kart toplamı ayrıntı toplamıyla aynı (iskonto ve nakliye dahil)', async () => {
    kur(talep({ status: 'eval', quotes: [q1()] }));
    ciz();
    // 2 adet x 100 = 200; %10 iskonto 180; nakliye 30: 210. Eski kart hesabı (birim x miktar) 200 yazardı.
    expect(satiri('Toplam')[0]!.textContent).toContain('210,00');
    const kart = screen.getByRole('article', { name: 'ORN Bir' });
    expect(within(kart).getByText(/210,00/)).toBeTruthy();
    expect(satiri('Toplam')[1]!.textContent).toBe('Bekleniyor');
    expect(satiri('Termin')[1]!.textContent).toBe('Bekleniyor');
    expect(within(screen.getByRole('table', { name: 'Teklif ayrıntıları' })).queryByText('En iyi')).toBeNull();
    expect(await screen.findByText('yok')).toBeTruthy();
    expect(ekler).toHaveBeenCalledWith('t1', 'q1');
  });

  it('son alış kaydı yoksa "–" ve işaret yok; proforma ekliyse indirme bağlantısı', async () => {
    ekler.mockResolvedValue([{ ozet: 'a'.repeat(64), ad: 'ORN-proforma.pdf', boyut: 10, zaman: '2026-12-08T09:00:00Z' }]);
    kur(talep({ status: 'eval', quotes: [q1(), { ...teklif('q2', 'f2', { k1: 90 }) }] }));
    ciz();
    expect(satiri('Son alışa göre').map((x) => x.textContent)).toEqual(['–', '–']);
    expect((await screen.findAllByRole('link', { name: 'ORN-proforma.pdf' }))[0]!.getAttribute('href')).toContain('/teklifler/q1/ekler/');
    expect(satiri('Net bugünkü maliyet')[1]!.textContent).toContain('En iyi');
  });

  it('fiyat görmeyende tutar satırları ve kalem hücresinde TL karşılığı ile son alış yok', () => {
    setFiyatKilidi(true);
    kur(talep({ status: 'eval', quotes: [q1(), { ...teklif('q2', 'f2', { k1: 3 }), currency: 'EUR', fxRate: 40 }] }));
    ciz();
    const ayrinti = screen.getByRole('table', { name: 'Teklif ayrıntıları' });
    expect(within(ayrinti).queryByText('Toplam')).toBeNull();
    expect(within(ayrinti).queryByText('İskonto')).toBeNull();
    expect(within(ayrinti).getByText('Termin')).toBeTruthy();
    const kalem = screen.getByRole('table', { name: 'Kalem ve tedarikçi teklifleri' });
    expect(within(kalem).queryByText(/≈/)).toBeNull();
    expect(within(kalem).queryByText(/son alışa göre/)).toBeNull();
  });
});
