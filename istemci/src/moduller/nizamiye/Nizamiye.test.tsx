import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { AcilDurumCevabi, KapiCevabi, KartlarCevabi, PdksCihaz, Ziyaret } from '#paylasilan/sozlesme/nizamiye.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AcilDurum } from './AcilDurum.tsx';
import { Kapi } from './Kapi.tsx';
import { Habersiz } from './Habersiz.tsx';
import { KartRafi } from './KartRafi.tsx';
import { ayarEkranlari } from './ayar-ekranlari.tsx';
import { PdksDosyaAktar } from './PdksAktar.tsx';
import { ustEylemler } from './ust-eylem.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const SIMDI = '2026-10-19T09:00:00.000Z';

const ziyaret = (z: Partial<Ziyaret>): Ziyaret => ({
  id: 1, ziyaretNo: 'ZY-000001', ad: 'Örnek Ziyaretçi', firmaAdi: 'Örnek Firma', telefon: null, neden: 'toplanti', aciklama: null, plaka: null,
  evSahibiKisiId: 5, evSahibiAd: 'Örnek Ev Sahibi', beklenenZaman: '2026-10-19T09:30:00.000Z', ogleYemegi: false, kimlikGoruldu: false,
  kimlikTuru: null, kimlikSon4: null, atolye: false, dizustu: false, kvkkOnayi: false, ekipmanKontrol: null, kartId: null, kartNo: null,
  kartTeslim: null, durum: 'beklenen', giris: null, girenAd: null, cikis: null, cikaranAd: null, iptalZaman: null, olusturma: SIMDI, surum: 1,
  ...z,
});

const KAPI: KapiCevabi = {
  simdi: SIMDI,
  beklenen: [ziyaret({}), ziyaret({ id: 2, ziyaretNo: 'ZY-000002', ad: 'Servis Teknisyeni', neden: 'servis' })],
  iceride: [ziyaret({
    id: 3, ziyaretNo: 'ZY-000003', ad: 'İçerdeki Kişi', durum: 'iceride', kartId: 20, kartNo: 'Z-020', kimlikGoruldu: true, dizustu: true,
    giris: '2026-10-19T08:00:00.000Z', beklenenZaman: null, surum: 2,
  })],
  bosKartlar: [{ id: 10, kartNo: 'Z-010', tur: 'ziyaretci', izinliBolge: null }, { id: 11, kartNo: 'Z-011', tur: 'ziyaretci', izinliBolge: null }],
};

const KARTLAR: KartlarCevabi = {
  kartlar: [
    { id: 10, kartNo: 'Z-010', tur: 'ziyaretci', izinliBolge: null, durum: 'bos', durumNotu: null, surum: 1, ziyaret: null },
    { id: 12, kartNo: 'Z-012', tur: 'ziyaretci', izinliBolge: null, durum: 'kayip', durumNotu: 'Çıkışta teslim edilmedi.', surum: 3, ziyaret: null },
  ],
};

const ACIL: AcilDurumCevabi = {
  zaman: SIMDI, yazdiran: 'Örnek Görevli', ziyaretler: KAPI.iceride, personel: [], cikan: [], pdksSonAktarim: null, planOkunamadi: false, ikOkunamadi: false, eslesmeyenKayit: 0,
  belirsiz: [
    { kisiId: 8, ikNo: null, ad: 'Örnek Vardiyalı', sicilNo: 'S-002', sonHareket: null, plan: { durum: 'vardiyada', baslangic: '2026-10-19T05:00:00.000Z', bitis: '2026-10-19T15:00:00.000Z' } },
    { kisiId: 9, ikNo: null, ad: 'Örnek Plansız', sicilNo: null, sonHareket: { yon: 'giris', zaman: '2026-10-17T05:00:00.000Z' }, plan: { durum: 'bilinmiyor', baslangic: null, bitis: null } },
  ],
};
const ACIL_PDKS: AcilDurumCevabi = {
  ...ACIL, pdksSonAktarim: '2026-10-19T08:30:00.000Z',
  personel: [{ kisiId: 7, ikNo: null, ad: 'Örnek Personel', sicilNo: 'S-001', giris: '2026-10-19T05:00:00.000Z' }],
  cikan: [{ kisiId: 11, ikNo: null, ad: 'Örnek Çıkan', sicilNo: 'S-003', cikis: '2026-10-19T08:10:00.000Z' }],
};

const CIHAZ: PdksCihaz = { id: 4, ad: 'Ana kapı okuyucu', ip: '10.0.7.21', aktif: true, sonGonderim: null, surum: 1 };

interface Gonderilen { yol: string; govde: Record<string, unknown> }


function sunucuKur(islemler: Islem[], acil: AcilDurumCevabi = ACIL) {
  const gonderilenler: Gonderilen[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
    const yol = new URL(adres, 'http://yerel').pathname.replace('/api', '');
    if (init?.method === 'POST') {
      gonderilenler.push({ yol, govde: JSON.parse(String(init.body)) as Record<string, unknown> });
      if (yol.includes('/kartlar')) return json(200, KARTLAR.kartlar[0]);
      if (yol === '/nizamiye/pdks/cihazlar' || yol.endsWith('/anahtar')) return json(200, { cihaz: CIHAZ, anahtar: 'a'.repeat(64) });
      if (yol.endsWith('/durum')) return json(200, { ...CIHAZ, aktif: false, surum: 2 });
      if (yol === '/nizamiye/pdks/aktar') return json(200, { satirSayisi: 3, yeniHareket: 2, zatenVardi: 0, eslesmeyenSicil: ['S-999'], hatalar: [] });
      return json(200, ziyaret({ id: 1, durum: 'iceride', kartNo: 'Z-010', surum: 2 }));
    }
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'Örnek Görevli', islemler } });
    if (yol === '/nizamiye/kapi') return json(200, KAPI);
    if (yol === '/nizamiye/kartlar') return json(200, KARTLAR);
    if (yol === '/nizamiye/pdks/cihazlar') return json(200, { cihazlar: [CIHAZ] });
    if (yol === '/nizamiye/acil-durum') return json(200, acil);
    if (yol === '/nizamiye/ev-sahipleri') return json(200, { kisiler: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return gonderilenler;
}

function ac(ekran: JSX.Element) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istemci;
}

const GOREVLI: Islem[] = ['nizamiye.oku', 'nizamiye.yaz'];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Kapı konsolu', () => {
  it('kimlik EVET denmeden içeri alınmaz; onaylayınca seçili kartla giriş gider ve geri al şeridi çıkar', async () => {
    const gonderilen = sunucuKur(GOREVLI);
    ac(<Kapi />);
    await screen.findByText('Servis Teknisyeni');
    fireEvent.click(screen.getAllByRole('button', { name: 'Giriş' })[0]!);
    const al = screen.getByRole('button', { name: /İçeri al · Z-010/ });
    expect((al as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Eksik: kimlik/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Kimlik görüldü/ }));
    expect(screen.getByText(/Eksik: kimlik türü/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Kimlik türü/), { target: { value: 'pasaport' } });
    fireEvent.click(screen.getByRole('button', { name: 'Başka kart' }));
    fireEvent.click(screen.getByRole('button', { name: /İçeri al · Z-011/ }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ yol: '/nizamiye/ziyaretler/1/giris', govde: { surum: 1, kartId: 11, kimlikGoruldu: true, kimlikTuru: 'pasaport' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(gonderilen[1]).toMatchObject({ yol: '/nizamiye/ziyaretler/1/geri-al', govde: { surum: 2 } }));
  });

  it('kimlik görülünce türü zorunludur, son dört hane isteğe bağlıdır; tür seçilmeden giriş kapalı kalır (NZM-5 a, K24 a)', async () => {
    const gonderilen = sunucuKur(GOREVLI);
    ac(<Kapi />);
    await screen.findByText('Servis Teknisyeni');
    fireEvent.click(screen.getAllByRole('button', { name: 'Giriş' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: /Kimlik görüldü/ }));
    const tur = screen.getByLabelText(/^Kimlik türü/) as HTMLSelectElement;
    expect(tur.required).toBe(true);
    expect(screen.queryByLabelText(/isteğe bağlı\)/)).toBeNull();
    expect(screen.getByText(/Eksik: kimlik türü/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /İçeri al/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Son 4 hane'), { target: { value: '1234' } });
    expect((screen.getByRole('button', { name: /İçeri al/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(tur, { target: { value: 'ehliyet' } });
    // NIZ-2: düğme kilitlenmeden gelen ikinci basış gönderilmez.
    const form = screen.getByRole('button', { name: /İçeri al/ }).closest('form')!;
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    await new Promise((r) => { setTimeout(r, 30); });
    expect(gonderilen).toHaveLength(1);
    expect(gonderilen[0]!.govde).toMatchObject({ kimlikTuru: 'ehliyet', kimlikSon4: '1234' });
  });

  it('NIZ-2: girişin cevabı yitirilince yeniden basış aynı kartla gider', async () => {
    sunucuKur(GOREVLI);
    const asil = globalThis.fetch;
    const kartlar: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      if (init?.method === 'POST' && adres.includes('/giris')) {
        kartlar.push((JSON.parse(String(init.body)) as { kartId: number }).kartId);
        if (kartlar.length === 1) throw new TypeError('Failed to fetch');
      }
      const c = await asil(adres, init);
      if (kartlar.length === 0 || !adres.includes('/nizamiye/kapi')) return c;
      // Giriş sunucuda yazılmıştı: verilen kart artık boş kartlarda yok.
      const g = await c.json() as { bosKartlar: { id: number }[] };
      return json(200, { ...g, bosKartlar: g.bosKartlar.filter((b) => b.id !== kartlar[0]) });
    }));
    ac(<Kapi />);
    await screen.findByText('Servis Teknisyeni');
    fireEvent.click(screen.getAllByRole('button', { name: 'Giriş' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: /Kimlik görüldü/ }));
    fireEvent.change(screen.getByLabelText(/^Kimlik türü/), { target: { value: 'ehliyet' } });
    const form = screen.getByRole('button', { name: /İçeri al/ }).closest('form')!;
    fireEvent.submit(form);
    await waitFor(() => expect(kartlar).toHaveLength(1));
    await new Promise((r) => { setTimeout(r, 100); });
    fireEvent.submit(form);
    await waitFor(() => expect(kartlar).toHaveLength(2));
    expect(kartlar[1]).toBe(kartlar[0]);
  });

  it('NIZ-2: bağlantı kesilip liste de okunamazsa, bağlantı dönünce açık giriş aynı kartla durur', async () => {
    sunucuKur(GOREVLI);
    const asil = globalThis.fetch;
    let kesik = false, ilkKart: number | null = null;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      if (init?.method === 'POST' && adres.includes('/giris')) {
        ilkKart = (JSON.parse(String(init.body)) as { kartId: number }).kartId;
        kesik = true;
      }
      if (kesik) throw new TypeError('Failed to fetch');
      const c = await asil(adres, init);
      if (ilkKart === null || !adres.includes('/nizamiye/kapi')) return c;
      const g = await c.json() as { bosKartlar: { id: number }[] };
      return json(200, { ...g, bosKartlar: g.bosKartlar.filter((b) => b.id !== ilkKart) });
    }));
    ac(<Kapi />);
    await screen.findByText('Servis Teknisyeni');
    fireEvent.click(screen.getAllByRole('button', { name: 'Giriş' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: /Kimlik görüldü/ }));
    fireEvent.change(screen.getByLabelText(/^Kimlik türü/), { target: { value: 'ehliyet' } });
    const ad = screen.getByRole('button', { name: /İçeri al/ }).textContent;
    fireEvent.submit(screen.getByRole('button', { name: /İçeri al/ }).closest('form')!);
    await waitFor(() => expect(ilkKart).not.toBeNull());
    await new Promise((r) => { setTimeout(r, 100); });
    kesik = false;
    const yenile = screen.queryByRole('button', { name: /Yeniden dene|Tekrar dene|Yenile/ });
    if (yenile) fireEvent.click(yenile);
    await screen.findByText('Servis Teknisyeni');
    expect(screen.getByRole('button', { name: /İçeri al/ }).textContent).toBe(ad);
  });

  it('kapı listesi kabuğun ana bölgesi içinde ikinci bir main açmaz; giriş iletisi bildirimin nerede görüneceğini söyler', async () => {
    sunucuKur(GOREVLI);
    ac(<Kapi />);
    await screen.findByText('Servis Teknisyeni');
    expect(document.querySelectorAll('main')).toHaveLength(0);
    expect(screen.getByRole('region', { name: 'Ziyaretçiler' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Giriş' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: /Kimlik görüldü/ }));
    fireEvent.change(screen.getByLabelText(/^Kimlik türü/), { target: { value: 'pasaport' } });
    fireEvent.click(screen.getByRole('button', { name: /İçeri al/ }));
    expect(await screen.findByText(/Ziyaretçilerim listesinde görür/)).toBeTruthy();
  });

  it('atölyeye girecek nedende kask ve gözlük işaretlenmeden giriş kapalı kalır', async () => {
    sunucuKur(GOREVLI);
    ac(<Kapi />);
    await screen.findByText('Servis Teknisyeni');
    fireEvent.click(screen.getAllByRole('button', { name: 'Giriş' })[1]!);
    fireEvent.click(screen.getByRole('button', { name: /Kimlik görüldü/ }));
    fireEvent.change(screen.getByLabelText(/^Kimlik türü/), { target: { value: 'pasaport' } });
    expect(screen.getByText(/Eksik: kask ve gözlük/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /kask ve gözlük verildi/ }));
    expect((screen.getByRole('button', { name: /İçeri al/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('Giriş ve Çıkış işlem panelini görünür alana getirir (dar ekranda panel listenin altındadır)', async () => {
    sunucuKur(GOREVLI);
    const kaydir = vi.fn();
    Element.prototype.scrollIntoView = kaydir;
    ac(<Kapi />);
    await screen.findByText('Servis Teknisyeni');
    expect(kaydir).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Giriş' })[0]!);
    await waitFor(() => expect(kaydir).toHaveBeenCalledTimes(1));
    expect(kaydir.mock.contexts[0]).toBe(screen.getByRole('complementary', { name: 'İşlem paneli' }));
    expect(kaydir).toHaveBeenCalledWith({ block: 'nearest' });
    fireEvent.click(screen.getByRole('button', { name: 'Çıkış' }));
    await waitFor(() => expect(kaydir).toHaveBeenCalledTimes(2));
    // jsdom'da yöntem yoktur: öteki testler eski haliyle koşsun.
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it('kart okutulunca çıkış paneli açılır; dizüstüyle girende eşya kontrolü olmadan çıkarılmaz', async () => {
    const gonderilen = sunucuKur(GOREVLI);
    ac(<Kapi />);
    const ara = await screen.findByLabelText('Ad, firma, plaka yaz ya da kartı okut');
    fireEvent.change(ara, { target: { value: 'z-020' } });
    fireEvent.keyDown(ara, { key: 'Enter' });
    const cikar = screen.getByRole('button', { name: 'Çıkar' });
    expect((cikar as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /çanta ve cihaz kontrol edildi/ }));
    fireEvent.click(screen.getByRole('button', { name: /Kart Z-020 geri alındı/ }));
    fireEvent.click(cikar);
    await waitFor(() => expect(gonderilen[0]).toMatchObject({
      yol: '/nizamiye/ziyaretler/3/cikis', govde: { surum: 2, kartTeslim: false, ekipmanKontrol: true },
    }));
  });

  it('yalnız okuyan kişi listeyi görür; giriş, çıkış ve habersiz ziyaretçi düğmesi yoktur', async () => {
    sunucuKur(['nizamiye.oku']);
    ac(<Kapi />);
    await screen.findByText('Servis Teknisyeni');
    expect(screen.queryByRole('button', { name: 'Giriş' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Çıkış' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Habersiz ziyaretçi/ })).toBeNull();
    expect(screen.getByRole('link', { name: /ACİL DURUM/ })).toBeTruthy();
  });
});

describe('Habersiz ziyaretçi (195 a)', () => {
  const istenenler = () => vi.mocked(fetch).mock.calls.map(([adres]) => new URL(String(adres), 'http://yerel').pathname.replace('/api', ''));

  it('nizamiye.yaz olmadan adresle açılınca "yetkiniz yok" der; ev sahibi ve kapı listesi istenmez', async () => {
    sunucuKur(['nizamiye.oku']);
    ac(<Habersiz />);
    expect(await screen.findByText('Habersiz ziyaretçi girişi için yetkiniz yok.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Kapıya dön/ })).toBeTruthy();
    expect(istenenler()).toEqual(['/oturum']);
  });

  it('nizamiye.yaz ile ev sahibi ve kapı listesi istenir', async () => {
    sunucuKur(GOREVLI);
    ac(<Habersiz />);
    await waitFor(() => expect(istenenler()).toEqual(expect.arrayContaining(['/nizamiye/kapi', '/nizamiye/ev-sahipleri'])));
    expect(screen.queryByText('Habersiz ziyaretçi girişi için yetkiniz yok.')).toBeNull();
  });

  it('NIZ-2: habersiz girişte iki hızlı basış tek istek gönderir', async () => {
    const gonderilen = sunucuKur(GOREVLI);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => (adres.includes('/ev-sahipleri') ? json(200, { kisiler: [{ id: 5, ad: 'Örnek Ev Sahibi' }] }) : asil(adres, init))));
    ac(<Habersiz />);
    const iceri = await screen.findByRole('button', { name: /^İçeri al/ });
    fireEvent.change(screen.getByLabelText(/^Ad soyad/), { target: { value: 'Örnek Ziyaretçi' } });
    fireEvent.click(screen.getByRole('button', { name: /Toplantı/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Örnek Ev Sahibi' }));
    fireEvent.click(screen.getByRole('button', { name: /Kimlik görüldü/ }));
    fireEvent.change(screen.getByLabelText(/^Kimlik türü/), { target: { value: 'ehliyet' } });
    const form = iceri.closest('form')!;
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    await waitFor(() => expect(gonderilen.length).toBeGreaterThan(0));
    await new Promise((r) => { setTimeout(r, 30); });
    expect(gonderilen).toHaveLength(1);
  });

  it('NIZ-2: habersiz girişin cevabı hiç gelmezse elle yeniden basış aynı istek kimliği ve aynı kartla gider; odak eksik olan denetime düşer', async () => {
    sunucuKur(GOREVLI);
    const asil = globalThis.fetch;
    const istekler: { kimlik: string | undefined; kart: number }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      if (adres.includes('/ev-sahipleri')) return json(200, { kisiler: [{ id: 5, ad: 'Örnek Ev Sahibi' }] });
      if (init?.method === 'POST' && adres.includes('/habersiz')) {
        istekler.push({ kimlik: (init.headers as Record<string, string>)['istek-kimligi'], kart: (JSON.parse(String(init.body)) as { kartId: number }).kartId });
        throw new TypeError('Failed to fetch');
      }
      const c = await asil(adres, init);
      if (istekler.length === 0 || !adres.includes('/nizamiye/kapi')) return c;
      const g = await c.json() as { bosKartlar: { id: number }[] };
      return json(200, { ...g, bosKartlar: g.bosKartlar.filter((b) => b.id !== istekler[0]!.kart) });
    }));
    ac(<Habersiz />);
    const iceri = await screen.findByRole('button', { name: /^İçeri al/ });
    fireEvent.change(screen.getByLabelText(/^Ad soyad/), { target: { value: 'Örnek Ziyaretçi' } });
    fireEvent.click(screen.getByRole('button', { name: /Servis/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Örnek Ev Sahibi' }));
    fireEvent.click(screen.getByRole('button', { name: /Kimlik görüldü/ }));
    fireEvent.click(iceri);
    expect(document.activeElement).toBe(screen.getByLabelText(/^Kimlik türü/));
    fireEvent.change(screen.getByLabelText(/^Kimlik türü/), { target: { value: 'ehliyet' } });
    fireEvent.click(iceri);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /kask ve gözlük/ }));
    fireEvent.click(screen.getByRole('button', { name: /kask ve gözlük/ }));
    fireEvent.click(iceri);
    await waitFor(() => expect(istekler).toHaveLength(3), { timeout: 5000 });
    await screen.findByText(/içeri alınamadı|ulaşılamadı|bağlan/i);
    await waitFor(() => expect((iceri as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(iceri);
    // İkinci basışın üç denemesi de burada biter; yarıda kalan deneme sonraki testin isteklerine karışır.
    await waitFor(() => expect(istekler).toHaveLength(6), { timeout: 5000 });
    await waitFor(() => expect((iceri as HTMLButtonElement).disabled).toBe(false));
    expect(istekler[3]).toEqual(istekler[0]);
    expect(istekler[0]!.kimlik).toMatch(/^[0-9a-f-]{36}$/);
  }, 15_000);

  it('NIZ-5: eksik ait olduğu adımda yazar; İçeri al eksikken kaydetmez, ilk eksik adımın alanına götürür', async () => {
    const gonderilen = sunucuKur(GOREVLI);
    ac(<Habersiz />);
    const iceri = await screen.findByRole('button', { name: /^İçeri al/ }) as HTMLButtonElement;
    expect(iceri.disabled).toBe(false);
    expect(screen.queryByText(/^Eksik:/)).toBeNull();
    fireEvent.click(iceri);
    expect(screen.getByText('Eksik: ad').closest('section')?.textContent).toContain('Kim geldi?');
    expect(screen.getByText('Eksik: kimlik').closest('section')?.textContent).toContain('Kontrol');
    const ad = screen.getByLabelText(/^Ad soyad/);
    expect(document.activeElement).toBe(ad);
    fireEvent.change(ad, { target: { value: 'Örnek Ziyaretçi' } });
    expect(screen.queryByText('Eksik: ad')).toBeNull();
    fireEvent.click(iceri);
    expect(document.activeElement?.closest('section')?.textContent).toContain('Neden geldi?');
    expect(gonderilen).toHaveLength(0);
  });
});

describe('Kart rafı', () => {
  it('görevli boş kartta sorun bildirir; kart ekleme ve rafa alma yalnız kart yönetende', async () => {
    sunucuKur(GOREVLI);
    ac(<KartRafi />);
    await screen.findByText('Z-012');
    expect(screen.getByRole('button', { name: 'Sorun bildir' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kart ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rafa al' })).toBeNull();
  });

  it('kart yöneten kayıp kartı rafa alır', async () => {
    const gonderilen = sunucuKur(['nizamiye.oku', 'nizamiye.kart-yonet']);
    ac(<KartRafi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rafa al' }));
    await waitFor(() => expect(gonderilen[0]).toMatchObject({ yol: '/nizamiye/kartlar/12/rafa-al', govde: { surum: 3 } }));
    expect(screen.getByRole('button', { name: 'Kart ekle' })).toBeTruthy();
  });

  it('sunucunun alan adını verdiği hata o alanda görünür (NZM-5 a)', async () => {
    sunucuKur(['nizamiye.oku', 'nizamiye.kart-yonet']);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => (init?.method === 'POST'
      ? json(409, { kod: 'CAKISMA', mesaj: 'Bu kart numarası rafta zaten var.', alan: 'kartNo' } satisfies HataGovdesi)
      : asil(adres, init))));
    ac(<KartRafi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Kart ekle' }));
    fireEvent.change(screen.getByLabelText(/Kart no/), { target: { value: 'Z-010' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
    await waitFor(() => expect(screen.getByLabelText(/Kart no/).getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getAllByText('Bu kart numarası rafta zaten var.').length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/İzinli bölge/).getAttribute('aria-invalid')).toBeNull();
  });
});

describe('Acil durum', () => {
  it('PDKS hiç aktarılmadıysa personel sayısı bilinmiyor görünür, bütün personel adıyla yazılır; sayfada aktarma yok, yazdırılır', async () => {
    sunucuKur(['nizamiye.oku', 'nizamiye.yaz']);
    const yazdir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    ac(<AcilDurum />);
    expect(await screen.findByText('İçerdeki Kişi')).toBeTruthy();
    expect(screen.getByText('1 ziyaretçi içeride görünüyor; personel giriş kaydı yok.')).toBeTruthy();
    expect(screen.getByText('2 personelin içeride olup olmadığı bilinmiyor.')).toBeTruthy();
    expect(screen.getByText('Personel giriş kaydı hiç aktarılmadı.')).toBeTruthy();
    expect(screen.queryByText(/İçeride görünen personel/)).toBeNull();
    const satir = (ad: string) => screen.getByText(ad).closest('tr')!.textContent;
    expect(satir('Örnek Vardiyalı')).toBe('Örnek VardiyalıS-002Şu an vardiyada (08:00-18:00)Kaydı yok');
    expect(satir('Örnek Plansız')).toBe('Örnek Plansız—Vardiyası bilinmiyor Giriş 17.10 08:00');
    expect(screen.queryByRole('button', { name: 'PDKS aktar' })).toBeNull();
    // NIZ-7: işaretler bu ekranda sayılır, sunucuya yazılmaz.
    const kutu = screen.getByRole('checkbox', { name: 'Örnek Vardiyalı toplanma yerinde' }) as HTMLInputElement;
    expect(screen.getByText('0 / 3 kişi işaretlendi.')).toBeTruthy();
    fireEvent.click(kutu);
    expect([kutu.checked, screen.queryByText('1 / 3 kişi işaretlendi.') !== null]).toEqual([true, true]);
    fireEvent.click(kutu);
    expect(screen.getByText('0 / 3 kişi işaretlendi.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yazdır' }));
    expect(yazdir).toHaveBeenCalledOnce();
  });

  it('içeride görünen, bilinmeyen ve çıkmış personel ayrı başlıkta, üçü de listede', async () => {
    sunucuKur(['nizamiye.oku'], ACIL_PDKS);
    ac(<AcilDurum />);
    expect(await screen.findByText('Örnek Personel')).toBeTruthy();
    expect(screen.getByText('1 ziyaretçi, 1 personel içeride görünüyor.')).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).map((b) => b.textContent?.trim())).toEqual([
      'İçeride görünen personel (1)', 'Ziyaretçiler (1)', 'İçeride olup olmadığı bilinmeyen personel (2)', 'Çıkış kaydı olan personel (1)',
    ]);
    expect(screen.getByText('Örnek Çıkan')).toBeTruthy();
    expect(screen.getByText('1 personelin çıkış kaydı var; dönmüş olabilirler.')).toBeTruthy();
    expect(screen.getByText(/son aktarım .* listede yok/).closest('.tc-bant')).toBeNull();
    expect(screen.queryByText('Vardiya planı okunamadı; sıralama yalnız ada göredir ve bugün çıkış yapanlar da bu listededir.')).toBeNull();
  });

  it('plan okunamadıysa ekranda yazar', async () => {
    sunucuKur(['nizamiye.oku'], { ...ACIL_PDKS, planOkunamadi: true });
    ac(<AcilDurum />);
    expect(await screen.findByText('Vardiya planı okunamadı; sıralama yalnız ada göredir ve bugün çıkış yapanlar da bu listededir.')).toBeTruthy();
    expect(screen.queryByText(/olması gerekenler üsttedir/)).toBeNull();
  });

  it('İK okunamayınca, aktarım bir günden eskiyse ve sicili eşleşmeyen kayıt varsa uyarı yazar; hesabı olmayan çalışan adıyla listededir', async () => {
    const hesapsiz = { ...ACIL.belirsiz[1]!, kisiId: null, ikNo: 31, ad: 'Örnek Hesapsız' };
    sunucuKur(['nizamiye.oku'], { ...ACIL_PDKS, belirsiz: [...ACIL.belirsiz, hesapsiz], pdksSonAktarim: '2026-10-18T08:30:00.000Z', ikOkunamadi: true, eslesmeyenKayit: 3 });
    ac(<AcilDurum />);
    expect(await screen.findByText('Örnek Hesapsız')).toBeTruthy();
    expect(screen.getByText('Liste eksik olabilir')).toBeTruthy();
    expect(screen.getByText(/son aktarım .* listede yok/).closest('.tc-bant')).not.toBeNull();
    expect(screen.getByText(/^Son 24 saatte gelen 3 giriş ve çıkış kaydının sicili kimseyle eşleşmedi/)).toBeTruthy();
  });

  it('yenileme başarısız olunca son liste ekranda kalır ve saati uyarıda yazar', async () => {
    sunucuKur(['nizamiye.oku'], ACIL_PDKS);
    const istemci = ac(<AcilDurum />);
    await screen.findByText('Örnek Personel');
    vi.stubGlobal('fetch', vi.fn(async () => json(500, {})));
    await act(async () => { await istemci.refetchQueries(); });
    expect(await screen.findByText('Liste yenilenemiyor')).toBeTruthy();
    expect(screen.getByText(/Görünen liste 19.10.2026 12:00 saatinindir/)).toBeTruthy();
    expect(screen.getByText('Örnek Personel')).toBeTruthy();
  });

  it('üst çubukta PDKS düğmesi yok (341 a)', () => {
    expect(ustEylemler.map((e) => e.anahtar)).not.toContain('pdks-aktar');
  });

  it('PDKS dosyası İK sayfasındaki ekrandan aktarılır (341 a); eşleşmeyen sicil sonuçta görünür', async () => {
    const gonderilen = sunucuKur(['nizamiye.pdks-aktar']);
    ac(<PdksDosyaAktar />);
    const dosya = new File(['Sicil;Tarih;Saat;Yon\nS-001;19.10.2026;08:00;G\n'], 'gunluk.csv', { type: 'text/csv' });
    fireEvent.change(await screen.findByLabelText(/^PDKS dosyası/, { selector: 'input' }), { target: { files: [dosya] } });
    fireEvent.click(screen.getByRole('button', { name: 'Aktar' }));
    expect(await screen.findByText('2 yeni hareket alındı.')).toBeTruthy();
    expect(screen.getByText(/Sicil no eşleşmedi: S-999/)).toBeTruthy();
    expect(gonderilen[0]).toEqual({ yol: '/nizamiye/pdks/aktar', govde: { dosyaAdi: 'gunluk.csv', metin: 'Sicil;Tarih;Saat;Yon\nS-001;19.10.2026;08:00;G\n' } });
  });

  it('kart okuyucu Sistem Ayarları > Bağlantılar ekranından eklenir (289 b, 341 a); anahtar bir kez gösterilir, yenileme önce sorar', async () => {
    const gonderilen = sunucuKur(['nizamiye.pdks-aktar']);
    const ekran = ayarEkranlari.find((e) => e.anahtar === 'kart-okuyucu')!;
    expect(ekran).toMatchObject({ bolum: 'baglanti', islem: 'nizamiye.pdks-aktar' });
    const Ekran = ekran.ekran;
    ac(<Ekran />);
    expect(await screen.findByText('Ana kapı okuyucu')).toBeTruthy();
    expect(screen.getByText('Gönderim yok')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Kart okuyucu ekle' }));
    fireEvent.change(screen.getByLabelText(/^Ad/), { target: { value: 'Ana kapı okuyucu' } });
    fireEvent.change(screen.getByLabelText(/^IP adresi/), { target: { value: '10.0.7.21' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
    expect(await screen.findByText('a'.repeat(64))).toBeTruthy();
    expect(screen.getByText(/bir daha gösterilmez/)).toBeTruthy();
    expect(gonderilen[0]).toEqual({ yol: '/nizamiye/pdks/cihazlar', govde: { ad: 'Ana kapı okuyucu', ip: '10.0.7.21' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cihaza girdim' }));
    expect(screen.queryByText('a'.repeat(64))).toBeNull();

    fireEvent.click(await screen.findByRole('button', { name: 'Anahtarı yenile' }));
    expect(gonderilen).toHaveLength(1);
    expect(screen.getByText(/Eski anahtar hemen geçersiz olur/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(await screen.findByText('a'.repeat(64))).toBeTruthy();
    expect(gonderilen[1]).toEqual({ yol: '/nizamiye/pdks/cihazlar/4/anahtar', govde: { surum: 1 } });
    fireEvent.click(screen.getByRole('button', { name: 'Cihaza girdim' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Durdur' }));
    await waitFor(() => expect(gonderilen[2]).toEqual({ yol: '/nizamiye/pdks/cihazlar/4/durum', govde: { surum: 1, aktif: false } }));
  });

  it('personel kartı Nizamiye\'de verilmez (1902 b): kart okuyucu ekranında personel kartı bölümü yok, kartı İK verir', async () => {
    sunucuKur(['nizamiye.pdks-aktar', 'nizamiye.kart-yonet']);
    const Ekran = ayarEkranlari.find((e) => e.anahtar === 'kart-okuyucu')!.ekran;
    ac(<Ekran />);
    expect(await screen.findByRole('button', { name: 'Kart okuyucu ekle' })).toBeTruthy();
    expect(screen.queryByText(/Personel kartları/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kart ver' })).toBeNull();
  });
});
