import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { GecikmeKaydiCevabi } from '#paylasilan/sozlesme/bildirim-gecikme.ts';
import type { AcikTakiplerCevabi } from '#paylasilan/sozlesme/bildirim-kademe.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AcikTakipler } from './Kademe.tsx';

// 4319: gecikme tablosu sütunları (Neden, Aksiyon). Veriler uydurmadır.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yol: string; yontem: string; govde: unknown; kimlik: string | null }
function kur(oge: React.ReactNode, cevap: (yol: string, yontem: string, govde: unknown) => Response) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    const govde: unknown = typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined;
    const kimlik = (ayar?.headers as Record<string, string> | undefined)?.['istek-kimligi'] ?? null;
    cagrilar.push({ yol, yontem, govde, kimlik });
    return cevap(yol, yontem, govde);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{oge}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return cagrilar;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Satir = AcikTakiplerCevabi['kayitlar'][number];
const satir = (kayit: string, ek: Partial<Satir>): Satir => ({
  kaynak: 'malzemeler.kart-onay', kayit, no: `ORN-MK-${kayit}`, baslik: 'Kart onayı', yol: '/malzemeler', sonGun: null, baslangic: '2030-01-02', kademe: 3,
  gecikmeGun: 1, kokNeden: null, aksiyon: null, kimde: [], ...ek,
});

describe('gecikme tablosu sütunları (4319)', () => {
  it('Açık takipler: nedensiz geciken satırda "Girilmedi", yaklaşan satırda boş; neden adı ve aksiyon özeti görünür', async () => {
    kur(<AcikTakipler />, (yol) => (yol === '/bildirim-kademe/acik-takipler' ? json(200, { kesik: false, kapaliKaynak: 0, kayitlar: [
      satir('a', {}),
      satir('b', { kademe: 2, gecikmeGun: null }),
      satir('c', { kokNeden: 'makine', aksiyon: { metin: 'Yedek takım siparişi', sorumlu: 'ORN-Kişi', hedef: '2030-01-10', digerAcik: 2 } }),
    ] }) : json(404, {})));
    const a = (await screen.findByText('ORN-MK-a')).closest('tr')!;
    expect(within(a).getByText('Girilmedi')).toBeTruthy();
    expect(within(a).getByText('Aksiyon yok')).toBeTruthy();
    expect(within(screen.getByText('ORN-MK-b').closest('tr')!).queryByText('Girilmedi')).toBeNull();
    const c = screen.getByText('ORN-MK-c').closest('tr')!;
    expect(within(c).getByText('Makine arızası, takım ya da aparat')).toBeTruthy();
    expect(within(c).getByText('Yedek takım siparişi')).toBeTruthy();
    expect(within(c).getByText(/ORN-Kişi · .*10.*· \+2/)).toBeTruthy();
  });

  it('Açık takipler: Neden ve Aksiyon sütun başlıkları tabloda', async () => {
    const cevap: AcikTakiplerCevabi = { kayitlar: [{ ...satir('a', {}), kimde: ['ORN-Kişi'] }], kesik: false, kapaliKaynak: 0 };
    kur(<AcikTakipler />, (yol) => (yol === '/bildirim-kademe/acik-takipler' ? json(200, cevap) : json(404, {})));
    await screen.findByText('ORN-MK-a');
    expect(screen.getByRole('columnheader', { name: 'Neden' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Aksiyon' })).toBeTruthy();
  });

  const KAYIT: GecikmeKaydiCevabi = {
    kaynak: 'malzemeler.kart-onay', kayit: 'a', no: 'ORN-MK-a', baslik: 'Kart onayı', sonGun: null, kademe: 4, gecikmeGun: 2, kimde: ['ORN-Kişi'], acik: true,
    kokNeden: null, oneri: null, aciklama: '', surum: 3, degistiren: null, degisti: null, acildi: null, kapandi: null, kapanisNedeni: null,
    aksiyonlar: [{ id: 7, metin: 'Tedarikçiyi ara', sorumluId: 5, sorumlu: 'ORN-Kişi', hedef: '2030-01-01', yapildi: null, hedefGecti: true, yazan: 'ORN-Yönetici', yazildi: '2030-01-02T08:00:00.000Z', surum: 2 }],
    defter: [{ kademe: 3, an: '2030-01-03T05:00:00.000Z', bildirildi: true, aliciSayisi: 2 }],
    sorumlular: [{ id: 5, ad: 'ORN-Kişi' }, { id: 6, ad: 'ORN-Yönetici' }], yazabilir: true,
  };
  const takiplerle = (k: GecikmeKaydiCevabi) => kur(<AcikTakipler />, (yol, yontem) => {
    if (yol === '/bildirim-kademe/acik-takipler') return json(200, { kesik: false, kapaliKaynak: 0, kayitlar: [satir('a', { kademe: 4 })] });
    if (yol.startsWith('/bildirim-kademe/gecikme?')) return json(200, k);
    if (yontem === 'POST') return json(200, { ...k, surum: (k.surum ?? 0) + 1 });
    return json(404, {});
  });
  const ac = async () => { fireEvent.click(await screen.findByText('Kart onayı')); return screen.findByRole('dialog'); };

  it('pencere: satıra basınca açılır; neden sürümle kaydedilir; "Diğer" açıklamasız kaydedilmez', async () => {
    const cagrilar = takiplerle(KAYIT);
    const p = await ac();
    await within(p).findByText('Hedef geçti');
    expect(within(p).getByText(/2 kişiye gitti/)).toBeTruthy();
    const kaydet = within(p).getByRole('button', { name: 'Nedeni kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText('Kök neden'), { target: { value: 'diger' } });
    expect(kaydet.disabled).toBe(true);
    expect(within(p).getByText('"Diğer" seçilince açıklama yazılmalı.')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText('Kök neden'), { target: { value: 'malzeme' } });
    fireEvent.click(kaydet);
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/bildirim-kademe/gecikme/neden-yaz')).toBe(true));
    expect(cagrilar.find((c) => c.yol === '/bildirim-kademe/gecikme/neden-yaz')?.govde).toEqual({ kaynak: 'malzemeler.kart-onay', kayit: 'a', kokNeden: 'malzeme', aciklama: '', surum: 3 });
  });

  it('aksiyon ekle istek kimliğiyle gider; yapıldı işareti aksiyonun sürümüyle', async () => {
    const cagrilar = takiplerle(KAYIT);
    const p = await ac();
    fireEvent.click(await within(p).findByRole('button', { name: 'Aksiyon ekle' }));
    fireEvent.change(within(p).getByLabelText('Ne yapılacak'), { target: { value: ' Yedek tedarikçi ' } });
    fireEvent.change(within(p).getByLabelText('Sorumlu'), { target: { value: '6' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Ekle' }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/bildirim-kademe/gecikme/aksiyon-ekle')).toBe(true));
    const ekle = cagrilar.find((c) => c.yol === '/bildirim-kademe/gecikme/aksiyon-ekle')!;
    expect(ekle.govde).toEqual({ kaynak: 'malzemeler.kart-onay', kayit: 'a', metin: 'Yedek tedarikçi', sorumluId: 6, hedef: null });
    expect(ekle.kimlik).not.toBeNull();
    fireEvent.click(within(p).getByLabelText('Tedarikçiyi ara'));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/bildirim-kademe/gecikme-aksiyonlari/7/yapildi')).toBe(true));
    expect(cagrilar.find((c) => c.yol === '/bildirim-kademe/gecikme-aksiyonlari/7/yapildi')?.govde).toEqual({ yapildi: true, surum: 2 });
  });

  it('kapanmış iş yalnız okunur: alanlar kapalı, aksiyon eklenmez', async () => {
    takiplerle({ ...KAYIT, acik: false, kademe: null, yazabilir: false });
    const p = await ac();
    await within(p).findByText('İş kapandı; kayıt yalnız okunur.');
    expect((within(p).getByLabelText('Kök neden') as HTMLSelectElement).disabled).toBe(true);
    expect(within(p).queryByRole('button', { name: 'Aksiyon ekle' })).toBeNull();
    expect(within(p).queryByRole('button', { name: 'Nedeni kaydet' })).toBeNull();
  });

  it('Açık takipler: "Nedeni girilmemiş" cipi geciken nedensiz satırları sayar ve süzer', async () => {
    const cevap: AcikTakiplerCevabi = { kesik: false, kapaliKaynak: 0, kayitlar: [
      { ...satir('a', {}), kimde: [] }, { ...satir('b', { kokNeden: 'kalite' }), kimde: [] }, { ...satir('c', { kademe: 2, gecikmeGun: null }), kimde: [] },
    ] };
    kur(<AcikTakipler />, (yol) => (yol === '/bildirim-kademe/acik-takipler' ? json(200, cevap) : json(404, {})));
    const cip = await screen.findByRole('button', { name: /Nedeni girilmemiş/ });
    await waitFor(() => expect(cip.textContent).toContain('1'));
    fireEvent.click(cip);
    expect(screen.queryByText('ORN-MK-b')).toBeNull();
    expect(screen.getByText('ORN-MK-a')).toBeTruthy();
  });

  it('boş Açık takipler kapalı kaynak sayısını ve ayar bağlantısını gösterir; kapalı kaynak yoksa göstermez', async () => {
    kur(<AcikTakipler />, () => json(200, { kesik: false, kapaliKaynak: 3, kayitlar: [] } satisfies AcikTakiplerCevabi));
    expect((await screen.findByText(/Kapalı kaynak: 3\./)).textContent).toContain('takibe girmez');
    expect(screen.getByRole('link', { name: 'Bildirim ayarları › Olaylar' }).getAttribute('href')).toBe('/bildirim-merkezi/yonetim?sekme=olaylar');
    cleanup();
    kur(<AcikTakipler />, () => json(200, { kesik: false, kapaliKaynak: 0, kayitlar: [] } satisfies AcikTakiplerCevabi));
    await screen.findByText('Takipte kayıt yok.');
    expect(screen.queryByText(/Kapalı kaynak/)).toBeNull();
  });
});
