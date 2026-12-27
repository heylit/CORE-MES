import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import type { EmirTakimDurumu, EmirTakimListesi, EmirTakimOzeti, TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EmirTakimlariSayfasi } from './Ekranlar.tsx';

const emir = (id: number, durum: EmirTakimDurumu, o: Partial<EmirTakimOzeti> = {}): EmirTakimOzeti => ({
  id, emirNo: `ORN-UE-${String(id)}`, parca: 'ORN Flanş', istasyon: 'ORN-CNC-02', baslangic: '2026-12-01T06:00:00Z', durum, takim: 2, eksikCepler: [], ...o,
});
const EMIRLER = [emir(1, 'eksik', { eksikCepler: ['T4', 'T11'] }), emir(2, 'toplanacak'), emir(3, 'hazirlandi'), emir(4, 'tezgahta'), emir(5, 'liste-yok', { takim: 0, baslangic: null })];

function ac(): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler: ['sayfa.takimhane'] });
  istemci.setQueryData(anahtarlar.emirOzetleri, { emirler: EMIRLER });
  istemci.setQueryData(anahtarlar.takimlar, { takimlar: [] });
  istemci.setQueryData(anahtarlar.emirListesi('2'), { emirNo: 'ORN-UE-2', parca: 'ORN Flanş', istasyon: 'ORN-CNC-02', hazir: false, hazirlik: null, satirlar: [] });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><EmirTakimlariSayfasi /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
const satirlar = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const nolar = () => satirlar().map((s) => /ORN-UE-\d/.exec(s.textContent)?.[0]);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Emir listesi (4968)', () => {
  it('eksik cepler ve planda olmayan emir satırda yazar', () => {
    ac();
    expect(nolar()).toEqual(EMIRLER.map((e) => e.emirNo));
    expect(satirlar()[0]!.textContent).toContain('T4, T11');
    expect(satirlar()[4]!.textContent).toContain('Planda yok');
    expect(satirlar()[0]!.textContent).not.toContain('Planda yok');
  });

  it('süzgeç yalnız o durumdaki emirleri bırakır; emirden listeye dönünce kalır', async () => {
    ac();
    for (const [ad, no] of [['Takımı eksik 1', 1], ['Hazırlandı 1', 3], ['Listesi yok 1', 5], ['Hazırlanacak 1', 2]] as const) {
      fireEvent.click(screen.getByRole('button', { name: ad }));
      expect(nolar()).toEqual([`ORN-UE-${String(no)}`]);
    }
    fireEvent.click(within(satirlar()[0]!).getByText('ORN-UE-2'));
    expect(await screen.findByText('Bu emir için takım listesi girilmemiş.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bütün emirler' }));
    expect(nolar()).toEqual(['ORN-UE-2']);
  });
});

describe('Takım listesi düzenlenirken öteki emre geçmek (5295)', () => {
  const takim = (n: number): TakimSatiri => ({
    kartKimlik: n, kod: `SF-ORN-0000${String(n)}`, ad: `ORN Takım ${String(n)}`, kategori: 'Kütüphane', sinif: 'freze', capMm: null, kesiciSayisi: null, isoKodu: null,
    malzemeGruplari: [], yenidenBilenir: false, izleme: 'adet', rafKodu: null, konumlar: { raf: 6, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null },
    toplam: 6, saglam: 6, kullanilabilir: 6, tasinabilir: [], kritikSeviye: null, kutuphaneKimligi: null, kartDurumu: 'aktif', gozler: [], omurYuzde: null,
  });
  const liste = (n: number): EmirTakimListesi => ({
    emirNo: `ORN-UE-${String(n)}`, parca: 'ORN Flanş', istasyon: 'ORN-CNC-02', hazir: false, hazirlik: null,
    satirlar: [{ cep: `T${String(n)}`, kod: takim(n).kod, ad: takim(n).ad, adet: n, durum: 'eksik', eksik: n, gozler: [], baskaYerde: [] }],
  });
  const Gecis = () => { const git = useNavigate(); return <button type="button" onClick={() => { void git(-1); }}>geri</button>; };

  it('Geri ile dönülen emrin kendi listesi gelir ve o kaydedilir', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
    istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler: ['sayfa.takimhane', 'takimhane.cikis-iade'] });
    istemci.setQueryData(anahtarlar.emirOzetleri, { emirler: EMIRLER });
    istemci.setQueryData(anahtarlar.takimlar, { takimlar: [takim(1), takim(2)] });
    for (const n of [1, 2]) istemci.setQueryData(anahtarlar.emirListesi(String(n)), liste(n));
    const yazilan: { yol: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (yol: string, s?: RequestInit) => {
      if (s?.method === 'POST') yazilan.push({ yol, govde: JSON.parse(String(s.body)) });
      return new Response('{}', { status: 404 });
    }));
    render(
      <QueryClientProvider client={istemci}><BildirimSaglayici>
        <MemoryRouter initialEntries={['/takimhane/emirler?emir=1', '/takimhane/emirler?emir=2']}><Gecis /><EmirTakimlariSayfasi /></MemoryRouter>
      </BildirimSaglayici></QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    expect(screen.getByLabelText<HTMLInputElement>('Cep').value).toBe('T2');
    fireEvent.click(screen.getByText('geri'));
    await screen.findByText('ORN-UE-1 takım listesi');
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => { expect(yazilan).toEqual([{ yol: '/api/takimhane/emirler/1/takimlar', govde: { satirlar: [{ cep: 'T1', kartKimlik: 1, adet: 1 }] } }]); });
  });

  it('kayıt sürerken öteki emre geçilirse gelen liste o emrin listesi olmaz', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
    istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler: ['sayfa.takimhane', 'takimhane.cikis-iade'] });
    istemci.setQueryData(anahtarlar.emirOzetleri, { emirler: EMIRLER });
    istemci.setQueryData(anahtarlar.takimlar, { takimlar: [takim(1), takim(2)] });
    for (const n of [1, 2]) istemci.setQueryData(anahtarlar.emirListesi(String(n)), liste(n));
    let cevapla: (c: Response) => void = () => undefined;
    const giden: string[] = [];
    vi.stubGlobal('fetch', vi.fn((yol: string, s?: RequestInit) => (s?.method === 'POST'
      ? new Promise<Response>((bitti) => { giden.push(yol); cevapla = bitti; })
      : Promise.resolve(new Response('{}', { status: 404 })))));
    render(
      <QueryClientProvider client={istemci}><BildirimSaglayici>
        <MemoryRouter initialEntries={['/takimhane/emirler?emir=1', '/takimhane/emirler?emir=2']}><Gecis /><EmirTakimlariSayfasi /></MemoryRouter>
      </BildirimSaglayici></QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => { expect(giden).toEqual(['/api/takimhane/emirler/2/takimlar']); });
    fireEvent.click(screen.getByText('geri'));
    await screen.findByText('ORN-UE-1 takım listesi');
    cevapla(new Response(JSON.stringify(liste(2)), { status: 200, headers: { 'content-type': 'application/json' } }));
    await screen.findByText('Takım listesi kaydedildi.');
    expect(istemci.getQueryData<EmirTakimListesi>(anahtarlar.emirListesi('1'))?.emirNo).toBe('ORN-UE-1');
    expect(istemci.getQueryData<EmirTakimListesi>(anahtarlar.emirListesi('2'))?.emirNo).toBe('ORN-UE-2');
  });
});
