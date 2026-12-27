import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { ETKILER } from '../veri/etki.ts';
import { etkileriUygula } from '../veri/gorunum.ts';
import { KisayolYardimi } from './KisayolYardimi.tsx';
import { YuklemeCizgisi, bekleyisVar } from './YuklemeCizgisi.tsx';

afterEach(() => { cleanup(); document.documentElement.removeAttribute('data-etki-kapali'); });

describe('kısayol yardımı (kart 2092, karar 2081-26)', () => {
  it('? tuşu listeyi açar, Esc kapatır; yazı alanında ? yazıdır', async () => {
    render(<><input aria-label="Ara" /><KisayolYardimi /></>);
    fireEvent.keyDown(screen.getByLabelText('Ara'), { key: '?' });
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
    expect(screen.queryByRole('dialog')).toBeNull();
    // Liste zamanlayıcıyla açılır; act içinde beklenir ki pencerenin Esc dinleyicisi (katman, useEffect) Esc'ten önce takılsın.
    await act(async () => { fireEvent.keyDown(document.body, { key: '?' }); await new Promise((r) => { setTimeout(r, 0); }); });
    const pencere = screen.getByRole('dialog', { name: 'Klavye kısayolları' });
    expect(pencere.textContent).toContain('Ara ve git');
    fireEvent.keyDown(pencere, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('etki kapatıldıysa açılmaz', async () => {
    document.documentElement.setAttribute('data-etki-kapali', 'kisayol-yardimi');
    render(<KisayolYardimi />);
    fireEvent.keyDown(document.body, { key: '?' });
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ekranın kendi ? yardımı varsa o açılır; kabuk listesi açılmaz (sonra takılan ekran da öncelikli)', async () => {
    let ekranActi = 0;
    const ekran = (o: KeyboardEvent) => { if (o.key === '?') { o.preventDefault(); ekranActi += 1; } };
    render(<KisayolYardimi />);
    window.addEventListener('keydown', ekran);
    try {
      fireEvent.keyDown(document.body, { key: '?' });
      await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
      expect(ekranActi).toBe(1);
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally { window.removeEventListener('keydown', ekran); }
    await act(async () => { fireEvent.keyDown(document.body, { key: '?' }); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(screen.getByRole('dialog', { name: 'Klavye kısayolları' })).toBeTruthy();
  });
});

describe('yükleme çizgisi (kart 2092, karar 2081-22)', () => {
  it('verisi gelmemiş sorgu bekleyiştir; verisi olan sorgunun tazelenmesi değildir', async () => {
    const istemci = new QueryClient();
    let bitir: (v: number) => void = () => undefined;
    const ilk = istemci.fetchQuery({ queryKey: ['a'], queryFn: () => new Promise<number>((r) => { bitir = r; }) });
    expect(bekleyisVar(istemci)).toBe(true);
    bitir(1);
    await ilk;
    expect(bekleyisVar(istemci)).toBe(false);
    void istemci.refetchQueries({ queryKey: ['a'] });
    expect(bekleyisVar(istemci)).toBe(false);
  });

  it('bekleyiş kısa sürede biterse çizgi görünmez; uzarsa görünür; sorgu istemcisi yoksa çizilmez', async () => {
    const { container: bos } = render(<YuklemeCizgisi />);
    expect(bos.querySelector('.tc-yukleme-cizgisi')).toBeNull();
    cleanup();
    const istemci = new QueryClient();
    const { container } = render(<QueryClientProvider client={istemci}><YuklemeCizgisi /></QueryClientProvider>);
    let bitir: (v: number) => void = () => undefined;
    let bekleyen: Promise<number> = Promise.resolve(0);
    act(() => { bekleyen = istemci.fetchQuery({ queryKey: ['b'], queryFn: () => new Promise<number>((r) => { bitir = r; }) }); });
    expect(container.querySelector('.tc-yukleme-cizgisi')).toBeNull();
    await act(async () => { await new Promise((r) => { setTimeout(r, 300); }); });
    expect(container.querySelector('.tc-yukleme-cizgisi')?.getAttribute('data-durum')).toBe('suruyor');
    await act(async () => { bitir(1); await bekleyen; });
    expect(container.querySelector('.tc-yukleme-cizgisi')?.getAttribute('data-durum')).toBe('bitti');
  });

  describe('5367: çizgi kurumun ayarını sayfa yenilenmeden izler', () => {
    const ayar = (acik: boolean) => act(() => { etkileriUygula(Object.fromEntries(ETKILER.map((e) => [e, e !== 'yukleme-cizgisi' || acik])) as Parameters<typeof etkileriUygula>[0]); });
    const gec = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    function kur() {
      vi.useFakeTimers();
      const istemci = new QueryClient();
      const { container } = render(<QueryClientProvider client={istemci}><YuklemeCizgisi /></QueryClientProvider>);
      act(() => { void istemci.fetchQuery({ queryKey: ['bekleyen'], queryFn: () => new Promise<number>(() => undefined) }); });
      return () => container.querySelector('.tc-yukleme-cizgisi')?.getAttribute('data-durum') ?? null;
    }
    afterEach(() => { vi.useRealTimers(); });

    it('kapalı cevabı çizgiden önce gelirse çizgi hiç çıkmaz', async () => {
      const durum = kur();
      await gec(200);
      ayar(false);
      await gec(2000);
      expect(durum()).toBeNull();
    });

    it('çizgi görünürken gelirse söner; yeniden açılınca gecikmeyle döner', async () => {
      const durum = kur();
      await gec(300);
      expect(durum()).toBe('suruyor');
      ayar(false);
      expect(durum()).toBeNull();
      ayar(true);
      expect(durum()).toBeNull();
      await gec(300);
      expect(durum()).toBe('suruyor');
    });

    it('başka etkinin değişmesi süren çizgiyi kesmez', async () => {
      const durum = kur();
      await gec(300);
      act(() => { etkileriUygula(Object.fromEntries(ETKILER.map((e) => [e, e !== 'dalga'])) as Parameters<typeof etkileriUygula>[0]); });
      expect(durum()).toBe('suruyor');
    });
  });
});
