import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ORNEK_PARCA as cevap } from './fikstur.ts';
import { ParcaDosyasi } from './ParcaDosyasi.tsx';

const islemler = vi.hoisted(() => ({ liste: ['proses.oku'] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur() {
  const yollar: string[] = [];
  const govdeler: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol.startsWith('/proses/nc-programlari/')) { govdeler.push(JSON.parse(String(istek?.body))); return json(200, { id: 41, surum: 5 }); }
    if (yol.startsWith('/malzemeler/secim-ara')) {
      return json(200, { sonuclar: [{ id: 7, kod: 'ORN-PRC-1042', ad: 'Gövde flanşı', aktif: true, ust: null }], dahaVar: false });
    }
    if (yol.startsWith('/proses/parca?')) return json(200, cevap);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return Object.assign(yollar, { govdeler });
}

function cizdir(adres = '/proses') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={istemci}><BildirimSaglayici><ParcaDosyasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => { islemler.liste = ['proses.oku']; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Proses parça dosyası (3290)', () => {
  it('Akış (3848-6): operasyonlar sırayla kutu; tezgah, oluşturulan ve kontrol edilen karakteristik, talimat ve numune planı', async () => {
    sunucuKur();
    cizdir('/proses?malzemeNo=7');
    fireEvent.click(await screen.findByRole('tab', { name: /Akış/ }));
    const akis = screen.getByRole('list', { name: 'Proses akış şeması' });
    const kutular = within(akis).getAllByRole('listitem');
    expect(kutular.map((k) => k.querySelector('.tc-proses-akis-baslik')?.textContent)).toEqual(['OP 10Torna', 'OP 20Freze']);
    expect(kutular[0]!.textContent).toContain('ORN-T1');
    expect(kutular[0]!.textContent).toMatch(/Oluşturur3.*Kontrol eder2/);
    expect(kutular[0]!.textContent).toContain('Numune planı var');
    expect(kutular[1]!.textContent).toContain('Tezgah atanmamış');
    expect(kutular[1]!.textContent).toMatch(/Oluşturur0.*Kontrol eder1/);
    expect(kutular[1]!.textContent).toContain('Numune planı yok');
  });
  it('parça seçilmeden sunucuya gitmez ve seçim ister', () => {
    const yollar = sunucuKur();
    cizdir();
    expect(screen.getByText('Proses zincirini görmek için parça seçin.')).toBeTruthy();
    expect(yollar.some((y) => y.startsWith('/proses'))).toBe(false);
  });

  it('seçilen parçanın zincirini sırayla, durumunu ve sahibine bağlantıyı; operasyonları talimat ve numune planıyla gösterir', async () => {
    const yollar = sunucuKur();
    cizdir();
    fireEvent.click(screen.getByRole('button', { name: 'Parça' }));
    fireEvent.click(await screen.findByRole('option', { name: /ORN-PRC-1042/ }));
    const zincir = await screen.findByRole('list', { name: 'Proses zinciri' });
    const halkalar = within(zincir).getAllByRole('listitem');
    expect(halkalar.map((h) => h.textContent?.split(/Tamam|Eksik|Yok|Kaynak yok|Henüz gerekmez/)[0])).toEqual([
      'Çizim', 'Rota', 'NC program', 'Takım listesi', 'Bağlama, aparat', 'Kurulum sayfası', 'Kontrol planı', 'İlk parça',
    ]);
    expect(within(halkalar[6]!).getByText('Eksik')).toBeTruthy();
    expect(within(halkalar[2]!).getByText('Eksik')).toBeTruthy();
    expect(within(halkalar[5]!).getByText('Kaynak yok')).toBeTruthy();
    expect(within(halkalar[0]!).getByRole('link', { name: 'Kalite Merkezi' }).getAttribute('href')).toBe('/kalite-merkezi/parcalar');
    expect(within(halkalar[2]!).queryByRole('link')).toBeNull();
    expect(screen.getByText('2 halka eksik')).toBeTruthy();
    expect(yollar).toContain('/proses/parca?malzemeNo=7');
    fireEvent.click(screen.getByRole('tab', { name: /Operasyonlar/ }));
    const tablo = screen.getByRole('table', { name: 'Operasyonlar' });
    expect(within(tablo).getByText('Freze')).toBeTruthy();
    expect(within(tablo).getByText('ORN-T1')).toBeTruthy();
    expect(within(tablo).getByText('6,5 dk / 7,2 dk (4)')).toBeTruthy();
    expect(within(tablo).getByText('11 dk / —')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'ORN-PRC-1042 · Gövde flanşı' })).toBeTruthy();
  });

  it('adresteki parçayı seçmeden açar (?malzemeNo=); başlıkta parça kodu', async () => {
    const yollar = sunucuKur();
    cizdir('/proses?malzemeNo=7');
    expect(await screen.findByRole('heading', { name: 'ORN-PRC-1042 · Gövde flanşı' })).toBeTruthy();
    expect(yollar).toContain('/proses/parca?malzemeNo=7');
    expect(screen.getByRole('list', { name: 'Proses zinciri' })).toBeTruthy();
  });

  it('teknik resim revizyonu seçilince adrese ve sunucu isteğine yazılır; sekme korunur', async () => {
    const yollar = sunucuKur();
    cizdir('/proses?malzemeNo=7');
    fireEvent.click(await screen.findByRole('tab', { name: /Operasyonlar/ }));
    const grup = screen.getByRole('group', { name: 'Teknik resim revizyonu' });
    expect(within(grup).getByRole('button', { name: /Rev C/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(grup).getByRole('button', { name: /Rev B/ }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/parca?malzemeNo=7&rev=B'); });
    expect((await screen.findByRole('tab', { name: /Operasyonlar/ })).getAttribute('aria-selected')).toBe('true');
  });

  it('NC/CAM sekmesi kendi sayfasına seçili revizyonla bağlanır (3923-5)', async () => {
    sunucuKur();
    cizdir('/proses?malzemeNo=7');
    fireEvent.click(await screen.findByRole('tab', { name: /NC\/CAM/ }));
    expect(screen.getByText(/Bu revizyonda 1 program var/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /NC\/CAM sayfasında aç/ }).getAttribute('href')).toBe('/proses/nc?malzemeNo=7&rev=C');
    expect(screen.queryByRole('region', { name: 'ORN-1042-OP20 programı' })).toBeNull();
  });
});
