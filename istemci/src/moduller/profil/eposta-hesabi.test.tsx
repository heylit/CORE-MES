import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

  it('satışta yazan kişi de kartı görür (satış teklifi; 4519 a)', async () => {
    sunucuKur({ 'GET /oturum': oturum(['siparisler.yaz']), 'GET /bildirimler/posta-hesabim': () => json(200, HESAP) });
    ac();
    expect(await screen.findByRole('heading', { name: 'E-posta hesabı' })).toBeTruthy();
    expect(screen.getByText('Teklif, sipariş ve satış teklifi belgeleri sizin adresinizden gider')).toBeTruthy();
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

  it('parola yazılıp kaydedilir; alan boşalır, kart kayıtlı der ve parola ekranda kalmaz', async () => {
    const istekler = sunucuKur({
      'GET /oturum': oturum(['satin-alma.yaz']),
      'GET /bildirimler/posta-hesabim': () => json(200, HESAP),
      'POST /bildirimler/posta-hesabim/kaydet': () => json(200, { ...HESAP, kayitli: true, kaydedildi: '2026-12-13T09:00:00+03:00' }),
    });
    ac();
    const alan = await screen.findByLabelText('E-posta parolası');
    expect(alan.getAttribute('type')).toBe('password');
    fireEvent.change(alan, { target: { value: 'ORN-parola-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Kayıtlı')).toBeTruthy();
    expect(istekler.find((i) => i.yol === '/bildirimler/posta-hesabim/kaydet')?.govde).toEqual({ parola: 'ORN-parola-1' });
    expect(screen.queryByLabelText('E-posta parolası')).toBeNull();
    expect(document.body.innerHTML.includes('ORN-parola-1')).toBe(false);
  });

  it('kayıtlı hesapta deneme sonucu bildirilir; silme onay ister, onaydan sonra parola formu döner', async () => {
    const istekler = sunucuKur({
      'GET /oturum': oturum(['satin-alma.yaz']),
      'GET /bildirimler/posta-hesabim': () => json(200, { ...HESAP, kayitli: true }),
      'POST /bildirimler/posta-hesabim/dene': () => json(200, { sonuc: 'gonderilemedi', neden: 'Sunucu kullanıcı adı ve parolayı reddetti (535)' }),
      'POST /bildirimler/posta-hesabim/sil': () => json(200, HESAP),
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Deneme postası gönder' }));
    expect(await screen.findByText(/Deneme postası gitmedi: Sunucu kullanıcı adı ve parolayı reddetti/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hesabı sil' }));
    const pencere = await screen.findByRole('dialog', { name: 'E-posta hesabı silinsin mi?' });
    expect(istekler.some((i) => i.yol === '/bildirimler/posta-hesabim/sil')).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sil' }));
    expect(await screen.findByLabelText('E-posta parolası')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/bildirimler/posta-hesabim/sil')).toBe(true);
  });
});
