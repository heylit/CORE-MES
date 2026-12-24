import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { GeometriModelSatiri } from '#paylasilan/sozlesme/geometri.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';

vi.mock('./Goruntu3B.tsx', () => ({ default: () => <div>görüntü</div> }));
const yukleme = vi.hoisted(() => ({ bitti: false }));
vi.mock('../belge-merkezi/ResimPaneli.tsx', async (asil) => ({
  ...(await asil<object>()),
  malzemeBelgesiYukle: () => { yukleme.bitti = true; return Promise.resolve({ cevap: { belgeler: [] }, revizyonId: 90, kareHatasi: null, taslakKaldi: false }); },
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); yukleme.bitti = false; });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const satir = (no: number, ek: Partial<GeometriModelSatiri>): GeometriModelSatiri => ({
  malzemeNo: no, malzemeKodu: `ORN-000${String(no)}`, malzemeAdi: 'Deneme parça', belgeId: no, belgeAdi: `Model ${String(no)}`, revizyonId: no * 10, harf: 'A', revKodu: null,
  dosyaTuru: 'step', kapak: false, durum: 'bitti', ...ek,
} as GeometriModelSatiri);

// Sunucu gibi: taslak listenin başındadır, arama koda uyar, durum süzgecinde taslak yoktur, ikinci sayfada taslak yoktur.
function sunucuKur() {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const [yol, sorgu] = adres.replace('/api', '').split('?');
    const q = new URLSearchParams(sorgu);
    if (yol === '/oturum') return json(200, { kullanici: { id: 9, kullaniciAdi: 'deneme', adSoyad: 'Deneme', roller: [], islemler: ['sayfa.geometri', 'geometri.oku', 'belge-merkezi.yaz'] } });
    if (yol === '/cizimler/malzeme-secimi') return json(200, { malzemeler: [{ id: 9, kod: 'ORN-0009', ad: 'Deneme parça' }] });
    if (yol === '/geometri/modeller') {
      const sayfa = Number(q.get('sayfa'));
      const hepsi = [...(yukleme.bitti && !q.has('durum') ? [satir(9, { yayinda: false, durum: 'yok' })] : []), satir(7, {})].filter((s) => s.malzemeKodu.includes(q.get('ara') ?? ''));
      return json(200, { satirlar: sayfa === 1 ? hepsi : [satir(6, {})], sayfa, sayfaBoyu: 25, toplam: 30, yayinlayanlar: ['Deneme Yayıncı'] });
    }
    if (yol?.endsWith('/guncel')) return json(200, { revizyonId: null });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Yok.' });
  }));
}

async function ekle(once: () => Promise<void> | void) {
  sunucuKur();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={['/geometri']}><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes></MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: /ORN-0007/ });
  await once();
  fireEvent.click(screen.getByRole('button', { name: /Model ekle/ }));
  const pencere = await screen.findByRole('dialog');
  await within(pencere).findByRole('option', { name: /ORN-0009/ });
  fireEvent.change(within(pencere).getByLabelText(/Malzeme kartı/), { target: { value: '9' } });
  fireEvent.change(within(pencere).getByLabelText(/Dosya/), { target: { files: [new File(['ORN'], 'orn.step')] } });
  fireEvent.click(within(pencere).getByRole('button', { name: /Yükle/ }));
}

describe('4966: eklenen model kendiliğinden seçilir', () => {
  const liste = () => screen.getByRole('region', { name: 'Modeller' });
  it.each<[string, () => Promise<void> | void]>([
    ['süzgeç yokken', () => undefined],
    ['başka malzeme aranmışken', async () => {
      fireEvent.change(within(liste()).getByLabelText('Ara'), { target: { value: '0007' } });
      await screen.findByRole('button', { name: /ORN-0007/ });
    }],
    ['durum süzgeci açıkken', async () => {
      fireEvent.change(within(liste()).getByLabelText('Durum'), { target: { value: 'bitti' } });
      await screen.findByRole('button', { name: /ORN-0007/ });
    }],
    ['ikinci sayfadayken', async () => {
      fireEvent.click(within(liste()).getByRole('button', { name: /Sonraki/ }));
      await screen.findByRole('button', { name: /ORN-0006/ });
    }],
  ])('%s: satırı listede görünür, kimin yayınlayacağı yazar', async (_ad, once) => {
    await ekle(once);
    await waitFor(() => expect(screen.queryByText('Yayınlayabilecek kişiler: Deneme Yayıncı.')).not.toBeNull());
    expect(within(liste()).getByRole('button', { name: /ORN-0009/ }).getAttribute('aria-current')).toBe('true');
    expect(screen.queryByText(/artık listede değil/)).toBeNull();
  });
});
