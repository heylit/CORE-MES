import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { OdemeSecenekleriCevabi, SiparisBirimleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { SiparisAyarlari } from './SiparisAyarlari.tsx';
import { ayarEkranlari } from './ayar-ekranlari.tsx';

// 4341: Sistem Ayarları > Siparişler iki bölümdür: satış birimleri ve ödeme seçenekleri (çeşit, yöntem). Veriler ORN- örnektir.
const IZ = { acan: { ad: 'ORN Açan', zaman: '2026-12-01T10:00:00+03:00' }, duzenleyen: { ad: 'ORN Düzenleyen', zaman: '2026-12-02T11:30:00+03:00' } };
const BIRIMLER = { birimler: [{ id: 1, ad: 'ORN set', katsayi: '10', temelBirim: 'adet', aktif: true, kalemSayisi: 0, surum: 1, iz: IZ }], temelBirimler: ['adet'] } satisfies SiparisBirimleriCevabi;
const SECENEKLER = {
  secenekler: [
    { id: 1, tur: 'cesit', ad: 'Peşin', vadeli: false, aktif: true, sira: 1, surum: 1, iz: IZ },
    { id: 2, tur: 'cesit', ad: 'Vadeli', vadeli: true, aktif: true, sira: 2, surum: 1 },
    { id: 3, tur: 'yontem', ad: 'Çek', vadeli: false, aktif: true, sira: 1, surum: 1, iz: IZ },
    { id: 4, tur: 'yontem', ad: 'Senet', vadeli: false, aktif: false, sira: 2, surum: 3 },
  ],
} satisfies OdemeSecenekleriCevabi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown }

function sunucuKur(odeme: () => Response = () => json(200, SECENEKLER)) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push({ yontem, yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined });
    if (yontem === 'GET' && yol === '/siparisler/siparis-birimleri') return json(200, BIRIMLER);
    if (yontem === 'GET' && yol === '/siparisler/odeme-secenekleri') return odeme();
    if (yontem === 'POST' && yol.startsWith('/siparisler/odeme-secenekleri/')) return json(200, SECENEKLER);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return istekler;
}
const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');

function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><SiparisAyarlari /></BildirimSaglayici></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4341: Sistem Ayarları > Siparişler > ödeme seçenekleri', () => {
  it('T10: bölüm yalnız ayarlar.yaz işlemiyle açılır; satış birimleri ve ödeme seçenekleri aynı sayfadadır', async () => {
    expect(ayarEkranlari.find((a) => a.anahtar === 'siparisler')?.islem).toBe('ayarlar.yaz');
    sunucuKur();
    ac();
    expect(await screen.findByText('Satış birimleri')).toBeTruthy();
    expect(screen.getByText('Ödeme çeşitleri')).toBeTruthy();
    expect(screen.getByText('Ödeme yöntemleri')).toBeTruthy();
  });

  it('çeşitler vadesiyle, yöntemler durumuyla ayrı tabloda listelenir', async () => {
    sunucuKur();
    ac();
    const cesitler = await screen.findByRole('table', { name: 'Ödeme çeşitleri' });
    expect(within(cesitler).getByText('Süre sorulur')).toBeTruthy();
    expect(within(cesitler).queryByText('Çek')).toBeNull();
    const yontemler = screen.getByRole('table', { name: 'Ödeme yöntemleri' });
    const senet = within(within(yontemler).getAllByRole('row').find((r) => r.textContent?.includes('Senet'))!);
    expect(senet.getByText('Pasif')).toBeTruthy();
  });

  it.each(['Satış birimleri', 'Ödeme çeşitleri', 'Ödeme yöntemleri'])('5047: %s kaydı açanı ve son düzenleyeni gösterir', async (etiket) => {
    sunucuKur();
    ac();
    const tablo = within(await screen.findByRole('table', { name: etiket }));
    expect(tablo.getByRole('columnheader', { name: /Açan \/ düzenleyen/ })).toBeTruthy();
    expect(tablo.getByText('ORN Açan')).toBeTruthy();
    expect(tablo.getByText('ORN Düzenleyen')).toBeTruthy();
  });

  it.each(['Satış birimleri', 'Ödeme çeşitleri', 'Ödeme yöntemleri'])('5047: %s geniş ekranda karta dönmez, yana kayar', async (etiket) => {
    sunucuKur();
    ac();
    expect((await screen.findByRole('table', { name: etiket })).closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
  });

  it('yeni vadeli çeşit adı ve vadeli işaretiyle eklenir; formda metin önizlenir', async () => {
    const istekler = sunucuKur();
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Çeşit ekle' }));
    fireEvent.change(screen.getByLabelText(/^Ad/), { target: { value: ' Fatura tarihinden ' } });
    fireEvent.click(screen.getByLabelText(/^Vadeli \(seçince/));
    expect(screen.getByText('Formda: Fatura tarihinden 30 gün vadeli')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/odeme-secenekleri/ekle', govde: { tur: 'cesit', ad: 'Fatura tarihinden', vadeli: true } });
  });

  it('yöntem formunda vadeli işareti yoktur; T8: pasif yöntem sürümle yeniden aktif edilir', async () => {
    const istekler = sunucuKur();
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Senet düzenle' }));
    expect(screen.queryByLabelText(/^Vadeli \(seçince/)).toBeNull();
    fireEvent.click(screen.getByLabelText(/^Aktif/));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/odeme-secenekleri/4/guncelle', govde: { ad: 'Senet', vadeli: false, aktif: true, surum: 3 } });
  });

  it('liste boşsa elle yazılacağı söylenir; liste alınamazsa hata ve yenile görünür', async () => {
    sunucuKur(() => json(200, { secenekler: [] }));
    ac();
    expect(await screen.findAllByText('Seçenek yok. Formda yalnız elle yazılır.')).toHaveLength(2);
    cleanup();
    sunucuKur(() => json(500, { kod: 'SUNUCU', mesaj: 'Beklenmeyen hata.' } satisfies HataGovdesi));
    ac();
    expect((await screen.findAllByRole('button', { name: 'Yeniden dene' })).length).toBeGreaterThan(0);
  });
});
