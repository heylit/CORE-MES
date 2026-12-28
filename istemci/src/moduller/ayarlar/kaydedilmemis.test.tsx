import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { Ayar, AyarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { AyrilmaKorumasi, SayfaGezinmesi } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { KaydedilmemisKorumasi, useKaydedilmemis } from './kaydedilmemis.tsx';
import { sayiSiniri } from './AyarSatiri.tsx';
import { SistemAyarlari } from './SistemAyarlari.tsx';

const ENLEM: Ayar = { anahtar: 'sevkiyat.fabrika-enlem', baslik: 'Fabrika enlemi', aciklama: 'A', tur: 'sayi', deger: 40, enAz: -90, enCok: 90, ondalik: 6 };
const DORT_GOZ: Ayar = { anahtar: 'malzemeler.dort-goz', baslik: 'Deneme dört göz', aciklama: 'A', tur: 'boolean', deger: false };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function GeriDugmesi() {
  const gezin = useNavigate();
  return <button type="button" onClick={() => { void gezin(-1); }}>Geri</button>;
}

function ac(yazma?: (deger: unknown) => Response | Promise<Response>, { ayarlar = [ENLEM, DORT_GOZ], ilk = '/ayarlar', ekranlar = [] }: { ayarlar?: Ayar[]; ilk?: string; ekranlar?: readonly AyarEkrani[] } = {}) {
  const yazilan: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek: { method?: string; body?: string } = {}) => {
    const yol = adres.replace('/api', '');
    if (secenek.method === 'POST') {
      const { deger } = JSON.parse(secenek.body ?? '{}') as { deger: unknown };
      yazilan.push(deger);
      return yazma ? yazma(deger) : json(200, { ...ENLEM, deger });
    }
    if (yol === '/ayarlar') return json(200, { ayarlar } satisfies AyarlarCevabi);
    if (yol === '/kurum-logosu') return json(200, { logo: null });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler: ['ayarlar.yaz'] });
  window.history.pushState(null, '', '/baslangic');
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <BrowserRouter>
          <AyrilmaKorumasi />
          <Link to={ilk}>Sistem Ayarları</Link>
          <Link to="/ayarlar?ayar=malzemeler.dort-goz">Dört göz ayarı</Link>
          <Link to="/ayarlar?ayar=sevkiyat.fabrika-enlem">Enlem ayarı</Link>
          <Link to="/siparisler">Siparişler</Link>
          <GeriDugmesi />
          <Routes>
            <Route path="/ayarlar" element={<SistemAyarlari ekranlar={ekranlar} />} />
            <Route path="*" element={<p>Başka sayfa</p>} />
          </Routes>
        </BrowserRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('link', { name: 'Sistem Ayarları' }));
  return yazilan;
}

const kutu = () => screen.findByRole<HTMLInputElement>('textbox', { name: 'Fabrika enlemi' });
const yazdir = async (deger: string) => { fireEvent.change(await kutu(), { target: { value: deger } }); };
const satir = async () => within((await kutu()).closest('li') as HTMLElement);
const soru = () => screen.queryByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' });
const bolum = (ad: string) => within(screen.getByRole('navigation', { name: 'Ayar bölümleri' })).getByRole('button', { name: ad });
const arama = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Ayar ara' });
const seciliBolum = () => screen.getByRole('navigation', { name: 'Ayar bölümleri' }).querySelector('[aria-current]')?.textContent;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Sistem Ayarları: kaydedilmemiş değer', () => {
  it('bölüm değişirken sorar; "Burada kal" yazılanı korur, "Kaydetmeden geç" bölümü değiştirir ve bir daha sormaz', async () => {
    const yazilan = ac();
    await yazdir('40,5');
    fireEvent.click(bolum('Onaylar'));
    expect(soru()?.textContent).toContain('Kaydedilmedi: Fabrika enlemi.');
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    expect(soru()).toBeNull();
    expect((await kutu()).value).toBe('40,5');
    expect(bolum('Firma ve görünüm').getAttribute('aria-current')).toBe('page');

    fireEvent.click(bolum('Onaylar'));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden geç' }));
    await screen.findByRole('switch', { name: 'Deneme dört göz' });
    expect(soru()).toBeNull();
    expect(yazilan).toEqual([]);
  });

  it('değişmeyen, geri alınan ve kaydedilen değerde sormaz', async () => {
    const yazilan = ac();
    await yazdir('41');
    await yazdir('40,0');
    fireEvent.click(bolum('Onaylar'));
    expect(soru()).toBeNull();
    fireEvent.click(bolum('Firma ve görünüm'));
    await yazdir('41');
    fireEvent.click((await satir()).getByRole('button', { name: 'Kaydet' }));
    await screen.findByText('Ayar kaydedildi.');
    fireEvent.click(bolum('Onaylar'));
    expect(soru()).toBeNull();
    expect(yazilan).toEqual([41]);
  });

  it('okunamayan değer yazılıyken de sorar', async () => {
    ac();
    await yazdir('kırk');
    fireEvent.click(bolum('Onaylar'));
    expect(soru()).not.toBeNull();
  });

  it('bağlantı ve uygulamanın Geri düğmesi sayfadan çıkmadan sorar; onaylanınca gider', async () => {
    ac();
    await yazdir('41');
    fireEvent.click(screen.getByRole('button', { name: 'Geri' }));
    await waitFor(() => { expect(soru()?.textContent).toContain('Kaydedilmedi: Fabrika enlemi.'); });
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    fireEvent.click(screen.getByRole('link', { name: 'Siparişler' }));
    expect(soru()).not.toBeNull();
    expect(screen.queryByText('Başka sayfa')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden geç' }));
    await screen.findByText('Başka sayfa');
    // Sayfadan çıkınca koruma kalkar: sonraki gezinme sorulmaz.
    fireEvent.click(screen.getByRole('button', { name: 'Geri' }));
    await kutu();
    expect(soru()).toBeNull();
  });

  // Test T-1: sayfa açıkken gelinen adres (Ctrl K, bildirim), gerçek tarayıcı geçmişiyle.
  it('sayfa açıkken basılan ayar adresi bölümü değiştirir ve satırı işaretler; geri ve ileri tuşu aynı yerlere döner', async () => {
    ac();
    await kutu();
    fireEvent.click(screen.getByRole('link', { name: 'Dört göz ayarı' }));
    expect((await screen.findByRole('switch', { name: 'Deneme dört göz' })).closest('li')?.getAttribute('data-vurgu')).toBe('true');
    fireEvent.click(screen.getByRole('link', { name: 'Enlem ayarı' }));
    expect((await kutu()).closest('li')?.getAttribute('data-vurgu')).toBe('true');
    window.history.back();
    await screen.findByRole('switch', { name: 'Deneme dört göz' });
    expect(seciliBolum()).toBe('Onaylar');
    window.history.forward();
    await kutu();
    expect(seciliBolum()).toBe('Firma ve görünüm');
  });

  it('yazılmış değer varken basılan ayar adresi sorar; "Burada kal" bölümü, adresi ve değeri bırakır', async () => {
    ac();
    await yazdir('41');
    fireEvent.click(screen.getByRole('link', { name: 'Dört göz ayarı' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    expect([window.location.search, seciliBolum(), (await kutu()).value]).toEqual(['', 'Firma ve görünüm', '41']);
    // Aynı bölümün içindeki adres kutuyu yerinde bırakır: sormadan gider.
    fireEvent.click(screen.getByRole('link', { name: 'Enlem ayarı' }));
    expect(soru()).toBeNull();
    expect((await kutu()).value).toBe('41');
  });

  // Test T-2: kutuyu kaldıran yolların her biri. Yazılan ya yerinde durur ya sorulur.
  it('aramaya yazmak sorar; "Burada kal" deyince arama boş, yazılan yerinde kalır; "Kaydetmeden geç" aramayı açar', async () => {
    ac();
    await yazdir('41');
    fireEvent.change(arama(), { target: { value: 'dört göz' } });
    expect(soru()?.textContent).toContain('Kaydedilmedi: Fabrika enlemi.');
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    expect([arama().value, (await kutu()).value]).toEqual(['', '41']);
    fireEvent.change(arama(), { target: { value: 'dört göz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden geç' }));
    expect(await screen.findByRole('switch', { name: 'Deneme dört göz' })).toBeTruthy();
    expect(arama().value).toBe('dört göz');
  });

  it('arama sonucunda yazılan değer, arama değişirken ve sonuçtan konuya giderken sorulur', async () => {
    ac();
    await kutu();
    fireEvent.change(arama(), { target: { value: 'enlem' } });
    await yazdir('41');
    fireEvent.change(arama(), { target: { value: 'boylam' } });
    expect(soru()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    expect([arama().value, (await kutu()).value]).toEqual(['enlem', '41']);
    fireEvent.click(screen.getByRole('button', { name: 'Firma ve görünüm › Firma bilgileri' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden geç' }));
    await waitFor(() => { expect(arama().value).toBe(''); });
    expect(soru()).toBeNull();
    expect((await kutu()).value).toBe('40');
  });

  it('konuyu kapatmak yalnız o konuda yazılanı sorar', async () => {
    ac();
    await yazdir('41');
    fireEvent.click(screen.getByRole('button', { name: /^Menüde görünen sayfalar/ }));
    expect(soru()).toBeNull();
    const baslik = screen.getByRole('button', { name: /^Firma bilgileri/ });
    fireEvent.click(baslik);
    expect(soru()?.textContent).toContain('Kaydedilmedi: Fabrika enlemi.');
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    expect(baslik.getAttribute('aria-expanded')).toBe('true');
    expect((await kutu()).value).toBe('41');
  });

  it('Gelişmiş\'i kapatmak ve ana anahtarı kapatmak altında yazılanı sorar; "Burada kal" anahtarı yazmaz', async () => {
    const ANA: Ayar = { anahtar: 'kabuk.karsilama', baslik: 'Karşılama', aciklama: 'A', tur: 'boolean', deger: true };
    const SAAT: Ayar = { anahtar: 'kabuk.gece-baslangic', baslik: 'Gece başlangıcı', aciklama: 'A', tur: 'sayi', deger: 20, enAz: 0, enCok: 23, ondalik: 0 };
    const yazilan = ac((deger) => json(200, { ...ANA, deger }), { ayarlar: [ANA, SAAT], ilk: '/ayarlar?ayar=kabuk.gece-baslangic' });
    const saat = () => screen.findByRole<HTMLInputElement>('textbox', { name: SAAT.baslik });
    fireEvent.change(await saat(), { target: { value: '21' } });
    fireEvent.click(screen.getByRole('button', { name: /^Gelişmiş/ }));
    expect(soru()?.textContent).toContain('Kaydedilmedi: Gece başlangıcı.');
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    fireEvent.click(screen.getByRole('switch', { name: ANA.baslik }));
    expect(soru()?.textContent).toContain('Kaydedilmedi: Gece başlangıcı.');
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    expect([(await saat()).value, yazilan]).toEqual(['21', []]);
    fireEvent.click(screen.getByRole('switch', { name: ANA.baslik }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden geç' }));
    await waitFor(() => { expect(yazilan).toEqual([false]); });
  });

  it.each([
    ['ana anahtarı', 'kabuk.giris-sesi', 'kabuk.giris-sesi-duzeyi'],
    ['yanında kutusu olan anahtarı', 'smartes.makine-okumasi', 'smartes.makine-sikligi'],
  ])('varsayılana dönüş %s kapatırken altında yazılanı sorar; "Burada kal" yazmaz', async (_ad, anaAdi, bagliAdi) => {
    const ANAHTAR: Ayar = { anahtar: anaAdi, baslik: 'Deneme anahtarı', aciklama: 'A', tur: 'boolean', deger: true, varsayilan: false };
    const BAGLI: Ayar = { anahtar: bagliAdi, baslik: 'Deneme düzeyi', aciklama: 'A', tur: 'sayi', deger: 20, enAz: 0, enCok: 100, ondalik: 0 };
    const yazilan = ac((deger) => json(200, { ...ANAHTAR, deger }), { ayarlar: [ANAHTAR, BAGLI], ilk: `/ayarlar?ayar=${bagliAdi}` });
    const bagli = () => screen.findByRole<HTMLInputElement>('textbox', { name: BAGLI.baslik });
    const don = () => {
      fireEvent.click(screen.getByRole('button', { name: `${ANAHTAR.baslik}: varsayılana dön` }));
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Varsayılana dönülsün mü?' })).getByRole('button', { name: 'Varsayılana dön' }));
    };
    fireEvent.change(await bagli(), { target: { value: '21' } });
    don();
    expect(soru()?.textContent).toContain('Kaydedilmedi: Deneme düzeyi.');
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    expect([(await bagli()).value, yazilan]).toEqual(['21', []]);
    don();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden geç' }));
    await waitFor(() => { expect(yazilan).toEqual([false]); });
  });

  it('arama sonucunda yazılan değer aynı bölümün adresine gidilirken de sorulur', async () => {
    ac();
    await kutu();
    fireEvent.change(arama(), { target: { value: 'enlem' } });
    await yazdir('41');
    fireEvent.click(screen.getByRole('link', { name: 'Enlem ayarı' }));
    expect(soru()?.textContent).toContain('Kaydedilmedi: Fabrika enlemi.');
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    expect([(await kutu()).value, arama().value]).toEqual(['41', 'enlem']);
  });

  it('"Değiştirilenler" listesine geçerken yazılanı sorar', async () => {
    ac(undefined, { ayarlar: [{ ...ENLEM, varsayilan: 39 }, DORT_GOZ] });
    await yazdir('41');
    fireEvent.click(screen.getByRole('button', { name: 'Değiştirilenler (1)' }));
    expect(soru()?.textContent).toContain('Kaydedilmedi: Fabrika enlemi.');
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    expect((await kutu()).value).toBe('41');
    expect(screen.queryByRole('region', { name: 'Arama sonuçları' })).toBeNull();
  });

  it('adresle gidilen ayar gizli kalmaz: ana anahtarı kapalıyken de, Gelişmiş ikinci gidişte kapalıyken de görünür', async () => {
    const ANA: Ayar = { anahtar: 'kabuk.karsilama', baslik: 'Karşılama', aciklama: 'A', tur: 'boolean', deger: false };
    const SAAT: Ayar = { anahtar: 'kabuk.gece-baslangic', baslik: 'Gece başlangıcı', aciklama: 'A', tur: 'sayi', deger: 20, enAz: 0, enCok: 23, ondalik: 0 };
    ac(undefined, { ayarlar: [ANA, SAAT], ilk: '/ayarlar?ayar=kabuk.gece-baslangic' });
    await screen.findByRole('textbox', { name: SAAT.baslik });
    fireEvent.click(screen.getByRole('button', { name: /^Gelişmiş/ }));
    expect(screen.queryByRole('textbox', { name: SAAT.baslik })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Sistem Ayarları' }));
    await screen.findByRole('textbox', { name: SAAT.baslik });
  });

  it('modül ekranı açılınca adrese konusunu yazar; aynı bölümde açık duran konular ve orada yazılan yerinde kalır', async () => {
    const TERMIN: Ayar = { anahtar: 'satin-alma.erken-geliyor-gun', baslik: 'Erken geliyor', aciklama: 'A', tur: 'sayi', deger: 5, enAz: 0, enCok: 90, ondalik: 0 };
    function Ekran() {
      const [, yaz] = useSearchParams();
      useEffect(() => { yaz({ alt: 'limitler' }); }, []);
      return <p>Basamak ekranı</p>;
    }
    ac(undefined, { ayarlar: [TERMIN], ilk: '/ayarlar?bolum=satin-alma', ekranlar: [{ anahtar: 'satin-alma', baslik: 'Satın Alma', simge: 'truck', sira: 1, islem: 'ayarlar.yaz', ekran: Ekran }] });
    const termin = () => screen.findByRole<HTMLInputElement>('textbox', { name: TERMIN.baslik });
    fireEvent.change(await termin(), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: /^Onay basamakları/ }));
    await screen.findByText('Basamak ekranı');
    await waitFor(() => { expect(window.location.search).toContain('konu=basamaklar'); });
    expect((await termin()).value).toBe('7');
  });

  it('doğrudan konuya gidilince yalnız o konu açılır; başka bölümden gelince de', async () => {
    const TERMIN: Ayar = { anahtar: 'satin-alma.erken-geliyor-gun', baslik: 'Erken geliyor', aciklama: 'A', tur: 'sayi', deger: 5, enAz: 0, enCok: 90, ondalik: 0 };
    const ekranlar: readonly AyarEkrani[] = [{ anahtar: 'satin-alma', baslik: 'Satın Alma', simge: 'truck', sira: 1, islem: 'ayarlar.yaz', ekran: () => <p>Basamak ekranı</p> }];
    const yalnizBasamaklar = async () => {
      await screen.findByText('Basamak ekranı');
      expect(screen.queryByRole('textbox', { name: TERMIN.baslik })).toBeNull();
    };
    ac(undefined, { ayarlar: [TERMIN, DORT_GOZ], ilk: '/ayarlar?bolum=satin-alma&konu=basamaklar', ekranlar });
    await yalnizBasamaklar();
    cleanup();
    ac(undefined, { ayarlar: [TERMIN, DORT_GOZ], ilk: '/ayarlar?bolum=onay', ekranlar });
    await screen.findByRole('switch', { name: DORT_GOZ.baslik });
    act(() => { window.history.pushState({ key: 'orn' }, '', '/ayarlar?bolum=satin-alma&konu=basamaklar'); window.dispatchEvent(new PopStateEvent('popstate', { state: { key: 'orn' } })); });
    await yalnizBasamaklar();
  });

  it('eski adres geçmişte iz bırakmaz: tek Geri önceki sayfaya döner', async () => {
    ac(undefined, { ilk: '/ayarlar?sekme=onay' });
    await screen.findByRole('switch', { name: DORT_GOZ.baslik });
    await waitFor(() => { expect(window.location.search).toContain('bolum=onay'); });
    fireEvent.click(screen.getByRole('button', { name: 'Geri' }));
    await screen.findByText('Başka sayfa');
  });

  // Sekmesi adresten okunan sayfada sorgu değişimi de kutuları kaldırır; ötekinde kutular yerinde kaldığından sorulmaz.
  it.each([[true, true], [false, false]])('aynı sayfanın sorgusu değişirken: adrese bağlı %s ise sorar %s', (adreseBagli, sorar) => {
    function Kutu() { useKaydedilmemis('Deneme kutusu', true); return null; }
    window.history.pushState(null, '', '/bildirimler?sekme=a');
    render(
      <BrowserRouter>
        <KaydedilmemisKorumasi adreseBagli={adreseBagli}><Kutu /><Link to="/bildirimler?sekme=b">Sekme B</Link></KaydedilmemisKorumasi>
      </BrowserRouter>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Sekme B' }));
    expect(soru() !== null).toBe(sorar);
    expect(window.location.search).toBe(sorar ? '?sekme=a' : '?sekme=b');
  });

  // Kabuğun koruması ile sayfanınki aynı anda vardır.
  it.each([['Kabuk menüsü'], ['Sayfa bağlantısı']])('%s bir kez sorar ve onaylanınca gider', (ad) => {
    function Kutu() { useKaydedilmemis('Deneme kutusu', true); return null; }
    window.history.pushState(null, '', '/ayarlar');
    render(
      <BrowserRouter>
        <AyrilmaKorumasi>
          <Link to="/siparisler">Kabuk menüsü</Link>
          <SayfaGezinmesi>
            <Routes>
              <Route path="/ayarlar" element={<KaydedilmemisKorumasi><Kutu /><Link to="/siparisler">Sayfa bağlantısı</Link></KaydedilmemisKorumasi>} />
              <Route path="*" element={<p>Başka sayfa</p>} />
            </Routes>
          </SayfaGezinmesi>
        </AyrilmaKorumasi>
      </BrowserRouter>,
    );
    fireEvent.click(screen.getByText(ad));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden geç' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Başka sayfa')).toBeTruthy();
  });

  it('sayfa kapanırken ya da yenilenirken tarayıcı yalnız kaydedilmemiş değer varken sorar', async () => {
    ac();
    await kutu();
    const kapat = () => { const olay = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(olay); return olay.defaultPrevented; };
    expect(kapat()).toBe(false);
    await yazdir('41');
    expect(kapat()).toBe(true);
  });
});

describe('Sistem Ayarları: sayı sınırı', () => {
  it('sınır dışı değer yazılırken kutunun altında söylenir, kaydedilemez', async () => {
    const yazilan = ac();
    await yazdir('999');
    expect((await satir()).getByText('En çok 90 olabilir.')).toBeTruthy();
    expect((await satir()).getByRole<HTMLButtonElement>('button', { name: 'Kaydet' }).disabled).toBe(true);
    fireEvent.submit((await kutu()).closest('form') as HTMLFormElement);
    expect(yazilan).toEqual([]);
  });

  it('sınır iletileri sunucununkiyle aynıdır', () => {
    const sinir = { enAz: 1, enCok: 1000, ondalik: 0 };
    expect(sayiSiniri(sinir, null)).toBeUndefined();
    expect(sayiSiniri(sinir, 1000)).toBeUndefined();
    expect(sayiSiniri(sinir, 0)).toBe('En az 1 olabilir.');
    expect(sayiSiniri(sinir, 1001)).toBe('En çok 1.000 olabilir.');
    expect(sayiSiniri(sinir, 1.5)).toBe('Tam sayı olmalı.');
    expect(sayiSiniri({ ...sinir, ondalik: 2 }, 1.555)).toBe('En çok 2 ondalık basamak olabilir.');
  });

  it('sunucunun reddi kutunun altında kalır, değer değişince kalkar', async () => {
    ac(() => json(400, { kod: 'GECERSIZ', mesaj: 'Deneme reddi.' }));
    await yazdir('41');
    fireEvent.click((await satir()).getByRole('button', { name: 'Kaydet' }));
    await waitFor(async () => { expect((await satir()).getByText('Deneme reddi.')).toBeTruthy(); });
    await yazdir('42');
    expect((await satir()).queryByText('Deneme reddi.')).toBeNull();
  });

  it('Kaydet art arda iki kez basılınca tek istek gider', async () => {
    const yazilan = ac();
    await yazdir('41');
    const form = (await kutu()).closest('form') as HTMLFormElement;
    // İki olay aynı çizimde gelir: düğme henüz kilitlenmemiştir.
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await screen.findByText('Ayar kaydedildi.');
    expect(yazilan).toEqual([41]);
  });
});
