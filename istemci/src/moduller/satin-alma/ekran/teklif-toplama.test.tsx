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
import * as ui from '../merkez/ui.ts';
import { setFiyatKilidi } from '../merkez/util.ts';
import * as karar from '../merkez/karar-matrisi.ts';
import { transport } from '../merkez/tasiyici.ts';
import * as gorunum from '../merkez/views.ts';
import { awardTotals, evaluate } from '../merkez/calc.ts';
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
beforeEach(() => {
  yetki.yazar = true;
  eylem = vi.spyOn(ui, 'eylemCalistir').mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); setFiyatKilidi(false); vi.restoreAllMocks(); S.istekFormu = null; karar.taslagiBirak(); });

// Tek ortak tablo (D9 ikinci tur): satır, Ölçüt sütunundaki adla bulunur; dönen hücreler tedarikçi sütunlarıdır.
const tablo = () => screen.getByRole('table', { name: 'Teklif tablosu' });
function satiri(ad: string, kacinci = 0): HTMLElement[] {
  const l = within(tablo()).getAllByRole('row').filter((x) => x.querySelectorAll('th, td')[1]?.textContent?.startsWith(ad));
  const tr = l[kacinci];
  if (!tr) throw new Error(`satır yok: ${ad}`);
  return [...tr.querySelectorAll<HTMLElement>('th, td')].slice(2);
}
const secimBolumu = () => screen.getByRole('region', { name: 'Seçim ve onay' });
// Seçim modüldeki karar taslağını değiştirir; uygulamada merkez yeniden çizer, testte sayfa yeniden çizilir.
const yenile = () => { cleanup(); ciz(); };
const onayaGonder = () => within(secimBolumu()).getByRole('button', { name: /onaya gönder/i });

describe('TeklifToplama (4418 D4, D9 tek tablo)', () => {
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
    expect(screen.queryByRole('table', { name: 'Teklif tablosu' })).toBeNull();
  });

  it('teklif bekleniyor: ana düğme Yeni teklif; tedarikçi satırında e-posta ve Teklif gir; teklifsiz sütunda "Bekleniyor", Seç yok (Test 5)', () => {
    kur(talep());
    ciz();
    expect(screen.getByRole('heading', { name: /RFQ-ORN-1 · ORN talep/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni teklif' }));
    expect(eylem).toHaveBeenLastCalledWith('new-quote');
    fireEvent.click(screen.getByRole('button', { name: 'Tedarikçi ekle' }));
    expect(eylem).toHaveBeenLastCalledWith('rfq');
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklif gir' }));
    expect(eylem).toHaveBeenLastCalledWith('new-quote', { sid: 'f1' });
    fireEvent.click(screen.getByRole('button', { name: 'ORN İki teklif isteme e-postası' }));
    expect(eylem).toHaveBeenLastCalledWith('rfq');
    expect(satiri('Birim fiyat').map((x) => x.textContent)).toEqual(['Bekleniyor', 'Bekleniyor']);
    expect(screen.queryByRole('button', { name: /teklifini seç/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Seçim ve onay' })).toBeNull();
  });

  it('süresi geçen tedarikçi "Süresi geçti" yazar; Karşılaştır ve seç düğmesi yok, teklifi olan firmada Düzenle', () => {
    kur(talep({ status: 'eval', rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2026-12-02' }], quotes: [teklif('q1', 'f1', { k1: 10 })] }));
    ciz();
    expect(screen.queryByRole('button', { name: 'Karşılaştır ve seç' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklifini düzenle' }));
    expect(eylem).toHaveBeenLastCalledWith('edit-quote', { qid: 'q1' });
    expect(satiri('Birim fiyat')[1]!.textContent).toBe('Süresi geçti');
    fireEvent.click(screen.getByRole('button', { name: 'ORN İki teklif gir' }));
    expect(eylem).toHaveBeenLastCalledWith('new-quote', { sid: 'f2' });
    expect(within(tablo()).queryByText('En iyi')).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN-K1: ORN Bir teklifini seç' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('onayda kilit notu; seçim düğmesi ve Seçim ve onay yok, seçilen hücre "Seçili" rozeti', () => {
    kur(talep({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10 })], award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [] } }));
    ciz();
    expect(screen.getByText('Onayda: fiyat ve seçim kilitli.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /teklifini seç/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Seçim ve onay' })).toBeNull();
    expect(satiri('Seçim')[0]!.textContent).toBe('Seçili');
  });

  it('Test 6: iptal salt okunur; bilinmeyen talep "Talep bulunamadı"', () => {
    kur(talep({ status: 'cancelled' }));
    ciz();
    expect(screen.getByText('Talep iptal edildi; teklifler salt okunur.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeni teklif|Tedarikçi ekle|teklif gir|düzenle|e-postası|formu|seç/ })).toBeNull();
    cleanup();
    V.id = 'yok';
    ciz();
    expect(screen.getByText('Talep bulunamadı')).toBeTruthy();
  });

  it('Test 3-1 ve 6: fiyat görmeyen okuyucu: fiyat ve tutar yok, "0" yazılmaz, kilit notu; yazma ve seçim düğmeleri yok', () => {
    yetki.yazar = false;
    setFiyatKilidi(true);
    kur(talep({ status: 'eval', quotes: [{ ...teklif('q1', 'f1', {}), prices: {} }] }));
    const { container } = ciz();
    expect(tablo().textContent).not.toMatch(/₺|Toplam|Birim fiyat|\b0,00\b/);
    expect(screen.getByText('Teklif verdi')).toBeTruthy();
    expect(screen.getByText(/yetkinizde değil/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeni teklif|Tedarikçi ekle|teklif gir|düzenle|e-postası|formu|seç/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Seçim ve onay' })).toBeNull();
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('Test 4: fiyat gören ama yazamayan (müdür): fiyat satırları var; Seç, Onaya dahil, Onaya gönder, e-posta ve teklif gir/düzenle yok', () => {
    yetki.yazar = false;
    S.istekFormu = ISTEK_FORMU;
    kur(talep({ status: 'eval', items: [...talep().items!, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 3, unit: 'kg' }], quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), teklif('q2', 'f2', { k1: 12, k2: 18 })] }));
    const { container } = ciz();
    expect(satiri('Birim fiyat')[0]!.textContent).toContain('10,00');
    expect(screen.queryByRole('button', { name: /teklifini seç|teklif gir|düzenle|e-postası/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Seçim ve onay' })).toBeNull();
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    // Form yalnız okumadır (PDF), yazamayan da açar.
    expect(screen.getByRole('button', { name: 'ORN Bir teklif talep formu' })).toBeTruthy();
  });

  it('D5b Form: teklif istenen firmanın satırında Teklif Talep Formu penceresi o firmayla açılır; şablon yoksa düğme yok', async () => {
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

// 4418 D9: teklif geneli satırları (ilk tur Test plan bakışı 1-5, tek tabloda).
describe('TeklifToplama teklif geneli (4418 D9)', () => {
  const q1 = (): Quote => ({ ...teklif('q1', 'f1', { k1: 100 }), discountPct: 10, shipping: 30, deliveryIncluded: false });
  let ekler: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { ekler = vi.spyOn(backend, 'teklifEkleri').mockResolvedValue([]); });

  it('teklif vermeyen firma Bekleniyor yazar ve en iyi sayılmaz; toplam iskonto ve nakliye dahil', async () => {
    kur(talep({ status: 'eval', quotes: [q1()] }));
    ciz();
    // 2 adet x 100 = 200; %10 iskonto 180; nakliye 30: 210.
    expect(satiri('Toplam')[0]!.textContent).toContain('210,00');
    expect(satiri('Toplam')[1]!.textContent).toBe('Bekleniyor');
    expect(within(tablo()).queryByText('En iyi')).toBeNull();
    expect(await screen.findByText('yok')).toBeTruthy();
    expect(ekler).toHaveBeenCalledWith('t1', 'q1');
  });

  it('son alış kaydı yoksa "–" ve işaret yok; proforma ekliyse indirme bağlantısı; net maliyette en iyi', async () => {
    ekler.mockResolvedValue([{ ozet: 'a'.repeat(64), ad: 'ORN-proforma.pdf', boyut: 10, zaman: '2026-12-08T09:00:00Z' }]);
    kur(talep({ status: 'eval', quotes: [q1(), { ...teklif('q2', 'f2', { k1: 90 }) }] }));
    ciz();
    expect(satiri('Son alışa göre').map((x) => x.textContent)).toEqual(['–', '–']);
    expect((await screen.findAllByRole('link', { name: 'ORN-proforma.pdf' }))[0]!.getAttribute('href')).toContain('/teklifler/q1/ekler/');
    expect(satiri('Net bugünkü maliyet')[1]!.textContent).toContain('En iyi');
  });

  it('fiyat görmeyende tutar satırları, birim fiyat, TL karşılığı ve son alış yok; termin ve vade var', () => {
    setFiyatKilidi(true);
    kur(talep({ status: 'eval', quotes: [q1(), { ...teklif('q2', 'f2', { k1: 3 }), currency: 'EUR', fxRate: 40 }] }));
    ciz();
    const t = within(tablo());
    expect(t.queryByText('Toplam')).toBeNull();
    expect(t.queryByText('İskonto')).toBeNull();
    expect(t.queryByText('Birim fiyat')).toBeNull();
    expect(t.queryByText('Tutar')).toBeNull();
    expect(t.getAllByText('Termin').length).toBeGreaterThan(0);
    expect(t.getAllByText('Vade').length).toBeGreaterThan(0);
    expect(t.queryByText(/≈/)).toBeNull();
    expect(t.queryByText(/son alışa göre/)).toBeNull();
  });
});

// 4418 D9 ikinci tur: tablodan seçim ve onaya gönderme (Test plan bakışı tur 2, 1-5).
describe('TeklifToplama seçim ve onay (4418 D9)', () => {
  const iki = (ek: Partial<PurchaseRequest> = {}) => talep({
    id: 't1', status: 'eval',
    items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 3, unit: 'kg' }],
    quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), { ...teklif('q2', 'f2', { k1: 0.2, k2: 1 }), currency: 'EUR', fxRate: 40 }],
    ...ek,
  });
  beforeEach(() => { vi.spyOn(backend, 'teklifEkleri').mockResolvedValue([]); vi.spyOn(transport, 'canWrite').mockReturnValue(true); vi.spyOn(gorunum, 'render').mockImplementation(() => undefined); });
  const sec = (ad: string) => { fireEvent.click(screen.getByRole('button', { name: ad })); yenile(); };

  it('Test 3: önerilen seçimde gerekçe gerekmez; Seç ile seçim değişir, özet güncellenir, gerekçesiz Onaya gönder pasif ve nedenli', () => {
    kur(iki());
    ciz();
    const ilk = karar.secimDurumu(S.requests.t1!);
    expect(onayaGonder().getAttribute('aria-disabled')).toBeNull();
    expect(within(secimBolumu()).getByText(ilk.ozet)).toBeTruthy();
    // Öneri iki kalemde ORN Bir (tek teklif); k2'yi pahalı EUR teklifine (3 x 1 x 40 = 120 TL > 60 TL) çevirmek gerekçe ister.
    expect(karar.seciliTeklif(S.requests.t1!, 'k2')).toBe('q1');
    sec('ORN-K2: ORN İki teklifini seç');
    expect(screen.getByRole('button', { name: 'ORN-K2: ORN İki teklifini seç' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(secimBolumu()).getByText(/2 tedarikçiye bölünmüş/)).toBeTruthy();
    expect(onayaGonder().getAttribute('aria-disabled')).toBe('true');
    expect(within(secimBolumu()).getByText('Önerilen seçim değiştirildi; gerekçe yazın.')).toBeTruthy();
    // Pasif düğmeye basmak onaya göndermez (gerekçe koruması karar adımının gönderme işlemindedir).
    const yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
    fireEvent.click(onayaGonder());
    expect(yaz).not.toHaveBeenCalled();
    expect(S.requests.t1!.status).toBe('eval');
    fireEvent.change(within(secimBolumu()).getByRole('textbox'), { target: { value: 'ORN gerekçe' } });
    expect(onayaGonder().getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(onayaGonder());
    expect(yaz).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(yaz.mock.calls[0])).toContain('ORN gerekçe');
  });

  it('parçalı olmayan talep (kaynağa bağlı kalem): Onaya dahil kutusu yok, dahil etme etkisiz, düğme "Onaya gönder"', () => {
    kur(iki({ items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 3, unit: 'kg', sabit: 'kaynak' }] as PurchaseRequest['items'] }));
    ciz();
    expect(screen.queryByRole('checkbox', { name: 'Onaya dahil' })).toBeNull();
    const r = S.requests.t1!;
    karar.kalemiDahilEt(r, 'k2', false);
    expect(karar.kararaDahil(r, 'k2')).toBe(true);
    yenile();
    expect(onayaGonder().textContent).toBe('Onaya gönder');
    expect(within(secimBolumu()).getByText(/^2\/2 kalem/)).toBeTruthy();
  });

  it('Test 2: özetteki TL tutar karar adımının toplamına (awardTotals) eşit; parçalı ve dövizli seçimde 76 TL', () => {
    kur(iki());
    ciz();
    // k1 EUR teklifine (2 x 0,2 EUR x 40 = 16 TL), k2 TL teklifine (3 x 20 = 60 TL).
    sec('ORN-K1: ORN İki teklifini seç');
    sec('ORN-K2: ORN Bir teklifini seç');
    const r = S.requests.t1!;
    const d = karar.secimDurumu(r);
    const k = karar.taslakKarari(r, evaluate(r));
    expect(k.award?.mode).toBe('split');
    expect(d.tutar).toBeCloseTo(awardTotals({ ...r, award: k.award })!.totalTRY, 2);
    expect(d.tutar).toBeCloseTo(76, 2);
    expect(within(secimBolumu()).getByText(/^76/)).toBeTruthy();
  });

  it('Onaya dahil işareti kalkınca 1/2 kalem; düğme "Seçilenleri onaya gönder (1/2)"', () => {
    kur(iki());
    ciz();
    const kutular = screen.getAllByRole('checkbox', { name: 'Onaya dahil' });
    expect(kutular).toHaveLength(2);
    fireEvent.click(kutular[1]!);
    yenile();
    expect(within(secimBolumu()).getByText(/^1\/2 kalem/)).toBeTruthy();
    expect(onayaGonder().textContent).toContain('Seçilenleri onaya gönder (1/2)');
  });

  it('Test 1 (ekran): Onaya gönder karar adımının gönderme işlemini çağırır; Onay formu karar adımının formunu açar', () => {
    kur(iki());
    ciz();
    const gonder = vi.spyOn(karar, 'secimiOnayaGonder').mockImplementation(() => undefined);
    const form = vi.spyOn(karar, 'secimFormu').mockImplementation(() => undefined);
    fireEvent.click(onayaGonder());
    expect(gonder).toHaveBeenCalledWith(S.requests.t1);
    fireEvent.click(within(secimBolumu()).getByRole('button', { name: 'Onay formu' }));
    expect(form).toHaveBeenCalledWith(S.requests.t1);
  });

  it('teknik uygun olmayan teklifte Seç pasif ve nedeni yazılı', () => {
    kur(iki({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), { ...teklif('q2', 'f2', { k1: 5, k2: 5 }), compliant: false }] }));
    ciz();
    const d = screen.getByRole('button', { name: 'ORN-K1: ORN İki teklifini seç' });
    expect((d as HTMLButtonElement).disabled).toBe(true);
    expect(satiri('Seçim')[1]!.textContent).toContain('Teknik şartlara uygun değil');
  });
});
