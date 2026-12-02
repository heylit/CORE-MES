import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ORNEK_SOP as cevap } from './sop-fikstur.ts';
import { SopSayfasi } from './SopSayfasi.tsx';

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
    if (yol.startsWith('/proses/sop?')) return json(200, govde);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return yollar;
}

function Adres() {
  const { pathname, search } = useLocation();
  return <output aria-label="adres">{pathname + search}</output>;
}

function cizdir(adres = '/proses/sop') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <Routes><Route path="*" element={<><SopSayfasi /><Adres /></>} /></Routes>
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
  });

  it('operasyona dokununca talimatı açılır ve seçim adrese yazılır; emre gelen şablon, taslak ve boş talimat söylenir', async () => {
    sunucuKur();
    cizdir('/proses/sop?malzemeNo=7');
    await screen.findByRole('list', { name: 'Operasyonlar' });
    fireEvent.click(operasyonlar()[1]!);
    expect(screen.getByRole('status', { name: 'adres' }).textContent).toBe('/proses/sop?malzemeNo=7&op=20');
    expect(within(ayrinti(20)).getByText('Taslak v1')).toBeTruthy();
    expect(within(ayrinti(20)).getByText(/emre varsayılan SOP'un adımları kopyalanır/)).toBeTruthy();
    expect(within(ayrinti(20)).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(operasyonlar()[3]!);
    expect(within(ayrinti(40)).getByText(/Operatöre gidecek talimat yok/)).toBeTruthy();
    fireEvent.click(within(ayrinti(40)).getByRole('button', { name: 'Operasyonlar' }));
    expect(screen.getByRole('status', { name: 'adres' }).textContent).toBe('/proses/sop?malzemeNo=7');
  });

  it('talimata geçiş yalnız talimat yazabilene: Reçete ve Rota ürünle açılır', async () => {
    sunucuKur();
    cizdir('/proses/sop?malzemeNo=7&op=40');
    await screen.findByRole('list', { name: 'Operasyonlar' });
    expect(within(ayrinti(40)).queryByRole('link')).toBeNull();
    cleanup();
    islemler.liste = ['proses.oku', 'rota.talimat-yaz'];
    cizdir('/proses/sop?malzemeNo=7&op=40');
    await screen.findByRole('list', { name: 'Operasyonlar' });
    expect(within(ayrinti(40)).getByRole('link', { name: 'Talimat yaz' }).getAttribute('href')).toBe('/recete-rota/schema?urun=7');
    fireEvent.click(operasyonlar()[0]!);
    expect(within(ayrinti(10)).getByRole('link', { name: 'Talimatı düzenle' }).getAttribute('href')).toBe('/recete-rota/schema?urun=7');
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
