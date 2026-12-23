import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OkutCozCevabi, RefakatPartisi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { OkutmaSonucu } from './OkutmaSonucu.tsx';
import { json, onayla, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4620 D4b: üretim lotu kartı okutulunca üç eşit seçenek; kapalı olanın nedeni altında; eski kartta bugünkü tek ana eylem.
const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek', 'terminal.uret'] };
const KART: RefakatPartisi = {
  id: 12, qr: 'RP:12', etiket: 'UL-2600001', uretimEmriId: 1, emirNo: 'UE-000001', sira: 1, malzemeId: 901, malzemeKod: 'HM-1', malzemeAd: 'Deneme sac', birim: 'adet',
  partiId: 40, lotNo: 'LT-000040', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, verilen: '10', adet: 10, durum: 'acik', surum: 1, kayitZamani: '2026-12-19T10:00:00+03:00', lotaBaglanmaZamani: null,
  ust: null, birlestigi: null, birlesmeZamani: null,
};
const AKIS = { 'GET /stok/refakat-partileri/12/akis': () => json(200, { teslimler: [], ortakIdler: [], sinirda: false }), 'GET /uretim-emirleri/1': () => json(404, { kod: 'YOK', mesaj: 'yok' }) };
const GELEN: Teslim = {
  id: 501, no: 'TS-000501', malzemeId: 901, malzemeAd: 'Deneme sac', miktar: '10', partiId: 77, statuId: null, kaliteDurumu: 'serbest',
  kaynak: { konumId: 31, kod: 'ORN-HZR', ad: 'ORN hazirlik', istasyonId: null }, hedef: { konumId: 41, kod: 'IST-F2', ad: 'Freze 2', istasyonId: 4 },
  uretimEmriId: 1, istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Deneme', kapatanAd: null, aliciAd: null,
  gonderim: '2026-12-19T10:00:00+03:00', kapanis: null, surum: 3,
};
type Secenekler = NonNullable<Extract<OkutCozCevabi, { tur: 'malzeme' }>['lotSecenekleri']>;
const kapali = (metin: string) => ({ acik: false, metin });
const cevap = (s: Secenekler | undefined, x: Partial<Extract<OkutCozCevabi, { tur: 'malzeme' }>> = {}): OkutCozCevabi => ({
  tur: 'malzeme', malzeme: { id: 901, kod: 'HM-1', ad: 'Deneme sac', birim: 'adet' }, parti: { id: 77, etiket: 'UL-2600001', uretimEmriId: null },
  yerler: [], refakat: KART, kartSatirlari: [], anaEylem: 'teslim-al', ...(s ? { lotSecenekleri: s } : {}), ...x,
});
function Adres() { const l = useLocation(); return <p>Adres {l.pathname}{l.search}</p>; }
function ciz(c: OkutCozCevabi, teslimEt: (() => void) | null = null) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<OkutmaSonucu okunan={{ kod: 'RP:12', cevap: c }} sec={() => undefined} kapat={() => undefined} teslimEt={teslimEt} />} />
        <Route path="/uretim-terminali" element={<Adres />} />
      </Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}
const dugme = (ad: string) => screen.getByRole('button', { name: new RegExp(`^${ad}`) }) as HTMLButtonElement;

describe('Üretim lotu kartında üç seçenek (4620 D4b)', () => {
  it('yoldaki lot: Teslim al açık ve önerilen, ötekiler kapalı ve nedeni yazılı; Teslim al teslimi alır', async () => {
    const istekler = sunucuKur(OPERATOR, { ...AKIS, 'POST /stok/teslimler/501/teslim-al': () => json(200, { teslim: { ...GELEN, durum: 'teslim' } }) });
    ciz(cevap({ isEmri: kapali('Lot yolda; önce teslim alınsın.'), teslimEt: kapali('Lot yolda; önce teslim alınsın.'), teslimAl: { acik: true, metin: 'Freze 2 için yolda · 10' }, onerilen: 'teslim-al' }, { gelenler: [GELEN] }));
    expect(screen.getByRole('group', { name: 'Malzeme kartı ile ne yapılacak' })).toBeTruthy();
    expect(dugme('İş emri').disabled).toBe(true);
    expect(dugme('Teslim et').disabled).toBe(true);
    expect(dugme('Teslim al').disabled).toBe(false);
    expect(dugme('Teslim al').hasAttribute('data-onerilen')).toBe(true);
    expect(dugme('İş emri').getAttribute('aria-describedby')).toBe('ulot-is-emri-12');
    expect(screen.getAllByText('Lot yolda; önce teslim alınsın.')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Al ve işi aç' })).toBeNull();
    fireEvent.click(dugme('Teslim al'));
    await onayla();
    expect(await screen.findByText('Lot teslim alındı.')).toBeTruthy();
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ surum: 3, alinan: '10' });
  });

  it('istasyondaki lot: İş emri terminali açar; Teslim et Okut akışını başlatır', async () => {
    sunucuKur(OPERATOR, AKIS);
    const teslimEt = vi.fn();
    ciz(cevap({ isEmri: { acik: true, metin: 'İşi aç' }, teslimEt: { acik: true, metin: 'Sıradaki: Freze 2' }, teslimAl: kapali('Bu yere yolda değil.'), onerilen: 'is-emri' }, { anaEylem: 'isi-ac' }), teslimEt);
    expect(screen.queryAllByRole('button', { name: /İş emrini aç/ })).toHaveLength(0);
    fireEvent.click(dugme('Teslim et'));
    expect(teslimEt).toHaveBeenCalledTimes(1);
    fireEvent.click(dugme('İş emri'));
    expect(await screen.findByText('Adres /uretim-terminali?emir=1&kart=12')).toBeTruthy();
  });

  it('Okut alanı Teslim et vermezse seçenek kapalı kalır; eski kartta üç seçenek yok', () => {
    sunucuKur(OPERATOR, AKIS);
    ciz(cevap({ isEmri: kapali('Lot depoda; önce istasyona teslim edilir.'), teslimEt: { acik: true, metin: 'Sıradaki: Freze 2' }, teslimAl: kapali('Bu yere yolda değil.'), onerilen: 'teslim-et' }));
    expect(dugme('Teslim et').disabled).toBe(true);
    cleanup();
    ciz(cevap(undefined, { anaEylem: 'teslim-et', refakat: { ...KART, etiket: 'UE-000001-P1' } }));
    expect(screen.queryByRole('group', { name: 'Malzeme kartı ile ne yapılacak' })).toBeNull();
  });
});
