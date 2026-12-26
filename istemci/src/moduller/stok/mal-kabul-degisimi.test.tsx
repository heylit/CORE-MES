import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import type { MalKabulAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { RotaEkrani } from '../../ortak/rota/rota-ekrani.tsx';
import { rotalar } from './rotalar.tsx';
import { MUDUR, json, sunucuKur } from './test-ortak.tsx';

const belge = (id: number, miktar: string): MalKabulAyrintiCevabi => ({
  belge: { id, no: `MK-00000${String(id)}`, tur: 'diger', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null },
  satirlar: [{ sira: 1, malzemeId: 901, malzemeAd: 'Deneme sac', sayilanMiktar: miktar, partiId: 12, partiEtiketi: 'LT-1', partiBelgeleri: [], konumKod: 'KRN', hedefKonum: null, hareketId: 31, siparisSatirId: null,
    fason: null, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: false }],
});
function Gecis() {
  const git = useNavigate();
  return <>{[6, 7].map((id) => <button key={id} type="button" onClick={() => { void git(`/stok/mal-kabul/${String(id)}`); }}>{`Belge ${String(id)}`}</button>)}</>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('bir belge için açılan düzeltmenin satırları, bildirimle geçilen öteki belgeye yazılmaz (kart 5290)', async () => {
  const istekler = sunucuKur(MUDUR, {
    'GET /stok/mal-kabuller/6': () => json(200, belge(6, '6.000')), 'GET /stok/mal-kabuller/7': () => json(200, belge(7, '70.000')),
    'GET /stok/konumlar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }),
    'GET /stok/malzemeler/901/ozet': () => json(200, { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg', gkk: false } }),
    'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: null }),
    'POST /stok/mal-kabuller/7/duzelt': () => json(200, { belge: belge(8, '70.000').belge, hareketIdler: [1] }),
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter initialEntries={['/stok/mal-kabul/7']}>
        <Gecis /><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<RotaEkrani rota={r} />} />)}</Routes>
      </MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  // 7 önce açıldı: verisi hazırdır, sayfa arada boşalmaz.
  await screen.findByRole('heading', { name: 'Mal kabul MK-000007' });
  fireEvent.click(screen.getByRole('button', { name: 'Belge 6' }));
  await screen.findByRole('heading', { name: 'Mal kabul MK-000006' });
  fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
  await screen.findByRole('dialog', { name: 'MK-000006 düzeltmesi' });
  fireEvent.click(screen.getByRole('button', { name: 'Belge 7', hidden: true }));
  await screen.findByRole('heading', { name: 'Mal kabul MK-000007', hidden: true });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Düzeltme belgesi aç' }));
  await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({ yol: '/stok/mal-kabuller/7/duzelt', govde: { satirlar: [{ malzemeId: 901, miktar: '70' }] } }));
});
