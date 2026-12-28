import { afterEach, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { TurPenceresi } from './KonumAyrinti.tsx';
import { AyarFormu } from './MalzemeAyrinti.tsx';
import { anahtarlar } from './anahtarlar.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Ayar = Parameters<typeof AyarFormu>[0]['ayar'];
type ElleKonum = Parameters<typeof TurPenceresi>[0]['konum'];
const AYAR: Ayar = { kritikSeviye: '5', varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: 1 };
const KONUM: ElleKonum = { id: 4, kod: 'ORN-HURDA', ad: 'ORN-Hurda', tur: 'hurda', surum: 1 } as ElleKonum;
const KONUMLAR = { toplam: 1, satirlar: [{ ...KONUM, id: 9, kod: 'ORN-A1', ad: null, tur: 'goz', aktif: true }] };
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });

// Ekranda olduğu gibi: pencereye canlı sorgunun kaydı verilir.
function Canli<T>({ ciz }: { ciz: (kayit: T) => ReactNode }) {
  const s = useQuery({ queryKey: [...anahtarlar.hepsi, 'deneme'], queryFn: () => api.get<T>('/deneme') });
  return s.data === undefined ? null : ciz(s.data);
}
function kur<T>(kayit: T, yeni: T, yaz: RegExp, ciz: (kayit: T) => ReactNode) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => json(adres.endsWith('/deneme') ? kayit : adres.includes('konum') ? KONUMLAR : {})));
  const d = cakismaSunucusu({ oku: (y) => y === '/deneme', yeni, yaz, yeniSurum: 2 });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter><Canli ciz={ciz} /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  return d;
}
const kaydet = () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); };

acikFormSinavi('Stok ayarı', {
  ac: async () => {
    const d = kur<Ayar>(AYAR, { ...AYAR, kritikSeviye: '80', surum: 2 }, /ayar-duzenle$/, (ayar) => <AyarFormu id={3} ayar={ayar} kapat={vi.fn()} />);
    await screen.findByRole('option', { name: /ORN-A1/ });
    return d;
  },
  yaz: () => { fireEvent.change(screen.getByLabelText(/^Varsayılan konum/), { target: { value: '9' } }); },
  kaydet,
  gorur: () => { expect(screen.getByLabelText<HTMLInputElement>(/^Kritik seviye/).value).toBe('80'); },
});

acikFormSinavi('Konum türü', {
  ac: async () => {
    const d = kur<ElleKonum>(KONUM, { ...KONUM, tur: 'fason', surum: 2 }, /konumlar\/4\/duzenle$/, (konum) => <TurPenceresi konum={konum} kapat={vi.fn()} />);
    await screen.findByLabelText(/^Tür/);
    return d;
  },
  yaz: () => { fireEvent.change(screen.getByLabelText(/^Tür/), { target: { value: 'hurda' } }); },
  kaydet,
  gorur: () => { expect(screen.getByLabelText<HTMLSelectElement>(/^Tür/).value).toBe('fason'); },
});
