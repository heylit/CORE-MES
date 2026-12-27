import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ORNEK_SOP as cevap } from './sop-fikstur.ts';
import { SopSayfasi, type TalimatYazici } from './SopSayfasi.tsx';

const islemler = vi.hoisted(() => ({ liste: ['proses.oku'] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(govde: unknown = cevap) {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol.startsWith('/malzemeler/secim-ara')) {
      return json(200, { sonuclar: [{ id: 7, kod: 'ORN-PRC-1042', ad: 'Gövde flanşı', aktif: true, ust: null }], dahaVar: false });
    }
    if (yol.startsWith('/proses/sop?')) return json(200, typeof govde === 'function' ? (govde as (yol: string) => unknown)(yol) : govde);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return yollar;
}

function Adres() {
  const { pathname, search } = useLocation();
  return <output aria-label="adres">{pathname + search}</output>;
}

// Talimat düzenleyicisini sayfayı kaydeden Reçete ve Rota verir (4209 A); burada yerine geçen sahte düzenleyici yalnız çağrıyı gösterir.
const yazici: TalimatYazici = ({ malzemeNo, opNo, kapat }) => (
  <div role="group" aria-label="düzenleyici">{`${String(malzemeNo)}/${String(opNo)}`}<button type="button" onClick={kapat}>Bitir</button></div>
);

function cizdir(adres = '/proses/sop', talimatYazici: TalimatYazici | null = yazici, ek: ReactNode = null) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <Routes><Route path="*" element={<><SopSayfasi talimatYazici={talimatYazici ?? undefined} /><Adres />{ek}</>} /></Routes>
        </BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const operasyonlar = () => within(screen.getByRole('list', { name: 'Operasyonlar' })).getAllByRole('button');
const ayrinti = (op: number) => screen.getByRole('region', { name: `Op ${String(op)} talimatı` });

beforeEach(() => { islemler.liste = ['proses.oku']; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Parça SOP sayfası (3957 1 b)', () => {
  it('parça seçilmeden sunucuya gitmez ve seçim ister', () => {
    const yollar = sunucuKur();
    cizdir();
    expect(screen.getByText("SOP'yi görmek için parça seçin.")).toBeTruthy();
    expect(yollar.some((y) => y.startsWith('/proses/sop'))).toBe(false);
  });

  it('seçilen parçanın operasyonlarını sırayla, talimat durumu ve SOP kaynağıyla; ilk operasyonun adımlarını gösterir', async () => {
    const yollar = sunucuKur();
    cizdir();
    fireEvent.click(screen.getByRole('button', { name: 'Parça' }));
    fireEvent.click(await screen.findByRole('option', { name: /ORN-PRC-1042/ }));
    await screen.findByRole('list', { name: 'Operasyonlar' });
    expect(yollar).toContain('/proses/sop?malzemeNo=7');
    expect(operasyonlar().map((b) => b.textContent)).toEqual([
      '10TornaTalimat v1Varsayılan SOP (TS-ORN)',
      '20FrezeŞablondanVarsayılan SOP, emre gelir (TS-ORN)',
      '30TesviyeTalimat v1Parçaya özel',
      '40PaketTalimat yokSOP yok',
    ]);
    expect(screen.getByText('1 operasyonda talimat yok')).toBeTruthy();
    expect(operasyonlar()[0]!.getAttribute('aria-pressed')).toBe('true');
    const adimlar = within(ayrinti(10)).getAllByRole('listitem');
    expect(adimlar.map((a) => a.textContent)).toEqual(['1Programı doğrulaOnayZorunluORN program', '2Parçayı bağla']);
    expect(within(ayrinti(10)).getByText('Operatör bunu görür: yeni açılan emrin terminaline gelir.')).toBeTruthy();
  });

  it('operasyona dokununca talimatı açılır ve seçim adrese yazılır; emre gelen şablon, taslak ve boş talimat söylenir', async () => {
    sunucuKur();
    cizdir('/proses/sop?malzemeNo=7');
    await screen.findByRole('list', { name: 'Operasyonlar' });
    fireEvent.click(operasyonlar()[1]!);
    expect(screen.getByRole('status', { name: 'adres' }).textContent).toBe('/proses/sop?malzemeNo=7&op=20');
    expect(within(ayrinti(20)).getByText('Taslak v1')).toBeTruthy();
    expect(within(ayrinti(20)).getByText('Operatör bunu görür: yeni açılan emrin terminaline gelir. Taslağı yayınlanana kadar görmez.')).toBeTruthy();
    expect(within(ayrinti(20)).getByText(/emre varsayılan SOP'un adımları kopyalanır/)).toBeTruthy();
    expect(within(ayrinti(20)).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(operasyonlar()[3]!);
    expect(within(ayrinti(40)).getByText(/Operatöre gidecek talimat yok/)).toBeTruthy();
    expect(within(ayrinti(40)).queryByText(/Operatör bunu görür/)).toBeNull();
    fireEvent.click(within(ayrinti(40)).getByRole('button', { name: 'Operasyonlar' }));
    expect(screen.getByRole('status', { name: 'adres' }).textContent).toBe('/proses/sop?malzemeNo=7');
  });

  it('talimat yazamayan düzenleme düğmesini görmez; yazabilen talimatı SOP\'ta yerinde açar (4209 A), Reçete ve Rota\'ya gitmez', async () => {
    sunucuKur();
    cizdir('/proses/sop?malzemeNo=7&op=40');
    await screen.findByRole('list', { name: 'Operasyonlar' });
    expect(within(ayrinti(40)).queryByRole('button', { name: /Talimat yaz|Talimatı düzenle/ })).toBeNull();
    cleanup();
    islemler.liste = ['proses.oku', 'rota.talimat-yaz'];
    const yollar = sunucuKur();
    cizdir('/proses/sop?malzemeNo=7&op=40');
    await screen.findByRole('list', { name: 'Operasyonlar' });
    expect(within(ayrinti(40)).queryByRole('link')).toBeNull();
    fireEvent.click(within(ayrinti(40)).getByRole('button', { name: 'Talimat yaz' }));
    expect(within(ayrinti(40)).getByRole('group', { name: 'düzenleyici' }).textContent).toBe('7/40Bitir');
    expect(within(ayrinti(40)).getByText('Operatör taslağı görmez; yayınlanınca yeni açılan emrin terminaline gelir.')).toBeTruthy();
    expect(within(ayrinti(40)).queryByText(/Operatöre gidecek talimat yok/)).toBeNull();
    fireEvent.click(within(ayrinti(40)).getByRole('button', { name: 'Bitir' }));
    expect(within(ayrinti(40)).getByRole('button', { name: 'Talimat yaz' })).toBeTruthy();
    await vi.waitFor(() => { expect(yollar.filter((y) => y.startsWith('/proses/sop?'))).toHaveLength(2); });
    fireEvent.click(operasyonlar()[0]!);
    expect(within(ayrinti(10)).getByRole('button', { name: 'Talimatı düzenle' })).toBeTruthy();
    fireEvent.click(operasyonlar()[1]!);
    expect(within(ayrinti(20)).getByRole('button', { name: 'Talimatı düzenle' })).toBeTruthy();
  });

  it('başka operasyona geçince düzenleme kapanır; düzenleyici verilmeyen sayfada düğme yoktur', async () => {
    islemler.liste = ['proses.oku', 'rota.talimat-yaz'];
    sunucuKur();
    cizdir('/proses/sop?malzemeNo=7&op=10');
    await screen.findByRole('list', { name: 'Operasyonlar' });
    fireEvent.click(within(ayrinti(10)).getByRole('button', { name: 'Talimatı düzenle' }));
    fireEvent.click(operasyonlar()[2]!);
    expect(within(ayrinti(30)).queryByRole('group', { name: 'düzenleyici' })).toBeNull();
    cleanup();
    cizdir('/proses/sop?malzemeNo=7&op=10', null);
    await screen.findByRole('list', { name: 'Operasyonlar' });
    expect(within(ayrinti(10)).queryByRole('button', { name: 'Talimatı düzenle' })).toBeNull();
  });

  it('düzenlerken aynı operasyonlu başka parçaya geçince düzenleme kapanır, yazılan öteki parçaya kalmaz (5295)', async () => {
    islemler.liste = ['proses.oku', 'rota.talimat-yaz'];
    sunucuKur((yol: string) => (yol.endsWith('=8') ? { ...cevap, malzeme: { ...cevap.malzeme, no: 8, kod: 'ORN-PRC-2084' } } : cevap));
    function YazanDuzenleyici() {
      const [adim, adimYaz] = useState('');
      return <input aria-label="Adım" value={adim} onChange={(o) => { adimYaz(o.target.value); }} />;
    }
    cizdir('/proses/sop?malzemeNo=8&op=10', () => <YazanDuzenleyici />, (
      <><Link to="/proses/sop?malzemeNo=7&op=10">birinci parça</Link><Link to="/proses/sop?malzemeNo=8&op=10">ikinci parça</Link></>
    ));
    await screen.findByRole('heading', { name: /ORN-PRC-2084/ });
    fireEvent.click(screen.getByRole('link', { name: 'birinci parça' }));
    await screen.findByRole('heading', { name: /ORN-PRC-1042/ });
    fireEvent.click(within(ayrinti(10)).getByRole('button', { name: 'Talimatı düzenle' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Adım' }), { target: { value: 'birinci parçanın adımı' } });
    fireEvent.click(screen.getByRole('link', { name: 'ikinci parça' }));
    await screen.findByRole('heading', { name: /ORN-PRC-2084/ });
    expect(screen.queryByDisplayValue('birinci parçanın adımı')).toBeNull();
    expect(within(ayrinti(10)).getByRole('button', { name: 'Talimatı düzenle' })).toBeTruthy();
  });

  it('fason operasyonda talimat yokluğu eksik sayılmaz', async () => {
    const fason = { ...cevap.operasyonlar[3]!, opNo: 50, ad: 'Isıl işlem', fason: true };
    sunucuKur({ ...cevap, operasyonlar: [...cevap.operasyonlar, fason] });
    cizdir('/proses/sop?malzemeNo=7');
    await screen.findByRole('list', { name: 'Operasyonlar' });
    expect(operasyonlar()[4]!.textContent).toBe('50Isıl işlem FasonFasondaSOP yok');
    expect(screen.getByText('1 operasyonda talimat yok')).toBeTruthy();
  });

  it('yürürlükte rotası olmayan parçada operasyon listesi yerine nedenini söyler', async () => {
    sunucuKur({ ...cevap, rota: null, operasyonlar: [] });
    cizdir('/proses/sop?malzemeNo=7');
    expect(await screen.findByText(/Parçanın yürürlükte rotası yok/)).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Operasyonlar' })).toBeNull();
  });
});
