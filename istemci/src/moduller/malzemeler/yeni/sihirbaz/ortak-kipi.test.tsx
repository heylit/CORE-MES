import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { AlternatifTanimlariCevabi, OrtakAlternatifKarti } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { rotalar } from '../../rotalar.tsx';
import { YAZAN, YONETICI, json, sunucuKur, yeniIstemci } from '../test-ortak.tsx';
import type { AlternatifBag } from './alternatif.tsx';
import type { Taslak } from './durum.ts';
import { ortakNitelikleri, ortakOlculeri } from './ortak.tsx';

// 4280 D6b: ortak alternatif kartı alternatifle aynı sihirbazda (ORN- örnek veri; seçenekler örnek listedeki ilk hammadde, C45 çubuk).
beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

function Adres() { const k = useLocation(); return <p data-testid="adres">{`${k.pathname}${k.search}`}</p>; }
const ac = (adres: string, state?: unknown) => render(
  <QueryClientProvider client={yeniIstemci()}><BildirimSaglayici>
    <MemoryRouter initialEntries={[{ pathname: '/malzemeler/yeni', search: adres, state }]}>
      <Adres />
      <Routes>
        {rotalar.map((e) => <Route key={e.yol} path={e.yol} element={<e.ekran />} />)}
        <Route path="*" element={<p>Başka sayfa</p>} />
      </Routes>
    </MemoryRouter>
  </BildirimSaglayici></QueryClientProvider>,
);
const TANIMLAR: AlternatifTanimlariCevabi = { kurallar: [], kaliteMuadilleri: [], durumMuadilleri: [] };
const KAYDET = '/malzeme-alternatifleri/ortak-kartlar/kaydet';
const kur = (kullanici: Kullanici, kaydet: () => Response = () => json(200, { id: 9, bagli: [] })) => sunucuKur(kullanici, {
  'GET /malzeme-alternatifleri': () => json(200, TANIMLAR), 'GET /malzeme-alternatifleri/ortak-kartlar': () => json(200, { kartlar: [] }),
  [`POST ${KAYDET}`]: kaydet,
});
const sihirbaz = () => screen.getByRole('navigation', { name: 'Sihirbaz' });
const sonaGit = async () => {
  for (let i = 0; i < 5; i += 1) fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'İleri' }));
  return screen.findByRole('heading', { name: 'Özet ve kayıt' });
};
const kipSec = (alan: string, kip: string) => {
  fireEvent.click(within(screen.getByRole('radiogroup', { name: `${alan} kipi` })).getByRole('radio', { name: kip }));
};
const adYaz = (ad: string) => { fireEvent.change(screen.getByLabelText('Ortak kartın adı'), { target: { value: ad } }); fireEvent.blur(screen.getByLabelText('Ortak kartın adı')); };
const govdeler = (istekler: { yol: string; govde: unknown }[]) => istekler.filter((i) => i.yol === KAYDET).map((i) => i.govde as Record<string, unknown>);

describe('Ortak kart sihirbazı (4280 D6b)', () => {
  test('yeni ortak kart ana kartsız açılır, alanlar Serbest; ad ve sınır olmadan kaydedilmez; kayıt ortak kart ucuna gider ve listeye döner', async () => {
    const istekler = kur(YONETICI);
    ac('?ortak=yeni');
    expect(await screen.findByText('Yeni ortak alternatif kartı')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
    expect(screen.queryByText(/ana kart:/)).toBeNull();
    expect(within(screen.getByRole('radiogroup', { name: 'Kalite kipi' })).getByRole('radio', { name: 'Serbest' }).getAttribute('aria-checked')).toBe('true');
    expect(await sonaGit()).toBeTruthy();
    expect(within(sihirbaz()).getByText('En az bir alanı Aynı ya da sınırlı yapın.')).toBeTruthy();
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Ortak kartı kaydet' }));
    // Geri dönüp kaliteyi daraltır.
    fireEvent.click(screen.getByRole('button', { name: /Kalite ve standart/ }));
    kipSec('Kalite', 'Bunlardan biri');
    fireEvent.click(screen.getByRole('button', { name: 'C45' }));
    kipSec('Kimyasal bileşim standardı', 'Aynı');
    expect(screen.getByText('Her bağlı malzemenin kendi değeri')).toBeTruthy();
    await sonaGit();
    expect(within(sihirbaz()).getByText('Ortak kartın adını yazın.')).toBeTruthy();
    adYaz('ORN Islah çubuk');
    expect(screen.getByRole('row', { name: /Kimyasal bileşim standardı.*Aynı \(malzemenin kendisi\)/ })).toBeTruthy();
    expect(screen.getByText(/Bağla ile malzemelere bağlayın/)).toBeTruthy();
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Ortak kartı kaydet' }));
    await waitFor(() => expect(govdeler(istekler)).toHaveLength(1));
    expect(govdeler(istekler)[0]).toEqual({
      ad: 'ORN Islah çubuk', tur: 'tam', kullanimYerleri: ['talep', 'satin_alma', 'uretim'], notu: null, genisOnay: false,
      kosul: { kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null },
      nitelikler: [
        { nitelik: 'kalite', kip: null, degerler: ['C45'], alt: null, ust: null, payAlt: null, payUst: null },
        { nitelik: 'kimstd', kip: 'birebir', degerler: null, alt: null, ust: null, payAlt: null, payUst: null },
      ],
    });
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/alternatifler?gorunum=ortak'));
  });

  test('ölçüde Pay her malzemenin kendi ölçüsüne gider; sunucu geniş derse işaret Özet adımında açılır ve ikinci kayıt genisOnay ile gider', async () => {
    let n = 0;
    const istekler = kur(YONETICI, () => {
      n += 1;
      return n === 1 ? json(400, { kod: 'DOGRULAMA', mesaj: 'ORN-HM için 60 kart uyar', alan: 'genisOnay' }) : json(200, { id: 9, bagli: [] });
    });
    ac('?ortak=yeni');
    await screen.findByText('Yeni ortak alternatif kartı');
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'İleri' }));
    // Kayıtta olmayan ölçü Serbest görünür (ekranda Aynı görünüp kayda girmemesi olmasın).
    expect(within(screen.getByRole('radiogroup', { name: 'Çap kipi' })).getByRole('radio', { name: 'Serbest' }).getAttribute('aria-checked')).toBe('true');
    kipSec('Çap', 'Pay');
    expect(screen.getByText('Pay her bağlı malzemenin kendi ölçüsüne uygulanır.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Çap üst pay (+)'), { target: { value: '2' } });
    fireEvent.blur(screen.getByLabelText('Çap üst pay (+)'));
    for (let i = 0; i < 4; i += 1) fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'İleri' }));
    await screen.findByRole('heading', { name: 'Özet ve kayıt' });
    adYaz('ORN Kalın çubuk');
    expect(screen.queryByLabelText('Bu kadar geniş olduğunu biliyorum')).toBeNull();
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Ortak kartı kaydet' }));
    fireEvent.click(await screen.findByLabelText('Bu kadar geniş olduğunu biliyorum'));
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni?ortak=yeni');
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Ortak kartı kaydet' }));
    await waitFor(() => expect(govdeler(istekler).map((g) => g['genisOnay'])).toEqual([false, true]));
    expect(govdeler(istekler)[1]!['nitelikler']).toEqual([{ nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: 2 }]);
  });

  test('Koşullar adımında müşteri onayı yok; üretim adımı koşulu ortak kartın koşuluna gider', async () => {
    const istekler = kur(YONETICI);
    ac('?ortak=yeni');
    await screen.findByText('Yeni ortak alternatif kartı');
    kipSec('Kalite', 'Bunlardan biri');
    fireEvent.click(screen.getByRole('button', { name: 'C45' }));
    for (let i = 0; i < 4; i += 1) fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'İleri' }));
    expect(await screen.findByRole('heading', { name: 'Koşullar ve kullanım' })).toBeTruthy();
    expect(screen.queryByLabelText('Müşteri onayı gerekir')).toBeNull();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Üretim adımı kipi' })).getByRole('radio', { name: 'Yalnız bu adımlarda' }));
    fireEvent.change(screen.getByLabelText('Listede olmayan adım'), { target: { value: 'ORN kaba tornalama' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adım ekle' }));
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'İleri' }));
    await screen.findByRole('heading', { name: 'Özet ve kayıt' });
    expect(screen.getByText('Koşul: adım ORN kaba tornalama')).toBeTruthy();
    adYaz('ORN Koşullu ortak');
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Ortak kartı kaydet' }));
    await waitFor(() => expect(govdeler(istekler)).toHaveLength(1));
    expect(govdeler(istekler)[0]!['kosul']).toEqual({
      kosullar: [{ tur: 'operasyon', mamulNo: null, firmaId: null, operasyon: 'ORN kaba tornalama' }], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null,
    });
  });

  test('başkası değiştirdiyse (409) ileti çıkar, sihirbaz Özet adımında kalır', async () => {
    const kayit: OrtakAlternatifKarti = {
      id: 5, ad: 'ORN Paslanmaz mil', tur: 'ust', kullanimYerleri: ['talep'], notu: 'ORN not', surum: 3, guncelleme: '2026-12-01T11:00:00Z', bagli: [],
      kosul: { kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null },
      nitelikler: [{ nitelik: 'kalite', kip: null, degerler: ['C45'], alt: null, ust: null, payAlt: null, payUst: null }],
    };
    const istekler = kur(YONETICI, () => json(409, { kod: 'SURUM', mesaj: 'Kayıt bu arada değişti; yenileyip yeniden deneyin.' }));
    ac('?ortak=5', { ortakKart: kayit });
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Ortak kartı kaydet' }));
    expect(await screen.findByText('Kayıt bu arada değişti; yenileyip yeniden deneyin.')).toBeTruthy();
    expect(govdeler(istekler)[0]).toMatchObject({ id: 5, surum: 3, notu: 'ORN not', tur: 'ust', kullanimYerleri: ['talep'] });
    expect(screen.getByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni?ortak=5');
  });

  test('adres elle yazılırsa (durum yok) yeni ortak kart açılır ve söylenir; tanım yazma yetkisi yoksa kaydet düğmesi yok', async () => {
    kur(YONETICI);
    ac('?ortak=5');
    expect(await screen.findByText(/Düzenlenecek ortak kart bulunamadı/)).toBeTruthy();
    expect(screen.getByText('Yeni ortak alternatif kartı')).toBeTruthy();
    cleanup();
    kur(YAZAN);
    ac('?ortak=yeni');
    await screen.findByText('Yeni ortak alternatif kartı');
    await sonaGit();
    expect(within(sihirbaz()).queryByRole('button', { name: 'Ortak kartı kaydet' })).toBeNull();
  });
});

describe('Ortak kart ölçüleri (saf)', () => {
  const bag = (kipler: AlternatifBag['kipler']): AlternatifBag => ({
    anaKimlik: '', anaKod: '', anaNo: 0, ad: 'ORN', tur: 'tam', yerler: ['talep'], kipler, ortak: { bagli: [] },
  });
  const d = { form: 'cubuk' } as unknown as Taslak;
  test('form listesindeki formların ölçüleri birleşir; kayıtlı ölçü form dışında da kalır, Serbest olan düşer', () => {
    const iki = bag({ form: { kip: 'biri', degerler: ['cubuk', 'boru'], alt: '', ust: '' } });
    expect(ortakOlculeri(d, iki).map(([k]) => k)).toEqual(expect.arrayContaining(['d', 'D', 't']));
    const eski = bag({ 'olcu.t': { kip: 'aralik', degerler: [], alt: '2', ust: '4' }, 'olcu.h': { kip: 'serbest', degerler: [], alt: '', ust: '' } });
    expect(ortakOlculeri(d, eski).map(([k]) => k)).toContain('t');
    expect(ortakNitelikleri(d, eski)).toEqual([{ nitelik: 't', kip: 'aralik', degerler: null, alt: 2, ust: 4, payAlt: null, payUst: null }]);
  });
});
