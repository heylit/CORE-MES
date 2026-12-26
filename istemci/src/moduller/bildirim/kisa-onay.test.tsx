import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { OnaylarCevabi, OnaySatiri } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ekranOlsun, kisaKayitFarki } from '../../ortak/arayuz/kisa-kayit-test-ortak.ts';
import { kisaAnMetni } from '../../ortak/veri/zaman-metni.ts';
import { BekleyenOnaylar } from './Onaylar.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const once = (gun: number) => new Date(Date.now() - gun * 86_400_000).toISOString(); // saat-serbest: göreli gün farkı; ekran aynı şimdiyle sayar, tarih değeri sınanmaz
const satir = (id: number, alan: Partial<OnaySatiri>): OnaySatiri => ({
  id, tur: 'malzemeler.ornek-onay-bekliyor', modul: 'malzemeler', baslik: `ORN kayıt ${String(id)}`, metin: null, yol: '/malzemeler', geldi: once(0), kapandi: null, sonuc: null, kararVerenAdi: null,
  vekaletenAdi: null, kendiGonderdi: null, ...alan,
});
const SATIRLAR: OnaySatiri[] = [
  satir(1, { metin: 'ORN açıklama metni', geldi: once(4), kendiGonderdi: 'baskasi-onaylar' }),
  satir(2, { modul: 'satin-alma', geldi: once(1), kendiGonderdi: 'onaylayabilir' }),
  satir(3, { yol: null }),
];
const sayfa = async () => {
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    if (a.endsWith('/oturum')) return new Response(JSON.stringify({ kullanici: { id: 1, ad: 'ORN Onaycı', islemler: ['malzemeler.onayla', 'sayfa.onaylar'] } }));
    if (a.includes('/bildirimler/onaylar')) return new Response(JSON.stringify({ kayitlar: SATIRLAR, sayaclar: { bekleyen: 2 } } satisfies OnaylarCevabi));
    return new Response('{}', { status: 404 });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><MemoryRouter initialEntries={['/onaylar']}>
      <Routes><Route path="/onaylar" element={<BekleyenOnaylar />} /><Route path="/malzemeler" element={<p>ORN onay ekranı</p>} /></Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  await screen.findByRole('table', { name: 'Bekleyen onaylar' });
};
const kayit = (id: number) => document.querySelector<HTMLElement>(`tr[data-satir="${String(id)}"]`)!;
const oku = (id: number) => {
  const y = (s: string) => [...kayit(id).querySelectorAll(s)].map((x) => x.textContent?.replace(/\u00a0/g, ' '));
  return { baslik: y('.tc-kisa-baslik')[0], alt: y('.tc-kisa-alt')[0], satirlar: y('.tc-kisa-satir'), ok: kayit(id).querySelector('.tc-kisa-rozet > .tc-simge') !== null };
};

describe('Bekleyen onaylar, telefonda kısa kayıt (5238)', () => {
  it('geniş ekranda yazan her şey telefonda "Ayrıntı"sız yazar', async () => {
    expect(await kisaKayitFarki(sayfa)).toEqual({ yazmayan: [], gizliUyari: [], eksikEylem: [], kaybolan: [] });
    ekranOlsun(true);
    await sayfa();
    expect(screen.queryByRole('button', { name: /^Ayrıntı/ })).toBeNull();
    expect([...document.querySelectorAll('tr[data-kisa]')].map((s) => s.getAttribute('data-kisa'))).toEqual(['tam', 'tam', 'tam']);
  });

  it('kayıt: başlık, modül, geliş, kaç gündür; metni ve "Siz gönderdiniz"; sayfası olmayanda ok yok', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku(1)).toEqual({ baslik: 'ORN kayıt 1', alt: `Malzemeler4 gündür · ${kisaAnMetni(SATIRLAR[0]!.geldi)}`, satirlar: ['ORN açıklama metni', 'Siz gönderdiniz, başka biri onaylamalı'], ok: true });
    expect(oku(2)).toMatchObject({ satirlar: ['Siz gönderdiniz'] });
    expect(oku(3)).toMatchObject({ satirlar: [], ok: false });
  });

  it('kayda basınca onay ekranı açılır', async () => {
    ekranOlsun(true);
    await sayfa();
    fireEvent.click(kayit(1).querySelector('.tc-kisa')!);
    expect(await screen.findByText('ORN onay ekranı')).toBeTruthy();
  });
});
