import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AlternatifSeti, KartAlternatifleriCevabi, SetOnizlemeCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { rotalar } from '../../rotalar.tsx';
import { YONETICI, json, sunucuKur, yeniIstemci } from '../test-ortak.tsx';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { alternatifEksigi, alternatifKayitEksigi, alternatifNitelikleri, type AlternatifBag } from './alternatif.tsx';

// 4280: alternatif kartı yeni kart sihirbazında açılır (ORN- örnek veri; ana kart örnek listedeki mornek1, C45 Ø50).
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
const BOLUM: KartAlternatifleriCevabi = { siniri: [], esdegerler: [], setler: [], secili: [], genisEsik: 50, hesap: '2026-12-08T07:00:00Z' };
const ONIZLEME: SetOnizlemeCevabi = {
  uyanSayisi: 1, sartli: false, hesap: '2026-12-08T07:00:00Z',
  uyanlar: [{ no: 14, kod: 'ORN-HM-0014', ad: 'ORN çubuk 1045 Ø52', neden: 'd 52 · kalite 1045', yeni: false, durum: 'gecer' }],
  yakinlar: [{ no: 20, kod: 'ORN-HM-0020', ad: 'ORN çubuk C45 Ø55', neden: 'sertifika EN 10204 2.2 (istenen EN 10204 3.1)' }],
};
const yollar = (onizleme: SetOnizlemeCevabi = ONIZLEME) => ({
  'GET /malzeme-alternatifleri/kart/1': () => json(200, BOLUM),
  'GET /malzeme-alternatifleri/kart/1/set-onizleme': () => json(200, onizleme),
  'POST /malzeme-alternatifleri/setler/kaydet': () => json(200, { id: 8, tur: 'tam', uyanSayisi: 1 }),
});
const sihirbaz = () => screen.getByRole('navigation', { name: 'Sihirbaz' });
const sonaGit = async () => {
  for (let i = 0; i < 5; i += 1) fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'İleri' }));
  return screen.findByRole('heading', { name: 'Özet ve kayıt' });
};
const kipSec = (alan: string, kip: string) => {
  fireEvent.click(within(screen.getByRole('radiogroup', { name: `${alan} kipi` })).getByRole('radio', { name: kip }));
};

const bag = (kipler: AlternatifBag['kipler'], ek: Partial<AlternatifBag> = {}): AlternatifBag => ({
  anaKimlik: 'mornek1', anaKod: 'ORN-HM-0001', anaNo: 1, ad: '', tur: 'tam', yerler: ['talep'], kipler, ...ek,
});
const bos = { degerler: null, alt: null, ust: null, payAlt: null, payUst: null };

describe('Alternatif kipi: kayıt gövdesi (saf)', () => {
  test('Aynı birebir, Bunlardan biri değerler, Pay ve Aralık ölçüde; Serbest ve değersiz satır gönderilmez; yeni standart adları aynen', () => {
    const n = alternatifNitelikleri(bag({
      kalite: { kip: 'biri', degerler: ['C45', '1045'], alt: '', ust: '' },
      kimstd: { kip: 'ayni', degerler: [], alt: '', ust: '' },
      sertifika: { kip: 'ayni', degerler: [], alt: '', ust: '' },
      isil: { kip: 'biri', degerler: ['Normalize (+N)'], alt: '', ust: '' },
      tol: { kip: 'serbest', degerler: [], alt: '', ust: '' },
      mekstd: { kip: 'biri', degerler: [], alt: '', ust: '' },
      'olcu.d': { kip: 'pay', degerler: [], alt: '0', ust: '5' },
      'olcu.l': { kip: 'aralik', degerler: [], alt: '2500', ust: '' },
      'olcu.x': { kip: 'aralik', degerler: [], alt: '1', ust: '2' },
    }));
    expect(n).toEqual([
      { nitelik: 'kalite', kip: null, ...bos, degerler: ['C45', '1045'] },
      { nitelik: 'kimstd', kip: 'birebir', ...bos },
      { nitelik: 'sertifika', kip: 'birebir', ...bos },
      { nitelik: 'islem', kip: null, ...bos, degerler: ['Normalize (+N)'] },
      { nitelik: 'd', kip: 'pay', ...bos, payAlt: 0, payUst: 5 },
      { nitelik: 'l', kip: 'aralik', ...bos, alt: 2500 },
    ]);
  });

  test('korunan eski standart satırı aynen geri yazılır; hepsi Serbest kaydedilmez; ters aralık ve değersiz liste ileri geçmez', () => {
    const eski = { nitelik: 'standart' as const, kip: null, ...bos, degerler: ['EN 10083-2'] };
    expect(alternatifNitelikleri(bag({ kalite: { kip: 'serbest', degerler: [], alt: '', ust: '' } }, { korunan: [eski] }))).toEqual([eski]);
    expect(alternatifKayitEksigi(bag({ kalite: { kip: 'serbest', degerler: [], alt: '', ust: '' } }))).toBe('En az bir alanı Aynı ya da sınırlı yapın.');
    expect(alternatifEksigi(bag({ 'olcu.d': { kip: 'aralik', degerler: [], alt: '55', ust: '50' } }))).toBe('Ölçü aralığında en az en çoktan büyük.');
    expect(alternatifEksigi(bag({ kimstd: { kip: 'biri', degerler: [], alt: '', ust: '' } }))).toBe('Bunlardan biri seçilen alanda en az bir değer işaretleyin.');
    expect(alternatifKayitEksigi(bag({ kalite: { kip: 'ayni', degerler: [], alt: '', ust: '' } }))).toBeNull();
    expect(alternatifEksigi(bag({ 'olcu.d': { kip: 'pay', degerler: [], alt: '-1', ust: '5' } }))).toBe('Ölçüde eksi değer olamaz.');
    expect(alternatifEksigi(bag({ 'olcu.d': { kip: 'aralik', degerler: [], alt: '', ust: '-2' } }))).toBe('Ölçüde eksi değer olamaz.');
    expect(alternatifEksigi(bag({ 'olcu.d': { kip: 'pay', degerler: [], alt: '0', ust: '5' } }))).toBeNull();
  });
});

describe('Alternatif kipi: sihirbaz (4280)', () => {
  test('Alternatif aç ana kartla dolu açılır, alanlar Aynı; Özet ana ve alternatifi, uyan ve uymayan yakın kartı gösterir; kayıt sete gider ve kataloğa döner', async () => {
    const istekler = sunucuKur(YONETICI, yollar());
    ac('?alternatif=mornek1');
    expect(await screen.findByText(/için alternatif/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
    expect(screen.getByText(/ana kart: C45/)).toBeTruthy();
    kipSec('Kalite', 'Bunlardan biri');
    expect((screen.getByRole('button', { name: 'C45' })).getAttribute('aria-pressed')).toBe('true');
    expect(await sonaGit()).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Ana kart' })).toBeTruthy();
    expect(await screen.findByText(/ORN çubuk 1045 Ø52 · d 52/)).toBeTruthy();
    expect(screen.getByText(/ORN çubuk C45 Ø55 · sertifika EN 10204 2.2/)).toBeTruthy();
    expect(screen.getByText('Uymaz')).toBeTruthy();
    // Uyan sayısı eşiğin altında: genişlik işareti istenmez; bir alan gevşetildi: "Bütün alanlar Aynı" uyarısı yok.
    expect(screen.queryByLabelText('Bu kadar geniş olduğunu biliyorum')).toBeNull();
    expect(screen.queryByText('Bütün alanlar Aynı')).toBeNull();
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Alternatifi kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/malzeme-alternatifleri/setler/kaydet')).toBe(true));
    const govde = istekler.find((i) => i.yol === '/malzeme-alternatifleri/setler/kaydet')!.govde as { anaNo: number; id?: number; genisOnay: boolean; nitelikler: { nitelik: string; kip: string | null }[] };
    expect(govde.anaNo).toBe(1);
    expect(govde.id).toBeUndefined();
    expect(govde.genisOnay).toBe(false);
    expect(govde.nitelikler.find((n) => n.nitelik === 'kalite')).toMatchObject({ kip: null, degerler: ['C45'] });
    expect(govde.nitelikler.find((n) => n.nitelik === 'kimstd')).toMatchObject({ kip: 'birebir' });
    expect(govde.nitelikler.find((n) => n.nitelik === 'd')).toMatchObject({ kip: 'birebir' });
    // 4520 a: kaydedilen set görünsün diye sayfa Alternatifler sekmesinde açılır.
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/kart/mornek1?sekme=alternatifler'));
  });

  test('Düzenle eski seti doğru kipte açar (satırı olmayan Serbest, eski standart korunur); sürümüyle kaydeder; eşik üstünde işaret ister', async () => {
    const set: AlternatifSeti = {
      id: 7, ad: 'ORN Kalın çubuk', tur: 'ust', sira: 0, kullanimYerleri: ['talep'], notu: 'ORN not', genisOnay: false, kosul: { kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null }, onaylar: [], onaySayisi: 0, ortakKart: null, surum: 3,
      uyanSayisi: 0, uyanlar: [], guncelleme: '2026-12-08T07:00:00Z',
      nitelikler: [
        { nitelik: 'kalite', kip: 'birebir', ...bos },
        { nitelik: 'standart', kip: null, ...bos, degerler: ['EN 10083-2'] },
        { nitelik: 'd', kip: null, ...bos, alt: 50, ust: 56 },
        { nitelik: 'l', kip: 'pay', ...bos, payAlt: 0, payUst: 100 },
      ],
    };
    const istekler = sunucuKur(YONETICI, yollar({ ...ONIZLEME, uyanSayisi: 60 }));
    ac('?alternatif=mornek1&set=7', { alternatifSeti: set });
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
    expect(screen.getByRole('row', { name: /Standart \(birleşik liste\).*EN 10083-2/ })).toBeTruthy();
    expect(screen.getByRole('row', { name: /Kimyasal bileşim standardı.*Serbest/ })).toBeTruthy();
    fireEvent.click(await screen.findByLabelText('Bu kadar geniş olduğunu biliyorum'));
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Alternatifi kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/malzeme-alternatifleri/setler/kaydet')).toBe(true));
    const son = istekler.find((i) => i.yol === '/malzeme-alternatifleri/setler/kaydet')!.govde as { genisOnay: boolean; nitelikler: unknown[] };
    expect(son).toMatchObject({ id: 7, surum: 3, tur: 'ust', notu: 'ORN not' });
    expect(son.genisOnay).toBe(true);
    expect(son.nitelikler).toEqual([
      { nitelik: 'kalite', kip: 'birebir', ...bos },
      { nitelik: 'd', kip: 'aralik', ...bos, alt: 50, ust: 56 },
      { nitelik: 'l', kip: 'pay', ...bos, payAlt: 0, payUst: 100 },
      { nitelik: 'standart', kip: null, ...bos, degerler: ['EN 10083-2'] },
    ]);
  });

  test('hepsi Aynı kalırsa Özet uyarır; Pay alt ve üst payla, Serbest alan satırsız kayda gider', async () => {
    const istekler = sunucuKur(YONETICI, yollar());
    ac('?alternatif=mornek1');
    expect(await screen.findByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
    expect(await sonaGit()).toBeTruthy();
    expect(screen.getByText('Bütün alanlar Aynı')).toBeTruthy();
    cleanup();
    localStorage.clear();
    ac('?alternatif=mornek1');
    expect(await screen.findByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
    kipSec('Kalite', 'Serbest');
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'İleri' }));
    expect(await screen.findByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeTruthy();
    kipSec('Çap', 'Pay');
    fireEvent.change(screen.getByLabelText('Çap alt pay (−)'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Çap üst pay (+)'), { target: { value: '5' } });
    for (let i = 0; i < 4; i += 1) fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'İleri' }));
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
    expect(screen.queryByText('Bütün alanlar Aynı')).toBeNull();
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Alternatifi kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/malzeme-alternatifleri/setler/kaydet')).toBe(true));
    const govde = istekler.find((i) => i.yol === '/malzeme-alternatifleri/setler/kaydet')!.govde as { nitelikler: { nitelik: string }[] };
    expect(govde.nitelikler.find((n) => n.nitelik === 'd')).toEqual({ nitelik: 'd', kip: 'pay', ...bos, payAlt: 1, payUst: 5 });
    expect(govde.nitelikler.some((n) => n.nitelik === 'kalite')).toBe(false);
  });

  test('Bunlardan biri seçenekleri katalogda yalnız ana kartın ailesindeki kartlardan gelir', async () => {
    const kartlar = {
      ...ORNEK_KARTLAR,
      satirlar: [
        ...ORNEK_KARTLAR.satirlar,
        { kimlik: 'mornek8', no: 8, kayit: { ...ornekKayit('mornek8', 'HM-MET-0008', 'ORN aynı aile'), grade: 'ORN-C99' }, surum: 1 },
        { kimlik: 'mornek9', no: 9, kayit: { ...ornekKayit('mornek9', 'HM-PLS-0009', 'ORN başka aile'), fam: 'plastik', grade: 'ORN-PE300' }, surum: 1 },
      ],
    };
    sunucuKur(YONETICI, { ...yollar(), 'GET /malzeme-katalogu-kartlari': () => json(200, kartlar) });
    ac('?alternatif=mornek1');
    expect(await screen.findByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
    kipSec('Kalite', 'Bunlardan biri');
    expect(await screen.findByRole('button', { name: 'ORN-C99' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'ORN-PE300' })).toBeNull();
  });

  test('yarım alternatif ayrı saklanır: yenilemede sürer, yeni kartın yarım taslağını ezmez; bilinmeyen ana kart kataloğa döner', async () => {
    const yarim = JSON.stringify({ d: { ...ornekKayit('yarim1', 'ORN-HM-0999', 'ORN yarım yeni kart'), id: undefined }, adim: 2 });
    localStorage.setItem('tmi-malzemeler-yarim-taslak', yarim);
    sunucuKur(YONETICI, yollar());
    ac('?alternatif=mornek1');
    expect(await screen.findByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'İleri' }));
    expect(await screen.findByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeTruthy();
    expect(localStorage.getItem('tmi-malzemeler-yarim-taslak')).toBe(yarim);
    expect(localStorage.getItem('tmi-malzemeler-yarim-alternatif')).toContain('mornek1');
    cleanup();
    ac('?alternatif=mornek1');
    expect(await screen.findByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeTruthy();
    expect(screen.getByText(/için alternatif/)).toBeTruthy();
    cleanup();
    ac('?alternatif=yok');
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/malzemeler'));
    expect(localStorage.getItem('tmi-malzemeler-yarim-taslak')).toBe(yarim);
  });
});
