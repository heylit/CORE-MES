import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { csvIndir } from '../veri/csv.ts';
import { grupOgeleri, Tablo, tabloCsvSatirlari, type Sutun, type TabloAraci } from './Tablo.tsx';
import { tabloTercihleriniSifirla } from '../veri/tablo-tercihi.ts';
import { useIzgaraListesi } from './izgara-listesi.ts';

vi.mock('../veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

interface Satir { no: number; ad: string; tutar: number | null }
const SUTUNLAR: readonly Sutun<Satir>[] = [
  { anahtar: 'ad', baslik: 'Ad', hucre: (s) => s.ad },
  { anahtar: 'tutar', baslik: 'Tutar', hucre: (s) => (s.tutar === null ? null : <b>{s.tutar} TL</b>), csv: (s) => s.tutar },
  { anahtar: 'islem', baslik: 'İşlem', hucre: () => <button type="button">Aç</button>, csv: false },
];
const KIRA: Satir = { no: 1, ad: 'Kira', tutar: 1500.5 };
const SATIRLAR: Satir[] = [KIRA, { no: 2, ad: 'Elektrik', tutar: null }];

function ac(arac?: TabloAraci<Satir>, satirlar: readonly Satir[] = SATIRLAR) {
  render(<Tablo etiket="Gider" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(s) => s.no} arac={arac} />);
}

afterEach(() => { cleanup(); vi.mocked(csvIndir).mockClear(); });

describe('Tablo araç çubuğu', () => {
  it('araç verilmezse çubuk çizilmez; var olan kullanım değişmez', () => {
    ac();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByTitle('Tablo seçenekleri')).toBeNull();
    expect(screen.getByRole('table', { name: 'Gider' })).toBeTruthy();
  });

  it('sol içerik çubuğun başında; görünüm ve CSV tek "Tablo seçenekleri" menüsünde, ayrı düğme yok (4133 B)', () => {
    const { container } = render(
      <Tablo etiket="Gider" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no}
        arac={{ sol: <span data-testid="sol">2 gider</span>, csv: { ad: 'gider' }, gorunum: { anahtar: 'test-sol' } }} />,
    );
    const arac = container.querySelector('.tc-tablo-arac')!;
    expect(arac.firstElementChild?.textContent).toBe('2 gider');
    expect(arac.contains(screen.getByTitle('Tablo seçenekleri'))).toBe(true);
    expect(arac.querySelectorAll(':scope > button, :scope > * > button').length).toBe(0);
    expect(screen.queryByRole('button', { name: /^(CSV|CSV indir|Görünüm)$/ })).toBeNull();
  });

  it('4424: Görünümü kaydet Tablo seçenekleri menüsünün ilk öğesi, araç satırında ayrı düğme yok; basınca menü kapanır', () => {
    const kaydet = vi.fn();
    const { container } = render(
      <Tablo etiket="Gider" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no}
        arac={{ csv: { ad: 'gider' }, gorunum: { anahtar: 'test-kaydet' }, gorunumKaydet: kaydet }} />,
    );
    const ozet = screen.getByTitle('Tablo seçenekleri');
    const kok = ozet.closest('details')!;
    const arac = container.querySelector('.tc-tablo-arac')!;
    expect(arac.querySelectorAll(':scope > button, :scope > * > button').length).toBe(0);
    kok.open = true;
    fireEvent(kok, new Event('toggle'));
    const panel = screen.getByRole('group', { name: 'Tablo seçenekleri' });
    const ilk = within(panel).getAllByRole('button')[0];
    expect(ilk?.textContent).toBe('Görünümü kaydet');
    expect(screen.getAllByRole('button', { name: 'Görünümü kaydet' })).toEqual([ilk]);
    fireEvent.click(ilk!);
    expect(kaydet).toHaveBeenCalledTimes(1);
    expect(kok.open).toBe(false);
  });

  it('5047: ilkGizli sütun kapalı gelir, menüden açılıp kapanır ve seçim kalır; tablonun görünüm seçimi yoksa sütun açıktır', () => {
    const sutunlar: Sutun<Satir>[] = [SUTUNLAR[0]!, { anahtar: 'onaylayan', baslik: 'Onaylayan', ilkGizli: true, hucre: () => 'ORN Kişi' }];
    const ciz = (arac?: TabloAraci<Satir>) => render(<Tablo etiket="Gider" sutunlar={sutunlar} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} arac={arac} />);
    const arac = { gorunum: { anahtar: 'test-ilk-gizli' } };
    const baslik = () => screen.queryByRole('columnheader', { name: /Onaylayan/ });
    ciz(arac);
    expect(baslik()).toBeNull();
    const kutu = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Onaylayan', hidden: true });
    expect(kutu().checked).toBe(false);
    fireEvent.click(kutu());
    expect(baslik()).not.toBeNull();
    cleanup();
    ciz(arac);
    expect(baslik()).not.toBeNull();
    fireEvent.click(kutu());
    expect(baslik()).toBeNull();
    cleanup();
    ciz();
    expect(baslik()).not.toBeNull();
  });

  it('4424: gorunumKaydet tek başına da menüyü açar; verilmeyince menüde Görünümü kaydet yok', () => {
    ac({ gorunumKaydet: vi.fn() });
    expect(screen.getByTitle('Tablo seçenekleri')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Görünümü kaydet' })).toBeTruthy();
    cleanup();
    ac({ csv: { ad: 'gider' }, gorunum: { anahtar: 'test-yok' } });
    expect(screen.queryByRole('button', { name: 'Görünümü kaydet' })).toBeNull();
  });

  it('4714: topluSec menüde "Toplu seç" öğesidir, basınca menü kapanır; verilmeyince yoktur', () => {
    const toplu = vi.fn();
    ac({ topluSec: toplu });
    const kok = screen.getByTitle('Tablo seçenekleri').closest('details')!;
    kok.open = true;
    fireEvent(kok, new Event('toggle'));
    fireEvent.click(screen.getByRole('button', { name: 'Toplu seç' }));
    expect(toplu).toHaveBeenCalledTimes(1);
    expect(kok.open).toBe(false);
    cleanup();
    ac({ csv: { ad: 'gider' } });
    expect(screen.queryByRole('button', { name: 'Toplu seç' })).toBeNull();
  });

  it("5363: topluSecYeri 'arac' iken düğme menü açılmadan araç satırındadır, menüde yinelenmez; tek araç oysa menü hiç açılmaz", () => {
    const toplu = vi.fn();
    ac({ topluSec: toplu, topluSecYeri: 'arac', csv: { ad: 'gider' } });
    const dugmeler = screen.getAllByRole('button', { name: 'Toplu seç', hidden: true });
    expect(dugmeler).toHaveLength(1);
    expect(dugmeler[0]!.closest('details')).toBeNull();
    // Telefonda yazısı gizlenir; adı ve ipucu düğmenin kendisindedir.
    expect([dugmeler[0]!.getAttribute('aria-label'), dugmeler[0]!.title]).toEqual(['Toplu seç', 'Toplu seç']);
    fireEvent.click(dugmeler[0]!);
    expect(toplu).toHaveBeenCalledTimes(1);
    expect(dugmeler[0]!.getAttribute('aria-pressed')).toBe('false');
    cleanup();
    ac({ topluSec: toplu, topluSecYeri: 'arac', topluSecAcik: true });
    expect(screen.getByRole('button', { name: 'Toplu seç', hidden: true }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByTitle('Tablo seçenekleri')).toBeNull();
    cleanup();
    ac({ topluSec: toplu });
    expect(screen.getByRole('button', { name: 'Toplu seç', hidden: true }).closest('details')).not.toBeNull();
  });

  it('Tablo seçenekleri açılır açılmaz basılan Esc de menüyü kapatır', () => {
    ac({ csv: { ad: 'gider' } });
    const ozet = screen.getByTitle('Tablo seçenekleri');
    const kok = ozet.closest('details')!;
    kok.open = true;
    fireEvent.keyDown(ozet, { key: 'Escape' });
    expect(kok.open).toBe(false);
  });

  it('arama kutusu değeri ekrana bildirir', () => {
    const degistir = vi.fn();
    ac({ arama: { deger: '', degistir, etiket: 'Giderde ara' } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Giderde ara' }), { target: { value: 'kira' } });
    expect(degistir).toHaveBeenCalledWith('kira');
  });

  it('süzgeç çipleri seçili olanı işaretler ve seçimi bildirir', () => {
    const sec = vi.fn();
    ac({ suzgec: { etiket: 'Tür', secili: '', sec, secenekler: [{ deger: '', baslik: 'Tümü' }, { deger: 'gider', baslik: 'Gider' }] } });
    const grup = screen.getByRole('group', { name: 'Tür' });
    expect(grup.querySelector('[aria-pressed="true"]')?.textContent).toBe('Tümü');
    fireEvent.click(screen.getByRole('button', { name: 'Gider' }));
    expect(sec).toHaveBeenCalledWith('gider');
  });

  it('boş listede de araç çubuğu kalır: arama geri alınabilir; CSV düğmesi pasiftir', () => {
    ac({ arama: { deger: 'yok', degistir: vi.fn() }, csv: { ad: 'gider' } }, []);
    expect(screen.getByRole('searchbox')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'CSV dışa aktar' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('CSV düğmesi görünen satırları başlıklarıyla aktarır; eylem sütunu girmez', () => {
    ac({ csv: { ad: 'gider' } });
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    expect(csvIndir).toHaveBeenCalledWith('gider', ['Ad', 'Tutar'], [['Kira', 1500.5], ['Elektrik', null]]);
  });

  it('CSV için ayrı satır listesi verilirse onu aktarır', () => {
    ac({ csv: { ad: 'gider', satirlar: [KIRA] } });
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    expect(csvIndir).toHaveBeenCalledWith('gider', ['Ad', 'Tutar'], [['Kira', 1500.5]]);
  });
});

describe('tabloCsvSatirlari', () => {
  it('csv işlevi varsa onu, yoksa metin ya da sayı hücreyi alır; öğe hücre boş kalır; false sütun atlanır', () => {
    const sutunlar: Sutun<Satir>[] = [
      { anahtar: 'no', baslik: 'No', hucre: (s) => s.no },
      { anahtar: 'ad', baslik: 'Ad', hucre: (s) => <i>{s.ad}</i> },
      ...SUTUNLAR.slice(1),
    ];
    expect(tabloCsvSatirlari(sutunlar, SATIRLAR)).toEqual({
      basliklar: ['No', 'Ad', 'Tutar'],
      satirlar: [[1, null, 1500.5], [2, null, null]],
    });
  });
});

// 2633 a: yapışık başlığın yatay kesmesi (tablo.css) yalnız ölçen ortak kaba uygulanır; sınıfı elle kullanan kap işaretsizdir ve kayar.
describe('Tablo kabı ölçen işareti', () => {
  it('satırlı ve iskelet kabı data-olcer taşır', () => {
    ac();
    expect(screen.getByRole('table', { name: 'Gider' }).closest('.tc-tablo-kap')?.hasAttribute('data-olcer')).toBe(true);
    cleanup();
    render(<Tablo etiket="Gider" sutunlar={SUTUNLAR} satirlar={[]} satirAnahtari={(s) => s.no} yukleniyor />);
    expect(document.querySelector('.tc-tablo-kap')?.hasAttribute('data-olcer')).toBe(true);
  });
});

// Kart 2905: kayan tablo sığmasa da kart kipine geçmez; sabit sütunlar yalnız bu kipte işaretlenir.
describe('Tablo kayan kip', () => {
  const SABITLI: readonly Sutun<Satir>[] = [{ ...SUTUNLAR[0]!, sabit: 'sol' }, SUTUNLAR[1]!, { ...SUTUNLAR[2]!, sabit: 'sag' }];
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('sığmayan kayan tablo tablo kalır, kabı ölçülmez ve kaydırma işareti taşır', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 300);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => 1200);
    render(<Tablo etiket="Gider" kip="kaydir" sutunlar={SABITLI} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    const kap = screen.getByRole('table', { name: 'Gider' }).closest('.tc-tablo-kap')!;
    expect(kap.hasAttribute('data-kip')).toBe(false);
    expect(kap.hasAttribute('data-kaydir')).toBe(true);
    expect(kap.hasAttribute('data-olcer')).toBe(false);
  });

  it('sabit sütunun başlığı ve hücreleri sol ya da sağ işareti alır; ortadaki almaz', () => {
    render(<Tablo etiket="Gider" kip="kaydir" sutunlar={SABITLI} satirlar={[KIRA]} satirAnahtari={(s) => s.no} />);
    const [ad, tutar, islem] = screen.getAllByRole('cell');
    expect(ad?.classList.contains('tc-tablo-sabit-sol')).toBe(true);
    expect(tutar?.className ?? '').not.toContain('tc-tablo-sabit');
    expect(islem?.classList.contains('tc-tablo-sabit-sag')).toBe(true);
    expect(screen.getByRole('columnheader', { name: 'Ad' }).classList.contains('tc-tablo-sabit-sol')).toBe(true);
  });

  it('uyarlanan tabloda sabit işareti yok sayılır', () => {
    render(<Tablo etiket="Gider" sutunlar={SABITLI} satirlar={[KIRA]} satirAnahtari={(s) => s.no} />);
    expect(document.querySelector('.tc-tablo-sabit-sol, .tc-tablo-sabit-sag')).toBeNull();
    expect(document.querySelector('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(false);
  });
});

// Kart 2938: tek satır listelerde uzun yazı kesilir; tam metin ipucunda kalır.
describe('Tablo kesilen sütun', () => {
  const KESEN: readonly Sutun<Satir>[] = [
    { ...SUTUNLAR[0]!, sabit: 'sol', kes: true },
    { anahtar: 'not', baslik: 'Not', kes: true, csv: (s) => `Not ${s.ad}`, hucre: (s) => <strong>{s.ad}</strong> },
  ];

  it('kayan tabloda kesilen hücre ipucunda yazının tamamını taşır; yazı değilse CSV değerini', () => {
    render(<Tablo etiket="Gider" kip="kaydir" sutunlar={KESEN} satirlar={[KIRA]} satirAnahtari={(s) => s.no} />);
    const kesilen = document.querySelectorAll('.tc-tablo-kes');
    expect(kesilen).toHaveLength(2);
    expect(kesilen[0]?.getAttribute('title')).toBe('Kira');
    expect(kesilen[1]?.getAttribute('title')).toBe('Not Kira');
  });

  it('uyarlanan tabloda kesme işareti yok sayılır', () => {
    render(<Tablo etiket="Gider" sutunlar={KESEN} satirlar={[KIRA]} satirAnahtari={(s) => s.no} />);
    expect(document.querySelector('.tc-tablo-kes')).toBeNull();
  });

  it('boş hücre kesilmez, "—" ve gizli "Girilmemiş" yazar', () => {
    render(<Tablo etiket="Gider" kip="kaydir" sutunlar={[{ anahtar: 'b', baslik: 'Boş', kes: true, hucre: () => null }]} satirlar={[KIRA]} satirAnahtari={(s) => s.no} />);
    expect(document.querySelector('.tc-tablo-kes')).toBeNull();
    expect(screen.getByText('Girilmemiş')).toBeTruthy();
  });
});

describe('Tablo grupları (3284)', () => {
  interface G { no: number; ad: string; tur: string; kat: string }
  const GS: readonly Sutun<G>[] = [{ anahtar: 'ad', baslik: 'Ad', hucre: (s) => s.ad }];
  const VERI: G[] = [
    { no: 1, ad: 'ORN-A', tur: 'hm', kat: 'metal' },
    { no: 2, ad: 'ORN-B', tur: 'sf', kat: 'takim' },
    { no: 3, ad: 'ORN-C', tur: 'hm', kat: 'plastik' },
    { no: 4, ad: 'ORN-D', tur: 'hm', kat: 'metal' },
  ];
  const yol = (s: G) => [s.tur, s.kat];

  it('grup sırası ilk görünüş sırasıdır; aynı gruptaki satırlar bir araya gelir', () => {
    const o = grupOgeleri(VERI, yol).map((x) => (x.tur === 'grup' ? `g:${x.yol.join('/')}:${String(x.satirlar.length)}` : x.satir.ad));
    expect(o).toEqual(['g:hm:3', 'g:hm/metal:2', 'ORN-A', 'ORN-D', 'g:hm/plastik:1', 'ORN-C', 'g:sf:1', 'g:sf/takim:1', 'ORN-B']);
  });

  it('boş yol grupsuz satırdır', () => {
    expect(grupOgeleri([VERI[0]!], () => [])).toEqual([{ tur: 'satir', satir: VERI[0] }]);
  });

  it('grup verilmezse başlık satırı çizilmez', () => {
    render(<Tablo etiket="Liste" sutunlar={GS} satirlar={VERI} satirAnahtari={(s) => s.no} />);
    expect(screen.queryAllByRole('button', { expanded: true })).toHaveLength(0);
    expect(screen.getAllByRole('row')).toHaveLength(5);
  });

  it('başlık sayıyı yazar; katlanınca alt satırlar gizlenir, açılınca döner', () => {
    render(
      <Tablo
        etiket="Liste" sutunlar={GS} satirlar={VERI} satirAnahtari={(s) => s.no}
        grup={{ yol, baslik: (y) => `T ${y.join('/')}`, sayi: (y) => (y.length === 1 && y[0] === 'hm' ? 30 : 1) }}
      />,
    );
    const hm = screen.getByRole('button', { name: /T hm 30/ });
    expect(hm.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(hm);
    expect(hm.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('ORN-A')).toBeNull();
    expect(screen.queryByRole('button', { name: /T hm\/metal/ })).toBeNull();
    expect(screen.getByText('ORN-B')).toBeTruthy();
    fireEvent.click(hm);
    expect(screen.getByText('ORN-A')).toBeTruthy();
  });

  it('alt grup tek başına katlanır; sayı verilmezse satır sayısı yazılır', () => {
    render(<Tablo etiket="Liste" sutunlar={GS} satirlar={VERI} satirAnahtari={(s) => s.no} grup={{ yol, baslik: (y) => `T ${y.join('/')}` }} />);
    fireEvent.click(screen.getByRole('button', { name: /T hm\/metal 2/ }));
    expect(screen.queryByText('ORN-A')).toBeNull();
    expect(screen.getByText('ORN-C')).toBeTruthy();
  });

  it('başlığın önündeki denetim grubun satırlarını alır', () => {
    const on = vi.fn(() => <span>on</span>);
    render(<Tablo etiket="Liste" sutunlar={GS} satirlar={VERI} satirAnahtari={(s) => s.no} grup={{ yol: (s) => [s.tur], baslik: (y) => y[0], on }} />);
    expect(on).toHaveBeenCalledWith(['hm'], [VERI[0], VERI[2], VERI[3]]);
  });
});

describe('Tablo standardı (3748)', () => {
  afterEach(() => { cleanup(); tabloTercihleriniSifirla(); localStorage.clear(); });
  interface K { no: number; ad: string; kalite: string | null; olcu: string | null }
  const S3748: readonly Sutun<K>[] = [
    { anahtar: 'ad', baslik: 'Kalem', hucre: (k) => k.ad },
    { anahtar: 'kalite', baslik: 'Kalite', hucre: (k) => k.kalite, bossaGizle: true },
    { anahtar: 'olcu', baslik: 'Ölçü', hucre: (k) => k.olcu, bossaGizle: true },
  ];
  const L: K[] = [{ no: 1, ad: 'ORN-MIL-20', kalite: null, olcu: 'Ø20' }, { no: 2, ad: 'ORN-PUL-8', kalite: '', olcu: null }];
  const ciz = (arac?: TabloAraci<K>) => render(<Tablo etiket="Kalemler" sutunlar={S3748} satirlar={L} satirAnahtari={(k) => k.no} arac={arac} />);
  const basliklar = () => screen.getAllByRole('columnheader').map((h) => h.textContent);

  it('bütün satırlarda boş olan sütun çizilmez; bir satırda dolu olan kalır', () => {
    ciz();
    expect(basliklar()).toEqual(['Kalem', 'Ölçü']);
  });

  it('gizlenen sütun CSV\'de kalır', () => {
    ciz({ csv: { ad: 'kalem' } });
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    expect(vi.mocked(csvIndir).mock.lastCall?.[1]).toEqual(['Kalem', 'Kalite', 'Ölçü']);
  });

  it('Görünüm menüsünde sütun gizlenir ve tabloya göre saklanır; ilk sütun listede yok', () => {
    ciz({ gorunum: { anahtar: 'deneme-kalem' } });
    fireEvent.click(screen.getByTitle('Tablo seçenekleri'));
    expect(screen.queryByRole('checkbox', { name: 'Kalem' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ölçü' }));
    expect(basliklar()).toEqual(['Kalem']);
    expect(localStorage.getItem('tmi:tablo:sutun:deneme-kalem')).toBe('olcu');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ölçü' }));
    expect(basliklar()).toEqual(['Kalem', 'Ölçü']);
  });

  it('satır aralığı seçimi kabın işaretine yazılır ve saklanır', () => {
    const { container } = ciz({ gorunum: { anahtar: 'deneme-kalem' } });
    expect(container.querySelector('.tc-tablo-kap')?.hasAttribute('data-yogunluk')).toBe(false);
    fireEvent.click(screen.getByTitle('Tablo seçenekleri'));
    fireEvent.click(screen.getByRole('radio', { name: 'Yoğun' }));
    expect(container.querySelector('.tc-tablo-kap')?.getAttribute('data-yogunluk')).toBe('yogun');
    expect(localStorage.getItem('tmi:tablo:yogunluk')).toBe('yogun');
  });

  it('gorunum verilmeyen tabloda Tablo seçenekleri yalnız CSV taşır', () => {
    ciz({ csv: { ad: 'kalem' } });
    expect(screen.getByTitle('Tablo seçenekleri')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'CSV dışa aktar' })).toBeTruthy();
    expect(screen.queryByText('Satır aralığı')).toBeNull();
    expect(screen.queryByText('Sütunlar')).toBeNull();
  });
});

describe('Açılır satır ve gruplama seçimi (3797)', () => {
  afterEach(() => { cleanup(); tabloTercihleriniSifirla(); localStorage.clear(); });
  interface T { no: string; durum: string; kalemler: string[] }
  const SUT: readonly Sutun<T>[] = [{ anahtar: 'no', baslik: 'No', hucre: (t) => t.no }, { anahtar: 'durum', baslik: 'Durum', hucre: (t) => t.durum }];
  const L: T[] = [
    { no: 'ORN-1', durum: 'Onayda', kalemler: ['ORN-MIL-20'] },
    { no: 'ORN-2', durum: 'Satın almada', kalemler: [] },
    { no: 'ORN-3', durum: 'Onayda', kalemler: ['ORN-PUL-8'] },
  ];
  const ayrinti = (t: T) => (t.kalemler.length ? <ul>{t.kalemler.map((k) => <li key={k}>{k}</li>)}</ul> : null);
  const GRUPLAR = [{ anahtar: 'durum', baslik: 'Durum', yol: (t: T) => [t.durum] }];
  const ciz = (arac?: TabloAraci<T>) => render(<Tablo etiket="Talepler" sutunlar={SUT} satirlar={L} satirAnahtari={(t) => t.no} ayrinti={ayrinti} arac={arac} />);

  it('ilk sütun JSX ise aç düğmesinin adı CSV değerinden, CSV de yoksa satır anahtarından kurulur (Arayüz S2)', () => {
    const jsx: Sutun<T>[] = [{ anahtar: 'no', baslik: 'No', hucre: (t) => <b>{t.no}</b>, csv: (t) => `${t.no} csv` }, ...SUT.slice(1)];
    const { rerender } = render(<Tablo etiket="Talepler" sutunlar={jsx} satirlar={L} satirAnahtari={(t) => t.no} ayrinti={ayrinti} />);
    expect(screen.getByRole('button', { name: 'Aç: ORN-1 csv' })).toBeTruthy();
    const csvsiz: Sutun<T>[] = [{ anahtar: 'no', baslik: 'No', hucre: (t) => <b>{t.no}</b> }, ...SUT.slice(1)];
    rerender(<Tablo etiket="Talepler" sutunlar={csvsiz} satirlar={L} satirAnahtari={(t) => `k-${t.no}`} ayrinti={ayrinti} />);
    expect(screen.getByRole('button', { name: 'Aç: k-ORN-1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /object/ })).toBeNull();
  });

  it('ok düğmesi satırın altındaki ayrıntıyı açar ve kapatır; ayrıntısı olmayan satırda ok yok', () => {
    ciz();
    expect(screen.queryByText('ORN-MIL-20')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Aç: ORN-2' })).toBeNull();
    const ok = screen.getByRole('button', { name: 'Aç: ORN-1' });
    fireEvent.click(ok);
    expect(screen.getByText('ORN-MIL-20')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kapat: ORN-1' }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Kapat: ORN-1' }));
    expect(screen.queryByText('ORN-MIL-20')).toBeNull();
  });

  it('satıra basmak açar; satırdaki düğmeye basmak açmaz', () => {
    const { container } = ciz();
    fireEvent.click(screen.getByText('ORN-3'));
    expect(screen.getByText('ORN-PUL-8')).toBeTruthy();
    expect(container.querySelector('tr[data-satir="ORN-3"]')?.hasAttribute('data-acik')).toBe(true);
  });

  it('Görünüm menüsünde Grupla: varsayılan grup çizilir, Yok seçilince kalkar ve seçim saklanır', () => {
    const { container } = ciz({ gorunum: { anahtar: 'deneme-talep', gruplar: GRUPLAR, varsayilanGrup: 'durum' } });
    const gruplar = () => [...container.querySelectorAll('tr.tc-tablo-grup')].map((g) => g.textContent);
    expect(gruplar()).toEqual(['Onayda2', 'Satın almada1']);
    fireEvent.click(screen.getByTitle('Tablo seçenekleri'));
    fireEvent.click(screen.getByRole('radio', { name: 'Yok' }));
    expect(gruplar()).toEqual([]);
    expect(localStorage.getItem('tmi:tablo:grup:deneme-talep')).toBe('yok');
  });

  it('gruplar verilmeyen tabloda Grupla seçimi yok', () => {
    ciz({ gorunum: { anahtar: 'deneme-talep' } });
    fireEvent.click(screen.getByTitle('Tablo seçenekleri'));
    expect(screen.queryByText('Grupla')).toBeNull();
  });
});

// 4440: alt satırlar (siparişin kalemleri) üst satırla aynı sütunlarda, aynı tabloda açılır.
describe('Alt satırlar (4440)', () => {
  afterEach(() => { cleanup(); tabloTercihleriniSifirla(); localStorage.clear(); });
  interface U { no: string; durum: string; kalemler?: U[] }
  const SUT: readonly Sutun<U>[] = [{ anahtar: 'no', baslik: 'No', hucre: (t) => t.no, sabit: 'sol' }, { anahtar: 'durum', baslik: 'Durum', hucre: (t) => t.durum }];
  const L: U[] = [
    { no: 'ORN-1', durum: 'Onayda', kalemler: [{ no: 'ORN-MIL-20', durum: '5 adet' }, { no: 'ORN-PUL-8', durum: '' }] },
    { no: 'ORN-2', durum: 'Satın almada', kalemler: [] },
  ];
  const alt = (t: U) => t.kalemler ?? null;
  const satirlar = (c: HTMLElement) => [...c.querySelectorAll('tbody tr')].map((tr) => tr.getAttribute('data-satir') ?? tr.getAttribute('data-alt-satir'));

  it('ok alt satırları üst satırın hemen altında aynı sütunlarla açar; ayrıntı yoksa ayrıntı satırı çizilmez; alt satırı olmayanda ok yok', () => {
    const { container } = render(<Tablo etiket="Siparişler" sutunlar={SUT} satirlar={L} satirAnahtari={(t) => t.no} altSatirlar={alt} kip="kaydir" />);
    expect(screen.queryByRole('button', { name: 'Aç: ORN-2' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Aç: ORN-1' }));
    expect(satirlar(container)).toEqual(['ORN-1', 'ORN-1/ORN-MIL-20', 'ORN-1/ORN-PUL-8', 'ORN-2']);
    expect(container.querySelector('tr.tc-tablo-ayrinti')).toBeNull();
    const altTr = container.querySelector('tr[data-alt-satir="ORN-1/ORN-PUL-8"]');
    expect(altTr?.getAttribute('data-ust-satir')).toBe('ORN-1');
    expect([...(altTr?.children ?? [])].map((td) => td.className)).toEqual(['tc-tablo-ac', 'tc-tablo-sabit-sol', '']);
    expect(altTr?.textContent).toBe('ORN-PUL-8');
    expect(altTr?.querySelector('.tc-tablo-yok')).toBeNull();
    const ok = screen.getByRole('button', { name: 'Kapat: ORN-1' });
    expect(ok.getAttribute('aria-controls')?.split(' ').every((id) => container.ownerDocument.getElementById(id))).toBe(true);
    fireEvent.click(ok);
    expect(satirlar(container)).toEqual(['ORN-1', 'ORN-2']);
  });

  it('ayrıntı da verilince tek ok ikisini birlikte açar: önce alt satırlar, sonra ayrıntı', () => {
    const { container } = render(<Tablo etiket="Siparişler" sutunlar={SUT} satirlar={L} satirAnahtari={(t) => t.no} altSatirlar={alt}
      ayrinti={(t) => (t.no === 'ORN-1' ? <p>Not: ORN acil</p> : null)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aç: ORN-1' }));
    expect([...container.querySelectorAll('tbody tr')].map((tr) => tr.getAttribute('data-alt-satir') ?? tr.className)).toEqual(
      ['tc-tablo-secilir', 'ORN-1/ORN-MIL-20', 'ORN-1/ORN-PUL-8', 'tc-tablo-ayrinti', '']);
  });

  it('alt satır seçime ve CSV\'ye girmez; satirSec alt satırla da çağrılır', () => {
    const sec = vi.fn();
    const yap = vi.fn();
    const { container } = render(<Tablo etiket="Siparişler" sutunlar={SUT} satirlar={L} satirAnahtari={(t) => t.no} altSatirlar={alt} satirSec={sec}
      toplu={{ eylemler: [{ anahtar: 'x', baslik: 'Yazdır', simge: 'check', yap }] }} arac={{ csv: { ad: 'siparis' } }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aç: ORN-1' }));
    const altTr = container.querySelector<HTMLElement>('tr[data-alt-satir="ORN-1/ORN-MIL-20"]');
    expect(altTr?.querySelector('input')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tümünü seç' }));
    expect(screen.getByText('2 seçili')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yazdır' }));
    expect(yap.mock.calls[0]?.[0].map((u: U) => u.no)).toEqual(['ORN-1', 'ORN-2']);
    if (altTr) fireEvent.click(altTr);
    expect(sec).toHaveBeenLastCalledWith(L[0]?.kalemler?.[0]);
    fireEvent.click(screen.getByTitle('Tablo seçenekleri'));
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    expect(vi.mocked(csvIndir).mock.calls.at(-1)?.[2]).toEqual([['ORN-1', 'Onayda'], ['ORN-2', 'Satın almada']]);
  });

  it('gruplamada alt satırlar üst satırın altında kalır', () => {
    const { container } = render(<Tablo etiket="Siparişler" sutunlar={SUT} satirlar={[...L].reverse()} satirAnahtari={(t) => t.no} altSatirlar={alt}
      grup={{ yol: (t) => [t.durum], baslik: (y) => y[0] ?? '' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aç: ORN-1' }));
    expect([...container.querySelectorAll('tbody tr')].map((tr) => tr.getAttribute('data-satir') ?? tr.getAttribute('data-alt-satir') ?? tr.textContent)).toEqual(
      ['Satın almada1', 'ORN-2', 'Onayda1', 'ORN-1', 'ORN-1/ORN-MIL-20', 'ORN-1/ORN-PUL-8']);
  });
});

// 4284 D3: etkin süzgeç çipleri ve telefondaki süzgeç penceresi; kanca değer listesini açar.
interface Parca { no: number; ad: string; tur: string }
const PARCA_SUTUNLARI: readonly Sutun<Parca>[] = [
  { anahtar: 'ad', baslik: 'Ad', hucre: (s) => s.ad },
  { anahtar: 'tur', baslik: 'Tür', hucre: (s) => s.tur },
  { anahtar: 'islem', baslik: 'İşlem', hucre: () => '-', csv: false },
];
const PARCALAR: Parca[] = [
  { no: 1, ad: 'ORN-Mil', tur: 'Mamul' }, { no: 2, ad: 'ORN-Pim', tur: 'Hammadde' },
  { no: 3, ad: 'ORN-Somun', tur: 'Yarı mamul' }, { no: 4, ad: 'ORN-Vida', tur: 'Sarf' },
];
function Suzgecli({ kip = 'kaydir' }: { kip?: 'kaydir' | 'kayit' }) {
  const l = useIzgaraListesi({ anahtar: 'deneme-cip', sutunlar: PARCA_SUTUNLARI, satirlar: PARCALAR, degerListesi: true });
  return (
    <Tablo etiket="Parçalar" sutunlar={PARCA_SUTUNLARI} satirlar={l.satirlar} satirAnahtari={(s) => s.no} kip={kip} izgara={l.izgara}
      arac={{ sol: <span>{l.satirlar.length} parça</span> }} bosMesaj="Eşleşen parça yok" />
  );
}
const cipGrubu = () => screen.queryByRole('group', { name: 'Etkin sütun süzgeçleri' });
const sayac = () => screen.getByText(/ parça$/).textContent;

describe('4284 etkin süzgeç çipleri (T9)', () => {
  it('çip sütun adını ve süzgeci yazar; çipe basınca metin ve seçim birlikte kalkar; ikiden çok çipte Tümünü temizle', () => {
    render(<Suzgecli />);
    expect(cipGrubu()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tür sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tür süzgeci' }), { target: { value: 'mamul' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /^Yarı mamul/ }));
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Tür süzgeci' }), { key: 'Escape' });
    expect(sayac()).toBe('1 parça');
    const cip = within(cipGrubu()!).getByRole('button', { name: /^Tür süzgecini kaldır/ });
    expect(cip.getAttribute('title')).toBe('Tür: "mamul" · Hammadde, Mamul +1');
    expect(within(cipGrubu()!).queryByRole('button', { name: 'Tümünü temizle' }), 'tek çipte yok').toBeNull();
    fireEvent.click(cip);
    expect(cipGrubu()).toBeNull();
    expect(sayac(), 'metin ve seçim birlikte kalktı').toBe('4 parça');

    fireEvent.click(screen.getByRole('button', { name: 'Ad sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ad süzgeci' }), { target: { value: 'i' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Ad süzgeci' }), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Tür sütunu' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^Tümü/ }));
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Tür süzgeci' }), { key: 'Escape' });
    expect(within(cipGrubu()!).getAllByRole('button', { name: /süzgecini kaldır/ }).map((d) => d.getAttribute('title'))).toEqual(['Ad: "i"', 'Tür: hiçbiri']);
    fireEvent.click(within(cipGrubu()!).getByRole('button', { name: 'Tümünü temizle' }));
    expect(cipGrubu()).toBeNull();
    expect(sayac()).toBe('4 parça');
  });
});

describe('4284 telefonda süzgeç penceresi (T10)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('başlık yokken araç satırında Süzgeç düğmesi; pencerede seçim, Sonuçları göster sonrası "Süzgeç (1)" ve çip; Tümünü temizle', () => {
    // Telefon genişliği; hareket azaltılmış: pencere çıkış canlandırması beklemeden kapanır.
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)' || q === '(prefers-reduced-motion: reduce)', media: q }));
    render(<Suzgecli kip="kayit" />);
    expect(screen.queryByRole('button', { name: 'Tür sütunu' }), 'kart kipinde başlık menüsü yok').toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeç' }));
    const pencere = screen.getByRole('dialog', { name: 'Sütun süzgeçleri' });
    expect([...pencere.querySelectorAll('summary')].map((x) => x.textContent), 'yalnız süzülebilir sütunlar').toEqual(['Ad', 'Tür']);
    fireEvent.click(within(pencere).getByRole('checkbox', { name: /^Sarf/ }));
    expect(within(pencere).getByRole('button', { name: 'Tümünü temizle' })).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sonuçları göster' }));
    expect(screen.queryByRole('dialog', { name: 'Sütun süzgeçleri' })).toBeNull();
    expect(sayac()).toBe('3 parça');
    expect(screen.getByRole('button', { name: 'Süzgeç (1)' })).toBeTruthy();
    expect(within(cipGrubu()!).getByRole('button', { name: /^Tür süzgecini kaldır/ }).getAttribute('title')).toBe('Tür: Hammadde, Mamul +1');
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeç (1)' }));
    fireEvent.change(within(screen.getByRole('dialog', { name: 'Sütun süzgeçleri' })).getByRole('searchbox', { name: 'Ad süzgeci' }), { target: { value: 'orn' } });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Sütun süzgeçleri' })).getByRole('button', { name: 'Sonuçları göster' }));
    expect(screen.getByRole('button', { name: 'Süzgeç (2)' }), 'sayı etkin sütun sayısıdır').toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeç (2)' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Sütun süzgeçleri' })).getByRole('button', { name: 'Tümünü temizle' }));
    expect(sayac()).toBe('4 parça');
    expect(screen.getByRole('button', { name: 'Süzgeç' })).toBeTruthy();
  });

  it('geniş ekranda başlık menüsü varken Süzgeç düğmesi çıkmaz', () => {
    render(<Suzgecli />);
    expect(screen.queryByRole('button', { name: /^Süzgeç/ })).toBeNull();
  });
});

describe('4678 açık satırı ekran tutar, satırın üstünde içerik', () => {
  it('açık satır verilen kümeden çizilir, ok anahtarı ekrana bildirir; tablo kendisi açmaz', () => {
    const degistir = vi.fn();
    const ciz = (acik: string[]) => (
      <Tablo etiket="Gider" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no}
        ayrinti={(s) => <p>Ayrıntı {s.ad}</p>} acikSatir={{ acik: new Set(acik), degistir }} />
    );
    const { rerender } = render(ciz(['2']));
    expect(screen.getByText('Ayrıntı Elektrik')).toBeTruthy();
    expect(screen.queryByText('Ayrıntı Kira')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Aç: Kira' }));
    expect(degistir).toHaveBeenCalledWith('1');
    expect(screen.queryByText('Ayrıntı Kira'), 'ekran kümeyi değiştirmeden açılmaz').toBeNull();
    rerender(ciz(['1']));
    expect(screen.getByText('Ayrıntı Kira')).toBeTruthy();
    expect(screen.queryByText('Ayrıntı Elektrik')).toBeNull();
  });

  it('satirOncesi içeriği satırın hemen üstünde tam genişliktedir; null dönen satırda çizilmez', () => {
    const { container } = render(<Tablo etiket="Gider" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no}
      satirOncesi={(s) => (s.no === 2 ? <button type="button">Buraya ekle</button> : null)} />);
    const satirlar = [...container.querySelectorAll('tbody tr')];
    expect(satirlar.map((tr) => tr.getAttribute('data-satir') ?? tr.className)).toEqual(['1', 'tc-tablo-once', '2']);
    expect(satirlar[1]?.querySelector('td')?.colSpan).toBe(SUTUNLAR.length);
  });
});

describe('sıkışık tablo (5659)', () => {
  const sutunlar: Sutun<{ id: number; ad: string }>[] = [{ anahtar: 'ad', baslik: 'Planlanan başlangıç', hucre: (s) => s.ad }, { anahtar: 'id', baslik: 'No', hucre: (s) => s.id }];
  const ciz = (sikisik?: boolean) => render(<Tablo etiket="Deneme" kip="kaydir" sutunlar={sutunlar} satirlar={[{ id: 1, ad: 'ORN' }]} satirAnahtari={(s) => s.id} {...(sikisik === undefined ? {} : { sikisik })} />);
  it('verilince yalnız ölçü işareti ve sarılan başlık gelir; sütunlar ve adları aynı kalır; verilmeyen tablo değişmez', () => {
    const duz = ciz();
    expect(duz.container.querySelector('[data-sikisik], .tc-tablo-baslik-yazi')).toBeNull();
    const adlar = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
    const once = adlar();
    duz.unmount();
    const dar = ciz(true);
    expect(dar.container.querySelector('.tc-tablo-kap')?.hasAttribute('data-sikisik')).toBe(true);
    expect(dar.container.querySelectorAll('.tc-tablo-baslik-yazi')).toHaveLength(2);
    expect(adlar()).toEqual(once);
  });
});
