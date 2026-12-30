import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SablonListesiOgesi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { VarsayilanOlcu } from './VarsayilanOlcu.tsx';

// 5702 K17: eski çizime kaydedilmiş ölçü yeni düzende okunmuyorsa ekran söyler ve tasarıma dönmeyi önerir.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const TASARIM = { genislik: 100, yukseklik: 50 };
const SABLON = { anahtar: 'malzeme-etiketi-100x50', ad: 'Malzeme etiketi 100x50', ...TASARIM, tasarim: TASARIM, degisiklik: null } as unknown as SablonListesiOgesi;
const YAZI = 'Kayıtlı ölçü 50x25 mm bu düzende okunmaz; etiket 100x50 mm basılır.';

function ciz(sablon: SablonListesiOgesi, yazar: boolean) {
  const govdeler: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_adres: string, secenek?: RequestInit) => {
    if (secenek?.method !== 'POST') return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }), { status: 404 });
    govdeler.push(JSON.parse(String(secenek.body)));
    return new Response(JSON.stringify(SABLON), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const { container } = render(<QueryClientProvider client={istemci}><BildirimSaglayici><VarsayilanOlcu sablon={sablon} yazar={yazar} /></BildirimSaglayici></QueryClientProvider>);
  return { govdeler, yazi: () => container.textContent };
}

describe('5702 varsayılan ölçü: okunmayan kayıtlı ölçü', () => {
  const okunmayan = { ...SABLON, okunmayanOlcu: { genislik: 50, yukseklik: 25 } };
  it('ölçüyü değiştiremeyen kişi de nedenini görür', () => {
    expect(ciz(okunmayan, false).yazi()).toContain(YAZI);
  });
  it('değiştirebilen kişi tasarım ölçüsüne döner', async () => {
    const { govdeler, yazi } = ciz(okunmayan, true);
    expect(yazi()).toContain(YAZI);
    fireEvent.click(screen.getByRole('button', { name: /Tasarım ölçüsüne dön/ }));
    await waitFor(() => expect(govdeler).toEqual([{ olcu: null }]));
  });
  it('okunan ölçüde uyarı ve dönme düğmesi yoktur', () => {
    const { yazi } = ciz(SABLON, true);
    expect(yazi()).not.toContain('okunmaz');
    expect(screen.queryByRole('button', { name: /Tasarım ölçüsüne dön/ })).toBeNull();
  });
});
