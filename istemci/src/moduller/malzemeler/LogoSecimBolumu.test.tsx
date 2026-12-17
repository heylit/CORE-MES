import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ISTEK_KIMLIGI_BASLIGI, istekKimligiMi } from '#paylasilan/istek-kimligi.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { AlinacakLogoKarti } from './LogoMalzemeGecisi.tsx';
import { LogoAlmaPenceresi, LogoSecimBolumu } from './LogoSecimBolumu.tsx';

// 4463 (kart B + a): seçicinin "Logo'da" bölümü. Yazma bitince kendiliğinden sorulur; seçiciyi kullanan herkes görür, CORE'a almak yalnız
// malzemeler.yaz; alınan kart taslaktır. Veriler uydurmadır (ORN-).
type Kart = LogoSeciciAramaCevabi['kartlar'][number];
const ortak = { birimSeti: 'ADET', kartTuru: '13', kartTuruAdi: 'Tüketim malı', koduUyar: true } as const;
const KARTLAR: Kart[] = [
  { ...ortak, logoKayitNo: 40, kod: 'ORN-LG-1040', ad: 'ORN rulman 40', aktif: true, durum: 'yeni', tmi: null },
  { ...ortak, logoKayitNo: 41, kod: 'ORN-LG-1041', ad: 'ORN rulman 41', aktif: true, durum: 'bagli', tmi: { kimlik: 'k41', stokKodu: 'SR-ORN-00041', onayDurumu: 'aktif', surum: 2 } },
  { ...ortak, logoKayitNo: 42, kod: 'ORN-LG-1042', ad: 'ORN rulman 42', aktif: false, durum: 'yeni', tmi: null },
  { ...ortak, logoKayitNo: 43, kod: 'SR-ORN-00043', ad: 'ORN rulman 43', aktif: true, durum: 'bagsiz', tmi: { kimlik: 'k43', stokKodu: 'SR-ORN-00043', onayDurumu: 'aktif', surum: 1 } },
  { ...ortak, logoKayitNo: 44, kod: 'ORN-LG-1044', ad: 'ORN rulman 44', aktif: true, durum: 'kod-cakismasi', tmi: { kimlik: 'k44', stokKodu: 'SR-ORN-00044', onayDurumu: 'aktif', surum: 1 } },
];
const json = (kod: number, govde: unknown) => new Response(JSON.stringify(govde), { status: kod });

function sunucuKur(o: { islemler?: Kullanici['islemler']; cevap?: LogoSeciciAramaCevabi | number | ((sira: number) => LogoSeciciAramaCevabi) } = {}) {
  const istekler: { yontem: string; yol: string; govde: unknown; kimlik: string | null }[] = [];
  const kullanici: Kullanici = { id: 1, ad: 'Deneme', islemler: o.islemler ?? ['sayfa.malzemeler', 'malzemeler.yaz'] };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const kimlik = new Headers(secenek?.headers).get(ISTEK_KIMLIGI_BASLIGI);
    istekler.push({ yontem, yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) : null, kimlik });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol.startsWith('/malzeme-secici-logo?')) {
      if (typeof o.cevap === 'function') return json(200, o.cevap(istekler.filter((i) => i.yol.startsWith('/malzeme-secici-logo?')).length));
      if (typeof o.cevap === 'number') return json(o.cevap, { kod: 'YETKI', mesaj: 'yok' });
      return json(200, o.cevap ?? { durum: 'tamam', ileti: null, kartlar: KARTLAR });
    }
    // Uç tekrar korumalıdır: sunucu gibi kimliksiz isteği reddeder (4554).
    if (yol === '/logo-gecisi/malzeme-ekle') return istekKimligiMi(kimlik) ? json(200, { eklenen: 1 }) : json(400, { kod: 'GECERSIZ', mesaj: 'Bu komut istek kimliği ister.' });
    if (yol === '/malzeme-logo-durumu') return json(200, { kartlar: [], karsiliklar: [], kartTuruSecenekleri: [], karsilikYazabilir: false });
    if (yol === '/malzeme-birimleri') return json(200, { birimler: [{ kod: 'adet', aktif: true }] });
    if (yontem === 'POST' && yol.endsWith('/al')) return json(200, { id: 'k40', stok_kodu: 'SR-ORN-00040', eslendi: false });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  return istekler;
}

function Deneme({ ilk = 'rulman' }: { ilk?: string }) {
  const [metin, metinYaz] = useState(ilk);
  const [alinan, alinanYaz] = useState<AlinacakLogoKarti | null>(null);
  return (
    <div>
      <input aria-label="Malzeme" value={metin} onChange={(o) => metinYaz(o.target.value)} />
      <LogoSecimBolumu metin={metin} alIste={alinanYaz} kartIsteYolu="/malzemeler/kart-iste" />
      {alinan && <LogoAlmaPenceresi satir={alinan} kapat={() => alinanYaz(null)} />}
    </div>
  );
}
function ac(ekran = <Deneme />) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider>);
}
const aramalar = (i: { yol: string }[]) => i.filter((x) => x.yol.startsWith('/malzeme-secici-logo?')).map((x) => x.yol);
const satir = (kod: string) => screen.getByText(kod).closest('li')!;
const bolum = () => screen.findByRole('region', { name: "Logo'da" }, { timeout: 2500 });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4463 seçicinin Logo bölümü', () => {
  it('T11 yazma bitince bir kez sorar; satırda CORE\'a al, CORE\'daki kart, pasif ve kod çakışması', async () => {
    const istekler = sunucuKur();
    ac(<Deneme ilk="ru" />);
    fireEvent.change(screen.getByLabelText('Malzeme'), { target: { value: 'rul' } });
    await act(async () => { await new Promise((c) => setTimeout(c, 300)); });
    fireEvent.change(screen.getByLabelText('Malzeme'), { target: { value: 'rulman' } });
    const b = await bolum();
    await within(b).findByText('ORN-LG-1040', {}, { timeout: 2500 });
    expect(aramalar(istekler)).toEqual(['/malzeme-secici-logo?q=rulman']);
    expect(within(satir('ORN-LG-1040')).getByRole('button', { name: "ORN-LG-1040 CORE'a al" })).toBeTruthy();
    expect(within(satir('ORN-LG-1041')).getByText("CORE'da: SR-ORN-00041")).toBeTruthy();
    expect(within(satir('ORN-LG-1042')).getByText("Logo'da pasif, alınmaz")).toBeTruthy();
    expect(within(satir('ORN-LG-1042')).queryByRole('button')).toBeNull();
    expect(within(satir('ORN-LG-1044')).getByText('Kod çakışması')).toBeTruthy();
    // Logo kodu CORE'da bağsız bir kartta varsa alınmaz; rozet aynı kodu söyler.
    const ayniKod = screen.getByText('ORN rulman 43').closest('li')!;
    expect(within(ayniKod).getByText("CORE'da aynı kod: SR-ORN-00043")).toBeTruthy();
    expect(within(ayniKod).queryByRole('button')).toBeNull();
    expect(within(satir('ORN-LG-1044')).queryByRole('button')).toBeNull();
  });

  it('4540 (5): Logo satırında malzeme cinsi birim setinin yanında yazar', async () => {
    sunucuKur();
    ac();
    await bolum();
    expect((await screen.findByText('ORN-LG-1040', {}, { timeout: 2500 })).parentElement?.textContent).toBe('ORN-LG-1040 · Tüketim malı · ADET');
  });

  it('T11 malzeme yazamayan görür ama alamaz; kart isteme bağlantısı', async () => {
    sunucuKur({ islemler: ['satin-alma.talep-ac'] });
    ac();
    const b = await bolum();
    await within(b).findByText('ORN-LG-1040', {}, { timeout: 2500 });
    expect(within(b).queryByRole('button', { name: /CORE'a al/ })).toBeNull();
    expect(within(satir('ORN-LG-1040')).getByRole('link', { name: 'Kart açılmasını iste' }).getAttribute('href')).toBe('/malzemeler/kart-iste');
  });

  it('T12 CORE\'a al: önce kart kopyaya yazılır, pencere açılır; taslak açılınca satır "onaydan sonra seçilir" der', async () => {
    const istekler = sunucuKur();
    ac();
    const b = await bolum();
    fireEvent.click(await within(b).findByRole('button', { name: "ORN-LG-1040 CORE'a al" }, { timeout: 2500 }));
    expect(await screen.findByRole('dialog', { name: "Logo'dan al" })).toBeTruthy();
    // 4540 (4, 5): pencere önce ne açılacağını gösterir: Logo kodu, ad, malzeme cinsi, birim seti ve taslak notu.
    const pencere = screen.getByRole('dialog', { name: /Logo'dan al/ });
    const kunye = (dt: string) => within(pencere).getByText(dt).nextElementSibling?.textContent;
    expect(kunye('Logo kodu')).toBe('ORN-LG-1040');
    expect(kunye('Malzeme cinsi')).toBe('Tüketim malı');
    expect(kunye('Birim seti')).toBe('ADET');
    expect(within(pencere).getByText(/kart açılır; Katalog'da tamamlanıp onaylanınca kesinleşir/)).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('/al'))).toBe(false);
    expect(istekler.find((i) => i.yol === '/logo-gecisi/malzeme-ekle')?.govde).toEqual({ kartlar: [40] });
    expect(istekKimligiMi(istekler.find((i) => i.yol === '/logo-gecisi/malzeme-ekle')?.kimlik)).toBe(true);
    fireEvent.change(screen.getByLabelText(/^CORE türü/), { target: { value: 'sarf' } });
    await screen.findByRole('option', { name: /adet/ });
    fireEvent.change(screen.getByLabelText(/^Birim/), { target: { value: 'adet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/malzeme-logo-kartlari/40/al')).toBe(true));
    expect(await within(satir('ORN-LG-1040')).findByText('Taslak açıldı: ORN-LG-1040. Onaydan sonra seçilir.')).toBeTruthy();
  });

  it('T12 ters sıra: alma sonrası Logo araması yeniden sorulur; kart CORE\'a bağlı dönerse satır "CORE\'da" der, taslak notu değil', async () => {
    const bagli = { durum: 'tamam' as const, ileti: null, kartlar: KARTLAR.map((k) => (k.logoKayitNo === 40 ? { ...k, durum: 'bagli' as const, tmi: { kimlik: 'k40', stokKodu: 'SR-ORN-00040', onayDurumu: 'taslak' as const, surum: 1 } } : k)) };
    const istekler = sunucuKur({ cevap: (sira) => (sira <= 1 ? { durum: 'tamam', ileti: null, kartlar: KARTLAR } : bagli) });
    ac();
    const b = await bolum();
    fireEvent.click(await within(b).findByRole('button', { name: "ORN-LG-1040 CORE'a al" }, { timeout: 2500 }));
    await screen.findByRole('dialog', { name: "Logo'dan al" });
    fireEvent.change(screen.getByLabelText(/^CORE türü/), { target: { value: 'sarf' } });
    await screen.findByRole('option', { name: /adet/ });
    fireEvent.change(screen.getByLabelText(/^Birim/), { target: { value: 'adet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(aramalar(istekler)).toHaveLength(2));
    expect(await within(satir('ORN-LG-1040')).findByText("CORE'da: SR-ORN-00040")).toBeTruthy();
    expect(within(satir('ORN-LG-1040')).queryByText(/Taslak açıldı/)).toBeNull();
  });

  it('T6, T10 Logo kapalıysa ya da seçici yetkisi yoksa bölüm yok; meşgulde neden ve Tekrar dene; 3 karakterden azsa istek yok', async () => {
    let istekler = sunucuKur({ cevap: { durum: 'kapali', ileti: 'kapalı', kartlar: [] } });
    ac();
    await waitFor(() => expect(aramalar(istekler)).toHaveLength(1), { timeout: 2500 });
    await waitFor(() => expect(screen.queryByRole('region', { name: "Logo'da" })).toBeNull());
    cleanup(); vi.unstubAllGlobals();
    istekler = sunucuKur({ cevap: 403 });
    ac();
    await waitFor(() => expect(aramalar(istekler)).toHaveLength(1), { timeout: 2500 });
    await waitFor(() => expect(screen.queryByRole('region', { name: "Logo'da" })).toBeNull());
    cleanup(); vi.unstubAllGlobals();
    istekler = sunucuKur({ cevap: { durum: 'mesgul', ileti: 'Logo meşgul; birazdan tekrar deneyin. CORE araması etkilenmez.', kartlar: [] } });
    ac();
    const b = await bolum();
    expect(await within(b).findByRole('alert', {}, { timeout: 2500 })).toHaveProperty('textContent', 'Logo meşgul; birazdan tekrar deneyin. CORE araması etkilenmez.');
    fireEvent.click(within(b).getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(aramalar(istekler)).toHaveLength(2));
    cleanup(); vi.unstubAllGlobals();
    istekler = sunucuKur();
    ac(<Deneme ilk="ru" />);
    await act(async () => { await new Promise((c) => setTimeout(c, 1000)); });
    expect(aramalar(istekler)).toEqual([]);
  });
});
