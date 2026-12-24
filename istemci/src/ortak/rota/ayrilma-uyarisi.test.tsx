import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { anaSayfayaDon } from '../veri/kart-degistir.ts';
import { AyrilmaKorumasi, SayfaGezinmesi, kirliAdlar, useAyrilmaUyarisi, useSorarakCik } from './ayrilma-uyarisi.tsx';

function Form({ ad }: { ad: string }) {
  const [deger, degerYaz] = useState('');
  const [kayitli, kayitliYaz] = useState('');
  const gezin = useNavigate();
  useAyrilmaUyarisi(ad, deger !== kayitli);
  return (
    <>
      <input aria-label={ad} value={deger} onChange={(o) => { degerYaz(o.target.value); }} />
      <button type="button" onClick={() => { kayitliYaz(deger); void gezin(-1); }}>{`${ad}: kaydet ve dön`}</button>
      <button type="button" onClick={() => { void gezin(-1); }}>{`${ad}: geri`}</button>
    </>
  );
}
function Yer() { return <p data-testid="yer">{useLocation().pathname}</p>; }

function ac() {
  render(
    <BrowserRouter>
      <AyrilmaKorumasi />
      <Yer />
      <Link to="/liste">Liste</Link>
      <Link to="/form">Form</Link>
      <Link to="/son">Son</Link>
      <Routes>
        <Route path="/form" element={<><Form ad="Fiyat" /><Form ad="Not" /></>} />
        <Route path="*" element={null} />
      </Routes>
    </BrowserRouter>,
  );
}
const yer = () => screen.getByTestId('yer').textContent;
const soru = () => screen.queryByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' });
const tikla = (ad: string) => { fireEvent.click(screen.getByRole(ad === 'Liste' || ad === 'Form' || ad === 'Son' ? 'link' : 'button', { name: ad })); };
const yaz = (ad: string, deger: string) => { fireEvent.change(screen.getByRole('textbox', { name: ad }), { target: { value: deger } }); };
// Geçmişte adım atmak eşzamansızdır; geri alınan adım da ayrı bir olaydır.
const bekle = () => act(async () => { await new Promise((coz) => { setTimeout(coz, 60); }); });
const adim = async (n: number) => { window.history.go(n); await bekle(); };

beforeEach(() => { window.history.pushState(null, '', '/'); ac(); tikla('Liste'); tikla('Form'); });
afterEach(cleanup);

describe('kaydedilmemiş değişiklikte tarayıcının Geri düğmesi', () => {
  it('sayfadan çıkmadan sorar; "Burada kal" yazılanı ve adresi yerinde tutar', async () => {
    yaz('Fiyat', '41');
    await adim(-1);
    expect(soru()?.textContent).toContain('Kaydedilmedi: Fiyat. Geçerseniz yazdıklarınız silinir.');
    expect(yer()).toBe('/form');
    expect(window.location.pathname).toBe('/form');
    tikla('Burada kal');
    expect(soru()).toBeNull();
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Fiyat' }).value).toBe('41');

    await adim(-1);
    expect(soru()).not.toBeNull();
    expect(window.location.pathname).toBe('/form');
  });

  it('"Kaydetmeden geç" aynı adımı atar, sonraki adımları sormaz', async () => {
    yaz('Fiyat', '41');
    await adim(-1);
    tikla('Kaydetmeden geç');
    await waitFor(() => { expect(yer()).toBe('/liste'); });
    expect(window.location.pathname).toBe('/liste');
    await adim(1);
    expect(soru()).toBeNull();
    expect(yer()).toBe('/form');
  });

  it('birden çok adım geri gidiş de sorulur ve onaylanınca aynı yere varır', async () => {
    tikla('Liste');
    tikla('Form');
    yaz('Not', 'a');
    await adim(-3);
    expect(soru()).not.toBeNull();
    expect(yer()).toBe('/form');
    tikla('Kaydetmeden geç');
    await waitFor(() => { expect(yer()).toBe('/liste'); });
    await adim(1);
    expect(yer()).toBe('/form');
    await adim(1);
    expect(yer()).toBe('/liste');
  });

  it('İleri düğmesi de sorar', async () => {
    tikla('Son');
    await adim(-1);
    yaz('Fiyat', '41');
    await adim(1);
    expect(soru()).not.toBeNull();
    expect(yer()).toBe('/form');
    tikla('Kaydetmeden geç');
    await waitFor(() => { expect(yer()).toBe('/son'); });
  });

  it('soru açıkken yeniden geri basılınca yerinde kalır, tek soru durur', async () => {
    yaz('Fiyat', '41');
    await adim(-1);
    await adim(-1);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(window.location.pathname).toBe('/form');
    tikla('Kaydetmeden geç');
    await waitFor(() => { expect(yer()).toBe('/liste'); });
  });

  it.each([2, 3])('beklemeden %s kez geri basılınca da yerinde kalır ve tek soru açılır', async (kez) => {
    tikla('Liste');
    tikla('Form');
    tikla('Son');
    await adim(-1);
    yaz('Fiyat', '41');
    for (let i = 0; i < kez; i += 1) window.history.back();
    await waitFor(() => { expect(screen.getAllByRole('dialog')).toHaveLength(1); });
    await bekle();
    expect(window.location.pathname).toBe('/form');
    expect(yer()).toBe('/form');
    tikla('Burada kal');
    await adim(1);
    tikla('Kaydetmeden geç');
    await waitFor(() => { expect(yer()).toBe('/son'); });
  });

  it('uygulamanın kendi Geri düğmesi de bir kez sorar', async () => {
    yaz('Fiyat', '41');
    tikla('Fiyat: geri');
    await bekle();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    tikla('Kaydetmeden geç');
    await waitFor(() => { expect(yer()).toBe('/liste'); });
    expect(soru()).toBeNull();
  });

  it('kaydedilmemiş her alanın adını yazar; biri geri alınınca adı düşer', async () => {
    yaz('Fiyat', '41');
    yaz('Not', 'a');
    await adim(-1);
    expect(soru()?.textContent).toContain('Kaydedilmedi: Fiyat, Not.');
    tikla('Burada kal');
    yaz('Fiyat', '');
    await adim(-1);
    expect(soru()?.textContent).toContain('Kaydedilmedi: Not.');
  });

  it('soru açıkken kartla kişi değişirse soru kapanır', async () => {
    yaz('Fiyat', '41');
    await adim(-1);
    expect(soru()).not.toBeNull();
    act(() => { anaSayfayaDon(); });
    await waitFor(() => { expect(yer()).toBe('/'); });
    expect(soru()).toBeNull();
  });

  it('değişiklik yokken ve kaydedip dönerken sormaz', async () => {
    await adim(-1);
    expect(yer()).toBe('/liste');
    await adim(1);
    yaz('Fiyat', '41');
    tikla('Fiyat: kaydet ve dön');
    await waitFor(() => { expect(yer()).toBe('/liste'); });
    expect(soru()).toBeNull();
    expect(kirliAdlar()).toEqual([]);
  });

  // Kartla kişi değişince uygulama ana sayfaya kendi adımıyla döner: önceki kişinin yarım işi yeni kişiyi durdurmaz (1898 a).
  it('kartla kişi değişimindeki dönüşü engellemez; yeni kişinin yazdığı sonraki Geri\'de sorulur', async () => {
    yaz('Fiyat', '41');
    act(() => { anaSayfayaDon(); });
    await waitFor(() => { expect(yer()).toBe('/'); });
    expect(soru()).toBeNull();
    tikla('Form');
    yaz('Fiyat', '7');
    await adim(-1);
    expect(soru()).not.toBeNull();
    expect(yer()).toBe('/form');
    tikla('Kaydetmeden geç');
    await waitFor(() => { expect(yer()).toBe('/'); });
  });
});

it('sayfa yenilenirken ya da kapanırken tarayıcı yalnız kaydedilmemiş değişiklik varken sorar', () => {
  const kapat = () => { const olay = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(olay); return olay.defaultPrevented; };
  expect(kapat()).toBe(false);
  yaz('Fiyat', '41');
  expect(kapat()).toBe(true);
  yaz('Fiyat', '');
  expect(kapat()).toBe(false);
});

describe('geri alma sürerken ikinci adım gelirse', () => {
  // Kişinin ikinci basışı geri almanın önüne geçer: ilk geri alma yerine bir adım daha geri gidilir.
  const ikinciBasisOneGecer = () => vi.spyOn(window.history, 'go').mockImplementationOnce(() => { window.history.back(); });
  const sure = (ms: number) => act(async () => { await new Promise((coz) => { setTimeout(coz, ms); }); });

  it('yer sonunda düzelir ve soru bir kez açılır', async () => {
    yaz('Fiyat', '41');
    const git = ikinciBasisOneGecer();
    window.history.back();
    await waitFor(() => { expect(soru()).not.toBeNull(); });
    expect(window.location.pathname).toBe('/form');
    expect(yer()).toBe('/form');
    git.mockRestore();
  });

  it('yerine dönülmüşse sıfır adım atılmaz (tarayıcıda sayfayı yeniler)', async () => {
    yaz('Fiyat', '41');
    const formSirasi = (window.history.state as { idx: number }).idx;
    const git = ikinciBasisOneGecer();
    window.history.back();
    await sure(50);
    window.history.replaceState({ idx: formSirasi }, '');
    await sure(150);
    expect(git).toHaveBeenCalledTimes(1);
    git.mockRestore();
  });
});

describe('kabuğun kendi bağlantıları', () => {
  const cikti = vi.fn();
  function Kabuk() {
    const gezin = useNavigate();
    const cik = useSorarakCik();
    return (
      <>
        <Link to="/liste">Menü liste</Link>
        <Link to="/form">Menü form</Link>
        <Link to="/form?no=2">Menü başka kayıt</Link>
        <button type="button" onClick={() => { void gezin('/son', { replace: true }); }}>Arama son</button>
        <button type="button" onClick={() => { void gezin('/form'); }}>Arama form</button>
        <button type="button" onClick={() => { void gezin('/form?no=2'); }}>Arama başka kayıt</button>
        <button type="button" onClick={() => { cik(cikti); }}>Çıkış yap</button>
      </>
    );
  }
  function Sayfa() {
    const gezin = useNavigate();
    return (
      <>
        <Form ad="Fiyat" />
        <button type="button" onClick={() => { void gezin('/son'); }}>Sayfa: kaydet ve git</button>
        <button type="button" onClick={() => { void gezin('/form?ara=a', { replace: true }); }}>Sayfa: süz</button>
      </>
    );
  }
  const bas = (ad: string) => { fireEvent.click(screen.getByText(ad)); };
  beforeEach(() => {
    cleanup();
    cikti.mockClear();
    window.history.pushState(null, '', '/form');
    render(
      <BrowserRouter>
        <Yer />
        <AyrilmaKorumasi>
          <Kabuk />
          <SayfaGezinmesi><Routes><Route path="/form" element={<Sayfa />} /><Route path="*" element={null} /></Routes></SayfaGezinmesi>
        </AyrilmaKorumasi>
      </BrowserRouter>,
    );
  });

  it.each([['Menü liste', '/liste'], ['Arama son', '/son']])('%s sorar; kalınca yazılan durur, geçilince gider', (ad, hedef) => {
    yaz('Fiyat', '41');
    const adimSayisi = window.history.length;
    bas(ad);
    expect(soru()?.textContent).toContain('Kaydedilmedi: Fiyat.');
    expect(window.location.pathname).toBe('/form');
    tikla('Burada kal');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Fiyat' }).value).toBe('41');
    bas(ad);
    tikla('Kaydetmeden geç');
    expect(yer()).toBe(hedef);
    expect(soru()).toBeNull();
    expect(window.history.length - adimSayisi).toBe(ad === 'Arama son' ? 0 : 1);
    bas('Menü form');
    expect(yer()).toBe('/form');
  });

  it('değişiklik yokken ve açık sayfanın kendi bağlantısında sormaz; aynı sayfanın başka kaydında sorar', () => {
    yaz('Fiyat', '41');
    for (const ad of ['Menü form', 'Arama form']) {
      bas(ad);
      expect(soru()).toBeNull();
    }
    bas('Menü başka kayıt');
    expect(soru()).not.toBeNull();
    expect(window.location.search).toBe('');
    tikla('Burada kal');
    yaz('Fiyat', '');
    bas('Menü liste');
    expect(soru()).toBeNull();
    expect(yer()).toBe('/liste');
  });

  it('süzgeçli adres açıkken de kendi bağlantısında sormaz', () => {
    bas('Menü başka kayıt');
    yaz('Fiyat', '41');
    for (const ad of ['Menü başka kayıt', 'Arama başka kayıt']) {
      bas(ad);
      expect(soru()).toBeNull();
    }
    expect(window.location.search).toBe('?no=2');
    bas('Menü form');
    expect(soru()).not.toBeNull();
  });

  it('sayfanın kendi gidişi (kayıttan sonra) sorulmaz', () => {
    yaz('Fiyat', '41');
    bas('Sayfa: kaydet ve git');
    expect(soru()).toBeNull();
    expect(yer()).toBe('/son');
  });

  it('soru açıkken sayfa başka adrese geçerse soru kapanır, kendi adresine süzgeç yazarsa durur', () => {
    yaz('Fiyat', '41');
    bas('Menü liste');
    bas('Sayfa: süz');
    expect(window.location.search).toBe('?ara=a');
    expect(soru()).not.toBeNull();
    bas('Sayfa: kaydet ve git');
    expect(yer()).toBe('/son');
    expect(soru()).toBeNull();
  });

  it('çıkış da sorar; değişiklik yoksa hemen çıkar', () => {
    yaz('Fiyat', '41');
    bas('Çıkış yap');
    expect(cikti).not.toHaveBeenCalled();
    expect(soru()?.textContent).toContain('Kaydedilmedi: Fiyat. Çıkarsanız yazdıklarınız silinir.');
    tikla('Kaydetmeden çık');
    expect(cikti).toHaveBeenCalledTimes(1);
    yaz('Fiyat', '');
    bas('Çıkış yap');
    expect(soru()).toBeNull();
    expect(cikti).toHaveBeenCalledTimes(2);
  });

  it('menü sorusu açıkken Geri basılırsa tek soru kalır ve onay Geri\'yi uygular', async () => {
    bas('Menü liste');
    bas('Menü form');
    yaz('Fiyat', '41');
    bas('Arama son');
    await adim(-1);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    tikla('Kaydetmeden geç');
    await waitFor(() => { expect(yer()).toBe('/liste'); });
  });
});
