import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, backend, bump } from '../merkez/store.ts';
import * as ui from '../merkez/ui.ts';
import { setFiyatKilidi, todayStr } from '../merkez/util.ts';
import * as karar from '../merkez/karar-matrisi.ts';
import { transport } from '../merkez/tasiyici.ts';
import { belgeEpostasiKur } from '../merkez/belge-epostasi-kopru.ts';
import * as gorunum from '../merkez/views.ts';
import { awardTotals, evaluate } from '../merkez/calc.ts';
import * as docs from '../merkez/docs.ts';
import { TeklifToplama, TeklifToplamaGovdesi } from './TeklifToplama.tsx';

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
function ciz(govde?: ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  istemci.setQueryData(anahtarlar.kurumLogosu, { logo: null });
  return render(<QueryClientProvider client={istemci}><MemoryRouter>{govde ?? <TeklifToplama />}</MemoryRouter></QueryClientProvider>);
}
const ISTEK_FORMU = {
  icerik: { baslik: 'TEKLİF TALEP FORMU', giris: 'Sayın {YETKILI},', istenenler: [], kapanis: 'Saygılarımızla,', imza1: 'Satın alma', imza2: '', alt: '' },
  surum: 1, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
} as NonNullable<typeof S.istekFormu>;
let eylem: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  yetki.yazar = true;
  eylem = vi.spyOn(ui, 'eylemCalistir').mockImplementation(() => undefined);
  belgeEpostasiKur(() => undefined);
});
afterEach(() => { belgeEpostasiKur(null); cleanup(); setFiyatKilidi(false); vi.restoreAllMocks(); S.istekFormu = null; karar.taslagiBirak(); });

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
  it('hiç tedarikçi yok: sırada "Tedarikçi seç", ana düğme Tedarikçi ekle penceresini açar, Teklifleri gir yok, tablo yerine boş metin (T11)', async () => {
    kur(talep({ status: 'draft', rfqs: [], quotes: [] }));
    ciz();
    const sirada = within(screen.getByRole('list', { name: 'Teklif toplama aşaması' })).getAllByRole('listitem').find((l) => l.querySelector('[aria-current="step"]') !== null || l.getAttribute('aria-current') === 'step');
    expect(sirada?.textContent).toContain('Tedarikçi seç');
    const tedarikciEkle = screen.getAllByRole('button', { name: 'Tedarikçi ekle' });
    expect(tedarikciEkle).toHaveLength(1);
    expect(tedarikciEkle[0]!.className).toContain('birincil');
    fireEvent.click(tedarikciEkle[0]!);
    expect(await screen.findByRole('dialog', { name: 'Tedarikçi ekle · RFQ-ORN-1' })).toBeTruthy();
    expect(eylem).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Teklifleri gir' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni teklif' })).toBeNull();
    expect(screen.getByText(/Henüz tedarikçi eklenmedi/)).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Teklif tablosu' })).toBeNull();
  });

  it('teklif bekleniyor: ana düğme Teklifleri gir; e-posta o firmanın teklif isteme e-postası (T17); firma Teklif gir giriş kipini açar; "Bekleniyor", Seç yok (Test 5)', () => {
    kur(talep());
    ciz();
    expect(screen.getByRole('heading', { name: /RFQ-ORN-1 · ORN talep/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni teklif' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Teklifleri gir' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Teklifleri gir' }).className).toContain('birincil');
    fireEvent.click(screen.getByRole('button', { name: 'ORN İki teklif isteme e-postası' }));
    expect(eylem).toHaveBeenLastCalledWith('belge-eposta', { sid: 'f2' });
    expect(satiri('Birim fiyat').map((x) => x.textContent)).toEqual(['Bekleniyor', 'Bekleniyor']);
    expect(screen.queryByRole('button', { name: /teklifini seç/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Seçim ve onay' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklif gir' }));
    expect(eylem).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('region', { name: 'Teklif girişi' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'ORN-K1: ORN Bir birim fiyat' })).toBeTruthy();
  });

  it('süresi geçen tedarikçi "Süresi geçti" yazar; Karşılaştır ve seç düğmesi yok, teklifi olan firmada Düzenle', () => {
    kur(talep({ status: 'eval', rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2026-12-02' }], quotes: [teklif('q1', 'f1', { k1: 10 })] }));
    ciz();
    expect(screen.queryByRole('button', { name: 'Karşılaştır ve seç' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklifini düzenle' }));
    expect(eylem).toHaveBeenLastCalledWith('edit-quote', { qid: 'q1' });
    expect(satiri('Birim fiyat')[1]!.textContent).toBe('Süresi geçti');
    expect(within(tablo()).queryByText('En iyi')).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN-K1: ORN Bir teklifini seç' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'ORN İki teklif gir' }));
    expect(eylem).not.toHaveBeenCalledWith('new-quote', { sid: 'f2' });
    expect(screen.getByRole('region', { name: 'Teklif girişi' })).toBeTruthy();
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
    expect(screen.queryByRole('button', { name: /Yeni teklif|Tedarikçi ekle|Teklifleri gir|teklif gir|düzenle|e-postası|formu|seç/ })).toBeNull();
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
    expect(screen.queryByRole('button', { name: /Yeni teklif|Tedarikçi ekle|Teklifleri gir|teklif gir|düzenle|e-postası|formu|seç/ })).toBeNull();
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

// 4442 D2: teklif tablosunun giriş kipi; bütün tedarikçilerin fiyatı ve şartı tablonun içinde, tek "Teklifleri kaydet" (Test plan T5-T15).
describe('TeklifToplama teklif girişi (4442)', () => {
  const iki = (ek: Partial<PurchaseRequest> = {}) => talep({
    items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 3, unit: 'kg' }],
    ...ek,
  });
  let yaz: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.spyOn(backend, 'teklifEkleri').mockResolvedValue([]);
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
  });
  const cubuk = () => screen.getByRole('region', { name: 'Teklif girişi' });
  const ac = () => { fireEvent.click(screen.getByRole('button', { name: 'Teklifleri gir' })); };
  const kutu = (ad: string) => screen.getByRole('textbox', { name: ad }) as HTMLInputElement;
  const yazKutu = (ad: string, deger: string) => { fireEvent.change(kutu(ad), { target: { value: deger } }); };
  const kaydet = () => { fireEvent.click(within(cubuk()).getByRole('button', { name: 'Teklifleri kaydet' })); };

  it('T5: iki firmaya fiyat ve şart, tek kayıt; iki teklif, talep Değerlendirme, tablo görüntü kipine döner', () => {
    kur(iki());
    S.settings = { ...DEFAULT_SETTINGS, minQuotes: 2 };
    ciz();
    ac();
    yazKutu('ORN-K1: ORN Bir birim fiyat', '10');
    yazKutu('ORN-K2: ORN Bir birim fiyat', '20');
    yazKutu('ORN-K1: ORN İki birim fiyat', '12,5');
    yazKutu('ORN Bir: Vade (gün)', '60');
    yazKutu('ORN İki: İskonto %', '5');
    kaydet();
    expect(yaz).toHaveBeenCalledTimes(1);
    const r = S.requests.t1!;
    expect(r.quotes).toHaveLength(2);
    const q1 = r.quotes!.find((q) => q.supplierId === 'f1')!, q2 = r.quotes!.find((q) => q.supplierId === 'f2')!;
    expect(q1.prices).toEqual({ k1: 10, k2: 20 });
    expect(q1.payDays).toBe(60);
    expect(q2.prices).toEqual({ k1: 12.5 });
    expect(q2.discountPct).toBe(5);
    expect(r.status).toBe('eval');
    expect(screen.queryByRole('region', { name: 'Teklif girişi' })).toBeNull();
    yenile();
    expect(satiri('Birim fiyat')[0]!.textContent).toContain('10,00');
  });

  it('T5: dokunulmadan kaydet "Değişiklik yok", yazım yok ve kip kapanır', () => {
    kur(iki({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10 })] }));
    ciz();
    ac();
    kaydet();
    expect(yaz).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Teklif girişi' })).toBeNull();
  });

  it('T6: eksi değer kutuyu işaretler, ileti çubukta firma adıyla, yazım yok, girilenler durur', () => {
    kur(iki());
    ciz();
    ac();
    yazKutu('ORN-K1: ORN Bir birim fiyat', '10');
    yazKutu('ORN-K1: ORN İki birim fiyat', '-4');
    kaydet();
    expect(yaz).not.toHaveBeenCalled();
    expect(kutu('ORN-K1: ORN İki birim fiyat').getAttribute('aria-invalid')).toBe('true');
    expect(kutu('ORN-K1: ORN Bir birim fiyat').getAttribute('aria-invalid')).toBeNull();
    expect(within(cubuk()).getByText('ORN İki: Değer eksi olamaz.')).toBeTruthy();
    expect(kutu('ORN-K1: ORN Bir birim fiyat').value).toBe('10');
    expect(S.requests.t1!.quotes).toHaveLength(0);
  });

  it('T7: dövizli teklifte kur yoksa kayıt yok, kur kutusu işaretli', () => {
    kur(iki());
    S.settings = { ...DEFAULT_SETTINGS, ratesDate: todayStr() };
    ciz();
    ac();
    yazKutu('ORN-K1: ORN Bir birim fiyat', '3');
    fireEvent.change(screen.getByRole('combobox', { name: 'ORN Bir: Para birimi' }), { target: { value: 'EUR' } });
    kaydet();
    expect(yaz).not.toHaveBeenCalled();
    expect(kutu('ORN Bir: Teklif günü kuru').getAttribute('aria-invalid')).toBe('true');
    expect(within(cubuk()).getByText(/^ORN Bir: .*kur/i)).toBeTruthy();
  });

  it('T8: kademeli kalem "N kademe, ayrıntıda" yazar; başka alan değişince kayıtta kademe korunur', () => {
    const q = { ...teklif('q1', 'f1', { k1: 10 }), tiers: { k1: [{ min: 1, price: 10 }, { min: 10, price: 8 }] } };
    kur(iki({ status: 'eval', quotes: [q] }));
    ciz();
    ac();
    expect(screen.getByText('2 kademe, ayrıntıda')).toBeTruthy();
    yazKutu('ORN Bir: Vade (gün)', '30');
    kaydet();
    expect(yaz).toHaveBeenCalledTimes(1);
    const k = S.requests.t1!.quotes!.find((x) => x.id === 'q1')!;
    expect(k.payDays).toBe(30);
    expect(k.tiers?.k1).toHaveLength(2);
  });

  it('T9: Enter aşağıdaki kutuya geçer; en uygun fiyat işaretli; toplam yazılan fiyatla değişir', () => {
    kur(iki());
    ciz();
    ac();
    yazKutu('ORN-K1: ORN Bir birim fiyat', '10');
    yazKutu('ORN-K1: ORN İki birim fiyat', '12');
    const k1 = kutu('ORN-K1: ORN Bir birim fiyat');
    k1.focus();
    fireEvent.keyDown(k1, { key: 'Enter' });
    expect(document.activeElement).toBe(kutu('ORN-K2: ORN Bir birim fiyat'));
    expect(k1.closest('[data-en-iyi]')).not.toBeNull();
    expect(kutu('ORN-K1: ORN İki birim fiyat').closest('[data-en-iyi]')).toBeNull();
    const toplam = () => satiri('Toplam (teklif para biriminde)')[0]!.textContent;
    expect(toplam()).toContain('20,00');
    yazKutu('ORN-K1: ORN Bir birim fiyat', '11');
    expect(toplam()).toContain('22,00');
  });

  it('T10: değişiklik varken Vazgeç önce uyarır, ikinci basış kaydetmeden kapatır; değişiklik yokken hemen kapatır', () => {
    kur(iki());
    ciz();
    ac();
    fireEvent.click(within(cubuk()).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.queryByRole('region', { name: 'Teklif girişi' })).toBeNull();
    ac();
    yazKutu('ORN-K1: ORN Bir birim fiyat', '10');
    fireEvent.click(within(cubuk()).getByRole('button', { name: 'Vazgeç' }));
    expect(within(cubuk()).getByText('Kaydedilmemiş fiyatlar var. Kapatmak için tekrar basın.')).toBeTruthy();
    fireEvent.click(within(cubuk()).getByRole('button', { name: 'Kaydetmeden kapat' }));
    expect(screen.queryByRole('region', { name: 'Teklif girişi' })).toBeNull();
    expect(yaz).not.toHaveBeenCalled();
    expect(S.requests.t1!.quotes).toHaveLength(0);
  });

  it('T12: onayda ve iptalde giriş ve tedarikçi ekleme yok', () => {
    kur(iki({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10 })], award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [] } }));
    ciz();
    expect(screen.queryByRole('button', { name: /Teklifleri gir|Tedarikçi ekle|teklif gir/ })).toBeNull();
    cleanup();
    kur(iki({ status: 'cancelled' }));
    ciz();
    expect(screen.queryByRole('button', { name: /Teklifleri gir|Tedarikçi ekle|teklif gir/ })).toBeNull();
  });

  it('T13: fiyat görmeyen yazar: Teklifleri gir ve firma Teklif gir yok; eski teklif penceresi açılmaz', () => {
    setFiyatKilidi(true);
    kur(iki());
    ciz();
    expect(screen.queryByRole('button', { name: /Teklifleri gir|teklif gir|teklifini düzenle/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tedarikçi ekle' })).toBeTruthy();
    expect(eylem).not.toHaveBeenCalled();
  });

  it('T14: yazamayan (müdür): giriş, ekleme ve e-posta yok; Form var', () => {
    yetki.yazar = false;
    S.istekFormu = ISTEK_FORMU;
    kur(iki());
    ciz();
    expect(screen.queryByRole('button', { name: /Teklifleri gir|Tedarikçi ekle|teklif gir|e-postası/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN Bir teklif talep formu' })).toBeTruthy();
  });

  it('T17: belge e-postası kapalıyken (köprü kurulmamış) E-posta düğmesi teklif isteme e-postası taslağını açar', () => {
    belgeEpostasiKur(null);
    kur(iki());
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklif isteme e-postası' }));
    expect(eylem).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Teklif isteme e-postası: ORN Bir' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ORN Bir teklif gir' })).toBeTruthy();
  });

  it('termin iki tabandan sayılır, ikisi de açıklamalı: tablo bugün sipariş verilirse, giriş teklif tarihinden (dar ekran etiketi dahil)', () => {
    kur(talep({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10 })] }));
    ciz();
    expect(screen.getAllByText('bugün sipariş verilirse').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Termin (bugün sipariş verilirse)').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Teklifleri gir' }));
    expect(screen.getByText('teklif tarihinden')).toBeTruthy();
    expect(screen.getByText('Termin tarihi (teklif tarihinden)')).toBeTruthy();
  });

  it('seritsiz gövde aşama şeridini çizmez (4438 tek sayfa)', () => {
    kur(iki());
    ciz(<TeklifToplamaGovdesi r={S.requests['t1']!} seritsiz />);
    expect(screen.queryByRole('list', { name: 'Teklif toplama aşaması' })).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN Bir teklif gir' })).toBeTruthy();
  });

  it('T15: kalemsiz talepte giriş kipi açılmaz', () => {
    kur(talep({ items: [] }));
    ciz();
    expect(screen.queryByRole('button', { name: 'Teklifleri gir' })).toBeNull();
  });
});

// 4450: tedarikçi eklemek teklif istemek değildir; firma form indirilince ya da e-posta programında açılınca "soruldu" olur.
describe('TeklifToplama sorulmamış tedarikçi (4450)', () => {
  const eklenmis = () => talep({ rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: null, dueDate: '2099-01-01' }] });
  let yaz: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T09:00:00'));
    vi.spyOn(backend, 'teklifEkleri').mockResolvedValue([]);
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
    S.istekFormu = ISTEK_FORMU;
  });
  afterEach(() => { vi.useRealTimers(); });
  const gonderim = (id: string) => S.requests.t1!.rfqs!.find((x) => x.supplierId === id)?.sentAt;
  const formuAc = async (ad: string) => {
    fireEvent.click(screen.getByRole('button', { name: `${ad} teklif talep formu` }));
    return screen.findByRole('dialog', { name: 'Teklif Talep Formu' });
  };

  it('T10: eklenen firma "Sorulmadı", form ve e-posta düğmesi her eklenmiş firmada; aşama Gönder; cevap sayılmaz', () => {
    kur(eklenmis());
    ciz();
    const sirada = within(screen.getByRole('list', { name: 'Teklif toplama aşaması' })).getAllByRole('listitem').find((l) => l.querySelector('[aria-current="step"]') !== null || l.getAttribute('aria-current') === 'step');
    expect(sirada?.textContent).toContain('Gönder');
    expect(screen.getAllByText('form ya da e-posta gönderin')).toHaveLength(2);
    expect(satiri('Birim fiyat').map((x) => x.textContent)).toEqual(['Sorulmadı', 'Sorulmadı']);
    for (const ad of ['ORN Bir', 'ORN İki']) {
      expect(screen.getByRole('button', { name: `${ad} teklif talep formu` })).toBeTruthy();
      expect(screen.getByRole('button', { name: `${ad} teklif isteme e-postası` })).toBeTruthy();
    }
    expect(screen.queryByText(/soruldu /)).toBeNull();
  });

  it('T11: form yazdırılınca yalnız o firma bugün sorulur (tek kayıt, geçmişe satır)', async () => {
    kur(eklenmis());
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    ciz();
    const p = await formuAc('ORN Bir');
    fireEvent.click(within(p).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(bas).toHaveBeenCalledTimes(1);
    expect(yaz).toHaveBeenCalledTimes(1);
    expect([gonderim('f1'), gonderim('f2')]).toEqual(['2026-12-10', null]);
    expect(S.requests.t1!.log.at(-1)?.t).toBe('Teklif istendi (form): ORN Bir');
  });

  it('T14: sorulmuş firmada form yeniden basılsa da tarih değişmez, yazım yok', async () => {
    kur(talep({ rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01' }] }));
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    ciz();
    const p = await formuAc('ORN Bir');
    fireEvent.click(within(p).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(bas).toHaveBeenCalledTimes(1);
    expect(yaz).not.toHaveBeenCalled();
    expect(gonderim('f1')).toBe('2026-12-01');
  });

  it('T4, T15: yazamayan form düğmesini görür ve basar; gönderim yazılmaz, e-posta düğmesi yok', async () => {
    yetki.yazar = false;
    vi.mocked(transport.canWrite).mockReturnValue(false);
    kur(eklenmis());
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    ciz();
    expect(screen.queryByRole('button', { name: 'ORN Bir teklif isteme e-postası' })).toBeNull();
    const p = await formuAc('ORN Bir');
    fireEvent.click(within(p).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(bas).toHaveBeenCalledTimes(1);
    expect(yaz).not.toHaveBeenCalled();
    expect(gonderim('f1')).toBeNull();
  });

  it('T12: belge e-postası kapalıyken taslak; "Metni kopyala" yazmaz, "E-posta programında aç" o firmayı sorulmuş yapar', async () => {
    belgeEpostasiKur(null);
    kur(eklenmis());
    S.suppliers.f1 = { id: 'f1', name: 'ORN Bir', email: 'orn@ornek.invalid' } as unknown as Supplier;
    vi.spyOn(ui, 'copyText').mockResolvedValue(undefined as never);
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklif isteme e-postası' }));
    const p = await screen.findByRole('dialog', { name: /Teklif isteme e-postası: ORN Bir/ });
    fireEvent.click(within(p).getByRole('button', { name: 'Metni kopyala' }));
    expect(yaz).not.toHaveBeenCalled();
    const baglanti = p.querySelector<HTMLAnchorElement>('a[href^="mailto:"]')!;
    baglanti.addEventListener('click', (e) => { e.preventDefault(); });
    fireEvent.click(baglanti);
    expect(yaz).toHaveBeenCalledTimes(1);
    expect([gonderim('f1'), gonderim('f2')]).toEqual(['2026-12-10', null]);
    expect(S.requests.t1!.log.at(-1)?.t).toBe('Teklif istendi (e-posta): ORN Bir');
  });

  it('T13: sistem e-postası kuyruğa alınınca ekran yalnız yerelde güncellenir (gönderimi sunucu yazdı), yazım yok', () => {
    kur(eklenmis());
    ui.teklifIstendiIsaretle('t1', 'f2', 'e-posta', false);
    expect(yaz).not.toHaveBeenCalled();
    expect([gonderim('f1'), gonderim('f2')]).toEqual([null, '2026-12-10']);
  });

  it('Test bakışı 2: kapalı ya da iptal talepte form basılsa da gönderim yazılmaz', () => {
    for (const status of ['ordered', 'cancelled'] as const) {
      kur({ ...eklenmis(), status });
      ui.teklifIstendiIsaretle('t1', 'f1', 'form');
      expect(gonderim('f1')).toBeNull();
    }
    expect(yaz).not.toHaveBeenCalled();
  });

  it('Test bakışı 8: e-posta taslağında hatırlatma kutusu yalnız sorulmuş firmada', async () => {
    belgeEpostasiKur(null);
    kur({ ...eklenmis(), rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2099-01-01' }] });
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklif isteme e-postası' }));
    const p1 = await screen.findByRole('dialog', { name: /Teklif isteme e-postası: ORN Bir/ });
    expect(within(p1).queryByRole('checkbox', { name: /Hatırlatma metni/ })).toBeNull();
    cleanup();
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN İki teklif isteme e-postası' }));
    const p2 = await screen.findByRole('dialog', { name: /Teklif isteme e-postası: ORN İki/ });
    expect(within(p2).getByRole('checkbox', { name: /Hatırlatma metni/ })).toBeTruthy();
  });

  it('Test bakışı 10: yalnız eklenmiş (sorulmamış) firmalarda da Teklifleri gir giriş kipini açar', () => {
    kur(eklenmis());
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Teklifleri gir' }));
    expect(screen.getByRole('region', { name: 'Teklif girişi' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'ORN-K1: ORN Bir birim fiyat' })).toBeTruthy();
  });
});
