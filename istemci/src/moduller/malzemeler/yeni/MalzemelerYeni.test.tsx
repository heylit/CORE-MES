import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SAYFALAR } from '#paylasilan/sayfalar.ts';
import { Kabuk } from '../../../ortak/arayuz/Kabuk.tsx';
import { IKINCI_MENU_TANIMLARI } from '../../../ortak/rota/ikinci-menu.ts';
import { YENI_EKRAN_ILETISI } from '../../../ortak/rota/yeni-ekran.tsx';
import { ornekKayit } from './ornek-veri.ts';
import { KAPISIZ, OKUYAN, YAZAN, YONETICI, sunucuKur, yeniEkranAc } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('MalzemelerYeni', () => {
  test('menü adresinde (572): yeni ekran kapısı olmayan malzeme yöneticisi de açar; eski çerçeve açılmaz', async () => {
    sunucuKur(KAPISIZ);
    yeniEkranAc('/malzemeler');
    expect(await screen.findByRole('searchbox', { name: 'Katalogda ara' })).toBeTruthy();
    expect(screen.queryByText(YENI_EKRAN_ILETISI, { exact: false })).toBeNull();
    expect(screen.queryByTitle('Malzeme Kataloğu')).toBeNull();
  });

  test('ekran kendi sekme şeridini çizmez; bölüm geçişi kabuğun şeridindedir (553 1 a)', async () => {
    sunucuKur(YONETICI);
    yeniEkranAc('/malzemeler');
    await screen.findByRole('searchbox', { name: 'Katalogda ara' });
    // 4715: katalogun tek sekme şeridi malzeme türüdür, bölüm geçişi değildir.
    expect(screen.getAllByRole('tablist').map((t) => t.getAttribute('aria-label'))).toEqual(['Malzeme türü']);
  });

  test('yalnız okuyan Yeni kart bölümünü adresle açamaz', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler/yeni');
    expect(await screen.findByText('Bu bölümü görme yetkin yok.')).toBeTruthy();
  });

  test('yazan Yeni kart bölümünü menü adresinden (/malzemeler/yeni) açar', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Yeni malzeme', level: 1 });
    expect(screen.queryByText('Bu bölümü görme yetkin yok.')).toBeNull();
  });

  test('tanımsız bölüm köke (Katalog) döner', async () => {
    sunucuKur(YONETICI);
    yeniEkranAc('/malzemeler/bilinmeyen');
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler'); });
  });

  test('eski görünümün adresi (979 a) tanımsız bölümdür, köke döner', async () => {
    sunucuKur(YONETICI);
    yeniEkranAc('/malzemeler/eski');
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler'); });
    expect(screen.queryByTitle('Malzeme Kataloğu')).toBeNull();
  });

  test('ayarlar okunamazsa hata ve yeniden dene', async () => {
    sunucuKur(YONETICI, { 'GET /malzeme-katalogu-ayarlari': () => new Response('{"kod":"HATA","mesaj":"x"}', { status: 500 }) });
    yeniEkranAc('/malzemeler');
    expect(await screen.findByText('Malzeme ayarları okunamadı.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yeniden dene' })).toBeTruthy();
  });
});

// 4520 a: menü üç madde; yeni kart katalogdaki düğmeyle açılır; eski bölümler Ayarlar sayfasındadır.
describe('4520 menü ve Ayarlar sayfası', () => {
  const menuCiz = (adres: string) => render(
    <MemoryRouter initialEntries={[adres]}>
      <Kabuk sayfalar={SAYFALAR} kullaniciAdi="Deneme Kişi" cikis={() => undefined} islemler={['sayfa.malzemeler', 'malzemeler.yaz']} ikinciMenuler={IKINCI_MENU_TANIMLARI.filter((m) => m.kok === '/malzemeler')}>
        <p>icerik</p>
      </Kabuk>
    </MemoryRouter>,
  );
  const seritMaddeleri = () => within(screen.getByRole('navigation', { name: 'Malzeme Kataloğu menüsü' })).getAllByRole('link');

  test('şeritte yalnız Katalog, İkame ve alternatifler, Ayarlar; yeni kart adresinde Katalog etkin', () => {
    menuCiz('/malzemeler/yeni');
    expect(seritMaddeleri().map((a) => a.textContent?.trim())).toEqual(['Katalog', 'İkame ve alternatifler', 'Ayarlar']);
    expect(seritMaddeleri().filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.getAttribute('href'))).toEqual(['/malzemeler']);
  });

  test('katalogda yazana "Yeni malzeme" düğmesi yeni kartı açar; üst başta Ayarlar düğmesi yok', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler');
    await screen.findByRole('searchbox', { name: 'Katalogda ara' });
    expect(screen.queryByRole('button', { name: 'Ayarlar' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Yeni malzeme' })[0]!);
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni'); });
  });

  test('yalnız okuyan katalogda "Yeni malzeme" düğmesini görmez', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler');
    await screen.findByRole('searchbox', { name: 'Katalogda ara' });
    expect(screen.queryByRole('button', { name: 'Yeni malzeme' })).toBeNull();
  });

  test.each([
    ['/malzemeler/arsiv', 'silinen', 'Silinen kartlar'],
    ['/malzemeler/logo', 'logo', 'Logo gönderimi'],
    ['/malzemeler/kilavuz', 'kilavuz', 'Kılavuz'],
  ])('eski adres %s Ayarlar sayfasının bölümüne yönlenir', async (eski, kisim, sekme) => {
    sunucuKur(YONETICI);
    yeniEkranAc(eski);
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/ayarlar'); });
    expect(screen.getByTestId('arama').textContent).toBe(`?kisim=${kisim}`);
    const secili = await screen.findByRole('tab', { selected: true });
    expect(secili.textContent).toContain(sekme);
  });
});

// 4520 a: malzeme şablonu kalktı; kayıtlı şablonlar veritabanında kalır, "Kopyala" aynı işi görür.
describe('4520 şablonsuz katalog', () => {
  test('eski Şablonlar adresi kataloğa döner', async () => {
    sunucuKur(YONETICI);
    yeniEkranAc('/malzemeler/sablonlar');
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler'); });
  });

  test('?sablon= adresi sihirbazı boş açar; ilk adımda şablon bağlantısı yok', async () => {
    localStorage.clear();
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni?sablon=sys-7075');
    expect(await screen.findByRole('heading', { name: 'Tür ve aile' })).toBeTruthy();
    expect(screen.queryByText(/uygulandı/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Şablonlar' })).toBeNull();
  });

  test('özet adımında "Şablon olarak kaydet" yok', async () => {
    const { onay: _onay, ...kayit } = ornekKayit('yarim', '', '');
    localStorage.setItem('tmi-malzemeler-yarim-taslak', JSON.stringify({ d: { ...kayit, id: undefined }, adim: 2 }));
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    fireEvent.click(within(await screen.findByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Özet ve kayıt/ }));
    expect(await screen.findByRole('heading', { name: /Özet ve kayıt/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Şablon olarak kaydet' })).toBeNull();
    localStorage.clear();
  });
});
