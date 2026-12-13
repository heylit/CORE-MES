import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BelgeSablonlariCevabi, PostaHesaplariCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { BelgeEpostasi } from './BelgeEpostasi.tsx';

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

const HESAPLAR = {
  hesaplar: [
    { kisiId: 3, ad: 'Örnek Satınalma', adres: 'ornek.satinalma@ornek.local', kayitli: true, sonGonderim: '2026-12-12T09:12:00.000+03:00', sonHata: null },
    { kisiId: 4, ad: 'Örnek Satınalma 2', adres: 'ornek.satinalma2@ornek.local', kayitli: true, sonGonderim: null, sonHata: 'Sunucu kullanıcı adı ve parolayı reddetti (535)' },
    { kisiId: 5, ad: 'Örnek Müdür', adres: null, kayitli: false, sonGonderim: null, sonHata: null },
  ],
  ozellik: { acik: true, neden: null },
} satisfies PostaHesaplariCevabi;
const SABLONLAR = {
  sablonlar: [
    { tur: 'teklif-talebi', konu: 'Teklif Talebi - {RFQ no}', metin: 'Sayın {tedarikçi},', cc: ['satinalma@ornek.local'], ekler: [{ ozet: 'a'.repeat(64), ad: 'ORN Genel Şartlar.pdf', boyut: 2048 }], surum: 2 },
    { tur: 'siparis-emri', konu: 'Satınalma Sipariş Emri - {sipariş no}', metin: 'Sayın {tedarikçi},', cc: [], ekler: [], surum: null },
  ],
  alanAdlari: ['ornek.local'],
} satisfies BelgeSablonlariCevabi;

function belgeAc(ayarlar = () => <p>Belge ayarı listesi</p>) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><BelgeEpostasi ayarlar={ayarlar} /></BildirimSaglayici></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4425: Bildirim ayarları > E-posta > Belge e-postası. Parola hiçbir satırda görünmez.
describe('Belge e-postası sekmesi (4425)', () => {
  it('ayar listesi, hesap tablosu (kayıtlı, hata, yok) ve iki belge şablonu görünür', async () => {
    sunucuKur({ 'GET /bildirimler/eposta/hesaplar': () => json(200, HESAPLAR), 'GET /bildirimler/eposta/belge-sablonlari': () => json(200, SABLONLAR) });
    belgeAc();
    expect(screen.getByText('Belge ayarı listesi')).toBeTruthy();
    const tablo = await screen.findByRole('table', { name: 'E-posta hesapları' });
    expect(within(tablo).getByText('Örnek Satınalma')).toBeTruthy();
    expect(within(tablo).getByText(/Son hata: Sunucu kullanıcı adı/)).toBeTruthy();
    expect(within(tablo).getByText('Yok')).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Teklif talebi' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Sipariş emri' })).toBeTruthy();
  });

  it('özellik kapalıyken nedeni hesaplar kartında yazılır', async () => {
    sunucuKur({
      'GET /bildirimler/eposta/hesaplar': () => json(200, { ...HESAPLAR, ozellik: { acik: false, neden: 'Hesap şifreleme anahtarı sunucunun ortam ayarında yok (TMIV2_POSTA_HESAP_ANAHTARI).' } }),
      'GET /bildirimler/eposta/belge-sablonlari': () => json(200, SABLONLAR),
    });
    belgeAc();
    expect(await screen.findByText(/TMIV2_POSTA_HESAP_ANAHTARI/)).toBeTruthy();
  });
});
