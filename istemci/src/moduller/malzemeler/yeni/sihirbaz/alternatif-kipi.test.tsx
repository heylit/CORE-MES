import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { KartAlternatifleriCevabi, SetOnizlemeCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { rotalar } from '../../rotalar.tsx';
import { YONETICI, json, sunucuKur, yeniIstemci } from '../test-ortak.tsx';
import { ornekKayit } from '../ornek-veri.ts';
import { alternatifEksigi, alternatifKayitEksigi, alternatifNitelikleri, type AlternatifBag } from './alternatif.tsx';

// 4280: alternatif kartının kayıt gövdesi (saf; ortak kart sihirbazı da kullanır) ve eski sihirbaz adresi (ORN- örnek veri; ana kart mornek1).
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

// 4629 D3: malzemenin alternatifi sihirbazda açılmaz; tek ekran form malzemenin Alternatifler sekmesindedir. Eski sihirbaz
// ekran testleri alternatifler/alternatif-formu.test.tsx ve kart-alternatifleri.test.tsx'e taşındı (eşleme 4629 D3 DEVIR.md).
describe('Alternatif kipi: eski adres (4629 D3)', () => {
  test('?alternatif= malzemenin Alternatifler sekmesine gider, yeni kartın yarım taslağına dokunmaz; bilinmeyen ana kart kataloğa döner', async () => {
    const yarim = JSON.stringify({ d: { ...ornekKayit('yarim1', 'ORN-HM-0999', 'ORN yarım yeni kart'), id: undefined }, adim: 2 });
    localStorage.setItem('tmi-malzemeler-yarim-taslak', yarim);
    sunucuKur(YONETICI, yollar());
    ac('?alternatif=mornek1&set=7');
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/kart/mornek1?sekme=alternatifler'));
    expect(screen.queryByRole('navigation', { name: 'Sihirbaz' })).toBeNull();
    expect(localStorage.getItem('tmi-malzemeler-yarim-taslak')).toBe(yarim);
    cleanup();
    ac('?alternatif=yok');
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/malzemeler'));
    expect(localStorage.getItem('tmi-malzemeler-yarim-taslak')).toBe(yarim);
  });
});
