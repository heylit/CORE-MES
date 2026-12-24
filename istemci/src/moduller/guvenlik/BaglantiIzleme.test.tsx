import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { LogoGidenIzlemeCevabi, LogoHazirlikCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { SmartesGidenIzlemeCevabi, SmartesHazirlikCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import type { Kullanici } from '../../ortak/veri/oturum.ts';
import { BaglantiIzleme } from './BaglantiIzleme.tsx';
import { LogoGitmeyenSayfasi, SmartesGitmeyenSayfasi } from './MerkezBolumleri.tsx';
import { duranGruplari, izlemeSatirlari, parcalara } from './baglanti-izleme.ts';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

// Biçim sunucu cevabından (logo/yeniden-gonder.test.ts T9); değerler uydurma deneme değerleridir.
const T = '2099-11-16T08:00:00.000Z';
type LogoBelgesi = LogoGidenIzlemeCevabi['belgeler'][number];
const belge = (o: Partial<LogoBelgesi>): LogoBelgesi => ({
  belge: 'siparis', belgeAdi: 'Satın alma siparişi', no: 1, islem: 'gonder', durum: 'durdu', neden: 'Firmanın Logo cari kodu boş.',
  neYapmali: 'Nedeni düzeltin, sonra "Yeniden gönder".', yenidenGonderilebilir: true, kontrolEdilebilir: false, denemeSayisi: 1, sonDeneme: T, sonrakiDeneme: null, kayit: null, eksikKartlar: [], ...o,
});
const logo: LogoGidenIzlemeCevabi = {
  sayac: { durdu: 3, yenidenDenenecek: 1, kartBekliyor: 1, projeBekliyor: 0, sirada: 0 },
  belgeler: [
    belge({ no: 1 }),
    belge({ no: 2 }),
    belge({ belge: 'talep', belgeAdi: 'Talep fişi', no: 3, neden: 'Talep fişine hizmet satırı yazılamaz.' }),
    belge({ belge: 'malzeme', belgeAdi: 'Malzeme kartı', no: 4, durum: 'yeniden-denenecek', yenidenGonderilebilir: false, neden: 'Köprüye ulaşılamadı', sonrakiDeneme: T,
      neYapmali: 'Bir şey yapmanız gerekmez: kendiliğinden yeniden denenir.' }),
    belge({ belge: 'satis-siparisi', belgeAdi: 'Satış siparişi', no: 5, durum: 'kart-bekliyor', yenidenGonderilebilir: false, neden: 'Kart bekliyor: ORN-HM-0001.', denemeSayisi: null, sonDeneme: null,
      neYapmali: 'Eksik kartı Logo\'ya gönderin; belge kendiliğinden gider.' }),
  ],
  kesildi: false,
};
const smartes: SmartesGidenIzlemeCevabi = {
  belgeler: [{ isEmriId: 7, kayit: null, smartesIsEmriNo: 'ORN-IE-7', denemeSayisi: 2, sonDeneme: T, neden: 'Servise ulaşılamadı', sonrakiDeneme: T, durdu: false }], kesildi: false,
};
const logoHazirlik: LogoHazirlikCevabi = {
  baglanti: 'acik', ortam: { adres: null, anahtarTanimli: true }, ayarlar: [], sonBirimSetiOkuma: null,
  akislar: [
    { anahtar: 'satin-alma-siparisi', yon: 'tmi-logo', baslik: 'Satın alma siparişi', aciklama: '', durum: 'hazir', gonderilen: 4, hatali: 2, sonDeneme: T },
    { anahtar: 'mal-kabul', yon: 'logo-tmi', baslik: 'Mal kabul', aciklama: '', durum: 'kapali', gonderilen: null, hatali: null, sonDeneme: null },
  ],
};
const smartesHazirlik: SmartesHazirlikCevabi = { baglanti: 'kapali', ortam: { adres: null, adAlani: null }, akislar: [] };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yontem: string; yol: string; govde: unknown }
function sunucuKur(logoCevabi: LogoGidenIzlemeCevabi = logo, smartesCevabi: SmartesGidenIzlemeCevabi = smartes) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde: unknown = typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined;
    cagrilar.push({ yontem, yol, govde });
    const yanitlar: Record<string, unknown> = {
      'GET /logo/giden': logoCevabi, 'GET /smartes/giden/sorunlar': smartesCevabi, 'GET /logo/hazirlik': logoHazirlik, 'GET /smartes/hazirlik': smartesHazirlik,
    };
    if (yontem === 'POST' && yol === '/smartes/giden/yeniden-gonder') return json(200, { sirada: (govde as { isEmirleri: unknown[] }).isEmirleri.length, durmayan: 0 });
    if (yontem === 'POST' && yol === '/logo/giden/yeniden-gonder') return json(200, { sirada: (govde as { belgeler: unknown[] }).belgeler.length, durmayan: 0 });
    const y = yanitlar[`${yontem} ${yol}`];
    return y === undefined ? json(404, { kod: 'BULUNAMADI', mesaj: 'Yok.' }) : json(200, y);
  }));
  return cagrilar;
}
function cizdir(islemler: Islem[], ekran: ReactNode = <BaglantiIzleme />) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler });
  return render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{ekran}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
const yazmali: Islem[] = ['sayfa.guvenlik', 'saglik.ayrinti-oku', 'ayarlar.yaz'];
const yalnizGoren: Islem[] = ['sayfa.guvenlik', 'saglik.ayrinti-oku'];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Bağlantı izleme (3313)', () => {
  it('gruplar: yalnız duran belge, nedene göre, kalabalık önce; parça 200', () => {
    const g = duranGruplari(izlemeSatirlari(logo, smartes));
    expect(g.map((x) => [x.neden, x.belgeler.length])).toEqual([['Firmanın Logo cari kodu boş.', 2], ['Talep fişine hizmet satırı yazılamaz.', 1]]);
    expect(parcalara(Array.from({ length: 401 }, (_, i) => i)).map((p) => p.length)).toEqual([200, 200, 1]);
  });

  it('T11 sayaç kart bekleyeni de sayar; SmartES satırı listede; Yeniden gönder yalnız Durdu satırında ve yazma yetkisiyle', async () => {
    sunucuKur();
    cizdir(yazmali);
    const kart = await screen.findByRole('region', { name: 'Gitmeyen belgeler' });
    await waitFor(() => expect(within(kart).getByText('Gitmeyen 6')).toBeTruthy());
    expect(within(kart).getByText('1 kart bekliyor')).toBeTruthy();
    expect(screen.getByText('İş emri ORN-IE-7')).toBeTruthy();
    fireEvent.click(screen.getByText('Malzeme kartı'));
    expect(await screen.findByText(/kendiliğinden yeniden denenir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden gönder' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Kapat/ }));
    fireEvent.click(screen.getByText('Satış siparişi'));
    await screen.findByText(/Eksik kartı/);
    expect(screen.queryByRole('button', { name: 'Yeniden gönder' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Kapat/ }));
    fireEvent.click(screen.getByText('Talep fişi'));
    expect(await screen.findByRole('button', { name: 'Yeniden gönder' })).toBeTruthy();
  });

  it('3315 proje bekleyen belge ayrı sayılır; çip yalnız onu süzer, Yeniden gönder yok', async () => {
    sunucuKur({ ...logo, belgeler: [...logo.belgeler, belge({ belge: 'talep', belgeAdi: 'Talep fişi', no: 9, durum: 'proje-bekliyor', yenidenGonderilebilir: false,
      neden: 'ORN.PRJ1 Logo\'ya gidince belge kendiliğinden gider.', denemeSayisi: null, sonDeneme: null, neYapmali: 'Bir şey yapmanız gerekmez.' })] });
    cizdir(yazmali);
    const kart = await screen.findByRole('region', { name: 'Gitmeyen belgeler' });
    await waitFor(() => expect(within(kart).getByText('1 proje bekliyor')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Proje bekliyor 1' }));
    expect(await screen.findByText('ORN.PRJ1 Logo\'ya gidince belge kendiliğinden gider.')).toBeTruthy();
    expect(screen.queryByText('Malzeme kartı')).toBeNull();
    fireEvent.click(screen.getByText('Talep fişi'));
    await screen.findByText(/Bir şey yapmanız gerekmez/);
    expect(screen.queryByRole('button', { name: 'Yeniden gönder' })).toBeNull();
  });

  it('SmartES kesin reddi Durdu sayılır; Yeniden gönder SmartES ucuna gider, toplu pencerede Logo ile ayrı istek', async () => {
    const duran = { isEmriId: 8, kayit: null, smartesIsEmriNo: 'ORN-IE-8', denemeSayisi: 1, sonDeneme: T, neden: 'SmartES reddetti: İstasyon tanımsız', sonrakiDeneme: null, durdu: true };
    const cagrilar = sunucuKur(logo, { belgeler: [...smartes.belgeler, duran], kesildi: false });
    cizdir(yazmali);
    fireEvent.click(await screen.findByText('İş emri ORN-IE-8'));
    expect(await screen.findByText(/^Nedeni düzeltin \(istasyon/)).toBeTruthy();
    expect(screen.getByText('Yok; yeniden gönderilmeyi bekliyor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden gönder' }));
    await waitFor(() => expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true));
    expect(cagrilar.filter((c) => c.yontem === 'POST')).toEqual([{ yontem: 'POST', yol: '/smartes/giden/yeniden-gonder', govde: { isEmirleri: [8] } }]);
    // Yinelenecek SmartES satırı durmaz: Yeniden gönder yok.
    fireEvent.click(screen.getByText('İş emri ORN-IE-7'));
    expect(await screen.findByText(/kendiliğinden yeniden denenir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden gönder' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Kapat/ }));
    cagrilar.length = 0;
    fireEvent.click(screen.getByRole('button', { name: /Düzelttiklerimi yeniden gönder/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByLabelText('SmartES reddetti: İstasyon tanımsız (1 belge)'));
    fireEvent.click(within(pencere).getByLabelText('Talep fişine hizmet satırı yazılamaz. (1 belge)'));
    fireEvent.click(within(pencere).getByRole('button', { name: '2 belgeyi gönder' }));
    await waitFor(() => expect(cagrilar.filter((c) => c.yontem === 'POST').length).toBe(2));
    expect(cagrilar.filter((c) => c.yontem === 'POST').map((c) => [c.yol, c.govde])).toEqual([
      ['/logo/giden/yeniden-gonder', { belgeler: [{ belge: 'talep', no: 3, islem: 'gonder' }] }],
      ['/smartes/giden/yeniden-gonder', { isEmirleri: [8] }],
    ]);
  });

  it('4947: numara, firma ve gün satırda; Git kayda, eksik kart kodu karta gider; aynı belgenin iki sırası CORE no ile ayrılır', async () => {
    const kayit = { no: 'ORN-SS-1', tarih: '2026-12-05', firma: 'ORN Musteri', yol: '/siparisler/11' };
    sunucuKur({ ...logo, belgeler: [
      belge({ belge: 'siparisler-siparisi', belgeAdi: 'Satış siparişi', no: 12, kayit }),
      belge({ belge: 'siparisler-siparisi', belgeAdi: 'Satış siparişi', no: 13, kayit }),
      belge({ belge: 'talep', belgeAdi: 'Talep fişi', no: 3, durum: 'kart-bekliyor', yenidenGonderilebilir: false, neden: 'Kart bekliyor: ORN-A.',
        kayit: { no: 'ST-1', tarih: null, firma: null, yol: null },
        eksikKartlar: [{ kod: 'ORN-A', yol: '/malzemeler?kart=a' }, { kod: 'ORN-B', yol: null }, { kod: 'ORN-C', yol: '/malzemeler?kart=c' }] }),
      belge({ no: 4 }),
    ] }, { belgeler: [], kesildi: false });
    cizdir(['saglik.ayrinti-oku']);
    const tablo = await screen.findByRole('table', { name: 'Gitmeyen belgeler' });
    expect(within(tablo).getAllByText('ORN-SS-1')).toHaveLength(2);
    within(tablo).getByText('Logo · Satış siparişi · ORN Musteri · 05.12.2026 · CORE no 12');
    within(tablo).getByText('Logo · Satış siparişi · ORN Musteri · 05.12.2026 · CORE no 13');
    within(tablo).getByText('Logo · Talep fişi');
    within(tablo).getByText('Logo · CORE no 4');
    const gitler = within(tablo).getAllByRole('link', { name: /kayda git/ });
    expect(gitler.map((x) => x.getAttribute('href'))).toEqual(['/siparisler/11', '/siparisler/11']);
    expect(within(tablo).getByRole('link', { name: 'ORN-A' }).getAttribute('href')).toBe('/malzemeler?kart=a');
    expect(within(tablo).queryByRole('link', { name: 'ORN-B' })).toBeNull();
    within(tablo).getByText(/ve 1 kart daha/);
    fireEvent.click(gitler[0]!);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(tablo).getByText('ST-1'));
    const panel = await screen.findByRole('dialog');
    expect(within(panel).getByRole('link', { name: 'ORN-C' }).getAttribute('href')).toBe('/malzemeler?kart=c');
    expect(within(panel).queryByRole('link', { name: /Kayda git/ })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(within(tablo).getAllByText('ORN-SS-1')[0]!);
    expect((await screen.findByRole('link', { name: /Kayda git/ })).getAttribute('href')).toBe('/siparisler/11');
  });

  it('4947: satırdaki Gönder yalnız gönderilebilir belgede ve yazma yetkisiyle; iki kez basınca tek istek, panel açılmaz', async () => {
    const cagrilar = sunucuKur({ ...logo, belgeler: [
      belge({ no: 1, kayit: { no: 'ORN-SP-1', tarih: null, firma: null, yol: null } }),
      belge({ no: 2, durum: 'durdu', yenidenGonderilebilir: false, kontrolEdilebilir: true }),
      belge({ belge: 'devreye-sarf', belgeAdi: 'Devreye alma sarf fişi', no: 3, durum: 'durdu', yenidenGonderilebilir: false }),
      belge({ no: 5, yenidenGonderilebilir: true, kontrolEdilebilir: true }),
    ] }, { belgeler: [], kesildi: false });
    // Cevap elle bırakılır ki istek sürerken düğmenin kapalı olduğu görülsün.
    let birak = () => {};
    const kapi = new Promise<void>((r) => { birak = r; });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, secenek?: RequestInit) => { const c = await asil(adres, secenek); if (secenek?.method === 'POST') await kapi; return c; });
    cizdir(['saglik.ayrinti-oku', 'ayarlar.yaz']);
    const tablo = await screen.findByRole('table', { name: 'Gitmeyen belgeler' });
    const dugmeler = within(tablo).getAllByRole('button', { name: /yeniden gönder/ });
    expect(dugmeler.map((d) => d.getAttribute('aria-label'))).toEqual(['ORN-SP-1: yeniden gönder']);
    fireEvent.click(dugmeler[0]!);
    await waitFor(() => expect((dugmeler[0] as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(dugmeler[0]!);
    birak();
    await screen.findByText('1 belge sıraya girdi; ilk turda gider.');
    expect(cagrilar.filter((c) => c.yontem === 'POST').map((c) => c.govde)).toEqual([{ belgeler: [{ belge: 'siparis', no: 1, islem: 'gonder' }] }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('toplu gönderimde SmartES ucu düşerse Logo yine gider; sonuç kaynak başına yazılır, pencere açık kalır', async () => {
    const duran = { isEmriId: 8, kayit: null, smartesIsEmriNo: 'ORN-IE-8', denemeSayisi: 1, sonDeneme: T, neden: 'SmartES reddetti: İstasyon tanımsız', sonrakiDeneme: null, durdu: true };
    const cagrilar = sunucuKur(logo, { belgeler: [duran], kesildi: false });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => (adres.includes('/smartes/giden/yeniden-gonder')
      ? json(500, { kod: 'SUNUCU', mesaj: 'Beklenmeyen bir hata oluştu.' }) : asil(adres, secenek))));
    cizdir(yazmali);
    fireEvent.click(await screen.findByRole('button', { name: /Düzelttiklerimi yeniden gönder/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByLabelText('SmartES reddetti: İstasyon tanımsız (1 belge)'));
    fireEvent.click(within(pencere).getByLabelText('Talep fişine hizmet satırı yazılamaz. (1 belge)'));
    fireEvent.click(within(pencere).getByRole('button', { name: '2 belgeyi gönder' }));
    expect(await screen.findByText('1 belge sıraya girdi; ilk turda gider. SmartES: Beklenmeyen bir hata oluştu.')).toBeTruthy();
    expect(cagrilar.filter((c) => c.yontem === 'POST').map((c) => c.yol)).toEqual(['/logo/giden/yeniden-gonder']);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('T11 yazma yetkisi olmayan görür, gönderemez; toplu düğme yok', async () => {
    sunucuKur();
    cizdir(yalnizGoren);
    fireEvent.click(await screen.findByText('Talep fişi'));
    expect(await screen.findByText(/Sistem Ayarları yazma yetkisi ister/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /yeniden gönder/i, hidden: true })).toBeNull();
    expect(screen.queryByRole('button', { name: /Düzelttiklerimi/ })).toBeNull();
  });

  it('T10 toplu: pencere grupları ve sayıları yazar; yalnız seçilen grup gider', async () => {
    const cagrilar = sunucuKur();
    cizdir(yazmali);
    fireEvent.click(await screen.findByRole('button', { name: /Düzelttiklerimi yeniden gönder/ }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByLabelText('Firmanın Logo cari kodu boş. (2 belge)')).toBeTruthy();
    const bos = within(pencere).getByRole('button', { name: 'Grup seçin' }) as HTMLButtonElement;
    expect(bos.disabled).toBe(true);
    fireEvent.click(bos);
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.click(within(pencere).getByLabelText('Talep fişine hizmet satırı yazılamaz. (1 belge)'));
    fireEvent.click(within(pencere).getByRole('button', { name: '1 belgeyi gönder' }));
    await waitFor(() => expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true));
    expect(cagrilar.filter((c) => c.yontem === 'POST').map((c) => c.govde)).toEqual([{ belgeler: [{ belge: 'talep', no: 3, islem: 'gonder' }] }]);
  });

  const belirsizTalep = belge({ belge: 'talep', belgeAdi: 'Talep fişi', no: 12, durum: 'yeniden-denenecek', yenidenGonderilebilir: false, kontrolEdilebilir: true,
    neden: 'Köprü bağlantısı koptu; işlenip işlenmediği bilinmiyor.', neYapmali: 'Logo belgeyi alıp almadığını bilmiyoruz.', sonrakiDeneme: T });
  const kontrolSunucusu = (karar: { karar: string; ileti: string; logoKayitNo: string | null }) => {
    const cagrilar = sunucuKur({ ...logo, belgeler: [belirsizTalep] }, { belgeler: [], kesildi: false });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.startsWith('/api/logo/giden/kontrol?')) { cagrilar.push({ yontem: 'GET', yol: adres.replace('/api', ''), govde: undefined }); return json(200, karar); }
      if (adres === '/api/logo/giden/kontrollu-gonder') {
        cagrilar.push({ yontem: 'POST', yol: '/logo/giden/kontrollu-gonder', govde: JSON.parse(String(secenek?.body)) });
        return json(200, { sonuc: 'gonderime-alindi', ileti: "Logo'da yok; gönderime alındı. İlk turda gider.", logoKayitNo: null });
      }
      return asil(adres, secenek);
    }));
    return cagrilar;
  };

  it('3626 belirsiz belge: Logo\'da kontrol et önce arar, gönderme ayrı onayla, yoksa sıraya alır; Yeniden gönder yoktur', async () => {
    const cagrilar = kontrolSunucusu({ karar: 'yok', ileti: "Logo'da bu numaralı belge yok; gönderilebilir.", logoKayitNo: null });
    cizdir(yazmali);
    fireEvent.click(await screen.findByText('Talep fişi'));
    expect(await screen.findByText(/Logo belgeyi alıp almadığını bilmiyoruz/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden gönder' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "Logo'da kontrol et" }));
    expect(await screen.findByText("Logo'da bu numaralı belge yok; gönderilebilir.")).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: "Logo'da yok, şimdi gönder" }));
    await waitFor(() => { expect(cagrilar.filter((c) => c.yontem === 'POST')).toHaveLength(1); });
    expect(cagrilar.filter((c) => c.yol.startsWith('/logo/giden/kontrol?'))).toEqual([{ yontem: 'GET', yol: '/logo/giden/kontrol?belge=talep&no=12&islem=gonder', govde: undefined }]);
    expect(cagrilar.filter((c) => c.yontem === 'POST')).toEqual([{ yontem: 'POST', yol: '/logo/giden/kontrollu-gonder', govde: { belge: 'talep', no: 12, islem: 'gonder' } }]);
  });

  it('3626 kontrol yapılamazsa gönderme çağrısı yapılmaz ve neden yazılır', async () => {
    const cagrilar = kontrolSunucusu({ karar: 'yapilamadi', ileti: 'Logo yardımcısına sorulamadı: yetkisiz.', logoKayitNo: null });
    cizdir(yazmali);
    fireEvent.click(await screen.findByText('Talep fişi'));
    fireEvent.click(await screen.findByRole('button', { name: "Logo'da kontrol et" }));
    expect(await screen.findByText(/Kontrol yapılamadı, belgeye dokunulmadı\. Logo yardımcısına sorulamadı/)).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
  });

  it('3626 yazma yetkisi olmayan kontrol düğmesini görmez, nedenini okur', async () => {
    kontrolSunucusu({ karar: 'yok', ileti: '', logoKayitNo: null });
    cizdir(yalnizGoren);
    fireEvent.click(await screen.findByText('Talep fişi'));
    expect(await screen.findByText(/Logo'da kontrol etmek Sistem Ayarları yazma yetkisi ister/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Logo'da kontrol et" })).toBeNull();
  });

  it('3314 yardımcı eski sürümdeyse Logo kartı uyarır ve ne yapılacağını yazar; aynıysa uyarı yok', async () => {
    const ileti = 'Logo yardımcısı eski sürümde; paketteki kaynak farklı. Yardımcıyı güncelleyin (kurulum/logo-yardimcisi.md).';
    logoHazirlik.yardimci = { durum: 'farkli', pakettekiOzet: 'a'.repeat(64), calisanOzet: 'b'.repeat(64), derlemeZamani: T, sonBakis: T, ileti };
    try {
      sunucuKur();
      cizdir(yalnizGoren);
      const kart = await screen.findByRole('region', { name: 'Logo yardımcısı' });
      await waitFor(() => expect(within(kart).getByText('Eski sürüm')).toBeTruthy());
      expect(within(kart).getByText(ileti)).toBeTruthy();
      cleanup();
      logoHazirlik.yardimci = { ...logoHazirlik.yardimci, durum: 'ayni', calisanOzet: 'a'.repeat(64), ileti: 'Yardımcı bu paketin kaynağından derlenmiş.' };
      cizdir(yalnizGoren);
      const kart2 = await screen.findByRole('region', { name: 'Logo yardımcısı' });
      await waitFor(() => expect(within(kart2).getByText('Açık')).toBeTruthy());
      expect(within(kart2).queryByText('Eski sürüm')).toBeNull();
      cleanup();
      // 3314 T4: canlıdaki ilk geçiş: yardımcıda sürüm ucu yok (404) ve "eski" de uyarır.
      const eskiIleti = 'Logo yardımcısı sürüm bildirmiyor; bu paketten eski. Yardımcıyı güncelleyin (kurulum/logo-yardimcisi.md).';
      logoHazirlik.yardimci = { ...logoHazirlik.yardimci, durum: 'eski', calisanOzet: null, derlemeZamani: null, ileti: eskiIleti };
      cizdir(yalnizGoren);
      const kart3 = await screen.findByRole('region', { name: 'Logo yardımcısı' });
      await waitFor(() => expect(within(kart3).getByText('Eski sürüm')).toBeTruthy());
      expect(within(kart3).getByText(eskiIleti)).toBeTruthy();
    } finally {
      delete logoHazirlik.yardimci;
    }
  });

  // 3704: bağlantı ya da oturum nedeniyle bekleyen belgede elle Yeniden gönder; Logo oturumu beklemedeyse bitiş saati yazılır, düğme yine açıktır.
  const bekleyen = belge({ belge: 'siparis', belgeAdi: 'Sipariş fişi', no: 20, durum: 'yeniden-denenecek', yenidenGonderilebilir: true, neden: 'Köprüye ulaşılamadı', sonrakiDeneme: T,
    neYapmali: 'Kendiliğinden yeniden denenir. Beklemek istemezseniz "Yeniden gönder" ile hemen sıraya alabilirsiniz.' });
  const bekleyenLogo: LogoGidenIzlemeCevabi = { ...logo, belgeler: [...logo.belgeler, bekleyen] };

  it('3704 bekleyen belgede Yeniden gönder çıkar; toplu pencere gruplarına girmez; oturum beklemesi yoksa alt not yok', async () => {
    expect(duranGruplari(izlemeSatirlari(bekleyenLogo, smartes)).flatMap((x) => x.belgeler).some((b) => b.no === 20)).toBe(false);
    sunucuKur(bekleyenLogo);
    cizdir(yazmali);
    fireEvent.click(await screen.findByText('Sipariş fişi'));
    expect(await screen.findByRole('button', { name: 'Yeniden gönder' })).toBeTruthy();
    expect(screen.getAllByText(/Kendiliğinden yeniden denenir/)).toHaveLength(1);
    expect(screen.queryByText(/oturumu .* bekliyor/)).toBeNull();
  });

  it('3704 anahtarı reddedilen (yetkisiz) bekleyen belgede Yeniden gönder yok, anahtar kontrolü yazılır', async () => {
    const reddedilen = belge({ belge: 'siparis', belgeAdi: 'Sipariş fişi', no: 21, durum: 'yeniden-denenecek', yenidenGonderilebilir: false, neden: 'Köprü anahtarı geçersiz', sonrakiDeneme: T,
      neYapmali: 'Köprü anahtarı reddedildi; Logo bağlantı ayarındaki anahtarı kontrol edin.' });
    sunucuKur({ ...logo, belgeler: [...logo.belgeler, reddedilen] });
    cizdir(yazmali);
    fireEvent.click(await screen.findByText('Sipariş fişi'));
    expect(await screen.findByText('Köprü anahtarı reddedildi; Logo bağlantı ayarındaki anahtarı kontrol edin.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden gönder' })).toBeNull();
  });

  it('3704 Logo oturumu beklemedeyse bitiş saati yazılır ve düğme açık kalır; süresi geçmişse not yok; yetkisiz rol düğmeyi görmez', async () => {
    const hata = (dk: number) => ({ zaman: new Date().toISOString(), adim: 'UserLogin', kod: -93, ileti: null, aciklama: null, yenidenDeneme: new Date(Date.now() + dk * 60_000).toISOString() });
    try {
      logoHazirlik.baglantiHatasi = hata(4);
      sunucuKur(bekleyenLogo);
      cizdir(yazmali);
      fireEvent.click(await screen.findByText('Sipariş fişi'));
      expect(await screen.findByText(/Logo oturumu \d\d:\d\d'e kadar bekliyor; şimdi gönderirseniz yine bekler\./)).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Yeniden gönder' }) as HTMLButtonElement).disabled).toBe(false);
      cleanup();
      logoHazirlik.baglantiHatasi = hata(-4);
      cizdir(yazmali);
      fireEvent.click(await screen.findByText('Sipariş fişi'));
      await screen.findByRole('button', { name: 'Yeniden gönder' });
      expect(screen.queryByText(/oturumu .* bekliyor/)).toBeNull();
      cleanup();
      logoHazirlik.baglantiHatasi = hata(4);
      cizdir(yalnizGoren);
      fireEvent.click(await screen.findByText('Sipariş fişi'));
      await screen.findByText(/Sistem Ayarları yazma yetkisi ister/);
      expect(screen.queryByRole('button', { name: 'Yeniden gönder' })).toBeNull();
    } finally {
      delete logoHazirlik.baglantiHatasi;
    }
  });

  it('3698 yardımcının son bağlantı hatası Logo kartında zaman, adım, kod, açıklama ve yeniden deneme saatiyle görünür; hata yoksa görünmez', async () => {
    logoHazirlik.baglantiHatasi = {
      zaman: '2026-11-25T09:14:00.000Z', adim: 'UserLogin', kod: -93, ileti: '[code=-93] Kullanıcı sayısı limiti aşılmıştır',
      aciklama: 'Logo lisansı dolu ya da oturum başka yerde açık.', yenidenDeneme: '2026-11-25T09:19:00.000Z',
    };
    try {
      sunucuKur();
      cizdir(yalnizGoren);
      const kart = await screen.findByRole('region', { name: 'Logo yardımcısı' });
      await waitFor(() => expect(within(kart).getByText('Lisans dolu')).toBeTruthy());
      expect(within(kart).getByText(/25\.11\.2026 12:14 · UserLogin · kod -93 · Logo: .*Yeniden deneme: 12:19/)).toBeTruthy();
      cleanup();
      delete logoHazirlik.baglantiHatasi;
      cizdir(yalnizGoren);
      const kart2 = await screen.findByRole('region', { name: 'Logo yardımcısı' });
      await waitFor(() => expect(within(kart2).getByText('Açık')).toBeTruthy());
      expect(within(kart2).queryByText('Lisans dolu')).toBeNull();
    } finally {
      delete logoHazirlik.baglantiHatasi;
    }
  });

  it('3698 yazmadan 503 gelmişse ekranın üstünde "Logo\'ya yazılamıyor" uyarısı ve son neden görünür; yoksa görünmez', async () => {
    logoHazirlik.yazilamiyor = {
      zaman: '2026-11-25T09:14:00.000Z', adim: 'UserLogin', kod: -93, ileti: '[code=-93] Kullanıcı sayısı limiti aşılmıştır',
      aciklama: 'Logo lisansı dolu ya da oturum başka yerde açık.', yenidenDeneme: '2026-11-25T09:19:00.000Z',
    };
    logoHazirlik.baglantiHatasi = logoHazirlik.yazilamiyor;
    try {
      sunucuKur();
      cizdir(yalnizGoren);
      await screen.findByText('Logo lisansı dolu: okuma sürüyor, giden belgeler bekliyor.');
      expect(screen.getByText(/Neden: Logo lisansı dolu ya da oturum başka yerde açık\./)).toBeTruthy();
      const kart = screen.getByRole('region', { name: 'Logo yardımcısı' });
      expect(within(kart).getByText('Lisans dolu')).toBeTruthy();
      expect(within(kart).getByText(/^Yazma oturumu: lisans dolu \(son deneme 12:14\)\. Okuma .*ayrıca sürer/)).toBeTruthy();
      expect(within(kart).queryByText(/UserLogin · kod -93/), 'aynı ayrıntı kartta ikinci kez yazılmaz').toBeNull();
      cleanup();
      delete logoHazirlik.yazilamiyor;
      delete logoHazirlik.baglantiHatasi;
      cizdir(yalnizGoren);
      await screen.findByRole('region', { name: 'Logo yardımcısı' });
      expect(screen.queryByText(/Logo'ya yazılamıyor/)).toBeNull();
    } finally {
      delete logoHazirlik.yazilamiyor;
      delete logoHazirlik.baglantiHatasi;
    }
  });

  it('4112 Logo\'ya günlerdir belge ulaşmıyorsa ekranın üstünde gün sayısı, son ulaşma ve bekleyen sayısı görünür; yoksa görünmez', async () => {
    logoHazirlik.gonderilemiyor = { gun: 8, sonUlasma: null, bekleyen: 37 };
    try {
      sunucuKur();
      cizdir(yalnizGoren);
      expect(await screen.findByText("Logo'ya 8 gündür belge gönderilemiyor (giden kutularında hiç ulaşma yok; bekleyen 37 belge).")).toBeTruthy();
      expect(screen.getByText(/kendiliğinden gider/)).toBeTruthy();
      const kutu = screen.getByText(/gündür belge gönderilemiyor/);
      const merkez = screen.getByRole('button', { name: 'Yenile' });
      expect(kutu.compareDocumentPosition(merkez) & Node.DOCUMENT_POSITION_FOLLOWING, 'kesinti kutusu sayfanın en üstünde').toBeTruthy();
      cleanup();
      delete logoHazirlik.gonderilemiyor;
      cizdir(yalnizGoren);
      await screen.findByRole('region', { name: 'Logo yardımcısı' });
      expect(screen.queryByText(/gündür belge gönderilemiyor/)).toBeNull();
    } finally {
      delete logoHazirlik.gonderilemiyor;
    }
  });

  it('akışlar: okunmamış gelen akış "Henüz okunmadı", sıfır uydurulmaz', async () => {
    sunucuKur();
    cizdir(yalnizGoren);
    fireEvent.click(await screen.findByRole('button', { name: 'Akışlar' }));
    expect(await screen.findByText('Henüz okunmadı')).toBeTruthy();
    expect(screen.getByText('4 · 2 hatalı')).toBeTruthy();
  });
});

describe('Logo ve SmartES sayfasında gitmeyen belgeler (3737)', () => {
  it('Logo sayfası yalnız Logo uçlarını çağırır, SmartES satırı ve kartı yoktur', async () => {
    const cagrilar = sunucuKur();
    cizdir([...yalnizGoren, 'sayfa.logo'], <LogoGitmeyenSayfasi />);
    expect(await screen.findByText('Talep fişine hizmet satırı yazılamaz.')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol.startsWith('/smartes'))).toBe(false);
    expect(screen.queryByText('ORN-IE-7')).toBeNull();
    expect(screen.queryByRole('region', { name: 'SmartES' })).toBeNull();
    expect(screen.queryByText(/sayfasını aç/)).toBeNull();
  });

  it('SmartES sayfası yalnız SmartES uçlarını çağırır', async () => {
    const cagrilar = sunucuKur();
    cizdir([...yalnizGoren, 'sayfa.smartes'], <SmartesGitmeyenSayfasi />);
    expect(await screen.findByText('Servise ulaşılamadı')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol.startsWith('/logo'))).toBe(false);
    expect(screen.queryByText('Talep fişine hizmet satırı yazılamaz.')).toBeNull();
  });

  it('ayrıntı yetkisi olmayana bölüm açılmaz, uç çağrılmaz', () => {
    const cagrilar = sunucuKur();
    cizdir(['sayfa.logo'], <LogoGitmeyenSayfasi />);
    expect(screen.getByText('Bu bölümü görme yetkiniz yok.')).toBeTruthy();
    expect(cagrilar).toEqual([]);
  });

  it('Güvenlik > Bağlantı izleme başında yalnız görülebilen sayfaya giden satır durur', async () => {
    sunucuKur();
    cizdir([...yalnizGoren, 'sayfa.logo']);
    const git = await screen.findByRole('link', { name: /Logo sayfasını aç/ });
    expect(git.getAttribute('href')).toBe('/logo');
    expect(screen.queryByRole('link', { name: /SmartES sayfasını aç/ })).toBeNull();
  });
});
