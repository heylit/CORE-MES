import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { AramaCevabi, FirmaAramaCevabi, FirmaSecenegi, HaritaCevabi, KonumOnerisiCevabi, NoktaGovdesi, NoktalarCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Noktalar } from './Noktalar.tsx';
import { BOS_HARITA, NOKTALAR } from './test-verisi.ts';

const TANIMCI: Kullanici = { id: 5, ad: 'Deneme Tanımcı', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.tanim-yaz'] };
const OKUYUCU: Kullanici = { id: 4, ad: 'Deneme Okuyucu', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku'] };
const FIRMALAR = { firmalar: [
  { id: 11, ad: 'Örnek Tedarikçi Firma', kod: 'T-1', tur: 'ikisi', fason: true, adres: 'Örnek Cad. 5', ilce: 'Deneme İlçesi', il: 'Deneme İli', noktaId: null },
  { id: 12, ad: 'Örnek Müşteri A', kod: null, tur: 'musteri', fason: false, adres: null, ilce: null, il: null, noktaId: 2 },
] } satisfies FirmaAramaCevabi;
const ONERI: AramaCevabi['sonuclar'][number] = { ad: 'Gazi', boylam: 32.71, enlem: 39.93, kategori: 'Semt / mahalle', baglam: 'Deneme', tur: 'yer', noktaId: null };
const KONUMSUZ: FirmaSecenegi = { id: 21, ad: 'Örnek Konumsuz Firma', kod: 'K-1', tur: 'tedarikci', fason: false, adres: 'Gazi Mah. No: 3', ilce: 'Deneme', il: 'Deneme İli', noktaId: null, konumlar: [] };
let okunan: string[] = [];
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(kullanici: Kullanici, yazma: () => Response = () => json(200, { nokta: NOKTALAR.noktalar[1] }), noktalar: NoktalarCevabi = NOKTALAR, harita: HaritaCevabi['harita'] = null) {
  const yazilan: { yol: string; govde: unknown }[] = [];
  okunan = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', ''); okunan.push(yol);
    if (ayar?.method === 'POST') { yazilan.push({ yol, govde: ayar.body ? JSON.parse(String(ayar.body)) : undefined }); return yazma(); }
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/sevkiyat/harita') return json(200, { harita } satisfies HaritaCevabi);
    if (yol === '/sevkiyat/noktalar') return json(200, noktalar);
    if (yol.startsWith('/sevkiyat/firmalar')) return json(200, FIRMALAR);
    if (yol.startsWith('/sevkiyat/noktalar/konum-onerisi')) return json(200, { aramaMetni: 'gazi deneme', sonuclar: [ONERI], dizinVar: true } satisfies KonumOnerisiCevabi);
    if (yol.startsWith('/sevkiyat/arama')) return json(200, { sonuclar: yol.includes('gazi') ? [ONERI] : [], dizinVar: true, kisaBaglanti: false });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return yazilan;
}
function ac(adres = '/sevkiyat/noktalar') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><Noktalar /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
// Zorunlu alanın etiketinde ' *' işareti de yazılır; etiket başından eşlenir.
const doldur = (etiket: string, deger: string) => fireEvent.change(screen.getByLabelText(new RegExp(`^${etiket}`)), { target: { value: deger } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Noktalar', () => {
  it('yeni nokta sayısal alanlarla ve boş adres null olarak gönderilir', async () => {
    const yazilan = sunucuKur(TANIMCI);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni nokta' }));
    doldur('Ad', 'Örnek Kargo D');
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'kargo' } });
    doldur('Enlem', '39,95');
    doldur('Boylam', '32.81');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]).toEqual({ yol: '/sevkiyat/noktalar/ekle', govde: { ad: 'Örnek Kargo D', tur: 'kargo', enlem: 39.95, boylam: 32.81, adres: null, durakSuresiDakika: 20, firmaId: null, adresId: null } satisfies NoktaGovdesi });
  });

  it('K23, K24: sokak haritasının dışındaki yerde fabrikadan km ve süre sorulur, biri yazılınca öteki zorunlu olur; içerideki yerde yalnız istenince açılır', async () => {
    const yazilan = sunucuKur(TANIMCI, undefined, undefined, BOS_HARITA);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni nokta' }));
    doldur('Ad', 'Deneme Uzak Yer');
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'kargo' } });
    doldur('Enlem', '39.95');
    doldur('Boylam', '32.81');
    await screen.findByLabelText('Harita: sürükleyerek kaydırın, tekerlek ya da iki parmakla yakınlaştırın; ok tuşları ve + / − da çalışır');
    expect(screen.queryByLabelText(/^Fabrikadan km/)).toBeNull();
    doldur('Enlem', '41');
    const km = await screen.findByLabelText<HTMLInputElement>(/^Fabrikadan km/), dk = screen.getByLabelText<HTMLInputElement>(/^Gidiş süresi/);
    expect([km.required, dk.required]).toEqual([false, false]);
    doldur('Fabrikadan km', '450.5');
    expect(screen.getByLabelText<HTMLInputElement>(/^Gidiş süresi/).required).toBe(true);
    doldur('Gidiş süresi', '300');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]!.govde).toMatchObject({ enlem: 41, elleKilometre: 450.5, elleDakika: 300 });
  });

  it('K23: içerideki yerde km ve süre düğmeyle açılır, "Konum ara" sonucu seçilince boşalır', async () => {
    const yazilan = sunucuKur(TANIMCI, undefined, undefined, BOS_HARITA);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni nokta' }));
    expect(screen.queryByRole('button', { name: 'Fabrikadan km ve süreyi elle yaz' })).toBeNull();
    doldur('Ad', 'Deneme Yer');
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'kargo' } });
    doldur('Enlem', '39.95'); doldur('Boylam', '32.81');
    fireEvent.click(screen.getByRole('button', { name: 'Fabrikadan km ve süreyi elle yaz' }));
    const yaz = () => { doldur('Fabrikadan km', '77'); doldur('Gidiş süresi', '60'); };
    const alanlar = () => [/^Fabrikadan km/, /^Gidiş süresi/].map((x) => screen.getByLabelText<HTMLInputElement>(x).value);
    yaz();
    fireEvent.change(screen.getByLabelText('Konum ara'), { target: { value: 'gazi' } });
    fireEvent.click(await screen.findByRole('button', { name: /Gazi/ }));
    expect(alanlar()).toEqual(['', '']);
    yaz();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]!.govde).toMatchObject({ enlem: 39.93, elleKilometre: 77, elleDakika: 60 });
  });

  it('K23: düğmeyle açılan km ve süre alanı form yeniden açılınca kapalı gelir', async () => {
    sunucuKur(TANIMCI, undefined, undefined, BOS_HARITA);
    ac();
    const icerideki = () => { doldur('Enlem', '39.95'); doldur('Boylam', '32.81'); };
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni nokta' }));
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'kargo' } });
    icerideki();
    fireEvent.click(await screen.findByRole('button', { name: 'Fabrikadan km ve süreyi elle yaz' }));
    expect(screen.getByLabelText(/^Fabrikadan km/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni nokta' }));
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'kargo' } });
    icerideki();
    expect(await screen.findByRole('button', { name: 'Fabrikadan km ve süreyi elle yaz' })).toBeTruthy();
    expect(screen.queryByLabelText(/^Fabrikadan km/)).toBeNull();
  });

  it('K23: elle yolu olan nokta düzenlenirken alanlar dolu gelir, boşaltılınca null gider', async () => {
    const yazilan = sunucuKur(TANIMCI, undefined, { ...NOKTALAR, noktalar: NOKTALAR.noktalar.map((n) => (n.tur === 'fabrika' ? n : { ...n, tur: 'diger' as const, firmaId: null, elleKilometre: 90.5, elleDakika: 70 })) });
    ac();
    fireEvent.click((await screen.findAllByRole('button', { name: /noktasını düzenle$/ })).at(-1)!);
    const km = await screen.findByLabelText<HTMLInputElement>(/^Fabrikadan km/);
    expect([km.value, screen.getByLabelText<HTMLInputElement>(/^Gidiş süresi/).value]).toEqual(['90.5', '70']);
    doldur('Fabrikadan km', '');
    doldur('Gidiş süresi', '');
    fireEvent.submit(screen.getByRole('form', { name: 'Noktayı düzenle' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]!.govde).toMatchObject({ elleKilometre: null, elleDakika: null });
  });

  it('K23: formda yer değişince km ve süre boşalır, ad ve adres metni değişince kalır', async () => {
    const yazilan = sunucuKur(TANIMCI, undefined, { ...NOKTALAR, noktalar: NOKTALAR.noktalar.map((n) => (n.tur === 'fabrika' ? n : { ...n, tur: 'diger' as const, firmaId: null, enlem: 41, elleKilometre: 90.5, elleDakika: 70 })) }, BOS_HARITA);
    ac();
    fireEvent.click((await screen.findAllByRole('button', { name: /noktasını düzenle$/ })).at(-1)!);
    const alanlar = () => [/^Fabrikadan km/, /^Gidiş süresi/].map((x) => screen.getByLabelText<HTMLInputElement>(x).value);
    await screen.findByLabelText(/^Fabrikadan km/);
    doldur('Ad', 'Deneme Yeni Ad');
    doldur('Açık adres', 'Deneme Cad. 5');
    doldur('Enlem', '41.000000');
    expect(alanlar()).toEqual(['90.5', '70']);
    doldur('Enlem', '41.5');
    await waitFor(() => expect(alanlar()).toEqual(['', '']));
    doldur('Fabrikadan km', '120');
    doldur('Gidiş süresi', '95');
    doldur('Boylam', '20.5');
    expect(alanlar()).toEqual(['', '']);
    doldur('Fabrikadan km', '130');
    doldur('Gidiş süresi', '100');
    fireEvent.submit(screen.getByRole('form', { name: 'Noktayı düzenle' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]!.govde).toMatchObject({ enlem: 41.5, boylam: 20.5, elleKilometre: 130, elleDakika: 100 });
  });

  it('firmadan alınan nokta firmanın adını, türünü ve adresini alır, konum firmanın ilçe ve iliyle aranır; noktası olan firma seçilemez', async () => {
    const yazilan = sunucuKur(TANIMCI);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni nokta' }));
    fireEvent.focus(screen.getByLabelText('Firmadan al'));
    const firmalar = await screen.findByRole('list', { name: 'Firmalar' });
    expect((within(firmalar).getByRole('button', { name: /Örnek Müşteri A/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(firmalar).getByRole('button', { name: /Örnek Tedarikçi Firma/ }));
    expect((screen.getByLabelText(/^Ad/) as HTMLInputElement).value).toBe('Örnek Tedarikçi Firma');
    expect((screen.getByLabelText(/^Ad/) as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText('Tür') as HTMLSelectElement).value).toBe('fason');
    expect((screen.getByLabelText('Konum ara') as HTMLInputElement).value).toBe('Deneme İlçesi Deneme İli');
    expect((screen.getByLabelText('Açık adres / tarif') as HTMLInputElement).value).toBe('Örnek Cad. 5, Deneme İlçesi, Deneme İli');
    await waitFor(() => expect(okunan).toContain(`/sevkiyat/arama?metin=${encodeURIComponent('Deneme İlçesi Deneme İli')}`));
    doldur('Enlem', '39.95'); doldur('Boylam', '32.81');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]?.govde).toMatchObject({ ad: 'Örnek Tedarikçi Firma', tur: 'fason', firmaId: 11, adres: 'Örnek Cad. 5, Deneme İlçesi, Deneme İli' });
  });

  it('firmalı olmayan türe geçince firma bağı düşer', async () => {
    const yazilan = sunucuKur(TANIMCI);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni nokta' }));
    fireEvent.focus(screen.getByLabelText('Firmadan al'));
    fireEvent.click(within(await screen.findByRole('list', { name: 'Firmalar' })).getByRole('button', { name: /Örnek Tedarikçi Firma/ }));
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'kargo' } });
    expect(screen.queryByText('Firmayı değiştir')).toBeNull();
    doldur('Enlem', '39.95'); doldur('Boylam', '32.81');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]?.govde).toMatchObject({ tur: 'kargo', firmaId: null });
  });

  it('1264 a: firmasız müşteri, tedarikçi ve fason noktası rozetle ve ayrı süzgeçte görünür; firma seçilmeden kaydedilmez', async () => {
    const yazilan = sunucuKur(TANIMCI);
    ac();
    const sekme = await screen.findByRole('tab', { name: 'Firmasız · 3' });
    fireEvent.click(sekme);
    const tablo = screen.getByRole('table', { name: 'Noktalar' });
    expect(within(tablo).getAllByText('Firmasız')).toHaveLength(3);
    expect(within(tablo).queryByText('Deneme Fabrika')).toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: 'Örnek Müşteri A noktasını düzenle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(/firmaya bağlanır; firmayı seçin/)).toBeTruthy();
    expect(yazilan).toHaveLength(0);
    fireEvent.focus(screen.getByLabelText('Firmadan al'));
    fireEvent.click(within(await screen.findByRole('list', { name: 'Firmalar' })).getByRole('button', { name: /Örnek Tedarikçi Firma/ }));
    expect(screen.getByRole('button', { name: 'Firmayı değiştir' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]).toMatchObject({ yol: '/sevkiyat/noktalar/2/guncelle', govde: { firmaId: 11, surum: 1 } });
  });

  it('1289 a: koordinatlı adresi olan firmada konum ve adres karttan seçilir, elle girilmez; gövde adres kimliğini taşır', async () => {
    const yazilan = sunucuKur(TANIMCI);
    const KONUMLU = { ...FIRMALAR.firmalar[0]!, id: 13, ad: 'Örnek Adresli Firma', fason: false, tur: 'musteri' as const, konumlar: [
      { adresId: null, tur: 'merkez' as const, ad: 'Merkez', adres: 'Merkez Cad. 1', enlem: 39.91, boylam: 32.71 },
      { adresId: 31, tur: 'teslim' as const, ad: 'Depo', adres: 'Depo Yolu 2', enlem: 41.97, boylam: 32.77 },
      { adresId: 32, tur: 'sube' as const, ad: 'Şube', adres: 'Şube Yolu 3', enlem: 42.1, boylam: 33.1 },
    ] };
    vi.mocked(fetch).mockImplementation(async (adres, ayar) => {
      const yol = String(adres).replace('/api', '');
      if (ayar?.method === 'POST') { yazilan.push({ yol, govde: JSON.parse(String(ayar.body)) }); return json(200, { nokta: NOKTALAR.noktalar[1] }); }
      if (yol === '/oturum') return json(200, { kullanici: TANIMCI } satisfies OturumCevabi);
      if (yol === '/sevkiyat/noktalar') return json(200, NOKTALAR);
      if (yol.startsWith('/sevkiyat/firmalar')) return json(200, { firmalar: [KONUMLU] } satisfies FirmaAramaCevabi);
      if (yol === '/sevkiyat/harita') return json(200, { harita: BOS_HARITA } satisfies HaritaCevabi);
      return json(200, { sonuclar: [], dizinVar: true, kisaBaglanti: false });
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni nokta' }));
    fireEvent.focus(screen.getByLabelText('Firmadan al'));
    fireEvent.click(within(await screen.findByRole('list', { name: 'Firmalar' })).getByRole('button', { name: /Örnek Adresli Firma/ }));
    expect(screen.queryByLabelText(/^Enlem/)).toBeNull();
    expect((screen.getByLabelText(/^Açık adres/) as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText(/^Açık adres/) as HTMLInputElement).value).toBe('Merkez Cad. 1');
    // Bir adrese yazılan km ve süre, başka adres seçilince kalmaz.
    fireEvent.change(screen.getByLabelText('Firma adresi'), { target: { value: '32' } });
    fireEvent.change(await screen.findByLabelText(/^Fabrikadan km/), { target: { value: '210' } });
    fireEvent.change(screen.getByLabelText(/^Gidiş süresi/), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText('Firma adresi'), { target: { value: '31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]?.govde).toMatchObject({ firmaId: 13, adresId: 31, enlem: 41.97, boylam: 32.77, adres: 'Depo Yolu 2', elleKilometre: null, elleDakika: null });
  });

  it('2133-2 a, 2133-3 a: konumu eksik firma listelenir; konum ver formu firmadan dolar, öneri seçilip kaydedilince nokta açılır', async () => {
    const yazilan = sunucuKur(TANIMCI, undefined, { ...NOKTALAR, konumsuzFirmalar: [KONUMSUZ] });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Konumu eksik firmalar' });
    expect(within(tablo).getByText('Gazi Mah. No: 3, Deneme, Deneme İli')).toBeTruthy();
    expect(screen.getByText('Konum eksik · 1')).toBeTruthy();
    fireEvent.click(within(tablo).getByRole('button', { name: 'Örnek Konumsuz Firma için konum ver' }));
    const form = screen.getByRole('form', { name: 'Yeni nokta' });
    expect((within(form).getByLabelText(/^Ad/) as HTMLInputElement).value).toBe('Örnek Konumsuz Firma');
    expect((within(form).getByLabelText('Tür') as HTMLSelectElement).value).toBe('tedarikci');
    await waitFor(() => expect(okunan).toContain('/sevkiyat/noktalar/konum-onerisi?firmaId=21'));
    expect(await within(form).findByText(/Firma adresine göre önerilen yerler/)).toBeTruthy();
    fireEvent.click(await within(form).findByRole('button', { name: /Gazi/ }));
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilan).toHaveLength(1));
    expect(yazilan[0]?.govde).toMatchObject({ firmaId: 21, tur: 'tedarikci', enlem: 39.93, boylam: 32.71, adres: 'Gazi Mah. No: 3, Deneme, Deneme İli' });
  });

  it('konumu eksik firma listesi okuyucuda konum ver düğmesi göstermez', async () => {
    sunucuKur(OKUYUCU, undefined, { ...NOKTALAR, konumsuzFirmalar: [KONUMSUZ] });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Konumu eksik firmalar' });
    expect(within(tablo).queryByRole('button')).toBeNull();
    expect(within(tablo).getByText('Örnek Konumsuz Firma')).toBeTruthy();
  });

  it('5047: listede noktayı açan ve son düzenleyen görünür', async () => {
    sunucuKur(OKUYUCU, undefined, { ...NOKTALAR, noktalar: NOKTALAR.noktalar.map((n) => ({ ...n, iz: { acan: { ad: 'Örnek Açan', zaman: '2026-10-01T08:00:00Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-10-02T08:00:00Z' } } })) });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Noktalar' });
    expect(within(tablo).getAllByText(/Örnek Açan/).length).toBeGreaterThan(0);
    expect(within(tablo).getAllByText(/Örnek Düzenleyen/).length).toBeGreaterThan(0);
  });

  it('bütün noktalar firmalıysa Firmasız süzgeci çıkmaz', async () => {
    sunucuKur(OKUYUCU, undefined, { ...NOKTALAR, noktalar: NOKTALAR.noktalar.map((n, i) => (n.tur === 'fabrika' ? n : { ...n, firmaId: 20 + i })) });
    ac();
    await screen.findByText(NOKTALAR.noktalar[1]!.ad);
    expect(screen.queryByRole('tab', { name: /Firmasız/ })).toBeNull();
    expect(screen.queryByText('Firmasız')).toBeNull();
  });

  it('fabrika konumu ayardan geliyorsa bunu söyler', async () => {
    sunucuKur(OKUYUCU, undefined, { ...NOKTALAR, fabrikaAyardan: true });
    ac();
    expect(await screen.findByText(/Fabrikanın konumu Sistem Ayarları/)).toBeTruthy();
    cleanup();
    sunucuKur(OKUYUCU);
    ac();
    await screen.findByText(NOKTALAR.noktalar[1]!.ad);
    expect(screen.queryByText(/Fabrikanın konumu Sistem Ayarları/)).toBeNull();
  });

  it('fabrikada konum girilmez: konum alanları yerine Sistem Ayarları notu durur (930 a)', async () => {
    sunucuKur(TANIMCI);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni nokta' }));
    const form = screen.getByRole('form', { name: 'Yeni nokta' });
    expect(within(form).getByLabelText(/^Enlem/)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('Tür'), { target: { value: 'fabrika' } });
    expect(within(form).queryByLabelText(/^Enlem/)).toBeNull();
    expect(within(form).queryByRole('button', { name: 'Haritadan seç' })).toBeNull();
    expect(within(form).getByText(/Fabrikanın konumu Sistem Ayarları/)).toBeTruthy();
  });

  it('sunucu ikinci fabrikayı reddederse iletisi yazılır, form açık kalır', async () => {
    const RET = { kod: 'CAKISMA', mesaj: 'Aktif bir fabrika noktası zaten var; önce onu pasifleştirin.' } satisfies HataGovdesi;
    sunucuKur(TANIMCI, () => json(409, RET));
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni nokta' }));
    doldur('Ad', 'İkinci Fabrika');
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'fabrika' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect((await screen.findByRole('alert')).textContent).toBe(RET.mesaj);
    expect(screen.getByRole('form', { name: 'Yeni nokta' })).toBeTruthy();
  });

  it('tanım yetkisi yoksa yeni nokta ve düzenleme düğmesi yoktur', async () => {
    sunucuKur(OKUYUCU);
    ac();
    await screen.findByText(NOKTALAR.noktalar[1]!.ad);
    // Yokluk sınanmadan önce oturum (yetkiler) gelmiş olmalı.
    await waitFor(() => expect(okunan).toContain('/oturum'));
    await new Promise((coz) => setTimeout(coz, 20));
    expect(screen.queryByRole('button', { name: 'Yeni nokta' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
  });
});

describe('Noktalar adresten açılan form (1239)', () => {
  it('izinli: ?yeni=1 tanım yazana boş nokta formunu açar', async () => {
    sunucuKur(TANIMCI);
    ac('/sevkiyat/noktalar?yeni=1');
    expect(await screen.findByLabelText(/^Ad/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni nokta' })).toBeNull();
  });

  it('4935 MUS-4: ?firma= konumu eksik firmayla dolu açar; noktası olan ya da bilinmeyen firmada form boş açılır', async () => {
    sunucuKur(TANIMCI, undefined, { ...NOKTALAR, konumsuzFirmalar: [KONUMSUZ] });
    ac('/sevkiyat/noktalar?yeni=1&firma=21');
    expect((await screen.findByLabelText(/^Ad/) as HTMLInputElement).value).toBe('Örnek Konumsuz Firma');
    cleanup();
    ac('/sevkiyat/noktalar?yeni=1&firma=999');
    expect((await screen.findByLabelText(/^Ad/) as HTMLInputElement).value).toBe('');
  });

  it('reddedilen: yalnız okuyana form açılmaz', async () => {
    sunucuKur(OKUYUCU);
    ac('/sevkiyat/noktalar?yeni=1');
    await screen.findByText(NOKTALAR.noktalar[0]!.ad);
    expect(screen.queryByLabelText(/^Ad/)).toBeNull();
  });
});
