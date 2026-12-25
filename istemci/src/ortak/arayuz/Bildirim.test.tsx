import { StrictMode, useEffect, useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { ETKI_OZNITELIGI } from '../veri/etki.ts';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { BILDIRIM_SURESI_MS, BildirimSaglayici, BildirimSayfaIzleyici, EYLEMLI_BILDIRIM_SURESI_MS, useBildirim, useYerindeBildirimler, YERINDE_BILDIRIM_SURESI_MS } from './Bildirim.tsx';

afterEach(() => { cleanup(); vi.useRealTimers(); document.documentElement.removeAttribute(ETKI_OZNITELIGI); });

function Tetik({ geriAl }: { geriAl: () => void }) {
  const { bildir } = useBildirim();
  return (
    <>
      <button type="button" onClick={() => bildir('tamam', 'Kayıt silindi', { eylem: { etiket: 'Geri al', yap: geriAl } })}>sil</button>
      <button type="button" onClick={() => bildir('hata', 'Silinemedi', { eylem: { etiket: 'Yeniden dene', yap: geriAl } })}>hata</button>
      <button type="button" onClick={() => bildir('bilgi', 'Kaydedildi')}>yalin</button>
      <button type="button" onClick={() => bildir('uyari', 'Lot reçetede yok')}>uyari</button>
    </>
  );
}

describe('Bildirim eylemi', () => {
  it('eylem düğmesi işi yapar ve bildirimi kapatır', () => {
    const geriAl = vi.fn();
    render(<BildirimSaglayici><Tetik geriAl={geriAl} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'sil' }));
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    expect(geriAl).toHaveBeenCalledOnce();
    expect(screen.queryByText('Kayıt silindi')).toBeNull();
  });

  it('eylemli bildirim süresi uzundur; eylemsiz bildirim eskisi gibi kısa sürede kalkar', () => {
    vi.useFakeTimers();
    render(<BildirimSaglayici><Tetik geriAl={vi.fn()} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'sil' }));
    fireEvent.click(screen.getByRole('button', { name: 'yalin' }));
    act(() => { vi.advanceTimersByTime(BILDIRIM_SURESI_MS); });
    expect(screen.queryByText('Kaydedildi')).toBeNull();
    expect(screen.getByText('Kayıt silindi')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(EYLEMLI_BILDIRIM_SURESI_MS - BILDIRIM_SURESI_MS); });
    expect(screen.queryByText('Kayıt silindi')).toBeNull();
  });

  it('4348 A5: uyarı tonu turuncu sınıfla çıkar, durum rolündedir ve bilgi gibi kendiliğinden kalkar', () => {
    vi.useFakeTimers();
    render(<BildirimSaglayici><Tetik geriAl={vi.fn()} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'uyari' }));
    const kutu = screen.getByRole('status');
    expect(kutu.className).toBe('tc-bildirim tc-bildirim-uyari');
    expect(kutu.textContent).toContain('Lot reçetede yok');
    act(() => { vi.advanceTimersByTime(BILDIRIM_SURESI_MS); });
    expect(screen.queryByText('Lot reçetede yok')).toBeNull();
  });

  it('eylemli hata bildirimi de kapatılana kadar kalır', () => {
    vi.useFakeTimers();
    render(<BildirimSaglayici><Tetik geriAl={vi.fn()} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'hata' }));
    act(() => { vi.advanceTimersByTime(EYLEMLI_BILDIRIM_SURESI_MS * 2); });
    expect(screen.getByRole('alert').textContent).toContain('Silinemedi');
    expect(screen.getByRole('button', { name: 'Yeniden dene' })).toBeTruthy();
  });
});

function Gezgin() {
  const { bildir } = useBildirim();
  const git = useNavigate();
  return (
    <>
      <button type="button" onClick={() => bildir('hata', 'Kaydedilemedi')}>hata</button>
      <button type="button" onClick={() => bildir('tamam', 'Kayıt silindi', { eylem: { etiket: 'Geri al', yap: () => undefined } })}>sil</button>
      <button type="button" onClick={() => { void git('/kalite-merkezi/olcum'); }}>ic</button>
      <button type="button" onClick={() => { void git('/uretim-terminali'); }}>terminal</button>
    </>
  );
}

function gezginKur() {
  render(
    <BildirimSaglayici>
      <MemoryRouter initialEntries={['/kalite-merkezi']}>
        <BildirimSayfaIzleyici />
        <Gezgin />
      </MemoryRouter>
    </BildirimSaglayici>,
  );
}

describe('Bildirim ve sayfa değişimi', () => {
  it('başka sayfaya geçince önceki sayfanın hata bildirimi kapanır', () => {
    gezginKur();
    fireEvent.click(screen.getByRole('button', { name: 'hata' }));
    expect(screen.getByRole('alert').textContent).toContain('Kaydedilemedi');
    fireEvent.click(screen.getByRole('button', { name: 'terminal' }));
    expect(screen.queryByText('Kaydedilemedi')).toBeNull();
  });

  it('aynı sayfanın iç görünümüne geçiş hatayı kapatmaz', () => {
    gezginKur();
    fireEvent.click(screen.getByRole('button', { name: 'hata' }));
    fireEvent.click(screen.getByRole('button', { name: 'ic' }));
    expect(screen.getByRole('alert').textContent).toContain('Kaydedilemedi');
  });

  it('hata olmayan bildirim sayfa değişiminde kalır, kendi süresiyle kalkar', () => {
    gezginKur();
    fireEvent.click(screen.getByRole('button', { name: 'sil' }));
    fireEvent.click(screen.getByRole('button', { name: 'terminal' }));
    expect(screen.getByText('Kayıt silindi')).toBeTruthy();
  });
});

function Geri() {
  const { bildir, kaldir } = useBildirim();
  const no = useRef<number | null>(null);
  return (
    <>
      <button type="button" onClick={() => { no.current = bildir('tamam', 'Duruş kaydedildi'); }}>kaydet</button>
      <button type="button" onClick={() => { if (no.current !== null) kaldir(no.current); }}>reddedildi</button>
      <button type="button" onClick={() => { bildir('bilgi', 'Başka ileti'); }}>baska</button>
    </>
  );
}

describe('Bildirimi numarasıyla kaldırma', () => {
  it('bildir numara döndürür, kaldir yalnız o bildirimi kapatır', () => {
    render(<BildirimSaglayici><Geri /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'kaydet' }));
    fireEvent.click(screen.getByRole('button', { name: 'baska' }));
    expect(screen.getByText('Duruş kaydedildi')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'reddedildi' }));
    expect(screen.queryByText('Duruş kaydedildi')).toBeNull();
    expect(screen.getByText('Başka ileti')).toBeTruthy();
  });

  it('süresi dolup kalkmış bildirimi kaldırmak hata vermez', () => {
    vi.useFakeTimers();
    render(<BildirimSaglayici><Geri /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'kaydet' }));
    act(() => { vi.advanceTimersByTime(BILDIRIM_SURESI_MS + 1); });
    expect(screen.queryByText('Duruş kaydedildi')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'reddedildi' }));
    expect(screen.queryByText('Duruş kaydedildi')).toBeNull();
  });
});

function it_(el: Element, tur: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number) {
  const o = createEvent[tur](el);
  Object.defineProperties(o, { clientX: { value: x }, pointerId: { value: 1 }, button: { value: 0 } });
  fireEvent(el, o);
}

describe('Bildirimi yana itip kapatma (kart 2090, karar 2081-15)', () => {
  it('eşiği geçen itiş bildirimi kapatır, kısa itiş yerine döndürür; düğmeden başlayan itiş sayılmaz', () => {
    render(<BildirimSaglayici><Tetik geriAl={vi.fn()} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'hata' }));
    const kutu = screen.getByRole('alert');
    const mesaj = screen.getByText('Silinemedi');
    it_(mesaj, 'pointerDown', 100);
    it_(mesaj, 'pointerMove', 140);
    expect(kutu.style.getPropertyValue('--itme-x')).toBe('40px');
    it_(mesaj, 'pointerUp', 140);
    expect(kutu.style.getPropertyValue('--itme-x')).toBe('');
    const dugme = screen.getByRole('button', { name: 'Yeniden dene' });
    it_(dugme, 'pointerDown', 100);
    it_(dugme, 'pointerMove', 300);
    it_(dugme, 'pointerUp', 300);
    expect(screen.getByRole('alert')).toBeTruthy();
    it_(mesaj, 'pointerDown', 100);
    it_(mesaj, 'pointerMove', -20);
    it_(mesaj, 'pointerUp', -20);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('etki kapatıldıysa itiş bildirimi kapatmaz', () => {
    document.documentElement.setAttribute(ETKI_OZNITELIGI, 'bildirim-kayma');
    render(<BildirimSaglayici><Tetik geriAl={vi.fn()} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'hata' }));
    const mesaj = screen.getByText('Silinemedi');
    it_(mesaj, 'pointerDown', 100);
    it_(mesaj, 'pointerMove', 300);
    it_(mesaj, 'pointerUp', 300);
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});

// 4485: iç sağlayıcı yerindeyken bildirim köşede yüzmez, sayfa kendi satırında gösterir; yerinde değilken dıştakine geçer.
function Satir() {
  const { kayitlar, kaldir } = useYerindeBildirimler();
  return <ul aria-label="satır">{kayitlar.map((k) => <li key={k.no}>{k.mesaj}<button type="button" onClick={() => kaldir(k.no)}>kapat {k.mesaj}</button></li>)}</ul>;
}
function Sayan({ sayac }: { sayac: { n: number } }) {
  useEffect(() => { sayac.n++; }, [sayac]);
  return null;
}
function Kurulum({ sayac }: { sayac: { n: number } }) {
  const [yerinde, yerindeYaz] = useState(true);
  return (
    <BildirimSaglayici yerinde={yerinde}>
      <button type="button" onClick={() => yerindeYaz((x) => !x)}>kip</button>
      <Sayan sayac={sayac} /><Tetik geriAl={vi.fn()} /><Satir />
    </BildirimSaglayici>
  );
}

describe('Yerinde bildirimler (4485)', () => {
  it('yerindeki bildirim satırda en yenisi önde durur, köşedeki yığına çıkmaz; kapat yalnız onu kaldırır', () => {
    render(<BildirimSaglayici><Kurulum sayac={{ n: 0 }} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'yalin' }));
    fireEvent.click(screen.getByRole('button', { name: 'uyari' }));
    expect(screen.getAllByRole('region', { name: 'Bildirimler' })).toHaveLength(1);
    expect(document.querySelectorAll('.tc-bildirim')).toHaveLength(0);
    expect(Array.from(screen.getByRole('list', { name: 'satır' }).querySelectorAll('li')).map((l) => l.firstChild?.textContent)).toEqual(['Lot reçetede yok', 'Kaydedildi']);
    fireEvent.click(screen.getByRole('button', { name: 'kapat Kaydedildi' }));
    expect(screen.queryByText('Kaydedildi')).toBeNull();
    expect(screen.getAllByText('Lot reçetede yok')).toHaveLength(1);
  });

  it('yerindeki eylemsiz bildirim daha uzun kalır; hata kapatılana kadar durur', () => {
    vi.useFakeTimers();
    render(<BildirimSaglayici><Kurulum sayac={{ n: 0 }} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'yalin' }));
    fireEvent.click(screen.getByRole('button', { name: 'hata' }));
    act(() => { vi.advanceTimersByTime(BILDIRIM_SURESI_MS); });
    expect(screen.getByText('Kaydedildi')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(YERINDE_BILDIRIM_SURESI_MS); });
    expect(screen.queryByText('Kaydedildi')).toBeNull();
    expect(screen.getByText('Silinemedi')).toBeTruthy();
  });

  it('yerinde değilken bildirim dıştaki sağlayıcının köşesinde yüzer; kip değişince sayfa yeniden kurulmaz', () => {
    const sayac = { n: 0 };
    render(<BildirimSaglayici><Kurulum sayac={sayac} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'kip' }));
    fireEvent.click(screen.getByRole('button', { name: 'yalin' }));
    expect(screen.getAllByRole('region', { name: 'Bildirimler' })).toHaveLength(1);
    expect(document.querySelectorAll('.tc-bildirimler .tc-bildirim')).toHaveLength(1);
    expect(screen.getByRole('list', { name: 'satır' }).children).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'kip' }));
    expect(sayac.n).toBe(1);
  });
});

describe('İç sağlayıcı ile dıştaki (4485)', () => {
  function KaldirTetik() {
    const { bildir, kaldir } = useBildirim();
    const no = useRef(0);
    return (
      <>
        <button type="button" onClick={() => { no.current = bildir('bilgi', 'Sayım +1'); }}>say</button>
        <button type="button" onClick={() => kaldir(no.current)}>geri cek</button>
      </>
    );
  }
  function Kipli({ yerinde }: { yerinde: boolean }) {
    return <BildirimSaglayici yerinde={yerinde}><KaldirTetik /><Satir /></BildirimSaglayici>;
  }

  it('yerinde değilken iç bağlamdan kaldırılan bildirim köşeden kalkar', () => {
    render(<BildirimSaglayici><Kipli yerinde={false} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'say' }));
    expect(document.querySelectorAll('.tc-bildirimler .tc-bildirim')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'geri cek' }));
    expect(document.querySelectorAll('.tc-bildirimler .tc-bildirim')).toHaveLength(0);
  });

  it('satırdaki bildirim satırsız kipe geçince köşeye taşınır (hata da); eski numarayla kaldırılınca köşeden kalkar', () => {
    const { rerender } = render(<BildirimSaglayici><Kipli yerinde /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'say' }));
    expect(document.querySelectorAll('.tc-bildirimler .tc-bildirim')).toHaveLength(0);
    rerender(<BildirimSaglayici><Kipli yerinde={false} /></BildirimSaglayici>);
    expect(Array.from(document.querySelectorAll('.tc-bildirimler .tc-bildirim-mesaj')).map((e) => e.textContent)).toEqual(['Sayım +1']);
    expect(screen.getByRole('list', { name: 'satır' }).children).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'geri cek' }));
    expect(document.querySelectorAll('.tc-bildirimler .tc-bildirim')).toHaveLength(0);
  });

  it('satırdaki hata köşeye taşınınca kapatılana kadar kalır', () => {
    vi.useFakeTimers();
    function HataTetik() { const { bildir } = useBildirim(); return <button type="button" onClick={() => bildir('hata', 'İş başlamadı')}>ret</button>; }
    const { rerender } = render(<BildirimSaglayici><BildirimSaglayici yerinde><HataTetik /></BildirimSaglayici></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: 'ret' }));
    rerender(<BildirimSaglayici><BildirimSaglayici yerinde={false}><HataTetik /></BildirimSaglayici></BildirimSaglayici>);
    act(() => { vi.advanceTimersByTime(YERINDE_BILDIRIM_SURESI_MS * 2); });
    expect(screen.getByRole('alert').textContent).toContain('İş başlamadı');
  });
});

// 4749: üst çubuktaki pencereler terminalin sağlayıcısının dışındadır; iletileri köşede terminal düğmelerini örtüyordu.
describe('Sayfa kabuğun bildirimlerini üstlenir (4749)', () => {
  function Kabuk() {
    const { bildir, kaldir } = useBildirim();
    const no = useRef(0);
    return (
      <>
        <button type="button" onClick={() => { no.current = bildir('hata', 'Okutma reddedildi'); }}>kabuk hata</button>
        <button type="button" onClick={() => { no.current = bildir('bilgi', 'Okutuldu'); }}>kabuk bilgi</button>
        <button type="button" onClick={() => kaldir(no.current)}>kabuk geri cek</button>
      </>
    );
  }
  const Sayfa = ({ yerinde, gorunur }: { yerinde: boolean; gorunur: boolean }) => (
    <BildirimSaglayici><Kabuk /><BildirimSaglayici yerinde={yerinde} distakiler={gorunur}><Tetik geriAl={vi.fn()} /><Satir /></BildirimSaglayici></BildirimSaglayici>
  );
  const satir = () => [...screen.getByRole('list', { name: 'satır' }).querySelectorAll('li')].map((l) => l.firstChild?.textContent);
  const kose = () => [...document.querySelectorAll('.tc-bildirimler .tc-bildirim')].map((k) => k.querySelector('.tc-bildirim-mesaj')?.textContent ?? k.textContent);
  const bas = (ad: string) => fireEvent.click(screen.getByRole('button', { name: ad }));

  it('sayfa ekrandayken kabuğun iletisi köşeye değil sayfanın satırına düşer; kabuk numarasıyla geri çeker', () => {
    render(<Sayfa yerinde gorunur />);
    bas('kabuk hata');
    expect(satir()).toEqual(['Okutma reddedildi']);
    expect(kose()).toEqual([]);
    bas('kabuk geri cek');
    expect(satir()).toEqual([]);
  });

  it('sayfa ekranda değilken kabuğun iletisi köşededir; sayfaya girince satıra taşınmaz', () => {
    const { rerender } = render(<Sayfa yerinde gorunur={false} />);
    bas('kabuk hata');
    expect(satir()).toEqual([]);
    expect(kose()).toHaveLength(1);
    rerender(<Sayfa yerinde gorunur />);
    expect(satir()).toEqual([]);
    expect(kose()).toHaveLength(1);
  });

  it('sayfadan çıkınca kabuktan gelen hata kalkar, sayfanın kendi hatası ve bilgi kalır', () => {
    const { rerender } = render(<Sayfa yerinde gorunur />);
    bas('kabuk hata'); bas('kabuk bilgi'); bas('hata');
    rerender(<Sayfa yerinde gorunur={false} />);
    expect(satir()).toEqual(['Silinemedi', 'Okutuldu']);
  });

  it('satırsız kipten dönünce köşedekiler satıra alınır; kabuğun ve sayfanın elindeki numara geçerli kalır', () => {
    const { rerender } = render(<Sayfa yerinde gorunur />);
    bas('kabuk hata');
    rerender(<Sayfa yerinde={false} gorunur />);
    expect(kose()).toHaveLength(1);
    rerender(<Sayfa yerinde gorunur />);
    expect(kose()).toEqual([]);
    expect(satir()).toEqual(['Okutma reddedildi']);
    bas('kabuk geri cek');
    expect(satir()).toEqual([]);
  });

  it('üstlenilen bilgi satırın süresince durur, sonra kalkar', () => {
    vi.useFakeTimers();
    render(<Sayfa yerinde gorunur />);
    bas('kabuk bilgi');
    act(() => { vi.advanceTimersByTime(BILDIRIM_SURESI_MS); });
    expect(satir()).toEqual(['Okutuldu']);
    act(() => { vi.advanceTimersByTime(YERINDE_BILDIRIM_SURESI_MS); });
    expect(satir()).toEqual([]);
  });
});

describe('Kapanmış ekrandan gelen bildirim', () => {
  // Pencere yokken durum yazmak React'te hata verir (test ortamı kapanınca olan da budur): yazılmadığı böyle ölçülür.
  it('ekran kapandıktan sonra bildir çağrılırsa durum yazılmaz, zamanlayıcı açılmaz', () => {
    vi.useFakeTimers();
    let bildir: ReturnType<typeof useBildirim>['bildir'] | undefined;
    let kaldir: ReturnType<typeof useBildirim>['kaldir'] | undefined;
    function Yakala() { ({ bildir, kaldir } = useBildirim()); return null; }
    const { unmount } = render(<BildirimSaglayici><Yakala /></BildirimSaglayici>);
    unmount();
    const once = vi.getTimerCount();
    vi.stubGlobal('window', undefined);
    try {
      expect(() => { kaldir!(bildir!('bilgi', 'Kaydedildi')); bildir!('tamam', 'Bitti'); bildir!('hata', 'Açılamadı'); }).not.toThrow();
      expect(vi.getTimerCount()).toBe(once);
      expect(() => { vi.advanceTimersByTime(EYLEMLI_BILDIRIM_SURESI_MS); }).not.toThrow();
    } finally { vi.unstubAllGlobals(); }
  });

  it('StrictMode etkileri yeniden kurunca bildirim çalışır', () => {
    render(<StrictMode><BildirimSaglayici><Tetik geriAl={vi.fn()} /></BildirimSaglayici></StrictMode>);
    fireEvent.click(screen.getByRole('button', { name: 'yalin' }));
    expect(screen.getByText('Kaydedildi')).toBeTruthy();
  });
});
