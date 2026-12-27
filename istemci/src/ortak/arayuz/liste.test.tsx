import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { Sayfalama, Tablo, useIzgaraListesi, type Sutun } from './index.ts';
import type { Siralama } from '../veri/liste-durumu.ts';

const dugme = (ad: string) => screen.getByRole('button', { name: ad });
const pasifMi = (ad: string) => dugme(ad).getAttribute('aria-disabled') === 'true';
const ozet = () => within(screen.getByRole('navigation', { name: 'Sayfalar' })).getByRole('status').textContent;

describe('Sayfalama', () => {
  it('ortadaki sayfada ozeti yazar ve dort dugme de hedef sayfayi bildirir', () => {
    const degistir = vi.fn();
    render(<Sayfalama sayfa={2} sayfaBoyu={50} toplam={120} degistir={degistir} />);
    expect(ozet()).toBe('120 kayıttan 51–100');
    expect(screen.getByText('2 / 3')).toBeTruthy();
    for (const ad of ['İlk sayfa', 'Önceki sayfa', 'Sonraki sayfa', 'Son sayfa']) {
      expect(pasifMi(ad)).toBe(false);
      fireEvent.click(dugme(ad));
    }
    expect(degistir.mock.calls.map((c) => c[0] as number)).toEqual([1, 1, 3, 3]);
  });

  it('4424: boy verilince sayfa boyu secimi ozetin yaninda; secim degistir ile sayi doner, verilmeyince secim yok', () => {
    const boy = vi.fn();
    render(<Sayfalama sayfa={2} sayfaBoyu={50} toplam={120} degistir={vi.fn()} boy={{ secenekler: [25, 50, 100], degistir: boy }} />);
    const secim = within(screen.getByRole('navigation', { name: 'Sayfalar' })).getByRole('combobox', { name: 'Sayfa boyu' }) as HTMLSelectElement;
    expect(secim.value).toBe('50');
    expect([...secim.options].map((o) => o.textContent)).toEqual(['25 satır', '50 satır', '100 satır']);
    fireEvent.change(secim, { target: { value: '100' } });
    expect(boy).toHaveBeenCalledWith(100);
    cleanup();
    render(<Sayfalama sayfa={2} sayfaBoyu={50} toplam={120} degistir={vi.fn()} />);
    expect(screen.queryByRole('combobox', { name: 'Sayfa boyu' })).toBeNull();
  });

  it('ilk sayfada geri, son sayfada ileri dugmeleri pasiftir ve basilinca sayfa degismez', () => {
    const degistir = vi.fn();
    const { rerender } = render(<Sayfalama sayfa={1} sayfaBoyu={50} toplam={120} degistir={degistir} />);
    expect(['İlk sayfa', 'Önceki sayfa', 'Sonraki sayfa', 'Son sayfa'].map(pasifMi)).toEqual([true, true, false, false]);
    fireEvent.click(dugme('İlk sayfa'));
    fireEvent.click(dugme('Önceki sayfa'));
    expect(degistir).not.toHaveBeenCalled();

    rerender(<Sayfalama sayfa={3} sayfaBoyu={50} toplam={120} degistir={degistir} />);
    expect(ozet()).toBe('120 kayıttan 101–120');
    expect(['İlk sayfa', 'Önceki sayfa', 'Sonraki sayfa', 'Son sayfa'].map(pasifMi)).toEqual([false, false, true, true]);
    fireEvent.click(dugme('Sonraki sayfa'));
    fireEvent.click(dugme('Son sayfa'));
    expect(degistir).not.toHaveBeenCalled();
  });

  it('sinira gelince basilan dugme odagini yitirmez', () => {
    function Ornek() {
      const [sayfa, sayfaYaz] = useState(2);
      return <Sayfalama sayfa={sayfa} sayfaBoyu={50} toplam={120} degistir={sayfaYaz} />;
    }
    render(<Ornek />);
    dugme('Sonraki sayfa').focus();
    fireEvent.click(dugme('Sonraki sayfa'));
    expect(pasifMi('Sonraki sayfa')).toBe(true);
    expect(document.activeElement).toBe(dugme('Sonraki sayfa'));
  });

  it('toplam bilinmiyorsa yalniz onceki ve sonraki vardir; eksik dolu sayfa son sayfadir', () => {
    const degistir = vi.fn();
    const { rerender } = render(<Sayfalama sayfa={2} sayfaBoyu={50} toplam={null} satirSayisi={50} degistir={degistir} />);
    expect(screen.getAllByRole('button').map((d) => d.getAttribute('aria-label'))).toEqual(['Önceki sayfa', 'Sonraki sayfa']);
    expect(ozet()).toBe('Kayıt 51–100');
    expect(screen.getByText('Sayfa 2')).toBeTruthy();
    expect(pasifMi('Sonraki sayfa')).toBe(false);
    fireEvent.click(dugme('Sonraki sayfa'));
    expect(degistir.mock.calls).toEqual([[3]]);

    rerender(<Sayfalama sayfa={2} sayfaBoyu={50} toplam={null} satirSayisi={20} degistir={degistir} />);
    expect(ozet()).toBe('Kayıt 51–70');
    expect(pasifMi('Sonraki sayfa')).toBe(true);
    expect(pasifMi('Önceki sayfa')).toBe(false);
  });

  it('sinirli toplamda ozet "10.000+" yazar; son sayfa bilinmez, gezinme satir sayisina gore', () => {
    const degistir = vi.fn();
    const { rerender } = render(<Sayfalama sayfa={3} sayfaBoyu={50} toplam={10000} toplamSinirli satirSayisi={50} degistir={degistir} />);
    expect(ozet()).toBe('10.000+ kayıttan 101–150');
    expect(screen.getAllByRole('button').map((d) => d.getAttribute('aria-label'))).toEqual(['Önceki sayfa', 'Sonraki sayfa']);
    expect(screen.getByText('Sayfa 3')).toBeTruthy();
    fireEvent.click(dugme('Sonraki sayfa'));
    expect(degistir.mock.calls).toEqual([[4]]);

    rerender(<Sayfalama sayfa={300} sayfaBoyu={50} toplam={10000} toplamSinirli satirSayisi={7} degistir={degistir} />);
    expect(ozet()).toBe('10.000+ kayıttan 14.951–14.957');
    expect(pasifMi('Sonraki sayfa')).toBe(true);

    rerender(<Sayfalama sayfa={400} sayfaBoyu={50} toplam={10000} toplamSinirli satirSayisi={0} degistir={degistir} />);
    expect(ozet()).toBe('Bu sayfada kayıt yok');
  });

  it('tek sayfada yalniz ozet yazar; kayit yoksa hic cizilmez', () => {
    const { rerender } = render(<Sayfalama sayfa={1} sayfaBoyu={50} toplam={7} degistir={() => {}} />);
    expect(ozet()).toBe('7 kayıttan 1–7');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    rerender(<Sayfalama sayfa={1} sayfaBoyu={50} toplam={0} degistir={() => {}} />);
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('gecersiz sayfa ve sayfa boyu en kucuk gecerli degere cekilir', () => {
    const { rerender } = render(<Sayfalama sayfa={0} sayfaBoyu={50} toplam={120} degistir={() => {}} />);
    expect(ozet()).toBe('120 kayıttan 1–50');
    expect(screen.getByText('1 / 3')).toBeTruthy();
    rerender(<Sayfalama sayfa={2} sayfaBoyu={0} toplam={3} degistir={() => {}} />);
    expect(ozet()).toBe('3 kayıttan 2–2');
    expect(screen.getByText('2 / 3')).toBeTruthy();
    rerender(<Sayfalama sayfa={Number.NaN} sayfaBoyu={Number.NaN} toplam={null} satirSayisi={1} degistir={() => {}} />);
    expect(ozet()).toBe('Kayıt 1–1');
  });

  it('sonuc daralip sayfa bosta kalinca onceki dugmesi son dolu sayfaya goturur', () => {
    const degistir = vi.fn();
    render(<Sayfalama sayfa={9} sayfaBoyu={50} toplam={120} degistir={degistir} />);
    expect(ozet()).toBe('120 kayıt');
    fireEvent.click(dugme('Önceki sayfa'));
    expect(degistir.mock.calls).toEqual([[3]]);
  });
});

interface Satir { no: number; ad: string; adet: number }
const SATIRLAR: Satir[] = [{ no: 1, ad: 'A', adet: 3 }, { no: 2, ad: 'B', adet: 5 }];
const SUTUNLAR: Sutun<Satir>[] = [
  { anahtar: 'ad', baslik: 'Ad', hucre: (s) => s.ad, sirala: true },
  { anahtar: 'adet', baslik: 'Adet', hucre: (s) => s.adet, sirala: true },
  { anahtar: 'no', baslik: 'No', hucre: (s) => s.no },
];
const basliklar = () => screen.getAllByRole('columnheader');
const siralar = () => basliklar().map((b) => b.getAttribute('aria-sort'));

function SiraliTablo({ bildir }: { bildir?: (s: Siralama | null) => void }) {
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  return (
    <Tablo
      etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no}
      siralama={siralama} siralamaDegistir={(s) => { siralamaYaz(s); bildir?.(s); }}
    />
  );
}

function kartKipi() {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 300);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => 600);
}

describe('Tablo: siralama ve sayfalama', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('siralanabilir basliga basinca artan, azalan, sirasiz diye doner; baska sutun artandan baslar', () => {
    const bildir = vi.fn();
    render(<SiraliTablo bildir={bildir} />);
    expect(siralar()).toEqual(['none', 'none', null]);
    expect(within(basliklar()[2] as HTMLElement).queryByRole('button')).toBeNull();

    fireEvent.click(dugme('Ad'));
    expect(siralar()).toEqual(['ascending', 'none', null]);
    fireEvent.click(dugme('Ad'));
    expect(siralar()).toEqual(['descending', 'none', null]);
    fireEvent.click(dugme('Adet'));
    expect(siralar()).toEqual(['none', 'ascending', null]);
    fireEvent.click(dugme('Adet'));
    fireEvent.click(dugme('Adet'));
    expect(siralar()).toEqual(['none', 'none', null]);
    expect(bildir.mock.calls.map((c) => c[0] as Siralama | null)).toEqual([
      { alan: 'ad', yon: 'artan' }, { alan: 'ad', yon: 'azalan' }, { alan: 'adet', yon: 'artan' }, { alan: 'adet', yon: 'azalan' }, null,
    ]);
  });

  it('satir sirasi sabit tabloda baslik dugme olmaz', () => {
    render(<Tablo etiket="Liste" sabitSira sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    expect(basliklar().map((b) => b.textContent)).toEqual(['Ad', 'Adet', 'No']);
    expect(siralar()).toEqual([null, null, null]);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('kart kipinde siralama dugmeleri kartlarin ustune tasinir, baslikta dugme kalmaz', () => {
    kartKipi();
    const bildir = vi.fn();
    render(<SiraliTablo bildir={bildir} />);
    expect((screen.getByRole('table').parentElement as HTMLElement).getAttribute('data-kip')).toBe('kart');
    const grup = screen.getByRole('group', { name: 'Sıralama' });
    expect(within(screen.getByRole('table')).queryAllByRole('button')).toHaveLength(0);
    expect(within(grup).getAllByRole('button').map((d) => d.getAttribute('aria-label'))).toEqual(['Ad: sıralı değil', 'Adet: sıralı değil']);

    fireEvent.click(within(grup).getByRole('button', { name: 'Ad: sıralı değil' }));
    expect(bildir.mock.calls).toEqual([[{ alan: 'ad', yon: 'artan' }]]);
    expect(within(grup).getByRole('button', { name: 'Ad: artan sıralı' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('sayfalama verilince tablonun altina cizilir ve kart kipinde de calisir', () => {
    kartKipi();
    const degistir = vi.fn();
    render(
      <Tablo
        etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no}
        sayfalama={{ sayfa: 1, sayfaBoyu: 2, toplam: 5, degistir }}
      />,
    );
    expect((screen.getByRole('table').parentElement as HTMLElement).getAttribute('data-kip')).toBe('kart');
    expect(ozet()).toBe('5 kayıttan 1–2');
    fireEvent.click(dugme('Sonraki sayfa'));
    expect(degistir.mock.calls).toEqual([[2]]);
  });

  // 4616: istemcide sayfalanan listede süzgeç bütün listeye uygulanır; eski sayfada kalınırsa süzgeç çalışmıyor görünür.
  it('3. sayfadayken sutun suzgeci ya da arama degisince ilk sayfaya doner; sayfa 1 iken cagri yapilmaz', () => {
    const URUNLER = Array.from({ length: 10 }, (_, i) => ({ no: i + 1, ad: i === 0 ? 'ORN-Vida' : `ORN-Mil-${String(i + 1)}`, adet: i }));
    const cagrilar: number[] = [];
    function SayfaliListe() {
      const [sayfa, sayfaYaz] = useState(3);
      const [ara, araYaz] = useState('');
      const izgara = useIzgaraListesi({ anahtar: 'liste-4616', sutunlar: SUTUNLAR, satirlar: URUNLER, arama: { deger: ara, degistir: araYaz } });
      const gorunen = izgara.satirlar.slice((sayfa - 1) * 2, sayfa * 2);
      return (
        <>
          <button type="button" onClick={() => { izgara.izgara.suzgec!.degistir('ad', 'Vida'); }}>Ad süz</button>
          <Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={gorunen} satirAnahtari={(s) => s.no} izgara={izgara.izgara}
            arac={{ arama: izgara.arama }} bosMesaj="Kayıt yok"
            sayfalama={{ sayfa, sayfaBoyu: 2, toplam: izgara.satirlar.length, degistir: (n) => { cagrilar.push(n); sayfaYaz(n); } }} />
        </>
      );
    }
    render(<SayfaliListe />);
    expect(ozet()).toBe('10 kayıttan 5–6');
    fireEvent.click(screen.getByRole('button', { name: 'Ad süz' }));
    expect(screen.getByText('ORN-Vida')).toBeTruthy();
    expect(cagrilar).toEqual([1]);
    fireEvent.click(screen.getByRole('button', { name: 'Ad süz' }));
    expect(cagrilar).toEqual([1]);
    cleanup();
    cagrilar.length = 0;
    render(<SayfaliListe />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Mil' } });
    expect(cagrilar).toEqual([1]);
    expect(ozet()).toBe('9 kayıttan 1–2');
  });

  it('toplam bilinmiyorken son sayfayi gelen satir sayisindan anlar; bos sayfada geri donulebilir', () => {
    const degistir = vi.fn();
    const ortak = { etiket: 'Liste', sutunlar: SUTUNLAR, satirAnahtari: (s: Satir) => s.no };
    const { rerender } = render(<Tablo {...ortak} satirlar={SATIRLAR} sayfalama={{ sayfa: 1, sayfaBoyu: 2, toplam: null, degistir }} />);
    expect(pasifMi('Sonraki sayfa')).toBe(false);
    rerender(<Tablo {...ortak} satirlar={SATIRLAR.slice(0, 1)} sayfalama={{ sayfa: 2, sayfaBoyu: 2, toplam: null, degistir }} />);
    expect(pasifMi('Sonraki sayfa')).toBe(true);

    rerender(<Tablo {...ortak} satirlar={[]} bosMesaj="Kayıt yok" sayfalama={{ sayfa: 3, sayfaBoyu: 2, toplam: null, degistir }} />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Kayıt yok')).toBeTruthy();
    fireEvent.click(dugme('Önceki sayfa'));
    expect(degistir.mock.calls).toEqual([[2]]);

    rerender(<Tablo {...ortak} satirlar={[]} bosMesaj="Kayıt yok" sayfalama={{ sayfa: 1, sayfaBoyu: 2, toplam: null, degistir }} />);
    expect(screen.getByText('Kayıt yok')).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('sayfa degisince liste basi ekranin ustunde kaldiysa gorunur yere alinir, gorunuyorsa kaydirilmaz', () => {
    const kaydir = vi.fn();
    const ust = { deger: -400 };
    render(
      <Tablo
        etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no}
        sayfalama={{ sayfa: 1, sayfaBoyu: 2, toplam: 5, degistir: () => {} }}
      />,
    );
    const kap = screen.getByRole('table').parentElement as HTMLElement;
    kap.scrollIntoView = kaydir;
    vi.spyOn(kap, 'getBoundingClientRect').mockImplementation(() => ({ top: ust.deger }) as DOMRect);
    fireEvent.click(dugme('Sonraki sayfa'));
    expect(kaydir).toHaveBeenCalledTimes(1);
    ust.deger = 120;
    fireEvent.click(dugme('Sonraki sayfa'));
    expect(kaydir).toHaveBeenCalledTimes(1);
  });

  it('mesgulken tablo beklendigini bildirir', () => {
    const ortak = { etiket: 'Liste', sutunlar: SUTUNLAR, satirlar: SATIRLAR, satirAnahtari: (s: Satir) => s.no };
    const { rerender } = render(<Tablo {...ortak} mesgul />);
    const kap = screen.getByRole('table').parentElement as HTMLElement;
    expect(kap.getAttribute('aria-busy')).toBe('true');
    rerender(<Tablo {...ortak} />);
    expect(kap.hasAttribute('aria-busy')).toBe(false);
  });
});

describe('Tablo: iskelet satırlar ve satır kaydırma (kart 2090, kararlar 2081-16 ve 20)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.documentElement.removeAttribute('data-etki-kapali'); });

  it('ilk yüklemede sütun başlıklarıyla iskelet çizilir; etki kapatıldıysa Yükleniyor kutusu; veri gelince satırlar', () => {
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={[]} satirAnahtari={(s) => s.no} yukleniyor />);
    expect(screen.getByRole('status').textContent).toBe('Yükleniyor');
    expect(document.querySelectorAll('.tc-iskelet')).toHaveLength(5 * SUTUNLAR.length);
    expect(screen.queryByText('Kayıt yok')).toBeNull();
    cleanup();
    document.documentElement.setAttribute('data-etki-kapali', 'tablo-iskelet');
    const { rerender } = render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={[]} satirAnahtari={(s) => s.no} yukleniyor />);
    expect(document.querySelectorAll('.tc-iskelet')).toHaveLength(0);
    expect(screen.getByText('Yükleniyor')).toBeTruthy();
    rerender(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  function kaydir(el: Element, x0: number, x1: number) {
    for (const [tur, x] of [['pointerDown', x0], ['pointerMove', x0 + (x1 - x0) / 2], ['pointerMove', x1], ['pointerUp', x1]] as const) {
      const o = createEvent[tur](el);
      Object.defineProperties(o, { clientX: { value: x }, clientY: { value: 10 }, pointerId: { value: 1 }, button: { value: 0 } });
      fireEvent(el, o);
    }
  }

  it('kart kipinde satır sola kaydırılınca eylem açılır, bırakılan tıklama satırı açmaz; eylem düğmesi işi yapar', () => {
    kartKipi();
    const sec = vi.fn();
    const yap = vi.fn();
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} satirSec={sec}
      satirEylemi={{ etiket: (s) => `${s.ad} bitir`, simge: 'check', yap }} />);
    const satir = screen.getAllByRole('row')[1] as HTMLElement;
    kaydir(satir, 200, 100);
    fireEvent.click(satir);
    expect(satir.hasAttribute('data-eylem-acik')).toBe(true);
    expect(sec).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'A bitir' }));
    expect(yap).toHaveBeenCalledWith(SATIRLAR[0]);
    expect(sec).not.toHaveBeenCalled();
    kaydir(satir, 100, 200);
    expect(satir.hasAttribute('data-eylem-acik')).toBe(false);
  });

  it('tablo kipinde ve etki kapatıldıysa satır kaymaz', () => {
    const yap = vi.fn();
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} satirEylemi={{ etiket: () => 'Bitir', simge: 'check', yap }} />);
    expect(screen.queryByRole('button', { name: 'Bitir' })).toBeNull();
    cleanup();
    kartKipi();
    document.documentElement.setAttribute('data-etki-kapali', 'satir-kaydirma');
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} satirEylemi={{ etiket: () => 'Bitir', simge: 'check', yap }} />);
    const satir = screen.getAllByRole('row')[1] as HTMLElement;
    kaydir(satir, 200, 100);
    expect(satir.hasAttribute('data-eylem-acik')).toBe(false);
  });
});

describe('Tablo: canlı vurgu ve toplu işlem (kart 2092, kararlar 2081-21 ve 24)', () => {
  afterEach(() => { document.documentElement.removeAttribute('data-etki-kapali'); });

  it('içeriği değişen satır vurgulanır; yeni nesneyle gelen aynı içerik ve ilk çizim vurgulanmaz', () => {
    const { rerender } = render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    const satirlar = () => screen.getAllByRole('row').slice(1);
    expect(satirlar().some((tr) => tr.hasAttribute('data-degisti'))).toBe(false);
    rerender(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR.map((s) => ({ ...s }))} satirAnahtari={(s) => s.no} />);
    expect(satirlar().some((tr) => tr.hasAttribute('data-degisti'))).toBe(false);
    rerender(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={[SATIRLAR[0] as Satir, { no: 2, ad: 'B', adet: 9 }]} satirAnahtari={(s) => s.no} />);
    expect(satirlar().map((tr) => tr.hasAttribute('data-degisti'))).toEqual([false, true]);
  });

  it('etki kapatıldıysa vurgu yok', () => {
    document.documentElement.setAttribute('data-etki-kapali', 'canli-vurgu');
    const { rerender } = render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    rerender(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={[SATIRLAR[0] as Satir, { no: 2, ad: 'B', adet: 9 }]} satirAnahtari={(s) => s.no} />);
    expect(screen.getAllByRole('row').some((tr) => tr.hasAttribute('data-degisti'))).toBe(false);
  });

  it('satır seçilince toplu çubuk çıkar; eylem seçili satırları alır; seçim satırı açmaz; listeden düşen satır seçimden çıkar', () => {
    const yazdir = vi.fn();
    const sec = vi.fn();
    const toplu = { eylemler: [{ anahtar: 'y', baslik: 'Yazdır', simge: 'printer' as const, yap: yazdir }] };
    const { rerender } = render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} satirSec={sec} toplu={toplu} />);
    expect(screen.queryByRole('toolbar')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seç: A' }));
    expect(sec).not.toHaveBeenCalled();
    expect(within(screen.getByRole('toolbar', { name: 'Liste: toplu işlem' })).getByRole('status').textContent).toBe('1 seçili');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tümünü seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yazdır' }));
    expect(yazdir).toHaveBeenCalledWith(SATIRLAR);
    rerender(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={[SATIRLAR[1] as Satir]} satirAnahtari={(s) => s.no} satirSec={sec} toplu={toplu} />);
    expect(screen.getByRole('status').textContent).toBe('1 seçili');
    fireEvent.click(screen.getByRole('button', { name: 'Seçimi kaldır' }));
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('secilmez: nedeni olan satırın kutusu kapalıdır, basınca neden ekrana gider; Tümünü seç onu atlar; sonradan seçilmez olan satır seçimden düşer', () => {
    const yazdir = vi.fn();
    const bildir = vi.fn();
    const tablo = (neden: (s: Satir) => string | null) => <Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no}
      toplu={{ eylemler: [{ anahtar: 'y', baslik: 'Yazdır', simge: 'printer', yap: yazdir }], secilmez: { neden, bildir } }} />;
    const kutu = (ad: string) => screen.getByRole<HTMLInputElement>('checkbox', { name: ad });
    const { rerender } = render(tablo((s) => (s.no === 2 ? 'Kapandı' : null)));
    expect([kutu('Seç: A'), kutu('Seç: B. Kapandı')].map((x) => x.getAttribute('aria-disabled'))).toEqual([null, 'true']);
    fireEvent.click(kutu('Seç: B. Kapandı'));
    expect(bildir.mock.calls).toEqual([[SATIRLAR[1], 'Kapandı']]);
    expect([kutu('Seç: B. Kapandı').checked, screen.queryByRole('toolbar')]).toEqual([false, null]);
    expect(kutu('Seç: B. Kapandı').closest('td')?.title).toBe('Kapandı');
    fireEvent.click(kutu('Tümünü seç'));
    expect([kutu('Tümünü seç').checked, kutu('Tümünü seç').indeterminate, screen.getByRole('status').textContent]).toEqual([true, false, '1 seçili']);
    fireEvent.click(screen.getByRole('button', { name: 'Yazdır' }));
    expect(yazdir).toHaveBeenCalledWith([SATIRLAR[0]]);
    rerender(tablo(() => 'Kapandı'));
    expect(screen.queryByRole('toolbar'), 'seçiliyken seçilmez oldu').toBeNull();
    expect(kutu('Tümünü seç').disabled).toBe(true);
  });

  describe('5276: kart kipinde "Tümünü seç" seçim çubuğundadır', () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
    const BES: Satir[] = [1, 2, 3, 4, 5].map((no) => ({ no, ad: `S${String(no)}`, adet: no }));
    const yap = vi.fn();
    const tablo = (ek: Partial<Parameters<typeof Tablo<Satir>>[0]> = {}, tumunuSec = true) => (
      <Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={BES} satirAnahtari={(s) => s.no} {...ek}
        toplu={{ tumunuSec, eylemler: [{ anahtar: 'y', baslik: 'Yazdır', simge: 'printer', yap }] }} />
    );
    const sec = (ad: string) => { fireEvent.click(screen.getByRole('checkbox', { name: `Seç: ${ad}` })); };
    const tumu = () => screen.queryByRole<HTMLButtonElement>('button', { name: /^Tümünü seç/ });
    const secilenler = () => { yap.mockClear(); fireEvent.click(dugme('Yazdır')); return (yap.mock.calls[0]![0] as Satir[]).map((s) => s.no); };

    it('bir satır seçilince çıkar ve hepsini seçer; hepsi seçiliyken yerinde kapalı durur, sıra değişmez', () => {
      kartKipi();
      render(tablo());
      expect(tumu()).toBeNull();
      sec('S2');
      const sira = () => within(screen.getByRole('toolbar')).getAllByRole('button').map((b) => b.textContent);
      expect(sira()).toEqual(['Tümünü seç (5)', 'Yazdır', 'Seçimi kaldır']);
      expect(tumu()!.disabled).toBe(false);
      fireEvent.click(tumu()!);
      expect(sira()).toEqual(['Tümünü seç (5)', 'Yazdır', 'Seçimi kaldır']);
      expect(tumu()!.disabled).toBe(true);
      expect(screen.getByRole('status').textContent).toBe('5 seçili');
      expect(secilenler()).toEqual([1, 2, 3, 4, 5]);
      sec('S1');
      expect(tumu()!.disabled, 'biri bırakılınca yeniden açılır').toBe(false);
    });

    it('yalnız görünen satırları seçer: süzülen satır ve başka sayfa girmez, kapalı gruptaki girer; süzülünce seçimden düşer', () => {
      kartKipi();
      const { rerender } = render(tablo({ satirlar: BES.slice(0, 3), sayfalama: { sayfa: 1, sayfaBoyu: 3, toplam: 5, degistir: () => undefined } }));
      sec('S1');
      fireEvent.click(tumu()!);
      expect(secilenler()).toEqual([1, 2, 3]);
      rerender(tablo({ satirlar: BES.slice(1, 3) }));
      expect(secilenler()).toEqual([2, 3]);
      cleanup();
      render(tablo({ grup: { yol: (s) => [s.no < 3 ? 'ilk' : 'son'], baslik: (y) => y[0] } }));
      sec('S5');
      fireEvent.click(screen.getByRole('button', { name: /ilk/ }));
      expect(screen.queryByRole('checkbox', { name: 'Seç: S1' })).toBeNull();
      expect(tumu()!.textContent).toBe('Tümünü seç (5)');
      fireEvent.click(tumu()!);
      expect(secilenler()).toEqual([1, 2, 3, 4, 5]);
    });

    it('seçilmez satırı atlar: düğmedeki sayıya girmez, kalanların hepsi seçilince kapanır', () => {
      kartKipi();
      render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={BES} satirAnahtari={(s) => s.no}
        toplu={{ tumunuSec: true, secilmez: { neden: (s) => (s.no === 3 ? 'Kapandı' : null), bildir: () => undefined }, eylemler: [{ anahtar: 'y', baslik: 'Yazdır', simge: 'printer', yap }] }} />);
      sec('S1');
      expect(tumu()!.textContent).toBe('Tümünü seç (4)');
      fireEvent.click(tumu()!);
      expect(tumu()!.disabled).toBe(true);
      expect(secilenler()).toEqual([1, 2, 4, 5]);
    });

    it('aynı adla iki denetim olmaz: kart kipinde yalnız çubuktaki düğme, tablo kipinde yalnız başlıktaki kutu', () => {
      kartKipi();
      render(tablo());
      sec('S1');
      expect(tumu()).not.toBeNull();
      expect(screen.queryByRole('checkbox', { name: 'Tümünü seç' })).toBeNull();
      cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks();
      render(tablo());
      sec('S1');
      expect(tumu()).toBeNull();
      expect(screen.getByRole('checkbox', { name: 'Tümünü seç' })).toBeTruthy();
    });

    it('istemeyen listede düğme çıkmaz, başlıktaki kutu kalır', () => {
      kartKipi();
      render(tablo({}, false));
      sec('S1');
      expect(tumu()).toBeNull();
      expect(screen.getByRole('checkbox', { name: 'Tümünü seç' })).toBeTruthy();
    });
  });

  it('etki kapatıldıysa seçim sütunu çizilmez', () => {
    document.documentElement.setAttribute('data-etki-kapali', 'toplu-islem');
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no}
      toplu={{ eylemler: [{ anahtar: 'y', baslik: 'Yazdır', simge: 'printer', yap: () => undefined }] }} />);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
