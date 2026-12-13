import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { PostaHesabimCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { EpostaHesabiKarti } from './EpostaHesabi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
type Isleyici = (govde: unknown) => Response;
function sunucuKur(yollar: Record<string, Isleyici>) {
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde });
    const isle = yollar[`${yontem} ${yol}`];
    return isle ? isle(govde) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}
const oturum = (islemler: string[]) => () => json(200, { kullanici: { id: 9, kullaniciAdi: 'deneme', adSoyad: 'Deneme Satınalma', roller: [], islemler } });
const HESAP = {
  adres: 'ornek.satinalma@ornek.local', kayitli: false, kaydedildi: null, sonDeneme: null, sonSonuc: null, sonHata: null,
  ozellik: { acik: true, neden: null },
} satisfies PostaHesabimCevabi;

function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><MemoryRouter initialEntries={['/profil']}><EpostaHesabiKarti /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4425: Profilim > E-posta hesabı. Adres İK'daki iş e-postasıdır; kart yalnız belge gönderebilen kişide görünür.
describe('Profilim e-posta hesabı kartı (4425)', () => {
  it('satın almada yazan kişi adresini ve hesabın kayıtlı olmadığını görür', async () => {
    sunucuKur({ 'GET /oturum': oturum(['satin-alma.yaz']), 'GET /bildirimler/posta-hesabim': () => json(200, HESAP) });
    ac();
    expect(await screen.findByRole('heading', { name: 'E-posta hesabı' })).toBeTruthy();
    expect(await screen.findByText('Kayıtlı değil')).toBeTruthy();
    expect(screen.getByText((_, e) => e?.tagName === 'DD' && e.textContent === 'ornek.satinalma@ornek.local')).toBeTruthy();
  });

  it('belge göndermeyen kişide kart görünmez ve hesap okunmaz', async () => {
    const istekler = sunucuKur({ 'GET /oturum': oturum([]), 'GET /bildirimler/posta-hesabim': () => json(200, HESAP) });
    ac();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/oturum')).toBe(true));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('heading', { name: 'E-posta hesabı' })).toBeNull();
    expect(istekler.some((i) => i.yol === '/bildirimler/posta-hesabim')).toBe(false);
  });

  it('özellik kapalıyken nedeni kartta yazılır', async () => {
    sunucuKur({
      'GET /oturum': oturum(['satin-alma.yaz']),
      'GET /bildirimler/posta-hesabim': () => json(200, { ...HESAP, ozellik: { acik: false, neden: 'Belge e-postası kapalı (Bildirim ayarları > E-posta > Belge e-postası).' } }),
    });
    ac();
    expect(await screen.findByText(/Belge e-postası kapalı/)).toBeTruthy();
  });
});
