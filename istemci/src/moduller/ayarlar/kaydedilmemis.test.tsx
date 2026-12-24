import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Route, Routes, useNavigate } from 'react-router-dom';
import type { Ayar, AyarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AyrilmaKorumasi, SayfaGezinmesi } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { KaydedilmemisKorumasi, useKaydedilmemis } from './kaydedilmemis.tsx';
import { SistemAyarlari, sayiSiniri } from './SistemAyarlari.tsx';

const ENLEM: Ayar = { anahtar: 'sevkiyat.fabrika-enlem', baslik: 'Fabrika enlemi', aciklama: 'A', tur: 'sayi', deger: 40, enAz: -90, enCok: 90, ondalik: 6 };
const DORT_GOZ: Ayar = { anahtar: 'deneme.dort-goz', baslik: 'Deneme dört göz', aciklama: 'A', tur: 'boolean', deger: false };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function GeriDugmesi() {
  const gezin = useNavigate();
  return <button type="button" onClick={() => { void gezin(-1); }}>Geri</button>;
}

function ac(yazma?: (deger: unknown) => Response | Promise<Response>) {
  const yazilan: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek: { method?: string; body?: string } = {}) => {
    const yol = adres.replace('/api', '');
    if (secenek.method === 'POST') {
      const { deger } = JSON.parse(secenek.body ?? '{}') as { deger: unknown };
      yazilan.push(deger);
      return yazma ? yazma(deger) : json(200, { ...ENLEM, deger });
    }
    if (yol === '/ayarlar') return json(200, { ayarlar: [ENLEM, DORT_GOZ] } satisfies AyarlarCevabi);
    if (yol === '/kurum-logosu') return json(200, { logo: null });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  window.history.pushState(null, '', '/baslangic');
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <BrowserRouter>
          <AyrilmaKorumasi />
          <Link to="/ayarlar">Sistem Ayarları</Link>
          <Link to="/siparisler">Siparişler</Link>
          <GeriDugmesi />
          <Routes>
            <Route path="/ayarlar" element={<SistemAyarlari ekranlar={[]} />} />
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
const sekme = (ad: string) => screen.getByRole('tab', { name: ad });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Sistem Ayarları: kaydedilmemiş değer', () => {
  it('sekme değişirken sorar; "Burada kal" yazılanı korur, "Kaydetmeden geç" sekmeyi değiştirir', async () => {
    const yazilan = ac();
    await yazdir('40,5');
    fireEvent.click(sekme('Onay kuralları'));
    expect(soru()?.textContent).toContain('Kaydedilmedi: Fabrika enlemi.');
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    expect(soru()).toBeNull();
    expect((await kutu()).value).toBe('40,5');
    expect(sekme('Genel').getAttribute('aria-selected')).toBe('true');

    fireEvent.click(sekme('Onay kuralları'));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden geç' }));
    await screen.findByRole('switch', { name: 'Deneme dört göz' });
    expect(yazilan).toEqual([]);
  });

  it('değişmeyen, geri alınan ve kaydedilen değerde sormaz', async () => {
    const yazilan = ac();
    await yazdir('41');
    await yazdir('40,0');
    fireEvent.click(sekme('Onay kuralları'));
    expect(soru()).toBeNull();
    fireEvent.click(sekme('Genel'));
    await yazdir('41');
    fireEvent.click((await satir()).getByRole('button', { name: 'Kaydet' }));
    await screen.findByText('Ayar kaydedildi.');
    fireEvent.click(sekme('Onay kuralları'));
    expect(soru()).toBeNull();
    expect(yazilan).toEqual([41]);
  });

  it('okunamayan değer yazılıyken de sorar', async () => {
    ac();
    await yazdir('kırk');
    fireEvent.click(sekme('Onay kuralları'));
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
