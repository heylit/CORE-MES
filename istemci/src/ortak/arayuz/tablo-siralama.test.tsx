import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { Dugme } from './Dugme.tsx';
import { useIzgaraListesi } from './izgara-listesi.ts';
import { Rozet } from './Rozet.tsx';
import { Tablo, type Sutun } from './Tablo.tsx';

interface Satir { id: number; ad: string; adet: string; durum: string; grup?: string }
const SATIRLAR: readonly Satir[] = [
  { id: 1, ad: 'şerit', adet: '10', durum: 'Bitti', grup: 'B' },
  { id: 2, ad: 'cıvata', adet: '9', durum: 'Açık', grup: 'A' },
  { id: 3, ad: 'çubuk', adet: '1.200', durum: 'Durdu', grup: 'B' },
];
const SUTUNLAR: readonly Sutun<Satir>[] = [
  { anahtar: 'ad', baslik: 'Ad', hucre: (s) => s.ad },
  { anahtar: 'adet', baslik: 'Adet', hucre: (s) => s.adet },
  { anahtar: 'durum', baslik: 'Durum', hucre: (s) => <Rozet ton="bilgi">{s.durum}</Rozet> },
  { anahtar: 'ac', baslik: 'İşlem', hucre: () => <Dugme>Aç</Dugme> },
  { anahtar: 'bos', baslik: 'Not', hucre: () => null },
];
const sira = () => [...document.querySelectorAll('tbody tr[data-satir]')].map((t) => t.getAttribute('data-satir'));
const bas = (ad: string) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
const ciz = (ek: Partial<Parameters<typeof Tablo<Satir>>[0]> = {}) => render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.id} {...ek} />);

afterEach(cleanup);

describe('4814 ortak tablo kendiliğinden sıralanır', () => {
  it('ekran bir şey vermeden metin, sayı ve rozet sütunu sıralanır; üçüncü basış ilk sırayı geri getirir', () => {
    ciz();
    bas('Ad');
    expect(sira()).toEqual(['2', '3', '1']);
    bas('Adet');
    expect(sira(), '9, 10, 1.200').toEqual(['2', '1', '3']);
    expect(screen.getByRole('columnheader', { name: 'Adet' }).getAttribute('aria-sort')).toBe('ascending');
    bas('Adet');
    expect(sira()).toEqual(['3', '1', '2']);
    bas('Adet');
    expect(sira()).toEqual(['1', '2', '3']);
    bas('Durum');
    expect(sira()).toEqual(['2', '1', '3']);
  });

  it('dışa aktarım değeri yalnız sayı olsa da hücrede yazan para birimleri birbirine karışmaz', () => {
    const TUTAR = { 1: [90, 'TL'], 2: [50.5, 'USD'], 3: [7, 'TL'] } as Record<number, [number, string]>;
    const tutar = (s: Satir): [number, string] => TUTAR[s.id] ?? [0, ''];
    ciz({ sutunlar: [{ anahtar: 'tutar', baslik: 'Tutar', hucre: (s) => tutar(s).join(' '), csv: (s) => tutar(s)[0] }] });
    bas('Tutar');
    expect(sira()).toEqual(['3', '1', '2']);
  });

  it('tutarın altında ikinci bilgi olan hücre tutara göre dizilir', () => {
    const TUTAR = { 1: '1.250 TL', 2: '980 TL', 3: '12.000 TL' } as Record<number, string>;
    ciz({ sutunlar: [{ anahtar: 'tutar', baslik: 'Tutar', hucre: (s) => <><b>{TUTAR[s.id]}</b><small>{s.id} kalem</small></> }] });
    bas('Tutar');
    expect(sira()).toEqual(['2', '1', '3']);
  });

  it('eylem sütununda, boş sütunda ve `sirala: false` sütununda düğme yok', () => {
    ciz({ sutunlar: SUTUNLAR.map((s) => (s.anahtar === 'durum' ? { ...s, sirala: false } : s)) });
    expect([...document.querySelectorAll('thead button')].map((b) => b.textContent)).toEqual(['Ad', 'Adet']);
  });

  it('sırası anlamlı, sayfalı, araya kayıt eklenen ve tek satırlık tabloda sıralama yok', () => {
    const yok = () => { expect(document.querySelectorAll('thead button')).toHaveLength(0); cleanup(); };
    ciz({ sabitSira: true }); yok();
    ciz({ sayfalama: { sayfa: 1, sayfaBoyu: 3, toplam: 9, degistir: vi.fn() } }); yok();
    ciz({ satirOncesi: () => null }); yok();
    ciz({ satirlar: SATIRLAR.slice(0, 1) }); yok();
  });

  it('tarayıcıda sayfalanan listede önce bütün satırlar dizilir, sonra sayfa kesilir; ilk sayfaya dönülür', () => {
    const degistir = vi.fn();
    ciz({ satirlar: SATIRLAR.slice(2), butunSatirlar: SATIRLAR, sayfalama: { sayfa: 2, sayfaBoyu: 2, toplam: 3, degistir } });
    expect(sira(), 'sıralama yokken ekranın verdiği sayfa').toEqual(['3']);
    cleanup();
    ciz({ satirlar: SATIRLAR.slice(0, 2), butunSatirlar: SATIRLAR, sayfalama: { sayfa: 1, sayfaBoyu: 2, toplam: 3, degistir } });
    bas('Ad');
    expect(sira(), 'ikinci sayfadaki çubuk öne gelir').toEqual(['2', '3']);
    expect(degistir).not.toHaveBeenCalled();
    cleanup();
    ciz({ satirlar: SATIRLAR.slice(0, 2), butunSatirlar: [...SATIRLAR, ...SATIRLAR.map((s) => ({ ...s, id: s.id + 3 }))], sayfalama: { sayfa: 2, sayfaBoyu: 2, toplam: 6, degistir } });
    bas('Ad');
    expect(degistir).toHaveBeenCalledWith(1);
  });

  it('ekranın kendi sıralamasında yalnız `sirala: true` sütun sıralanır, satırlara dokunulmaz', () => {
    const degistir = vi.fn();
    ciz({ sutunlar: SUTUNLAR.map((s) => (s.anahtar === 'ad' ? { ...s, sirala: true } : s)), siralama: null, siralamaDegistir: degistir });
    expect([...document.querySelectorAll('thead button')].map((b) => b.textContent)).toEqual(['Ad']);
    bas('Ad');
    expect(degistir).toHaveBeenCalledWith({ alan: 'ad', yon: 'artan' });
    expect(sira()).toEqual(['1', '2', '3']);
  });

  it('gruplu tabloda grupların yeri değişmez, satırlar grubun içinde dizilir', () => {
    ciz({ grup: { yol: (s) => [s.grup ?? ''], baslik: (y) => y[0] } });
    bas('Ad');
    expect(sira()).toEqual(['3', '1', '2']);
  });

  it('`siraDegeri` ekrandaki cümlenin yerine geçer', () => {
    const gun: Record<number, number> = { 1: -3, 2: 12, 3: 1 };
    ciz({ sutunlar: [{ anahtar: 't', baslik: 'Termin', hucre: (s) => `Termin ${String(gun[s.id])}`, siraDegeri: (s) => gun[s.id] }] });
    bas('Termin');
    expect(sira()).toEqual(['1', '3', '2']);
  });

  it('hücreye yazarken satır yerinden kaçmaz; alandan çıkınca yeniden dizilir', () => {
    function Duzenlenir() {
      const [adlar, yaz] = useState<Record<number, string>>({ 1: 'c', 2: 'b', 3: 'd' });
      const satirlar = SATIRLAR.map((s) => ({ ...s, ad: adlar[s.id] ?? '' }));
      return <Tablo etiket="Liste" satirlar={satirlar} satirAnahtari={(s) => s.id}
        sutunlar={[{ anahtar: 'ad', baslik: 'Ad', csv: (s) => s.ad, hucre: (s) => <input aria-label={`ad ${String(s.id)}`} value={s.ad} onChange={(o) => { yaz({ ...adlar, [s.id]: o.target.value }); }} /> }]} />;
    }
    render(<Duzenlenir />);
    bas('Ad');
    expect(sira()).toEqual(['2', '1', '3']);
    const alan = screen.getByLabelText('ad 2');
    fireEvent.focus(alan);
    fireEvent.change(alan, { target: { value: 'z' } });
    expect(sira(), 'yazarken').toEqual(['2', '1', '3']);
    fireEvent.blur(alan);
    expect(sira(), 'çıkınca').toEqual(['1', '3', '2']);
  });

  it('telefondaki kartta altı ve üstü satırda tek "Sırala" alanı; seçince dizer, yön düğmesi çevirir', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      const alti = [...SATIRLAR, ...SATIRLAR.map((s) => ({ ...s, id: s.id + 3, ad: `${s.ad} 2` }))];
      ciz({ kip: 'kayit', satirlar: alti });
      fireEvent.change(screen.getByLabelText('Sırala'), { target: { value: 'ad' } });
      expect(sira()).toEqual(['2', '5', '3', '6', '1', '4']);
      bas('Artan');
      expect(sira()).toEqual(['4', '1', '6', '3', '5', '2']);
      cleanup();
      ciz({ kip: 'kayit' });
      expect(screen.queryByLabelText('Sırala')).toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });

  it('yalnız sıralama simgeleri yüzünden sığmayan tablo karta düşmez: simge yer kaplamaz; yine sığmıyorsa simge yerinde kalır', () => {
    vi.stubGlobal('ResizeObserver', class { observe() { /* ölçüm açılışta koşar */ } disconnect() { /* yok */ } });
    let simgesiz = 780;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      const simge = this.hasAttribute('data-dar-siralama') ? 0 : this.querySelectorAll('thead .tc-tablo-sirala').length * 20;
      return Math.max(800, simgesiz + simge);
    });
    const kap = () => document.querySelector<HTMLElement>('.tc-tablo-kap')!;
    try {
      for (const kip of ['uyarlanir', 'kaydir'] as const) {
        simgesiz = 780;
        ciz({ kip });
        expect(kap().getAttribute('data-kip'), kip).toBeNull();
        expect(kap().hasAttribute('data-dar-siralama'), kip).toBe(true);
        cleanup();
        simgesiz = 700;
        ciz({ kip });
        expect(kap().hasAttribute('data-dar-siralama'), `${kip}: simgeyle de sığar`).toBe(false);
        cleanup();
        simgesiz = 900;
        ciz({ kip });
        expect(kap().getAttribute('data-kip')).toBe(kip === 'uyarlanir' ? 'kart' : null);
        expect(kap().hasAttribute('data-dar-siralama'), `${kip}: hiç sığmaz`).toBe(false);
        cleanup();
        vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 1023px)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
        ciz({ kip });
        expect(kap().hasAttribute('data-dar-siralama'), `${kip}: hiç sığmaz, 1024 altı`).toBe(kip === 'kaydir');
        cleanup();
        vi.stubGlobal('matchMedia', undefined);
      }
    } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });
});

describe('4814 useIzgaraListesi', () => {
  it('sütunda `sirala` yazmasa da bütün listeye sıralama verir', () => {
    const { result } = renderHook(() => useIzgaraListesi({ anahtar: 't-4814', sutunlar: SUTUNLAR, satirlar: SATIRLAR }));
    act(() => { result.current.siralamaDegistir({ alan: 'durum', yon: 'artan' }); });
    expect(result.current.satirlar.map((s) => s.id)).toEqual([2, 1, 3]);
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={result.current.satirlar} satirAnahtari={(s) => s.id} siralama={result.current.siralama} siralamaDegistir={result.current.siralamaDegistir} izgara={result.current.izgara} />);
    expect([...document.querySelectorAll('thead .tc-tablo-sirala')].map((b) => b.textContent)).toEqual(['Ad', 'Adet', 'Durum']);
  });
});
