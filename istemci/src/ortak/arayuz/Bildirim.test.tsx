import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { ETKI_OZNITELIGI } from '../veri/etki.ts';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { BILDIRIM_SURESI_MS, BildirimSaglayici, BildirimSayfaIzleyici, EYLEMLI_BILDIRIM_SURESI_MS, useBildirim } from './Bildirim.tsx';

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
