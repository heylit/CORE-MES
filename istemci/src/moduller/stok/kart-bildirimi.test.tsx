import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AcilanKart } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { useAcilanKartBildirimi, useKartBildirimi } from './kart-bildirimi.tsx';

// 4595 a: refakat kaydı teslimle sessizce açılır; yalnız reçete dışı lotla açılan kart (4348 A1) uyarı olarak söylenir.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Gonderim({ kartlar }: { kartlar: AcilanKart[] }) {
  const soyle = useAcilanKartBildirimi('gidiyor');
  return <button type="button" onClick={() => soyle(kartlar)}>Gönder</button>;
}
function DepoTeslimi({ kartlar }: { kartlar: AcilanKart[] }) {
  const soyle = useKartBildirimi();
  return <button type="button" onClick={() => { void soyle({ uretimEmriId: 77, partiId: 8, malzemeId: 901, acilanKartlar: kartlar }); }}>Teslim</button>;
}
function ciz(ogesi: React.ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici>{ogesi}</BildirimSaglayici></QueryClientProvider>);
}

describe('refakat kaydı bildirimi (4595 a)', () => {
  it('uyarısız açılan kart söylenmez; sunucu sorulmaz', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    ciz(<Gonderim kartlar={[{ id: 51, etiket: 'UE-000077-P1' }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Gönder' }));
    expect(screen.queryByText(/Refakat/)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('reçete dışı lotla açılan kart uyarıyla söylenir; birden çok kart tek iletide', async () => {
    ciz(<Gonderim kartlar={[{ id: 51, etiket: 'UE-000077-P1', uyari: 'Lot emrin reçetesinde yok.' }, { id: 52, etiket: 'UE-000077-P2' }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Gönder' }));
    expect(await screen.findByText('Lot emrin reçetesinde yok. Refakat kaydı UE-000077-P1 bu teslimle açıldı ve gidiyor.')).toBeTruthy();
  });
  it('Hazırlık teslimi de yalnız uyarıyı söyler', async () => {
    ciz(<DepoTeslimi kartlar={[{ id: 51, etiket: 'UE-000077-P1', uyari: 'Lot emrin reçetesinde yok.' }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Teslim' }));
    expect(await screen.findByText(/Lot emrin reçetesinde yok\. Refakat kaydı UE-000077-P1/)).toBeTruthy();
  });
});
