import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import type { Gorev, GorevAyrintisiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { RotaEkrani } from '../../ortak/rota/rota-ekrani.tsx';
import { rotalar } from './rotalar.tsx';

const gorev = (id: number): GorevAyrintisiCevabi => ({
  gorev: {
    id, kilometreTasiId: null, ad: `Deneme görevi ${String(id)}`, aciklama: null, sorumluKisiId: 9, sorumluAd: 'Deneme Yapan', planBaslangic: '2026-12-01', planBitis: '2099-12-03', gercekBaslangic: '2026-12-01',
    gercekBitis: null, ilerleme: 0, durum: 'suruyor', oncekiGorevId: null, asama: null, yapanRolId: null, yapanRolAd: null, kontrolKisiId: null, kontrolKisiAd: null, kontrolRolId: 2, kontrolRolAd: 'Kalite',
    yedekKontrolKisiId: null, yedekKontrolKisiAd: null, yedekKontrolRolId: null, yedekKontrolRolAd: null, onaylandi: false, hazirlikMaddesi: null, pfmeaMalzemeNo: null, kanitZorunlu: false, kabulSon: null,
    apqpTeslimat: null, kanitNo: null, kanitRev: null, riskNotu: null, adimToplam: 0, adimYapilan: 0, surum: 4,
  } satisfies Gorev,
  proje: { id: 1, kod: 'PRJ.01', ad: 'Deneme projesi' }, izinler: { ustlenebilir: false, baslayabilir: false, bitirebilir: true, onaylayabilir: false, geriCevirebilir: true },
  olaylar: [], adimlar: [], notlar: [], kanitlar: [], icerikIzinleri: { adimIsaretler: true, adimYazar: true, kanitEkler: true, notYazar: true },
});
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function Gecis() {
  const git = useNavigate();
  return <button type="button" onClick={() => { void git('/proje-gorevlerim/8'); }}>Öteki görev</button>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('bir görevde yazılan not ve gerekçe, bildirimle açılan öteki göreve geçmez', async () => {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici: { id: 9, ad: 'Deneme Yapan', islemler: ['sayfa.proje-gorevlerim', 'projeler.gorev-isle'] } });
    const id = /^\/projeler\/gorevler\/(\d+)\/ayrinti$/.exec(yol)?.[1];
    return id === undefined ? json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }) : json(200, gorev(Number(id)));
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter initialEntries={['/proje-gorevlerim/7']}>
        <Gecis /><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<RotaEkrani rota={r} />} />)}</Routes>
      </MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Not'), { target: { value: 'Yedinci görevin notu' } });
  fireEvent.click(screen.getByRole('button', { name: 'Geri çevir' }));
  fireEvent.click(screen.getByRole('button', { name: 'Öteki görev' }));
  await screen.findByRole('heading', { name: /Deneme görevi 8/ });
  expect((await screen.findByLabelText<HTMLTextAreaElement>('Not')).value).toBe('');
  expect(screen.queryByRole('button', { name: 'Vazgeç' })).toBeNull();
});
