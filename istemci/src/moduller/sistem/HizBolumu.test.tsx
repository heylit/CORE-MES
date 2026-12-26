import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { HizOlcusu, HizSatiri, PerformansAyrintisi, PerformansCevabi, PerformansTuru } from '#paylasilan/sozlesme/performans.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import type { Kullanici } from '../../ortak/veri/oturum.ts';
import { HizBolumu } from './HizBolumu.tsx';
import { farkMetni, sureYaz, yavaslamaOzeti } from './hiz-yorumu.ts';

const SIMDI = Date.parse('2099-10-14T10:00:00.000Z');
const T = new Date(SIMDI - 3_600_000).toISOString();
const olcu = (sureMs: number | null, o: Partial<HizOlcusu> = {}): HizOlcusu => ({ sayi: 100, sureMs, ortalamaMs: null, sorguIstekBasina: null, hata: 0, terk: 0, ...o });
const ekran = (yol: string, fark: HizSatiri['fark'], bu: number | null, onceki: number | null): HizSatiri => ({ yontem: null, yol, fark, bu: olcu(bu), onceki: onceki === null ? null : olcu(onceki) });
const uc = (yol: string, fark: HizSatiri['fark'], bu: number, onceki: number): HizSatiri => ({
  yontem: 'GET', yol, fark, bu: olcu(bu, { ortalamaMs: 40, sorguIstekBasina: 3.5, terk: null }), onceki: olcu(onceki, { terk: null }),
});
const surum = (commit: string, yayin: string | null) => ({ commit, yayin, ilkOlcum: T, sonOlcum: T });
const cevap = (satirlar: HizSatiri[], o: Partial<PerformansCevabi> = {}): PerformansCevabi => ({ calisan: surum('abcdef1234', '2099.10.14-1'), onceki: surum('1234567890', null), satirlar, ...o });
const EKRANLAR = cevap([ekran('/plan', 'yavas', 1900, 900), ekran('/uretim-emirleri/:id', 'hizli', 420, 700), ekran('/stok', 'az', 380, null)]);
const AYRINTI: PerformansAyrintisi = {
  gunler: [{ gun: '2099-10-13', olcu: olcu(null, { sayi: 0 }) }, { gun: '2099-10-14', olcu: olcu(1900) }], surumler: [{ ...surum('abcdef1234', '2099.10.14-1'), olcu: olcu(1900, { hata: 2 }) }],
};

function ac(tur: PerformansTuru, govde: PerformansCevabi, islemler: Islem[] = ['saglik.ayrinti-oku']): string[] {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    istekler.push(a.replace('/api', ''));
    return new Response(JSON.stringify(a.includes('/ayrinti') ? AYRINTI : govde), { status: 200 });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler });
  render(<QueryClientProvider client={istemci}><MemoryRouter><HizBolumu tur={tur} simdi={SIMDI} /></MemoryRouter></QueryClientProvider>);
  return istekler;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Hız listesi', () => {
  it('ekranı adıyla, farkıyla ve iki sürümün süresiyle gösterir; ölçü yoksa sıfır yazmaz', async () => {
    ac('ekran', EKRANLAR);
    const tablo = await screen.findByRole('table', { name: 'Ekranların hızı' });
    const satirlar = within(tablo).getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(satirlar[0]).toMatch(/\/plan.*2,1 kat yavaş.*1,9 sn.*900 ms.*100/);
    expect(satirlar[1]).toMatch(/%40 hızlandı.*420 ms.*700 ms/);
    expect(satirlar[2]).toMatch(/Örnek az.*380 ms.*—/);
    expect(screen.getByText('2099.10.14-1')).toBeTruthy();
    expect(screen.getByText('1234567')).toBeTruthy();
  });

  it('arama ada da yola da bakar; süzgeç yalnız yavaşlayanı bırakır', async () => {
    ac('ekran', EKRANLAR);
    const tablo = await screen.findByRole('table', { name: 'Ekranların hızı' });
    const sayi = () => within(tablo).getAllByRole('row').length - 1;
    fireEvent.change(screen.getByPlaceholderText('Ekran ara'), { target: { value: 'uretim-emirleri' } });
    expect(sayi()).toBe(1);
    expect(within(tablo).getByText('/uretim-emirleri/:id')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Ekran ara'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Yavaşlayan 1'));
    expect(sayi()).toBe(1);
    expect(within(tablo).getByText('2,1 kat yavaş')).toBeTruthy();
  });

  it('uç satırı yöntemiyle yazılır; basınca o ucun günleri ve sürümleri istenir', async () => {
    const istekler = ac('uc', cevap([uc('/api/plan/kokpit', 'yavas', 1200, 300)]));
    fireEvent.click(await screen.findByText('GET /api/plan/kokpit'));
    const pencere = await screen.findByRole('dialog');
    expect(await within(pencere).findByRole('table', { name: 'Son sürümler' })).toBeTruthy();
    expect(within(pencere).getByText('İstek başına sorgu').nextElementSibling?.textContent).toBe('3,5');
    // Ölçüsüz gün sıfır değil, boşluktur.
    expect(within(within(pencere).getByRole('table', { name: 'Son 14 gün' })).getByText('ölçülmedi')).toBeTruthy();
    expect(istekler).toEqual(['/saglik/performans?tur=uc', '/saglik/performans/ayrinti?tur=uc&yontem=GET&yol=%2Fapi%2Fplan%2Fkokpit']);
  });

  it('saniyeyi aşan süre grafikte saniyeyle yazılır', async () => {
    ac('uc', cevap([uc('/api/plan/kokpit', 'yavas', 1900, 300)]));
    fireEvent.click(await screen.findByText('GET /api/plan/kokpit'));
    expect(within(await screen.findByRole('table', { name: 'Son 14 gün' })).getByText('1,9 sn')).toBeTruthy();
  });

  it('önceki sürüm ya da ölçü yoksa bunu söyler', async () => {
    ac('ekran', cevap([ekran('/plan', 'yeni', 900, null)], { onceki: null }));
    expect(await screen.findByText(/Karşılaştırılacak önceki sürüm yok/)).toBeTruthy();
    cleanup();
    ac('ekran', { calisan: null, onceki: null, satirlar: [] });
    expect(await screen.findByText('Bu sürümde henüz ölçü yok')).toBeTruthy();
  });

  it('elliden çok kayıt sayfalanır', async () => {
    ac('uc', cevap(Array.from({ length: 60 }, (_, i) => uc(`/api/ornek-${String(i)}`, 'ayni', 100, 100))));
    expect(within(await screen.findByRole('table', { name: 'Uçların hızı' })).getAllByRole('row')).toHaveLength(51);
  });
});

describe('Hız metinleri', () => {
  it('süre ve fark okunur yazılır; sıfırdan yavaşlayana kat uydurulmaz', () => {
    expect([sureYaz(999), sureYaz(1000), sureYaz(null)]).toEqual(['999 ms', '1,0 sn', '—']);
    expect(farkMetni({ fark: 'yavas', bu: olcu(400), onceki: olcu(0) })).toBe('Yavaşladı');
    expect(farkMetni({ fark: 'yavas', bu: olcu(9000), onceki: olcu(900) })).toBe('10 kat yavaş');
  });

  it('özet ekran ve ucu birlikte sayar; ekran yoksa uçlara götürür, yavaşlayan yoksa null', () => {
    const yavasUc = cevap([uc('/api/a', 'yavas', 1200, 300), uc('/api/b', 'yavas', 900, 300), uc('/api/c', 'ayni', 9000, 9000)]);
    expect(yavaslamaOzeti({ ekran: EKRANLAR, uc: yavasUc })).toMatchObject({ baslik: 'Bu sürümde 1 ekran, 2 uç yavaşladı', yol: '/sistem/performans' });
    expect(yavaslamaOzeti({ ekran: cevap([]), uc: yavasUc })).toEqual({
      baslik: 'Bu sürümde 2 uç yavaşladı', ne: 'En çok bekleten: GET /api/a, önceki sürümde 300 ms, şimdi 1,2 sn.', yol: '/sistem/performans/uclar',
    });
    expect(yavaslamaOzeti({ ekran: cevap([]), uc: cevap([]) })).toBeNull();
  });
});
