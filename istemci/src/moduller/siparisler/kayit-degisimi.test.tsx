import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import type { SiparisAyrintisi, TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { RotaEkrani } from '../../ortak/rota/rota-ekrani.tsx';
import { rotalar } from './rotalar.tsx';
import { KOK, json, sunucuKur } from './test-ortak.tsx';

const YONETICI = { id: 1, ad: 'Deneme Yonetici', islemler: [...KOK, 'siparisler.yaz' as const, 'siparisler.onayla' as const, 'siparisler.fiyat-oku' as const] };
const teklif = (id: number, termin: string): TeklifAyrintisi => ({
  id, no: `ST-DENEME-${String(id)}`, durum: 'kabul', firmaId: 7, firmaAd: `Deneme Musteri ${String(id)}`, firmaKodu: null, baslik: null, talepTarihi: '2026-10-01', istenenTarih: termin, paraBirimi: 'TRY',
  aciklama: null, not: null, kabulSurumu: 1, siparisId: null, surum: 5, arsiv: null, olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, olusturanId: 1,
  kdvSecenekleri: { genel: '20.00', oranlar: ['10.00', '20.00'] }, satirlar: [], surumler: [],
} as unknown as TeklifAyrintisi);
const siparis = (id: number): SiparisAyrintisi => ({
  id, no: `SS-DENEME-${String(id)}`, durum: 'onayli', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, musteriSiparisNo: null, siparisTarihi: '2026-10-01', termin: '2099-10-30', paraBirimi: 'TRY', kdvOrani: '20.00',
  odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null, araToplam: '0.00', kdvTutari: '0.00', genelToplam: '0.00', iptalNedeni: null,
  olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, onayZamani: '2026-10-02T09:00:00+03:00', surum: 2, arsiv: null, satirlar: [], proje: null,
} as unknown as SiparisAyrintisi);
function Gecis({ hedef }: { hedef: string }) {
  const git = useNavigate();
  return <button type="button" onClick={() => { void git(hedef); }}>Öteki kayıt</button>;
}
function ac(adres: string, hedef: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter initialEntries={[adres]}>
        <Gecis hedef={hedef} /><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<RotaEkrani rota={r} />} />)}</Routes>
      </MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Bir kayıttan ötekine geçince', () => {
  it('teklif: öteki teklifin termini ve müşteri sipariş numarası bu teklifin siparişine yazılmaz', async () => {
    sunucuKur(YONETICI, (y, yol) => {
      if (y !== 'GET') return undefined;
      if (yol === '/siparisler/teklifler/21') return json(200, teklif(21, '2099-01-15'));
      if (yol === '/siparisler/teklifler/22') return json(200, teklif(22, '2099-06-30'));
      return undefined;
    });
    ac('/siparisler/teklifler/21', '/siparisler/teklifler/22');
    fireEvent.click(await screen.findByRole('button', { name: 'Satış siparişine dönüştür' }));
    let pencere = await screen.findByRole('dialog', { name: 'Satış siparişine dönüştür' });
    fireEvent.change(within(pencere).getByLabelText('Müşteri sipariş no'), { target: { value: 'DM-21' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Öteki kayıt' }));
    await screen.findByRole('heading', { name: /ST-DENEME-22/ });
    fireEvent.click(await screen.findByRole('button', { name: 'Satış siparişine dönüştür' }));
    pencere = await screen.findByRole('dialog', { name: 'Satış siparişine dönüştür' });
    expect((within(pencere).getByLabelText(/^Termin/) as HTMLInputElement).value).toBe('2099-06-30');
    expect((within(pencere).getByLabelText('Müşteri sipariş no') as HTMLInputElement).value).toBe('');
  });

  it('sipariş: açık onay penceresi öteki siparişe geçmez', async () => {
    sunucuKur(YONETICI, (y, yol) => {
      if (y !== 'GET') return undefined;
      if (yol === '/siparisler/5') return json(200, siparis(5));
      if (yol === '/siparisler/6') return json(200, siparis(6));
      return undefined;
    });
    ac('/siparisler/5', '/siparisler/6');
    await screen.findByRole('heading', { name: /SS-DENEME-5/ });
    fireEvent.click(await screen.findByRole('button', { name: 'Tamamlandı olarak kapat' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Öteki kayıt', hidden: true }));
    await screen.findByRole('heading', { name: /SS-DENEME-6/, hidden: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
