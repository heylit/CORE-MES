import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { ProsesPanoCevabi, ProsesPanoHalkalariCevabi, ProsesPanoSatiri } from '#paylasilan/sozlesme/proses.ts';
import { rotalar } from './rotalar.tsx';
import { panoSay, panoSuz } from './pano.ts';

// Biçim sunucunun cevabından (pfmea.test.ts PN-2); örnek veri uydurmadır.
const satir = (no: number, kod: string, ek: Partial<ProsesPanoSatiri> = {}): ProsesPanoSatiri => ({
  malzeme: { no, kod, ad: `ORN parça ${String(no)}` }, rotaRevizyonu: 'B', acikEmir: 0, pfmea: null, nc: null, ...ek,
});
const pfmea = (ek: Partial<NonNullable<ProsesPanoSatiri['pfmea']>> = {}) =>
  ({ zincir: 3, yuksek: 1, orta: 1, dusuk: 1, yuksekAcik: 0, oncelikYok: 0, acikAksiyon: 0, gecikenAksiyon: 0, ...ek });
const cevap: ProsesPanoCevabi = {
  apVarsayilan: false,
  satirlar: [
    satir(1, 'ORN-P-1042', { acikEmir: 2, pfmea: pfmea({ yuksekAcik: 1, acikAksiyon: 1, gecikenAksiyon: 1 }), nc: { program: 2, onaysiz: 1 } }),
    satir(2, 'ORN-P-2210', { pfmea: pfmea(), nc: { program: 1, onaysiz: 0 } }),
    satir(3, 'ORN-P-0877', { acikEmir: 1, rotaRevizyonu: null }),
  ],
};

const HALKALAR: ProsesPanoHalkalariCevabi = {
  parcalar: [{ malzemeNo: 1, halkalar: [
    { anahtar: 'cizim', durum: 'tamam', ozet: 'Rev C alındı' }, { anahtar: 'rota', durum: 'tamam', ozet: null }, { anahtar: 'nc', durum: 'eksik', ozet: '1 onaysız' },
    { anahtar: 'takim', durum: 'tamam', ozet: null }, { anahtar: 'baglama', durum: 'yok', ozet: null }, { anahtar: 'kurulum', durum: 'kaynak-yok', ozet: null },
    { anahtar: 'kontrol', durum: 'eksik', ozet: null }, { anahtar: 'ilk-parca', durum: 'gerekmez', ozet: null },
  ] }],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function Adres() {
  const { pathname, search } = useLocation();
  return <output aria-label="adres">{`${pathname}${search}`}</output>;
}

function cizdir(adres: string, govde: ProsesPanoCevabi = cevap) {
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = a.replace('/api', '');
    if (yol === '/proses/pano') return json(200, govde);
    if (yol === '/proses/pano/halkalar') return json(200, HALKALAR);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Pano = rotalar[0]!.ekran;
  return render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}>
        <Routes>
          <Route path="/proses" element={<Pano />} />
          <Route path="/proses/parca" element={<Adres />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Proses panosu süzgeçleri (3923-1, saf)', () => {
  it('açık emirde eksik: emri olup rotası, NC onayı ya da PFMEA eksik olan; arama kod ve adda', () => {
    expect(panoSuz(cevap.satirlar, 'emirde-eksik', '').map((s) => s.malzeme.kod)).toEqual(['ORN-P-1042', 'ORN-P-0877']);
    expect(panoSay(cevap.satirlar, 'yuksek-acik')).toBe(1);
    expect(panoSay(cevap.satirlar, 'pfmea-yok')).toBe(1);
    expect(panoSuz(cevap.satirlar, 'aksiyon-geciken', '').map((s) => s.malzeme.no)).toEqual([1]);
    expect(panoSuz(cevap.satirlar, 'hepsi', 'parça 2').map((s) => s.malzeme.no)).toEqual([2]);
  });
});

describe('Proses panosu (3923-1)', () => {
  it('parçalar PFMEA ve NC özetiyle listelenir; süzgeç sayılı; satır parça dosyasını açar', async () => {
    cizdir('/proses');
    const tablo = await screen.findByRole('table', { name: 'Proses panosu' });
    expect(within(tablo).getByText('ORN-P-1042')).toBeTruthy();
    expect(within(tablo).getByText('1 Yüksek açık')).toBeTruthy();
    expect(within(tablo).getByText('1 / 2 onaysız')).toBeTruthy();
    expect(within(tablo).getAllByText('1 aksiyon gecikti')).toHaveLength(1);
    expect(within(tablo).getByText('Yürürlükte yok')).toBeTruthy();
    expect(screen.queryByText(/varsayılan AP tablosuyla/)).toBeNull();
    const zincir = await within(tablo).findByRole('img', { name: /^Çizim: Tamam \(Rev C alındı\)/ });
    expect([...zincir.querySelectorAll('i')].map((i) => i.dataset['durum'])).toEqual(['tamam', 'tamam', 'eksik', 'tamam', 'yok', 'kaynak-yok', 'eksik', 'gerekmez']);
    expect(zincir.getAttribute('aria-label')).toContain('Bağlama: Yok');
    expect(zincir.parentElement?.textContent, 'renk tek ipucu değil: tamam / gereken').toBe('3/6');
    expect(screen.getByText('Zincir halkaları neyi gösterir?')).toBeTruthy();
    const ozet = screen.getByLabelText('Proses özeti');
    expect([...ozet.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['3', '2', '1', '1', '2']);
    fireEvent.click(within(tablo).getByText('ORN-P-2210'));
    expect((await screen.findByLabelText('adres')).textContent).toBe('/proses/parca?malzemeNo=2');
  });

  it('AP varsayılan tablodansa not görünür', async () => {
    cizdir('/proses', { ...cevap, apVarsayilan: true });
    await screen.findByRole('table', { name: 'Proses panosu' });
    expect(screen.getByText(/varsayılan AP tablosuyla/)).toBeTruthy();
  });

  it('eski parçalı adres parça dosyasına yönlenir', async () => {
    cizdir('/proses?malzemeNo=7');
    expect((await screen.findByLabelText('adres')).textContent).toBe('/proses/parca?malzemeNo=7');
  });
});
