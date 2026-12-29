import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useReducer, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { kirliAdlar } from '../../../ortak/rota/ayrilma-uyarisi.tsx';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { setOnaylayabilir } from '../merkez/roles.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, backend, bump } from '../merkez/store.ts';
import * as ui from '../merkez/ui.ts';
import { setFiyatKilidi, todayStr } from '../merkez/util.ts';
import { TEKLIF_KILIDI } from '../merkez/teklif-kilidi.ts';
import * as karar from '../merkez/karar-matrisi.ts';
import { onayaGonderilenleriUnut } from '../merkez/karar-onayi.ts';
import { transport } from '../merkez/tasiyici.ts';
import { belgeEpostasiKur } from '../merkez/belge-epostasi-kopru.ts';
import { kayitsizFirmaKur, type KayitsizFirmaAcilisi } from '../merkez/kayitsiz-firma-kopru.ts';
import * as gorunum from '../merkez/views.ts';
import { awardTotals, evaluate } from '../merkez/calc.ts';
import * as docs from '../merkez/docs.ts';
import { DosyaHatasi } from '../../belge-merkezi/disari.ts';
import type * as BelgeMerkezi from '../../belge-merkezi/disari.ts';
import { TeklifToplama, TeklifToplamaGovdesi, tabloOturumu } from './TeklifToplama.tsx';

// 4418 D4: teklif toplama sayfası; ana düğme aşamaya göre, eylemler merkezin bugünkü işlemlerini açar.
const yetki = vi.hoisted(() => ({ yazar: true }));
// 4451: proforma dosyası belge merkezine yüklenir; testte yükleme sonucu verilir.
const yukleme = vi.hoisted(() => ({ dosyaYukle: vi.fn() }));
vi.mock('../../belge-merkezi/disari.ts', async (asil) => ({ ...(await asil<typeof BelgeMerkezi>()), dosyaYukle: yukleme.dosyaYukle }));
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
afterEach(() => { tabloOturumu.diger = false; tabloOturumu.gorunum = 'yan'; tabloOturumu.hedef = 'TRY'; belgeEpostasiKur(null); cleanup(); setFiyatKilidi(false); vi.restoreAllMocks(); S.istekFormu = null; karar.taslagiBirak(); onayaGonderilenleriUnut(); });

// Tek ortak tablo (D9 ikinci tur): satır, Ölçüt sütunundaki adla bulunur; dönen hücreler tedarikçi sütunlarıdır.
const tablo = () => screen.getByRole('table', { name: 'Teklif tablosu' });
// 4510: avantaj etiketi neyde avantajlı olduğunu yazar ("En düşük maliyet", "En uzun vade", "En kısa termin").
const AVANTAJ = /^En (iyi|düşük|uzun|kısa)/;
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
// 4451: teklif geneli ayrıntıları kapalı satırın altındadır.
const digerAc = () => { fireEvent.click(screen.getByRole('button', { name: /^Diğer ayrıntılar/ })); };

describe('TeklifToplama (4418 D4, D9 tek tablo)', () => {
  it('5124: talep değişince eski fiyat işaretlenir; "Eski fiyat geçerli" yalnız o kalem için gider', () => {
    const q = { ...teklif('q1', 'f1', { k1: 10 }), talepDegisimi: { k1: 'fiyat' as const } };
    kur(talep({ quotes: [q, teklif('q2', 'f2', { k1: 11 })], status: 'eval' }));
    const gecerli = vi.spyOn(backend, 'fiyatGecerli').mockResolvedValue(true);
    ciz();
    expect(screen.getAllByText('Talep değişti')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'ORN-K1: ORN Bir eski fiyat geçerli' }));
    expect(gecerli).toHaveBeenCalledWith('t1', 'q1', ['k1']);
  });

  it('5124: yalnız tarih değiştiyse fiyat işaretlenmez, teslim süresinin eski olduğu yazar', () => {
    kur(talep({ quotes: [{ ...teklif('q1', 'f1', { k1: 10 }), talepDegisimi: { k1: 'termin' } }], status: 'eval' }));
    ciz();
    expect(screen.queryByText('Talep değişti')).toBeNull();
    expect(screen.getByText('İhtiyaç tarihi değişti; teslim süresi eski')).toBeTruthy();
  });

  it('5124: onayı kaldırılan talepte teklifler okunur ama teklif, istek ve seçim düğmeleri yoktur', () => {
    kur(talep({ quotes: [teklif('q1', 'f1', { k1: 10 })], status: 'reqApproval',
      talepOnaylari: [{ id: 1, tur: 'ret', onayKaldirma: 'kaldirma', kisiId: 5, kisiAdi: 'ORN Alıcı', vekaletenAdi: null, notlar: 'ORN', zaman: '2026-12-02T09:00:00Z' }] as unknown as PurchaseRequest['talepOnaylari'] }));
    ciz();
    expect(screen.getByText(/teklif adımları durdu/)).toBeTruthy();
    expect(screen.getByText(/· durdu$/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Talebi aç' }).getAttribute('href')).toBe('/satin-alma/talepler?talep=t1');
    expect(tablo()).toBeTruthy();
    expect(screen.queryByRole('button', { name: /teklif talep formu|Fiyat gir|Tedarikçi ekle|onaya gönder/i })).toBeNull();
  });

  it('5125: sayfanın üstünde talep ve kalem bilgisi; uygulanacak malzeme, işlem, tarih ve notlar, tedarikçi yokken de', () => {
    kur(talep({ requester: 'ORN Kişi', needDate: '2026-12-30', priority: 'urgent', notes: 'ORN talep notu', uretimEmriNo: 'ORN-UE-1', rfqs: [], items: [
      { id: 'k1', materialId: null, name: 'ORN kaplama', spec: 'ORN kalem notu', qty: 1200, unit: 'adet', istenenTermin: '2027-01-05',
        parca: { no: 9, kod: 'ORN-9', ad: 'ORN flanş', revizyon: 'B' }, fason: { emirNo: 'ORN-UE-1', opNo: 30, adim: 'Kaplama', firmaAdi: 'ORN Firma' } },
      { id: 'k2', materialId: null, name: 'ORN taşlama', spec: '', qty: null, unit: 'adet', fason: { emirNo: null, opNo: 40, adim: 'Taşlama', firmaAdi: null } },
    ] }));
    ciz();
    const kart = screen.getByRole('region', { name: 'Talep ve kalem bilgisi' });
    expect(kart.querySelector('details')!.open).toBe(true);
    for (const m of ['ORN Kişi', 'Acil', 'ORN talep notu', 'ORN-UE-1']) expect(within(kart).getByText(m)).toBeTruthy();
    const satir = within(kart).getByText('ORN kaplama').closest('tr')!.textContent!;
    for (const m of ['ORN flanş · ORN-9 · Rev B', 'ORN-UE-1 · Op 30 · Kaplama', '1.200 adet', '05.01.2027', 'ORN kalem notu']) expect(satir).toContain(m);
    expect(within(kart).getByText('ORN taşlama').closest('tr')!.textContent).toContain('Belirtilmedi');
    expect(kart.textContent).not.toContain('ORN Firma');
  });

  it('5124: çizim sayısı talebe götürür; telefonda kalemler kapalı gelir', () => {
    kur(talep({ cizimSayisi: 2 }));
    const { unmount } = ciz();
    const kart = () => screen.getByRole('region', { name: 'Talep ve kalem bilgisi' });
    expect(within(kart()).getByRole('link', { name: '2 çizim' }).getAttribute('href')).toMatch(/^\/satin-alma\/talepler\?talep=./);
    expect(kart().querySelectorAll('details')).toHaveLength(1);
    unmount();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 479px)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    ciz();
    expect([...kart().querySelectorAll('details')].map((x) => x.open)).toEqual([true, false]);
    vi.unstubAllGlobals();
  });

  it('5125: malzeme talebinde hizmet sütunları ve boş bilgiler çizilmez', () => {
    kur(talep());
    ciz();
    const kart = screen.getByRole('region', { name: 'Talep ve kalem bilgisi' });
    expect(within(kart).getAllByRole('columnheader').map((x) => x.textContent)).toEqual(['Kalem', 'Miktar']);
    for (const m of ['Talep notu', 'Üretim emri', 'Belirtilmedi']) expect(kart.textContent).not.toContain(m);
  });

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

  it('teklif bekleniyor: üstte Teklifleri gir yok, tek Tedarikçi ekle; e-posta o firmanın teklif isteme e-postası (T17); firma Teklif gir yalnız o firmanın girişini açar; "Bekleniyor", Seç yok (Test 5, 4451 T1)', () => {
    kur(talep());
    ciz();
    expect(screen.getByRole('heading', { name: /RFQ-ORN-1 · ORN talep/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni teklif' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Teklifleri gir' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Tedarikçi ekle' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'ORN İki teklif isteme e-postası' }));
    expect(eylem).toHaveBeenLastCalledWith('belge-eposta', { sid: 'f2' });
    expect(satiri('Birim fiyat').map((x) => x.textContent)).toEqual(['Bekleniyor', 'Bekleniyor']);
    expect(screen.queryByRole('button', { name: /teklifini seç/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Seçim ve onay' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklif gir' }));
    expect(eylem).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('region', { name: 'Teklif girişi' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'ORN-K1: ORN Bir birim fiyat' })).toBeTruthy();
    // 4451 T2, 5130: yalnız o tedarikçinin kutuları var; öteki tedarikçi yerinde okunur.
    expect(screen.queryByRole('textbox', { name: 'ORN-K1: ORN İki birim fiyat' })).toBeNull();
    expect(satiri('Birim fiyat')[1]!.textContent).toBe('Bekleniyor');
  });

  it('süresi geçen tedarikçi "Süresi geçti" yazar; Karşılaştır ve seç düğmesi yok, teklifi olan firmada Düzenle', () => {
    kur(talep({ status: 'eval', rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2026-12-02' }], quotes: [teklif('q1', 'f1', { k1: 10 })] }));
    ciz();
    expect(screen.queryByRole('button', { name: 'Karşılaştır ve seç' })).toBeNull();
    expect(satiri('Birim fiyat')[1]!.textContent).toBe('Süresi geçti');
    expect(within(tablo()).queryByText(AVANTAJ)).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN-K1: ORN Bir teklifini seç' }).getAttribute('aria-pressed')).toBe('true');
    // 4451 T2: Düzenle girişi var olan değerlerle açar; değişiklik yokken Vazgeç hemen kapatır.
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklifini düzenle' }));
    expect(eylem).not.toHaveBeenCalled();
    expect((screen.getByRole('textbox', { name: 'ORN-K1: ORN Bir birim fiyat' }) as HTMLInputElement).value).toBe('10');
    fireEvent.click(within(screen.getByRole('region', { name: 'Teklif girişi' })).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getByRole('button', { name: 'ORN İki teklif gir' }));
    expect(eylem).not.toHaveBeenCalledWith('new-quote', { sid: 'f2' });
    expect(screen.getByRole('region', { name: 'Teklif girişi' })).toBeTruthy();
  });

  it('onayda kilit notu; seçim düğmesi ve Seçim ve onay yok, seçilen hücre "Seçili" rozeti', () => {
    kur(talep({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10 })], award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [] } }));
    ciz();
    // 4467 D4b: onay yetkisi olmayana onayın nerede verildiği yazılır.
    expect(screen.getByText('Onayda: fiyat ve seçim kilitli. Onay, onay yetkisi olan kişide; Onaylar sayfasından verilir.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /teklifini seç/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Seçim ve onay' })).toBeNull();
    expect(satiri('Seçim')[0]!.textContent).toBe('Seçili');
  });

  it('4658: onaylı kararda yazara Düzenle; onaylayınca karar ve onay geçmişi kalır, durum değerlendirmeye döner; okuyana düğme yok', () => {
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    const yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
    const onay = { id: 'a1', decision: 'approved', by: 'u', name: 'ORN Onaylayan', at: 1, note: '' };
    kur(talep({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10 })], award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [onay] } as unknown as PurchaseRequest['award'] }));
    ciz();
    // Başlık rozeti statünün adıdır ("Teklif onayında, onaylandı" yazmaz).
    expect(screen.getAllByText('Teklif onaylandı').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Düzenle' }));
    const yazilan = yaz.mock.calls.at(-1)![2] as PurchaseRequest;
    expect([yazilan.status, yazilan.award!.quoteId, yazilan.award!.approvals!.length]).toEqual(['eval', 'q1', 1]);
    expect(yazilan.log.at(-1)!.t).toBe('Karar düzenlemeye açıldı; yeniden onay gerekir');
    cleanup();
    yetki.yazar = false; ciz();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    yetki.yazar = true;
  });

  it('4467 D4a: notla Onayla kayda onay notuyla ve "Onaylandı: <not>" hareketiyle yazılır', () => {
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    const yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
    kur(talep({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10 })], award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [] } as unknown as PurchaseRequest['award'] }));
    S.me = { id: 'u7', email: 'orn@orn.example', name: 'ORN Onaylayan' };
    setOnaylayabilir(true);
    try {
      ciz();
      const b = screen.getByRole('region', { name: 'Onay' });
      fireEvent.change(within(b).getByRole('textbox', { name: /Not/ }), { target: { value: 'ORN termin uygun' } });
      fireEvent.click(within(b).getByRole('button', { name: 'Onayla' }));
      const yazilan = yaz.mock.calls.at(-1)![2] as PurchaseRequest;
      expect(yazilan.award!.approvals!.at(-1)).toMatchObject({ decision: 'approved', note: 'ORN termin uygun', name: 'ORN Onaylayan' });
      expect(yazilan.log.at(-1)!.t).toBe('Onaylandı: ORN termin uygun');
    } finally { setOnaylayabilir(false); S.me = null; }
  });

  it('4661 D2: kararı veren onaylarken ayrı pencere görür; dört göz açıkken Onayla yerine bekleme yazısı', () => {
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    const yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
    const award = { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [], kararVerenId: 'u7' } as unknown as PurchaseRequest['award'];
    kur(talep({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10 })], award }));
    S.me = { id: 'u7', email: 'orn@orn.example', name: 'ORN Karar Veren' };
    setOnaylayabilir(true);
    try {
      S.settings = { ...DEFAULT_SETTINGS, dortGoz: true };
      const ilk = ciz();
      const b1 = screen.getByRole('region', { name: 'Onay' });
      expect(within(b1).queryByRole('button', { name: 'Onayla' })).toBeNull();
      expect(within(b1).getByText('Başka bir yetkilinin onayı bekleniyor.')).toBeTruthy();
      expect(within(b1).getByText('Karar başka bir yetkilinin onayını bekliyor')).toBeTruthy();
      expect(within(b1).getByRole('button', { name: 'Reddet' }).getAttribute('title')).toContain('geri çekmek');
      ilk.unmount();
      S.settings = { ...DEFAULT_SETTINGS, dortGoz: false };
      ciz();
      const b = screen.getByRole('region', { name: 'Onay' });
      fireEvent.click(within(b).getByRole('button', { name: 'Onayla' }));
      expect(yaz).not.toHaveBeenCalled();
      const p = screen.getByRole('dialog', { name: 'Kendi kararınızı onaylıyor musunuz?' });
      expect(within(p).getByText('Bu kararı siz verdiniz. Onaylayınca sipariş verilebilir.')).toBeTruthy();
      expect(p.textContent).toContain('ORN');
      fireEvent.click(within(p).getByRole('button', { name: 'Onayla' }));
      expect((yaz.mock.calls.at(-1)![2] as PurchaseRequest).award!.approvals!.at(-1)).toMatchObject({ decision: 'approved', by: 'u7' });
    } finally { setOnaylayabilir(false); S.me = null; S.settings = { ...DEFAULT_SETTINGS }; }
  });

  it('4467 D4a: ayrıntılı karşılaştırma ve kalem bölme katlı ve kapalı gelir; fiyat görmeyene yok', () => {
    kur(talep({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10 }), teklif('q2', 'f2', { k1: 12 })] }));
    const { container, unmount } = ciz();
    const d = container.querySelector<HTMLDetailsElement>('details.sa-tek-karar');
    expect(d).not.toBeNull();
    expect(d!.open).toBe(false);
    expect(d!.querySelector('summary')!.textContent).toBe('Ayrıntılı karşılaştırma ve kalem bölme');
    expect(d!.innerHTML.length).toBeGreaterThan(200);
    unmount();
    setFiyatKilidi(true);
    const ikinci = ciz();
    expect(ikinci.container.querySelector('details.sa-tek-karar')).toBeNull();
  });

  it('4467 D4a: onay bekleyen kararda onay yetkilisine Onayla ana, Reddet gerekçeli; yetkisize ve onaylanmışa bölüm yok', () => {
    const onaylanan = { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [] } as unknown as PurchaseRequest['award'];
    const ver = vi.spyOn(ui, 'kararaOnayVer').mockReturnValue(true);
    kur(talep({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10 })], award: onaylanan }));
    setOnaylayabilir(false);
    const { unmount } = ciz();
    expect(screen.queryByRole('region', { name: 'Onay' })).toBeNull();
    unmount();
    setOnaylayabilir(true);
    try {
      ciz();
      const b = screen.getByRole('region', { name: 'Onay' });
      const onayla = within(b).getByRole('button', { name: 'Onayla' });
      expect(onayla.className).toContain('birincil');
      expect(within(b).getByRole('button', { name: 'Reddet' }).className).not.toContain('birincil');
      fireEvent.click(within(b).getByRole('button', { name: 'Reddet' }));
      expect(ver).not.toHaveBeenCalled();
      expect(within(b).getByText('Ret gerekçesini yazın.')).toBeTruthy();
      fireEvent.change(within(b).getByRole('textbox', { name: /Not/ }), { target: { value: 'ORN fiyat yüksek' } });
      fireEvent.click(within(b).getByRole('button', { name: 'Reddet' }));
      expect(ver).toHaveBeenLastCalledWith(expect.objectContaining({ id: 't1' }), 'ret', 'ORN fiyat yüksek');
      fireEvent.click(onayla);
      expect(ver).toHaveBeenLastCalledWith(expect.objectContaining({ id: 't1' }), 'onay', '');
      cleanup();
      yetki.yazar = false; ciz();
      expect(screen.queryByRole('region', { name: 'Onay' })).toBeNull();
      cleanup(); yetki.yazar = true;
      kur(talep({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10 })], award: { ...onaylanan!, approvals: [{ id: 'a1', decision: 'approved', by: 'u', name: 'ORN Onaylayan', at: 1, note: '' }] } as PurchaseRequest['award'] }));
      ciz();
      expect(screen.queryByRole('region', { name: 'Onay' })).toBeNull();
    } finally { setOnaylayabilir(false); }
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
    // 4551: düzenleme paneli kâğıdın yanında; Yazdır / PDF hemen görünür ("Formu göster" geçişi yok).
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
    // 2 adet x 100 = 200; %10 iskonto 180; nakliye 30: 210. Kalemin toplamı ilk "Toplam", teklifin toplamı ikinci.
    expect(satiri('Toplam')[0]!.textContent).toContain('200,00');
    expect(satiri('Toplam', 1)[0]!.textContent).toContain('210,00');
    expect(satiri('Toplam', 1)[1]!.textContent).toBe('Bekleniyor');
    expect(within(tablo()).queryByText(AVANTAJ)).toBeNull();
    digerAc();
    expect(await screen.findByText('yok')).toBeTruthy();
    expect(ekler).toHaveBeenCalledWith('t1', 'q1');
  });

  it('en az miktar talepten büyükse kalemin toplamı onunla hesaplanır ve hücre bunu yazar', () => {
    kur(talep({ quotes: [{ ...teklif('q1', 'f1', { k1: 10 }), minQty: { k1: 150 } }, teklif('q2', 'f2', { k1: 12 })] }));
    ciz();
    const [f1, f2] = satiri('Toplam');
    expect(f1!.textContent).toBe('1.500,00 ₺en az 150 adet');
    expect(f2!.textContent).toBe('24,00 ₺');
  });

  it('son alış kaydı yoksa "–" ve işaret yok; proforma ekliyse indirme bağlantısı; net maliyette en iyi', async () => {
    ekler.mockResolvedValue([{ ozet: 'a'.repeat(64), ad: 'ORN-proforma.pdf', boyut: 10, zaman: '2026-12-08T09:00:00Z' }]);
    kur(talep({ status: 'eval', quotes: [q1(), { ...teklif('q2', 'f2', { k1: 90 }) }] }));
    ciz();
    digerAc();
    expect(satiri('Son alışa göre').map((x) => x.textContent)).toEqual(['–', '–']);
    expect((await screen.findAllByRole('link', { name: 'ORN-proforma.pdf' }))[0]!.getAttribute('href')).toContain('/teklifler/q1/ekler/');
    expect(satiri('Net bugünkü maliyet')[1]!.textContent).toContain('En düşük toplam maliyet');
  });

  it('fiyat görmeyende tutar satırları, birim fiyat, TL karşılığı ve son alış yok; teslim süresi ve vade var', () => {
    setFiyatKilidi(true);
    kur(talep({ status: 'eval', quotes: [q1(), { ...teklif('q2', 'f2', { k1: 3 }), currency: 'EUR', fxRate: 40 }] }));
    ciz();
    digerAc();
    const t = within(tablo());
    expect(t.queryByText('Toplam')).toBeNull();
    expect(t.queryByText('İskonto')).toBeNull();
    expect(t.queryByText('Birim fiyat')).toBeNull();
    expect(t.queryByText('Tutar')).toBeNull();
    expect(t.getAllByText('Teslim süresi').length).toBeGreaterThan(0);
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

  it('4661 a: kayıtsız tedarikçi seçiliyken Onaya gönder kaydetmez, firmaya bağlama penceresini açar; bağlanınca aynı düğme gönderir', () => {
    const ac = vi.fn();
    kayitsizFirmaKur(ac);
    kur(iki({ quotes: [{ ...teklif('q1', '', { k1: 10, k2: 20 }), supplierName: 'ORN Kayitsiz' }, { ...teklif('q2', 'f2', { k1: 0.2, k2: 1 }), currency: 'EUR', fxRate: 40 }] }));
    ciz();
    const yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
    fireEvent.click(onayaGonder());
    expect(yaz).not.toHaveBeenCalled();
    expect(S.requests.t1!.status).toBe('eval');
    expect(ac).toHaveBeenCalledTimes(1);
    const acilis = ac.mock.calls[0]![0] as KayitsizFirmaAcilisi;
    expect([acilis.talepId, acilis.teklifIdler, acilis.devam?.etiket]).toEqual(['t1', ['q1'], 'Onaya gönder']);
    // Pencerede bağlandı: teklifin firması doldu; devam aynı gönderimi yapar.
    S.requests.t1!.quotes[0]!.supplierId = 'f1';
    acilis.devam!.yap();
    expect(yaz).toHaveBeenCalledTimes(1);
    kayitsizFirmaKur(null);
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
  // 4451: giriş tedarikçinin kendi düğmesiyle açılır (teklifi yoksa Teklif gir, varsa Düzenle).
  const ac = (firma = 'ORN Bir') => { fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${firma} (teklif gir|teklifini düzenle)$`) })); };
  const kutu = (ad: string) => screen.getByRole('textbox', { name: ad }) as HTMLInputElement;
  const yazKutu = (ad: string, deger: string) => { fireEvent.change(kutu(ad), { target: { value: deger } }); };
  const kaydet = () => { fireEvent.click(within(cubuk()).getByRole('button', { name: 'Teklifi kaydet' })); };
  // Talep giriş açıkken sunucudan yeniden okunur; üst ekran sayfayı yeniden çizer.
  let yenidenCiz = () => {};
  function UstEkran() { const [, yenile] = useReducer((n: number) => n + 1, 0); yenidenCiz = yenile; return <TeklifToplama />; }
  const yenilendi = (r: PurchaseRequest) => { act(() => { S.requests = { t1: r }; bump(); yenidenCiz(); }); };

  it('T5 (4451 T3): iki firmaya fiyat ve şart, her firma kendi girişinde ve kendi kaydıyla; iki teklif, talep Değerlendirme, tablo görüntü kipine döner', () => {
    kur(iki());
    S.settings = { ...DEFAULT_SETTINGS, minQuotes: 2 };
    ciz();
    ac();
    yazKutu('ORN-K1: ORN Bir birim fiyat', '10');
    yazKutu('ORN-K2: ORN Bir birim fiyat', '20');
    yazKutu('ORN Bir: Vade (gün)', '60');
    kaydet();
    expect(yaz).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('region', { name: 'Teklif girişi' })).toBeNull();
    yenile();
    ac('ORN İki');
    yazKutu('ORN-K1: ORN İki birim fiyat', '12,5');
    // İskonto "Diğer ayrıntılar" altındadır.
    expect(screen.queryByRole('textbox', { name: 'ORN İki: İskonto %' })).toBeNull();
    digerAc();
    yazKutu('ORN İki: İskonto %', '5');
    kaydet();
    expect(yaz).toHaveBeenCalledTimes(2);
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

  it('5259: masrafın iki kutusu ayrı girilir; para birimi değişince kutuların yanındaki de değişir', () => {
    kur(iki());
    ciz();
    ac();
    yazKutu('ORN-K1: ORN Bir birim fiyat', '10');
    digerAc();
    const etiket = (ad: string) => kutu(ad).closest('.sa-tt-giris-alan')!.querySelector('small')!.textContent;
    expect([etiket('ORN Bir: Tedarikçiye ödenen masraf'), etiket('ORN Bir: Başkasına ödenen masraf')]).toEqual(['tedarikçiye masraf, TRY', 'başkasına masraf, TRY']);
    yazKutu('ORN Bir: Tedarikçiye ödenen masraf', '50');
    yazKutu('ORN Bir: Başkasına ödenen masraf', '120');
    fireEvent.change(screen.getByRole('combobox', { name: 'ORN Bir: Para birimi' }), { target: { value: 'EUR' } });
    expect(etiket('ORN Bir: Başkasına ödenen masraf')).toBe('başkasına masraf, EUR');
    fireEvent.change(screen.getByRole('combobox', { name: 'ORN Bir: Para birimi' }), { target: { value: 'TRY' } });
    kaydet();
    expect(S.requests.t1!.quotes).toMatchObject([{ otherCost: 50, thirdPartyCost: 120 }]);
  });

  it('5259: eski teklifin girişinde başkasına ödenen kutu boştur; dokunulmayınca kayıt değişmez', () => {
    kur(iki({ status: 'eval', quotes: [{ ...teklif('q1', 'f1', { k1: 10 }), otherCost: 170 }] }));
    ciz();
    ac();
    digerAc();
    expect([kutu('ORN Bir: Tedarikçiye ödenen masraf').value, kutu('ORN Bir: Başkasına ödenen masraf').value, kutu('ORN Bir: Başkasına ödenen masraf').placeholder]).toEqual(['170', '', '']);
    kaydet();
    expect(yaz).not.toHaveBeenCalled();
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
    ac('ORN İki');
    yazKutu('ORN-K1: ORN İki birim fiyat', '-4');
    yazKutu('ORN-K2: ORN İki birim fiyat', '10');
    kaydet();
    expect(yaz).not.toHaveBeenCalled();
    expect(kutu('ORN-K1: ORN İki birim fiyat').getAttribute('aria-invalid')).toBe('true');
    expect(kutu('ORN-K2: ORN İki birim fiyat').getAttribute('aria-invalid')).toBeNull();
    expect(within(cubuk()).getByText('ORN İki: Değer eksi olamaz.')).toBeTruthy();
    expect(kutu('ORN-K2: ORN İki birim fiyat').value).toBe('10');
    expect(S.requests.t1!.quotes).toHaveLength(0);
  });

  it('T7: dövizli teklifte kur yoksa kayıt yok, kur kutusu işaretli', () => {
    kur(iki());
    S.settings = { ...DEFAULT_SETTINGS, ratesDate: todayStr() };
    ciz();
    ac();
    yazKutu('ORN-K1: ORN Bir birim fiyat', '3');
    fireEvent.change(screen.getByRole('combobox', { name: 'ORN Bir: Para birimi' }), { target: { value: 'EUR' } });
    // Kur kutusu "Diğer ayrıntılar" altındadır: hata o satırları açar.
    expect(screen.queryByRole('textbox', { name: 'ORN Bir: Teklif günü kuru' })).toBeNull();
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

  it('T9: Enter aşağıdaki kutuya, kapalı satırları atlayarak geçer; tek tedarikçide en iyi işareti yok; toplam yazılan fiyatla değişir', () => {
    kur(iki());
    ciz();
    ac();
    yazKutu('ORN-K1: ORN Bir birim fiyat', '10');
    const k1 = kutu('ORN-K1: ORN Bir birim fiyat');
    k1.focus();
    fireEvent.keyDown(k1, { key: 'Enter' });
    expect(document.activeElement).toBe(kutu('ORN-K2: ORN Bir birim fiyat'));
    fireEvent.keyDown(kutu('ORN-K2: ORN Bir birim fiyat'), { key: 'Enter' });
    expect(document.activeElement).toBe(kutu('ORN Bir: Teslim süresi (gün)'));
    expect(k1.closest('[data-en-iyi]')).toBeNull();
    const toplam = () => satiri('Toplam')[0]!.textContent;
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
    expect(kirliAdlar()).toEqual([]);
    yazKutu('ORN-K1: ORN Bir birim fiyat', '10');
    expect(kirliAdlar()).toEqual(['Teklif fiyatları']);
    fireEvent.click(within(cubuk()).getByRole('button', { name: 'Vazgeç' }));
    expect(within(cubuk()).getByText('Kaydedilmemiş fiyatlar var. Kapatmak için tekrar basın.')).toBeTruthy();
    fireEvent.click(within(cubuk()).getByRole('button', { name: 'Kaydetmeden kapat' }));
    expect(kirliAdlar()).toEqual([]);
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

  it('5130: Düzenle tabloyu değiştirmez: aynı satırlar, aynı sütunlar; yalnız o tedarikçinin sütunu işaretli ve kutulu, ötekiler okunur', () => {
    kur(iki({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), teklif('q2', 'f2', { k1: 12, k2: 18 })] }));
    ciz();
    const satirAdlari = () => [...tablo().querySelectorAll('tbody tr')].map((x) => x.querySelectorAll('th, td')[1]?.textContent);
    const basliklar = () => [...tablo().querySelectorAll('thead th')].map((x) => x.textContent);
    const [satirlar, sutunlar] = [satirAdlari(), basliklar()];
    ac('ORN İki');
    expect(satirAdlari()).toEqual(satirlar);
    expect(basliklar()).toEqual(sutunlar);
    const isaretli = [...tablo().querySelectorAll('[data-sutun^="giris-"]')];
    expect(isaretli).toHaveLength(satirlar.length + 1);
    expect(isaretli.every((x) => x.getAttribute('data-sutun') === 'giris-f2')).toBe(true);
    expect(satiri('Birim fiyat')[0]!.textContent).toContain('10,00');
    expect(satiri('Birim fiyat')[0]!.querySelector('input')).toBeNull();
    expect(kutu('ORN-K1: ORN İki birim fiyat').value).toBe('12');
    // Seçim düğmeleri yerinde ama girişte basılmaz; onay bölümü giriş kapanınca döner.
    expect((screen.getByRole('button', { name: 'ORN-K1: ORN Bir teklifini seç' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('region', { name: 'Seçim ve onay' })).toBeNull();
  });

  it('5130: yazılan fiyatla o sütunun toplamı ve "En düşük" işareti hemen değişir; öteki teklif ve kayıt değişmez', () => {
    kur(iki({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), teklif('q2', 'f2', { k1: 12, k2: 20 })] }));
    ciz();
    ac('ORN İki');
    const enDusuk = () => satiri('Bugünkü birim maliyet').map((x) => AVANTAJ.test(x.querySelector('.tc-rozet')?.textContent ?? ''));
    expect(enDusuk()).toEqual([true, false]);
    yazKutu('ORN-K1: ORN İki birim fiyat', '8');
    expect(enDusuk()).toEqual([false, true]);
    expect(satiri('Toplam')[1]!.textContent).toContain('16,00');
    expect(satiri('Toplam')[0]!.textContent).toContain('20,00');
    expect(yaz).not.toHaveBeenCalled();
    fireEvent.click(within(cubuk()).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(cubuk()).getByRole('button', { name: 'Kaydetmeden kapat' }));
    expect(satiri('Birim fiyat')[1]!.textContent).toContain('12,00');
    expect(enDusuk()).toEqual([true, false]);
  });

  it('5130: değişiklik yokken başka tedarikçinin düğmesi o sütuna geçer; değişiklik varken sorar: dön, kaydetmeden geç, kaydet ve geç', () => {
    kur(iki());
    ciz();
    ac('ORN Bir');
    ac('ORN İki');
    expect(screen.queryByRole('dialog', { name: 'Kaydedilmemiş teklif' })).toBeNull();
    yazKutu('ORN-K1: ORN İki birim fiyat', '7');
    ac('ORN Bir');
    const pencere = () => screen.getByRole('dialog', { name: 'Kaydedilmemiş teklif' });
    fireEvent.click(within(pencere()).getByRole('button', { name: 'Girişe dön' }));
    expect(kutu('ORN-K1: ORN İki birim fiyat').value).toBe('7');
    ac('ORN Bir');
    fireEvent.click(within(pencere()).getByRole('button', { name: 'Kaydetmeden geç' }));
    expect(yaz).not.toHaveBeenCalled();
    expect(kutu('ORN-K1: ORN Bir birim fiyat').value).toBe('');
    yazKutu('ORN-K1: ORN Bir birim fiyat', '9');
    ac('ORN İki');
    fireEvent.click(within(pencere()).getByRole('button', { name: 'Kaydet ve geç' }));
    expect(yaz).toHaveBeenCalledTimes(1);
    expect(S.requests.t1!.quotes!.map((q) => [q.supplierId, q.prices])).toEqual([['f1', { k1: 9 }]]);
    expect(kutu('ORN-K1: ORN İki birim fiyat').value).toBe('');
  });

  it('5130: yapıştırılan fiyat da kaydedilmemiş değişikliktir; başka tedarikçiye geçerken sorulur', () => {
    kur(iki());
    ciz();
    ac('ORN Bir');
    fireEvent.paste(kutu('ORN-K1: ORN Bir birim fiyat'), { clipboardData: { getData: () => '11\n22' } });
    expect(kutu('ORN-K2: ORN Bir birim fiyat').value).toBe('22');
    ac('ORN İki');
    expect(screen.getByRole('dialog', { name: 'Kaydedilmemiş teklif' })).toBeTruthy();
  });

  it('5130: kursuz döviz yazılınca bugünkü maliyet "kur yok" der', () => {
    kur(iki({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 })] }));
    ciz();
    ac('ORN İki');
    yazKutu('ORN-K1: ORN İki birim fiyat', '1');
    fireEvent.change(screen.getByRole('combobox', { name: 'ORN İki: Para birimi' }), { target: { value: 'GBP' } });
    expect(satiri('Bugünkü birim maliyet')[1]!.textContent).toBe('kur yok');
  });

  it('5130: "Kaydet ve geç" hatalı teklifte geçmez, giriş hatayla açık kalır', () => {
    kur(iki());
    ciz();
    ac('ORN Bir');
    yazKutu('ORN-K1: ORN Bir birim fiyat', '-1');
    ac('ORN İki');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve geç' }));
    expect(yaz).not.toHaveBeenCalled();
    expect(kutu('ORN-K1: ORN Bir birim fiyat').getAttribute('aria-invalid')).toBe('true');
    expect(within(cubuk()).getByText('ORN Bir: Değer eksi olamaz.')).toBeTruthy();
  });

  it('5270: giriş açıkken karar onaylanırsa ya da talep iptal edilirse kayıt düğmeleri kapanır, neden çubukta yazar, yazılanlar durur, Vazgeç çalışır', () => {
    const teklifler = [teklif('q1', 'f1', { k1: 10, k2: 5 }), teklif('q2', 'f2', { k1: 12, k2: 6 })];
    const onay = { id: 'a1', decision: 'approved', by: 'u', name: 'ORN Onaylayan', at: 1, note: '' };
    const karar = (approvals: unknown[]) => ({ mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals }) as unknown as PurchaseRequest['award'];
    const guncelle = (ek: Partial<PurchaseRequest>) => { yenilendi(iki({ quotes: teklifler, ...ek })); };
    const dugme = (ad: string) => within(cubuk()).getByRole('button', { name: ad }) as HTMLButtonElement;
    for (const [ek, ileti] of [
      [{ status: 'approval', award: karar([onay]) }, TEKLIF_KILIDI.onayli], [{ status: 'ordered', award: karar([onay]) }, TEKLIF_KILIDI.sipariste], [{ status: 'cancelled' }, TEKLIF_KILIDI.iptal],
    ] as [Partial<PurchaseRequest>, string][]) {
      kur(iki({ status: 'eval', quotes: teklifler }));
      ciz(<UstEkran />);
      ac('ORN Bir');
      expect(dugme('Kademe ve alternatif').disabled).toBe(false);
      guncelle(ek);
      expect([dugme('Kademe ve alternatif').disabled, dugme('Teklifi kaydet').disabled]).toEqual([true, true]);
      guncelle({ status: 'eval' });
      yazKutu('ORN-K1: ORN Bir birim fiyat', '99');
      expect(dugme('Teklifi kaydet').disabled).toBe(false);
      guncelle(ek);
      expect(within(cubuk()).getByText(ileti)).toBeTruthy();
      expect([dugme('Teklifi kaydet').disabled, dugme("PDF'ten oku").disabled, kutu('ORN-K1: ORN Bir birim fiyat').value]).toEqual([true, true, '99']);
      kaydet();
      expect(yaz).not.toHaveBeenCalled();
      fireEvent.click(dugme('Vazgeç'));
      fireEvent.click(dugme('Kaydetmeden kapat'));
      expect(screen.queryByRole('region', { name: 'Teklif girişi' })).toBeNull();
      cleanup();
    }
    // Onay bekleyen kararda ve seçilmeyen teklifte giriş kaydedilir.
    for (const [firma, ek] of [['ORN Bir', { award: karar([]) }], ['ORN İki', { award: karar([onay]) }]] as const) {
      kur(iki({ status: 'eval', quotes: teklifler }));
      ciz(<UstEkran />);
      ac(firma);
      yazKutu(`ORN-K1: ${firma} birim fiyat`, '99');
      guncelle({ status: 'approval', ...ek });
      expect(dugme('Teklifi kaydet').disabled, firma).toBe(false);
      cleanup();
    }
  });

  it('5270: "Kaydedilmemiş teklif" penceresi açıkken teklif kilitlenirse "Kaydet ve geç" kapanır', () => {
    const teklifler = [teklif('q1', 'f1', { k1: 10, k2: 5 }), teklif('q2', 'f2', { k1: 12, k2: 6 })];
    kur(iki({ status: 'eval', quotes: teklifler }));
    ciz(<UstEkran />);
    ac('ORN Bir');
    yazKutu('ORN-K1: ORN Bir birim fiyat', '99');
    ac('ORN İki');
    const gec = () => within(screen.getByRole('dialog', { name: 'Kaydedilmemiş teklif' })).getByRole('button', { name: 'Kaydet ve geç' }) as HTMLButtonElement;
    expect(gec().disabled).toBe(false);
    yenilendi(iki({ status: 'cancelled', quotes: teklifler }));
    expect(gec().disabled).toBe(true);
  });

  it('5130: girişte öteki işlemler kapalı, tablo yerinde: tedarikçi ekle, kaldır, e-posta basılmaz; Kalem kalem uyarır', () => {
    const ileti = vi.spyOn(ui, 'toast').mockImplementation(() => undefined);
    kur(iki());
    ciz();
    ac('ORN Bir');
    for (const ad of ['Tedarikçi ekle', 'Kayıtsız tedarikçi teklifi gir', 'ORN İki kaldır', 'ORN İki teklif isteme e-postası']) expect((screen.getByRole('button', { name: ad }) as HTMLButtonElement).disabled, ad).toBe(true);
    expect((screen.getByRole('button', { name: 'ORN İki teklif gir' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Kalem kalem' }));
    expect(ileti).toHaveBeenCalledWith('Önce teklifi kaydedin ya da vazgeçin.');
    expect(kutu('ORN-K1: ORN Bir birim fiyat')).toBeTruthy();
  });

  it('termin iki tabandan sayılır, ikisi de açıklamalı: tablo bugün sipariş verilirse, giriş teklif tarihinden (dar ekran etiketi dahil)', () => {
    kur(talep({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10 })] }));
    ciz();
    expect(screen.getAllByText('bugün sipariş verilirse').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Teslim tarihi (bugün sipariş verilirse)').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklifini düzenle' }));
    expect(satiri('Teslim tarihi')[0]!.textContent).toContain('teklif tarihinden');
    expect(satiri('Teslim tarihi')[1]!.textContent).not.toContain('teklif tarihinden');
    expect(screen.getAllByText('bugün sipariş verilirse').length).toBeGreaterThan(0);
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
    // 4551: düzenleme paneli kâğıdın yanında; Yazdır / PDF hemen görünür ("Formu göster" geçişi yok).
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
    // 4551: düzenleme paneli kâğıdın yanında; Yazdır / PDF hemen görünür ("Formu göster" geçişi yok).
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
    // 4551: düzenleme paneli kâğıdın yanında; Yazdır / PDF hemen görünür ("Formu göster" geçişi yok).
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

  it('Test bakışı 10: yalnız eklenmiş (sorulmamış) firmada da teklif girişi açılır', () => {
    kur(eklenmis());
    ciz();
    // 4451: giriş firma başınadır (toplu Teklifleri gir kalktı).
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklif gir' }));
    expect(screen.getByRole('region', { name: 'Teklif girişi' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'ORN-K1: ORN Bir birim fiyat' })).toBeTruthy();
  });
});

// 4451 (kullanıcı 13.12): tedarikçi başına düğmeler, kaldır, proforma, kapalı ayrıntılar, kalem kalem görünüm (Test bakışı T1-T15).
describe('TeklifToplama tedarikçi düğmeleri ve görünümler (4451)', () => {
  const uc = (ek: Partial<PurchaseRequest> = {}) => talep({
    status: 'eval',
    items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 3, unit: 'kg' }],
    rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2099-01-01' }, { supplierId: 'f3', sentAt: null, dueDate: '2099-01-01' }],
    quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), teklif('q2', 'f2', { k1: 12, k2: 18 })],
    ...ek,
  });
  let ekler: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    ekler = vi.spyOn(backend, 'teklifEkleri').mockResolvedValue([]);
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    vi.spyOn(transport, 'write').mockImplementation(() => undefined);
    yukleme.dosyaYukle.mockReset();
  });
  const kur3 = (r: PurchaseRequest) => { kur(r); S.suppliers = { ...S.suppliers, f3: { id: 'f3', name: 'ORN Üç' } as Supplier }; bump(); };

  it('T1, T3: her tedarikçide Teklif gir/Düzenle, Proforma ekle, Kaldır; tablo başında tek Tedarikçi ekle, yazılı Teklifleri gir yok', () => {
    kur3(uc());
    ciz();
    expect(screen.getAllByRole('button', { name: 'Tedarikçi ekle' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Teklifleri gir' })).toBeNull();
    for (const f of ['ORN Bir', 'ORN İki']) {
      expect(screen.getByRole('button', { name: `${f} teklifini düzenle` })).toBeTruthy();
      expect(screen.getByRole('button', { name: `${f} proforma ekle` })).toBeTruthy();
      expect(screen.getByRole('button', { name: `${f} kaldır` })).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'ORN Üç teklif gir' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tedarikçi ekle' }));
    expect(screen.getByRole('dialog', { name: /Tedarikçi ekle/ })).toBeTruthy();
  });

  // 4512 a: teklifsiz tedarikçide de Proforma ekle görünür; proforma teklife bağlandığı için Teklif gir açılır, dosya seçilmez.
  it('4512: teklifsiz tedarikçide Proforma ekle Teklif gir\'i açar ve önce teklifin kaydedilmesini söyler; yükleme yok', () => {
    const ileti = vi.spyOn(ui, 'toast').mockImplementation(() => undefined);
    kur3(uc());
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Üç proforma ekle' }));
    expect(ileti).toHaveBeenCalledWith('Önce teklifi kaydedin; proforma teklife eklenir.');
    expect(screen.getByRole('region', { name: 'Teklif girişi' })).toBeTruthy();
    expect(yukleme.dosyaYukle).not.toHaveBeenCalled();
  });

  it('T5: teklifsiz tedarikçi onaysız kalkar (istek gider, geri alınabilir); teklifli onay ister, istek ve teklif birlikte gider', () => {
    kur3(uc());
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Üç kaldır' }));
    expect(screen.queryByRole('dialog', { name: 'Tedarikçiyi kaldır' })).toBeNull();
    expect(S.requests.t1!.rfqs.map((x) => x.supplierId)).toEqual(['f1', 'f2']);
    expect(S.requests.t1!.quotes).toHaveLength(2);
    expect(S.requests.t1!.log.at(-1)?.t).toBe('ORN Üç tablodan kaldırıldı');
    yenile();
    fireEvent.click(screen.getByRole('button', { name: 'ORN İki kaldır' }));
    const onay = screen.getByRole('dialog', { name: 'Tedarikçiyi kaldır' });
    expect(onay.textContent).toContain('girilmiş teklifi de silinir');
    expect(S.requests.t1!.quotes).toHaveLength(2);
    fireEvent.click(within(onay).getByRole('button', { name: 'Kaldır' }));
    expect(S.requests.t1!.rfqs.map((x) => x.supplierId)).toEqual(['f1']);
    expect(S.requests.t1!.quotes!.map((q) => q.id)).toEqual(['q1']);
    expect(S.requests.t1!.log.at(-1)?.t).toBe('ORN İki tablodan kaldırıldı (teklifiyle)');
  });

  it('T5: kararda seçilmiş teklifin tedarikçisinde ve onayda Kaldır yok', () => {
    kur3(uc({ award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [] } }));
    ciz();
    expect(screen.queryByRole('button', { name: 'ORN Bir kaldır' })).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN İki kaldır' })).toBeTruthy();
    // İşlevin kendisi de seçilmiş teklifin tedarikçisini kaldırmaz (düğme gizli olsa da).
    expect(ui.tedarikciyiKaldir('t1', 'f1')).toBe(false);
    expect(S.requests.t1!.rfqs.map((x) => x.supplierId)).toEqual(['f1', 'f2', 'f3']);
    cleanup();
    kur3(uc({ status: 'approval', award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [] } }));
    ciz();
    expect(screen.queryByRole('button', { name: /kaldır|proforma ekle|Tedarikçi ekle/ })).toBeNull();
  });

  // jsdom'un File'ında arrayBuffer yok; tarayıcıdaki gibi içerik verilir.
  const dosya = (ad: string) => Object.assign(new File(['%PDF-1.4'], ad, { type: 'application/pdf' }), { arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
  it('T4: proforma yüklenip teklife eklenir, Diğer ayrıntılar > Proforma yeniden okunur; yükleme hatası iletiyle, ek yazılmaz', async () => {
    const bagla = vi.spyOn(backend, 'teklifEkiBagla').mockResolvedValue([{ ozet: 'b'.repeat(64), ad: 'ORN-proforma.pdf', boyut: 10, zaman: '2026-12-08T09:00:00Z' }]);
    const ileti = vi.spyOn(ui, 'toast').mockImplementation(() => undefined);
    yukleme.dosyaYukle.mockResolvedValue('b'.repeat(64));
    kur3(uc());
    const { container } = ciz();
    fireEvent.click(screen.getByRole('button', { name: /^Diğer ayrıntılar/ }));
    const kutu = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.click(screen.getByRole('button', { name: 'ORN İki proforma ekle' }));
    ekler.mockResolvedValue([{ ozet: 'b'.repeat(64), ad: 'ORN-proforma.pdf', boyut: 10, zaman: '2026-12-08T09:00:00Z' }]);
    fireEvent.change(kutu, { target: { files: [dosya('ORN-proforma.pdf')] } });
    await vi.waitFor(() => { expect(bagla).toHaveBeenCalledTimes(1); });
    expect(bagla.mock.calls[0]!.slice(0, 2)).toEqual(['t1', 'q2']);
    expect(bagla.mock.calls[0]![3]).toEqual({ ozet: 'b'.repeat(64), dosyaAdi: 'ORN-proforma.pdf' });
    expect(ileti).toHaveBeenCalledWith('Proforma teklife eklendi');
    expect((await screen.findAllByRole('link', { name: 'ORN-proforma.pdf' })).length).toBeGreaterThan(0);
    yukleme.dosyaYukle.mockRejectedValue(new DosyaHatasi('Dosya 20 MB sınırını aşıyor.'));
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir proforma ekle' }));
    fireEvent.change(kutu, { target: { files: [dosya('ORN-buyuk.pdf')] } });
    await vi.waitFor(() => { expect(ileti).toHaveBeenCalledWith('Dosya 20 MB sınırını aşıyor.'); });
    expect(bagla).toHaveBeenCalledTimes(1);
  });

  it('T6, T7: fiyat görmeyen yazar Teklif gir, Düzenle ve Proforma görmez, Kaldır ve Tedarikçi ekle görür; yazamayan yalnız Form', () => {
    setFiyatKilidi(true);
    kur3(uc());
    ciz();
    expect(screen.queryByRole('button', { name: /teklif gir|teklifini düzenle|proforma ekle/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN Üç kaldır' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tedarikçi ekle' })).toBeTruthy();
    cleanup();
    setFiyatKilidi(false);
    yetki.yazar = false;
    S.istekFormu = ISTEK_FORMU;
    kur3(uc());
    ciz();
    expect(screen.queryByRole('button', { name: /teklif gir|teklifini düzenle|proforma ekle|kaldır|Tedarikçi ekle|e-postası/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN Bir teklif talep formu' })).toBeTruthy();
  });

  it('T8: Diğer ayrıntılar kapalı gelir, sayısı yazılı; açılınca gizli satırlar görünür, açık kalması yeniden çizimde sürer', () => {
    kur3(uc());
    ciz();
    const dugme = screen.getByRole('button', { name: /^Diğer ayrıntılar \(\d+\)$/ });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    expect(within(tablo()).queryByText('Net bugünkü maliyet')).toBeNull();
    for (const ad of ['Birim fiyat', 'Toplam', 'Teslim süresi', 'Teslim tarihi', 'Teslim şekli', 'Vade']) expect(within(tablo()).getAllByText(ad).length).toBeGreaterThan(0);
    fireEvent.click(dugme);
    expect(within(tablo()).getAllByText('Net bugünkü maliyet').length).toBeGreaterThan(0);
    expect(within(tablo()).getAllByText('Proforma').length).toBeGreaterThan(0);
    yenile();
    expect(screen.getByRole('button', { name: /^Diğer ayrıntılar/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('T9: kalem kalem görünümde tedarikçiler alt alta; teklifsiz "Sorulmadı", en iyi işaretli, Seç iki görünümde aynı karar', () => {
    kur3(uc());
    ciz();
    fireEvent.click(screen.getByRole('tab', { name: 'Kalem kalem' }));
    const kk = screen.getByRole('table', { name: 'Kalem kalem karşılaştırma' });
    expect(screen.queryByRole('table', { name: 'Teklif tablosu' })).toBeNull();
    expect(within(kk).getAllByText('ORN-K1').length).toBeGreaterThan(0);
    expect(within(kk).getAllByText('Sorulmadı').length).toBe(2);
    expect(within(kk).getAllByText(AVANTAJ).length).toBeGreaterThan(0);
    fireEvent.click(within(kk).getByRole('button', { name: 'ORN-K2: ORN İki teklifini seç' }));
    expect(karar.seciliTeklif(S.requests.t1!, 'k2')).toBe('q2');
    yenile();
    fireEvent.click(screen.getByRole('tab', { name: 'Tedarikçiler yan yana' }));
    expect(screen.getByRole('button', { name: 'ORN-K2: ORN İki teklifini seç' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('4544 D2: kalem kalem tablosu yedi sütun; teslim süresi ve tarihi, vade ve teslim şekli birer sütunda; tedarikçi solda yapışık', () => {
    kur3(uc());
    ciz();
    fireEvent.click(screen.getByRole('tab', { name: 'Kalem kalem' }));
    const kk = screen.getByRole('table', { name: 'Kalem kalem karşılaştırma' });
    const basliklar = within(kk).getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(basliklar).toEqual(['Tedarikçi', 'Birim fiyat', 'Bugünkü birim maliyet', 'Toplam', 'Teslim', 'Vade ve teslim şekli', 'Seçim']);
    expect(kk.querySelector('th[data-sutun="tedarikci"]')?.classList.contains('tc-tablo-sabit-sol')).toBe(true);
    // İki şart aynı hücrede alt alta: hücre iki parça taşır.
    const hucre = kk.querySelector('tbody td[data-sutun="kosul"] .sa-tt-kk-ikili');
    expect(hucre?.children.length).toBe(2);
  });

  // Test bakışı (4451 teslim, 20:05Z) eksikleri.
  it('Test bakışı 1: tek firma girişi yalnız o teklifi yazar ve denetler; öteki tedarikçinin (kaydedilemez hâldeki) teklifi aynı kalır', () => {
    // İkinci teklif bugünkü denetimden geçmez (eşiksiz basamak): giriş yalnız girilen tedarikçiyi denetlemeli.
    kur3(uc({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), { ...teklif('q2', 'f2', { k1: 12, k2: 18 }), tiers: { k1: [{ min: 0, price: 5 }] } }] }));
    const q2 = structuredClone(S.requests.t1!.quotes!.find((q) => q.id === 'q2'));
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklifini düzenle' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'ORN-K1: ORN Bir birim fiyat' }), { target: { value: '11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi kaydet' }));
    expect(transport.write).toHaveBeenCalledTimes(1);
    expect(S.requests.t1!.quotes!.find((q) => q.id === 'q1')?.prices.k1).toBe(11);
    expect(S.requests.t1!.quotes!.find((q) => q.id === 'q2')).toEqual(q2);
    expect(S.requests.t1!.log.at(-1)?.t).not.toContain('ORN İki');
  });

  it('Test bakışı 2: Kalem kalem seçimi oturum boyunca kalır', () => {
    kur3(uc());
    ciz();
    fireEvent.click(screen.getByRole('tab', { name: 'Kalem kalem' }));
    yenile();
    expect(screen.getByRole('table', { name: 'Kalem kalem karşılaştırma' })).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Teklif tablosu' })).toBeNull();
  });

  it('Test bakışı 3: kalem kalem tablosunda fiyat, toplam ve ana şart sütunları', () => {
    kur3(uc());
    ciz();
    fireEvent.click(screen.getByRole('tab', { name: 'Kalem kalem' }));
    const kk = screen.getByRole('table', { name: 'Kalem kalem karşılaştırma' });
    expect([...kk.querySelectorAll('thead th')].map((x) => x.textContent)).toEqual(['Tedarikçi', 'Birim fiyat', 'Bugünkü birim maliyet', 'Toplam', 'Teslim', 'Vade ve teslim şekli', 'Seçim']);
  });

  it('Test bakışı 6: "Kademe ve alternatif" yalnız değişiklik yokken; değişince kaydedilmemiş fiyat kaybolmasın diye kalkar', () => {
    kur3(uc());
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklifini düzenle' }));
    expect(screen.getByRole('button', { name: 'Kademe ve alternatif' })).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'ORN-K1: ORN Bir birim fiyat' }), { target: { value: '11' } });
    expect(screen.queryByRole('button', { name: 'Kademe ve alternatif' })).toBeNull();
  });

  it('Test bakışı 7: yeni teklif "eklendi", var olan "güncellendi" der', () => {
    const ileti = vi.spyOn(ui, 'toast').mockImplementation(() => undefined);
    kur3(uc());
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Üç teklif gir' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'ORN-K1: ORN Üç birim fiyat' }), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi kaydet' }));
    expect(ileti).toHaveBeenLastCalledWith('ORN Üç teklifi eklendi.');
    yenile();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklifini düzenle' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'ORN-K1: ORN Bir birim fiyat' }), { target: { value: '11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi kaydet' }));
    expect(ileti).toHaveBeenLastCalledWith('ORN Bir teklifi güncellendi.');
  });
});

// 4510: karşılaştırma para birimi köşedeki düğmeden; ilk fiyat tedarikçinin para birimi ve birimiyle; bugünkü birim maliyet satırı;
// avantaj etiketleri tedarikçi satırında; seçilen tedarikçinin kalem hücreleri işaretli.
describe('TeklifToplama karşılaştırma para birimi ve avantajlar (4510)', () => {
  const kurlu = () => {
    S.settings = { ...DEFAULT_SETTINGS, currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: 3 }, EUR: { rate: 40, monthly: 1 }, USD: { rate: null, monthly: 1 } } };
    bump();
  };
  const iki = () => talep({ status: 'eval', quotes: [{ ...teklif('q1', 'f1', { k1: 10 }), currency: 'EUR', fxRate: 40, payDays: 60 }, { ...teklif('q2', 'f2', { k1: 380 }), leadDays: 5 }] });

  it('ilk fiyat teklifin para biriminde; varsayılan karşılaştırma TL; EUR seçilince TL teklif EUR karşılığıyla, kursuz USD seçilemez', () => {
    kur(iki()); kurlu();
    ciz();
    expect(satiri('Birim fiyat')[0]!.textContent).toMatch(/^10,00 €/);
    expect(satiri('Birim fiyat')[0]!.textContent).toContain('≈ 400,00 ₺');
    expect(satiri('Birim fiyat')[1]!.textContent).not.toContain('≈');
    fireEvent.click(screen.getByRole('button', { name: 'Karşılaştırma para birimi' }));
    expect(screen.getByRole('menuitem', { name: /USD/ }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('menuitem', { name: /EUR/ }));
    expect(satiri('Birim fiyat')[0]!.textContent).not.toContain('≈');
    expect(satiri('Birim fiyat')[1]!.textContent).toContain('≈ 9,50 €');
    expect(tabloOturumu.hedef).toBe('EUR');
  });

  it('bugünkü birim maliyet vade ve faizle; en düşüğü etiketli; faiz yoksa vadenin katılmadığı yazılır', () => {
    kur(iki()); kurlu();
    ciz();
    const [eur, tl] = satiri('Bugünkü birim maliyet');
    // 400 TL, 60 gün vade, aylık %1 faiz: bugünkü değeri 400'ün altında; TL teklif peşin 380.
    expect(eur!.textContent).toContain('60 gün vade');
    expect(tl!.textContent).toContain('380,00 ₺');
    expect(tl!.textContent).toContain('peşin');
    const say = (t: string) => Number(t.replace(/[^\d,]/g, '').replace(',', '.'));
    expect(say(eur!.textContent!.split('₺')[0]!)).toBeLessThan(400);
    S.settings = { ...DEFAULT_SETTINGS, currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: 3 }, EUR: { rate: 40, monthly: null } } };
    bump(); cleanup(); ciz();
    expect(satiri('Bugünkü birim maliyet')[0]!.textContent).toContain('vade katılmadı');
  });

  it('seçili para biriminin kuru silinirse TL\'ye dönülür; fiyat görmeyen hesapta para birimi düğmesi yok', () => {
    kur(iki()); kurlu();
    tabloOturumu.hedef = 'EUR';
    ciz();
    expect(screen.getByRole('button', { name: 'Karşılaştırma para birimi' }).textContent).toContain('Karşılaştır: EUR');
    S.settings = { ...DEFAULT_SETTINGS, currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: 3 }, EUR: { rate: null, monthly: 1 } } };
    bump(); cleanup(); ciz();
    expect(screen.getByRole('button', { name: 'Karşılaştırma para birimi' }).textContent).toContain('Karşılaştır: TL');
    cleanup();
    setFiyatKilidi(true);
    ciz();
    expect(screen.queryByRole('button', { name: 'Karşılaştırma para birimi' })).toBeNull();
  });

  it('tedarikçi satırında avantaj etiketleri; seçilen tedarikçinin kalem hücresi işaretli', () => {
    kur(iki()); kurlu();
    karar.kalemiAta(S.requests.t1!, 'k1', 'q2');
    ciz();
    const firma = within(tablo()).getAllByRole('row')[1]!;
    expect(within(firma).getByText('En kısa termin')).toBeTruthy();
    expect(within(firma).getByText('En uzun vade')).toBeTruthy();
    expect(satiri('Birim fiyat')[1]!.querySelector('[data-secili]')).not.toBeNull();
    expect(satiri('Birim fiyat')[0]!.querySelector('[data-secili]')).toBeNull();
  });
});

// 4508 D5: seçimli istekte istenmeyen kalem "İstenmedi" (giriş kapalı, seçilemez); Kalemleri düzenle; gönderilmiş isteğe eklenen kalem.
describe('TeklifToplama kalem bazlı istek (4508 D5)', () => {
  const iki = (ek: Partial<PurchaseRequest> = {}) => talep({
    items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 3, unit: 'kg' }],
    rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01', items: ['k1'] }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2099-01-01' }],
    ...ek,
  });
  let yaz: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.spyOn(backend, 'teklifEkleri').mockResolvedValue([]);
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
  });

  it('istenmeyen kalem hücresi "İstenmedi", fiyat yok sayılmaz; firma başlığında "1/2 kalem istendi"; seçim düğmesi yok', () => {
    kur(iki({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10 }), teklif('q2', 'f2', { k1: 12, k2: 5 })] }));
    ciz();
    expect(satiri('Birim fiyat', 1)[0]!.textContent).toBe('İstenmedi');
    expect(satiri('Birim fiyat', 1)[1]!.textContent).toContain('5,00');
    expect(screen.getByText('1/2 kalem istendi')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'ORN-K2: ORN Bir teklifini seç' })).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN-K1: ORN Bir teklifini seç' })).toBeTruthy();
  });

  it('teklif girişinde istenmeyen kalemin kutusu yok ("İstenmedi"); istenen kaleme fiyat yazılır', () => {
    kur(iki());
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir teklif gir' }));
    expect(screen.queryByRole('textbox', { name: 'ORN-K2: ORN Bir birim fiyat' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'ORN-K1: ORN Bir birim fiyat' })).toBeTruthy();
    expect(screen.getAllByText('İstenmedi').length).toBeGreaterThan(0);
  });

  it('Kalemleri düzenle: teklifi gelmiş kalem kapalı ve çıkarılamaz; eklenen kalem kayda yansır; gönderilmiş istekte yeniden gönderim notu', () => {
    const duzenle = vi.spyOn(ui, 'istekKalemleriniYaz');
    kur(iki({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10 })] }));
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir kalemlerini düzenle' }));
    const p = screen.getByRole('dialog', { name: 'Kalemleri düzenle · ORN Bir' });
    const k1 = within(p).getByRole('checkbox', { name: '1. ORN-K1' }) as HTMLInputElement;
    expect([k1.checked, k1.disabled]).toEqual([true, true]);
    expect(within(p).getByText('Teklifi var; çıkarılamaz')).toBeTruthy();
    expect(within(p).getByText(/eklediğiniz kalem için formu ya da e-postayı yeniden gönderin/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('checkbox', { name: '2. ORN-K2' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kalemleri kaydet' }));
    expect(duzenle).toHaveBeenCalledWith('t1', 'f1', ['k1', 'k2']);
    expect(yaz).toHaveBeenCalledTimes(1);
    expect(S.requests.t1!.rfqs.find((x) => x.supplierId === 'f1')!.items).toEqual(['k1', 'k2']);
  });

  it('"Yeniden gönderilecek" rozeti; form yeniden verilince kayıt kalemleriGonderildi taşır, gönderim tarihi değişmez, rozet kalkar', () => {
    kur(iki({ rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01', items: ['k1', 'k2'], yenidenGonderilecek: true }] }));
    ciz();
    expect(screen.getByText('Yeniden gönderilecek')).toBeTruthy();
    ui.teklifIstendiIsaretle('t1', 'f1', 'form');
    const x = S.requests.t1!.rfqs[0]!;
    expect([x.sentAt, x.kalemleriGonderildi, x.yenidenGonderilecek]).toEqual(['2026-12-01', true, undefined]);
    expect(yaz).toHaveBeenCalledTimes(1);
  });

  it('istekKalemleriniYaz: eski (bütün kalemler) istekte hepsi seçiliyse kayıt yok; boş seçim reddedilir', () => {
    kur(iki());
    expect(ui.istekKalemleriniYaz('t1', 'f2', ['k2', 'k1'])).toBe(true);
    expect(ui.istekKalemleriniYaz('t1', 'f2', [])).toBe(false);
    expect(yaz).not.toHaveBeenCalled();
    expect(S.requests.t1!.rfqs.find((x) => x.supplierId === 'f2')!.items).toBeUndefined();
  });
});

describe('TeklifToplama kayıtlı olmayan tedarikçi (4532)', () => {
  let yaz: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.spyOn(backend, 'teklifEkleri').mockResolvedValue([]);
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
  });
  // Tedarikçi sütunlarının başlıkları (tablonun başlık satırı).
  const basliklar = () => [...tablo().querySelectorAll('thead th')].map((x) => x.textContent ?? '');
  const sutunSayisi = (ad: RegExp) => basliklar().filter((x) => ad.test(x)).length;
  const kayitsiz = (id: string, ad: string, fiyat: number): Quote => ({ ...teklif(id, '', { k1: fiyat }), supplierName: ad });
  const adSor = (ad: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Kayıtsız tedarikçi teklifi gir' }));
    const p = screen.getByRole('dialog', { name: 'Kayıtlı olmayan tedarikçi teklifi' });
    fireEvent.change(within(p).getByRole('textbox', { name: /Tedarikçi adı/ }), { target: { value: ad } });
    return p;
  };

  it('adla açılan sütunda fiyat girilir, teklif firmasız ve adıyla kaydedilir; sütun "Kayıtlı değil" ile kalır', () => {
    kur(talep());
    ciz();
    fireEvent.click(within(adSor('ORN Serbest Atölye')).getByRole('button', { name: 'Teklif gir' }));
    expect(sutunSayisi(/ORN Serbest Atölye/)).toBe(1);
    fireEvent.change(screen.getByRole('textbox', { name: 'ORN-K1: ORN Serbest Atölye birim fiyat' }), { target: { value: '7' } });
    fireEvent.click(within(screen.getByRole('region', { name: 'Teklif girişi' })).getByRole('button', { name: 'Teklifi kaydet' }));
    expect(yaz).toHaveBeenCalledTimes(1);
    const q = S.requests.t1!.quotes!.find((x) => x.supplierName === 'ORN Serbest Atölye')!;
    expect([q.supplierId, q.prices]).toEqual(['', { k1: 7 }]);
    yenile();
    expect(sutunSayisi(/ORN Serbest Atölye/)).toBe(1);
    expect(within(tablo()).getByText('Kayıtlı değil')).toBeTruthy();
    // Kayıtsız tedarikçiye firma formu ve e-postası yoktur (firma kaydı yok); düzenleme açılır.
    expect(screen.queryByRole('button', { name: 'ORN Serbest Atölye teklif talep formu' })).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN Serbest Atölye teklifini düzenle' })).toBeTruthy();
  });

  it('iki ayrı adlı kayıtsız teklif iki sütundur; aynı ad (büyük/küçük harf) tek sütun; düzenlemede ad korunur', () => {
    kur(talep({ status: 'eval', quotes: [kayitsiz('q1', 'ORN Bir Usta', 10), kayitsiz('q2', 'ORN Öteki Usta', 12)] }));
    ciz();
    expect(sutunSayisi(/ORN Bir Usta/)).toBe(1);
    expect(sutunSayisi(/ORN Öteki Usta/)).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'ORN Öteki Usta teklifini düzenle' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'ORN-K1: ORN Öteki Usta birim fiyat' }), { target: { value: '11' } });
    fireEvent.click(within(screen.getByRole('region', { name: 'Teklif girişi' })).getByRole('button', { name: 'Teklifi kaydet' }));
    const q2 = S.requests.t1!.quotes!.find((x) => x.id === 'q2')!;
    expect([q2.supplierId, q2.supplierName, q2.prices.k1]).toEqual(['', 'ORN Öteki Usta', 11]);
    expect(S.requests.t1!.quotes!.find((x) => x.id === 'q1')!.prices.k1).toBe(10);
    cleanup();
    kur(talep({ status: 'eval', quotes: [kayitsiz('q1', 'ORN Bir Usta', 10), kayitsiz('q3', 'orn bir usta', 9)] }));
    ciz();
    expect(sutunSayisi(/ORN Bir Usta/i)).toBe(1);
  });

  it('4538: uzun unvan sütun başlığında kısalır (şirket türü düşer, kalan uzunsa "…"); tam ad tedarikçi hücresinin ipucunda; kısa ad olduğu gibi', () => {
    const uzun = 'ORN UZUN ADLI METAL KAPLAMA BOYA İMALAT TAŞIMACILIK SANAYİ TİCARET LİMİTED ŞİRKETİ';
    kur(talep({ status: 'eval', quotes: [kayitsiz('q1', uzun, 10), kayitsiz('q2', 'ORN Bir Usta', 12)] }));
    ciz();
    expect(basliklar()).toContain('ORN UZUN ADLI METAL KAPLAMA BOYA İMALAT…');
    expect(basliklar().some((x) => x.includes('LİMİTED'))).toBe(false);
    expect(basliklar()).toContain('ORN Bir Usta');
    expect(tablo().querySelector(`.sa-tt-firmahucre[title="${uzun}"]`)).not.toBeNull();
    expect(tablo().querySelectorAll('.sa-tt-firmahucre[title]')).toHaveLength(1);
  });

  it('kayıtlı firmanın adı yazılırsa giriş açılmaz, listeden eklemesi söylenir; vazgeçilen yeni sütun tablodan kalkar', () => {
    kur(talep());
    ciz();
    const p = adSor('orn bir');
    expect(within(p).getByText(/ORN Bir kayıtlı/)).toBeTruthy();
    expect((within(p).getByRole('button', { name: 'Teklif gir' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(p).getByRole('textbox', { name: /Tedarikçi adı/ }), { target: { value: 'ORN Geçici' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Teklif gir' }));
    expect(sutunSayisi(/ORN Geçici/)).toBe(1);
    fireEvent.click(within(screen.getByRole('region', { name: 'Teklif girişi' })).getByRole('button', { name: 'Vazgeç' }));
    expect(sutunSayisi(/ORN Geçici/)).toBe(0);
    expect(yaz).not.toHaveBeenCalled();
  });

  it('kayıtsız tedarikçiyi kaldırmak yalnız onun teklifini siler', () => {
    kur(talep({ status: 'eval', quotes: [kayitsiz('q1', 'ORN Bir Usta', 10), teklif('q2', 'f1', { k1: 11 })] }));
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Bir Usta kaldır' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Tedarikçiyi kaldır' })).getByRole('button', { name: 'Kaldır' }));
    expect(S.requests.t1!.quotes!.map((q) => q.id)).toEqual(['q2']);
  });

  it('onayda ve yazamayanda kayıtsız tedarikçi düğmesi yok', () => {
    kur(talep({ status: 'approval' }));
    ciz();
    expect(screen.queryByRole('button', { name: 'Kayıtsız tedarikçi teklifi gir' })).toBeNull();
    cleanup();
    yetki.yazar = false;
    kur(talep());
    ciz();
    expect(screen.queryByRole('button', { name: 'Kayıtsız tedarikçi teklifi gir' })).toBeNull();
  });
});
