import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { Ayar, AyarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { BelgeSablonlariCevabi, BelgeSablonu, PostaHesaplariCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { BelgeEpostasi } from './BelgeEpostasi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const acKapa = (anahtar: string, baslik: string): Ayar => ({ anahtar, baslik, aciklama: 'A', tur: 'boolean', deger: false });
const AYARLAR: AyarlarCevabi = { ayarlar: [acKapa('bildirim.belge-epostasi', 'Belge e-postası'), acKapa('bildirim.eposta', 'E-posta gönderimi')] };
type Isleyici = (govde: unknown) => Response;
function sunucuKur(yollar: Record<string, Isleyici>) {
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde });
    if (yol === '/ayarlar') return json(200, AYARLAR);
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
const TEKLIF_SABLONU = {
  tur: 'teklif-talebi', konu: 'Teklif Talebi - {RFQ no}', metin: 'Sayın {tedarikçi},', cc: ['satinalma@ornek.local'],
  ekler: [{ ozet: 'a'.repeat(64), ad: 'ORN Genel Şartlar.pdf', boyut: 2048 }], surum: 2,
} satisfies BelgeSablonu;
const SIPARIS_SABLONU = { tur: 'siparis-emri', konu: 'Satınalma Sipariş Emri - {sipariş no}', metin: 'Sayın {tedarikçi},', cc: [], ekler: [], surum: null } satisfies BelgeSablonu;
const SABLONLAR = { sablonlar: [TEKLIF_SABLONU, SIPARIS_SABLONU], alanAdlari: ['ornek.local'] } satisfies BelgeSablonlariCevabi;

function belgeAc(islemler: Islem[] = ['ayarlar.yaz', 'bildirim.eposta-yonet']) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><BelgeEpostasi /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4425: Bildirim ayarları > E-posta > Belge e-postası. Parola hiçbir satırda görünmez.
describe('Belge e-postası sekmesi (4425)', () => {
  it('ayar listesi, hesap tablosu (kayıtlı, hata, yok) ve iki belge şablonu görünür', async () => {
    sunucuKur({ 'GET /bildirimler/eposta/hesaplar': () => json(200, HESAPLAR), 'GET /bildirimler/eposta/belge-sablonlari': () => json(200, SABLONLAR) });
    belgeAc();
    expect(await screen.findByRole('switch', { name: 'Belge e-postası' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'E-posta gönderimi' })).toBeNull();
    const tablo = await screen.findByRole('table', { name: 'E-posta hesapları' });
    expect(within(tablo).getByText('Örnek Satınalma')).toBeTruthy();
    expect(within(tablo).getByText(/Son hata: Sunucu kullanıcı adı/)).toBeTruthy();
    expect(within(tablo).getByText('Yok')).toBeTruthy();
    const teklif = await screen.findByRole('group', { name: 'Teklif talebi şablonu' });
    expect((within(teklif).getByLabelText('Konu') as HTMLInputElement).value).toBe('Teklif Talebi - {RFQ no}');
    expect(screen.getByRole('button', { name: 'Sipariş emri' })).toBeTruthy();
  });

  it('özellik kapalıyken nedeni hesaplar kartında yazılır', async () => {
    sunucuKur({
      'GET /bildirimler/eposta/hesaplar': () => json(200, { ...HESAPLAR, ozellik: { acik: false, neden: 'Posta hesabı şifreleme anahtarı sunucuda tanımlı değil; bilgi işlem tanımlar.' } }),
      'GET /bildirimler/eposta/belge-sablonlari': () => json(200, SABLONLAR),
    });
    belgeAc();
    expect(await screen.findByText(/şifreleme anahtarı sunucuda tanımlı değil/)).toBeTruthy();
  });

  it('yönetici kişi adına parola girer: pencere yönetici ucuna gönderir, parola ekranda kalmaz; adresi olmayan satırda eylem yok', async () => {
    const istekler = sunucuKur({
      'GET /bildirimler/eposta/hesaplar': () => json(200, HESAPLAR),
      'GET /bildirimler/eposta/belge-sablonlari': () => json(200, SABLONLAR),
      'POST /bildirimler/eposta/hesaplar/4/parola': () => json(200, HESAPLAR),
    });
    belgeAc();
    const tablo = await screen.findByRole('table', { name: 'E-posta hesapları' });
    const mudur = within(tablo).getByText('Örnek Müdür').closest('tr');
    expect(mudur && within(mudur).queryByRole('button')).toBeNull();
    const satir = within(tablo).getByText('Örnek Satınalma 2').closest('tr');
    if (!satir) throw new Error('satır yok');
    fireEvent.click(within(satir).getByRole('button', { name: 'Parolayı değiştir' }));
    const pencere = await screen.findByRole('dialog', { name: 'Örnek Satınalma 2: e-posta parolası' });
    fireEvent.change(within(pencere).getByLabelText('E-posta parolası'), { target: { value: 'ORN-yonetici-2' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Örnek Satınalma 2 için parola şifreli kaydedildi.')).toBeTruthy();
    expect(istekler.find((i) => i.yontem === 'POST')).toEqual({ yontem: 'POST', yol: '/bildirimler/eposta/hesaplar/4/parola', govde: { parola: 'ORN-yonetici-2' } });
    expect(document.body.innerHTML.includes('ORN-yonetici-2')).toBe(false);
  });

  it("4444: iş e-postası olmayan satırda İK kartına bağlantı yalnız İK'yı görene çıkar; parola düğmesi yine yok", async () => {
    sunucuKur({ 'GET /bildirimler/eposta/hesaplar': () => json(200, HESAPLAR), 'GET /bildirimler/eposta/belge-sablonlari': () => json(200, SABLONLAR) });
    belgeAc(['bildirim.eposta-yonet', 'ik.oku']);
    const mudur = within(await screen.findByRole('table', { name: 'E-posta hesapları' })).getByText('Örnek Müdür').closest('tr');
    if (!mudur) throw new Error('satır yok');
    expect(within(mudur).getByText(/İK'da iş e-postası yok/)).toBeTruthy();
    expect(within(mudur).getByRole('link', { name: 'İK kartında adres gir' }).getAttribute('href')).toBe('/ik/personel');
    expect(within(mudur).queryByRole('button')).toBeNull();
    cleanup();
    belgeAc(['bildirim.eposta-yonet']);
    const mudur2 = within(await screen.findByRole('table', { name: 'E-posta hesapları' })).getByText('Örnek Müdür').closest('tr');
    expect(mudur2 && within(mudur2).getByText(/İK'da iş e-postası yok/)).toBeTruthy();
    expect(mudur2 && within(mudur2).queryByRole('link')).toBeNull();
  });

  it('hesap silme onay ister; onaylanınca yönetici silme ucu çağrılır', async () => {
    const istekler = sunucuKur({
      'GET /bildirimler/eposta/hesaplar': () => json(200, HESAPLAR),
      'GET /bildirimler/eposta/belge-sablonlari': () => json(200, SABLONLAR),
      'POST /bildirimler/eposta/hesaplar/3/sil': () => json(200, { ...HESAPLAR, hesaplar: HESAPLAR.hesaplar.map((h) => (h.kisiId === 3 ? { ...h, kayitli: false } : h)) }),
    });
    belgeAc();
    fireEvent.click(await screen.findByRole('button', { name: 'Örnek Satınalma hesabını sil' }));
    const pencere = await screen.findByRole('dialog', { name: 'E-posta hesabı silinsin mi?' });
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sil' }));
    expect(await screen.findByText('Örnek Satınalma hesabı silindi.')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/bildirimler/eposta/hesaplar/3/sil')).toBe(true);
  });

  it('şablon formu: tür seçilir, konu, metin ve CC sürümle kaydedilir; CC virgül ve boşlukla ayrılır', async () => {
    const kaydedilen = { ...SIPARIS_SABLONU, konu: 'ORN Sipariş - {sipariş no}', cc: ['satinalma@ornek.local', 'muhasebe@ornek.local'], surum: 1 };
    const istekler = sunucuKur({
      'GET /bildirimler/eposta/hesaplar': () => json(200, HESAPLAR),
      'GET /bildirimler/eposta/belge-sablonlari': () => json(200, SABLONLAR),
      'POST /bildirimler/eposta/belge-sablonlari/siparis-emri/degistir': () => json(200, { ...SABLONLAR, sablonlar: [TEKLIF_SABLONU, kaydedilen] }),
    });
    belgeAc();
    fireEvent.click(await screen.findByRole('button', { name: 'Sipariş emri' }));
    const form = await screen.findByRole('group', { name: 'Sipariş emri şablonu' });
    expect(within(form).getByText(/Satınalma Sipariş Emri PDF'i/)).toBeTruthy();
    expect(within(form).getByText(/Yalnız şirket adresleri \(ornek\.local\)/)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('Konu'), { target: { value: 'ORN Sipariş - {sipariş no}' } });
    fireEvent.change(within(form).getByLabelText('Varsayılan CC'), { target: { value: 'satinalma@ornek.local, muhasebe@ornek.local;' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Sipariş emri şablonu kaydedildi.')).toBeTruthy();
    expect(istekler.find((i) => i.yontem === 'POST')).toEqual({
      yontem: 'POST', yol: '/bildirimler/eposta/belge-sablonlari/siparis-emri/degistir',
      govde: { konu: 'ORN Sipariş - {sipariş no}', metin: 'Sayın {tedarikçi},', cc: ['satinalma@ornek.local', 'muhasebe@ornek.local'], surum: null },
    });
    await waitFor(() => { expect((within(screen.getByRole('group', { name: 'Sipariş emri şablonu' })).getByLabelText('Konu') as HTMLInputElement).value).toBe('ORN Sipariş - {sipariş no}'); });
  });

  it('sunucu reddederse ileti görünür ve form yazılanı korur', async () => {
    sunucuKur({
      'GET /bildirimler/eposta/hesaplar': () => json(200, HESAPLAR),
      'GET /bildirimler/eposta/belge-sablonlari': () => json(200, SABLONLAR),
      'POST /bildirimler/eposta/belge-sablonlari/teklif-talebi/degistir': () => json(400, { kod: 'DOGRULAMA', mesaj: 'Varsayılan CC yalnız şirket adresleri olabilir.' }),
    });
    belgeAc();
    const form = await screen.findByRole('group', { name: 'Teklif talebi şablonu' });
    fireEvent.change(within(form).getByLabelText('Varsayılan CC'), { target: { value: 'orn@baska.example' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Varsayılan CC yalnız şirket adresleri olabilir.')).toBeTruthy();
    expect((within(form).getByLabelText('Varsayılan CC') as HTMLInputElement).value).toBe('orn@baska.example');
  });

  it('sabit ek: dosya yüklenip özetiyle eklenir; çıkarmak onay ister', async () => {
    const ekli = { ozet: 'b'.repeat(64), ad: 'ORN-sartlar.pdf', boyut: 15 };
    const istekler = sunucuKur({
      'GET /bildirimler/eposta/hesaplar': () => json(200, HESAPLAR),
      'GET /bildirimler/eposta/belge-sablonlari': () => json(200, SABLONLAR),
      'POST /dosyalar/eksikler': () => json(200, { eksikler: [] }),
      'POST /bildirimler/eposta/belge-sablonlari/teklif-talebi/ekler/ekle': () => json(200, {
        ...SABLONLAR, sablonlar: [{ ...TEKLIF_SABLONU, ekler: [...TEKLIF_SABLONU.ekler, ekli] }, SIPARIS_SABLONU],
      }),
      [`POST /bildirimler/eposta/belge-sablonlari/teklif-talebi/ekler/${'a'.repeat(64)}/sil`]: () => json(200, {
        ...SABLONLAR, sablonlar: [{ ...TEKLIF_SABLONU, ekler: [] }, SIPARIS_SABLONU],
      }),
    });
    belgeAc();
    const form = await screen.findByRole('group', { name: 'Teklif talebi şablonu' });
    expect(within(form).getByText('ORN Genel Şartlar.pdf (2 KB)')).toBeTruthy();
    const dosya = Object.defineProperty(new File(['%PDF-1.7 deneme'], 'ORN-sartlar.pdf', { type: 'application/pdf' }), 'arrayBuffer', {
      configurable: true, value: async () => new TextEncoder().encode('%PDF-1.7 deneme').buffer,
    });
    fireEvent.change(within(form).getByLabelText('Dosya ekle'), { target: { files: [dosya] } });
    expect(await screen.findByText('ORN-sartlar.pdf sabit eklere eklendi.')).toBeTruthy();
    const ekle = istekler.find((i) => i.yol.endsWith('/ekler/ekle'));
    expect(ekle?.govde).toEqual({ ozet: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown, ad: 'ORN-sartlar.pdf' });
    expect(istekler.findIndex((i) => i.yol === '/dosyalar/eksikler')).toBeLessThan(istekler.indexOf(ekle as never));

    fireEvent.click(within(form).getByRole('button', { name: 'ORN Genel Şartlar.pdf çıkar' }));
    const pencere = await screen.findByRole('dialog', { name: 'Sabit ek çıkarılsın mı?' });
    expect(istekler.some((i) => i.yol.endsWith('/sil'))).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Çıkar' }));
    expect(await screen.findByText('ORN Genel Şartlar.pdf sabit eklerden çıkarıldı.')).toBeTruthy();
    expect(istekler.some((i) => i.yol === `/bildirimler/eposta/belge-sablonlari/teklif-talebi/ekler/${'a'.repeat(64)}/sil`)).toBe(true);
  });
});
