import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikTeslim, TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { anahtarlar } from './anahtarlar.ts';
import { TakimhaneGenel } from './Ekranlar.tsx';
import { aparatSatiri, kartTeslimleri, sureMetni, teslimAlinir, teslimEdilir, uzunTeslim } from './envanter.ts';
import { satirDurumu, satirEylemi } from './kutuphane.ts';

const SIMDI = new Date('2026-12-01T12:00:00Z');
const takim = (t: Partial<TakimSatiri> = {}): TakimSatiri => ({
  kartKimlik: 1, kod: 'SF-ORN-00001', ad: 'ORN Freze 10', kategori: 'Kütüphane', sinif: 'freze', capMm: null, kesiciSayisi: 4, isoKodu: null, malzemeGruplari: [],
  yenidenBilenir: false, izleme: 'adet', rafKodu: null, konumlar: { raf: 4, tezgah: 2, kisi: 1, bileme: null, ara: null }, toplam: 7, kritikSeviye: null,
  kutuphaneKimligi: null, kartDurumu: 'aktif', gozler: [{ konumKimligi: 11, kod: 'ORN-TH-A1-03', adet: 4 }], omurYuzde: null, ...t,
});
const teslim = (t: Partial<AcikTeslim> = {}): AcikTeslim => ({
  konumKimligi: 21, kartKimlik: 1, kod: 'SF-ORN-00001', ad: 'ORN Freze 10', adet: 2, alan: 'ORN-CNC-02', alanTuru: 'istasyon', verildi: '2026-11-28T12:00:00Z', emirler: [], ...t,
});
const aparat = { kartKimlik: 50, kod: 'AP-ORN-0003', ad: 'ORN Mengene 125', konumlar: { raf: null, tezgah: 1, kisi: null, bileme: null, ara: null }, toplam: 1, ayrilan: 0, serbest: 0, bekleyenIade: 0, rafKodu: null };

function ac(islemler: string[], takimlar: TakimSatiri[], teslimler: AcikTeslim[], bekleyenIade = 0) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  istemci.setQueryData(anahtarlar.ozet, { kalem: 1, adet: 7, kritik: 0, sifir: 0, esiksiz: 1, konumlar: { raf: 4, tezgah: 3, kisi: 1, bileme: null, ara: null }, bekleyenIade, kategoriler: [] });
  istemci.setQueryData(anahtarlar.takimlar, { takimlar });
  istemci.setQueryData(anahtarlar.kutuphane, { ozelKalemler: [] });
  istemci.setQueryData(anahtarlar.aparat, { konumlar: aparat.konumlar, bekleyenIade: 0, satirlar: [aparat], karsilastirma: [] });
  istemci.setQueryData(anahtarlar.acikTeslimler, { teslimler });
  istemci.setQueryData([...anahtarlar.ozet, 'secenekler'], { kisiler: [{ id: 3, ad: 'ORN Kişi A' }], istasyonlar: [{ id: 4, ad: 'ORN-CNC-02' }], emirler: [] });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><TakimhaneGenel /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
function genisEkran(genis: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: genis, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
}
const satir = (ad: string) => within(screen.getByRole('table')).getAllByText(ad)[0]!.closest('tr')!;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Takımhane envanteri (4090)', () => {
  it('teslim et yalnız rafta adet ve aktif kartta; teslim al yalnız kişide ya da tezgâhta adet varken', () => {
    expect(teslimEdilir(takim())).toBe(true);
    expect(teslimEdilir(takim({ konumlar: { raf: 0, tezgah: 2, kisi: null, bileme: null, ara: null } }))).toBe(false);
    expect(teslimEdilir(takim({ kartDurumu: 'onayda' }))).toBe(false);
    expect(teslimAlinir(takim())).toBe(true);
    expect(teslimAlinir(takim({ konumlar: { raf: 4, tezgah: null, kisi: 0, bileme: 1, ara: null } }))).toBe(false);
  });

  it('ne zamandır: dakika, saat, gün; bilinmeyen zaman uydurulmaz; 3 gün ve üstü uzun teslimdir', () => {
    expect(sureMetni('2026-12-01T11:59:40Z', SIMDI)).toBe('az önce');
    expect(sureMetni('2026-12-01T11:15:00Z', SIMDI)).toBe('45 dakikadır');
    expect(sureMetni('2026-12-01T07:00:00Z', SIMDI)).toBe('5 saattir');
    expect(sureMetni('2026-11-28T12:00:00Z', SIMDI)).toBe('3 gündür');
    expect(sureMetni(null, SIMDI)).toBeNull();
    expect(uzunTeslim('2026-11-28T12:00:00Z', SIMDI)).toBe(true);
    expect(uzunTeslim('2026-11-29T12:00:01Z', SIMDI)).toBe(false);
    expect(uzunTeslim(null, SIMDI)).toBe(false);
  });

  it('kartın teslimleri en eskisi önce gelir', () => {
    const l = [teslim({ konumKimligi: 1, verildi: '2026-11-30T10:00:00Z' }), teslim({ konumKimligi: 2, verildi: '2026-11-20T10:00:00Z' }), teslim({ konumKimligi: 3, kartKimlik: 9 })];
    expect(kartTeslimleri(l, 1).map((t) => t.konumKimligi)).toEqual([2, 1]);
  });

  it('aparat listede kendi rafında; kütüphaneye bağlanacak sayılmaz, açılış ve sayım düğmesi çıkmaz', () => {
    const s = aparatSatiri(takim({ kartKimlik: 50, kategori: 'Aparat', gozler: [] }));
    expect(s.raf).toBe('Aparat');
    expect(satirDurumu(s)).not.toBe('baglanacak');
    expect(satirEylemi(s)).toBeNull();
  });

  it('satırda teslim et ve teslim al yalnız yetkiyle ve yapılabilen işte görünür; aparat da listede', () => {
    genisEkran(true);
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim(), takim({ kartKimlik: 2, kod: 'SF-ORN-00002', ad: 'ORN Matkap 8', konumlar: { raf: 3, tezgah: null, kisi: null, bileme: null, ara: null } })], [teslim()]);
    expect(within(satir('ORN Freze 10')).getByRole('button', { name: 'Teslim et' })).toBeTruthy();
    expect(within(satir('ORN Freze 10')).getByRole('button', { name: 'Teslim al' })).toBeTruthy();
    expect(within(satir('ORN Matkap 8')).queryByRole('button', { name: 'Teslim al' })).toBeNull();
    expect(within(satir('ORN Mengene 125')).getByRole('button', { name: 'Teslim al' })).toBeTruthy();
    expect(within(satir('ORN Mengene 125')).queryByRole('button', { name: 'Teslim et' })).toBeNull();
    cleanup();
    ac(['sayfa.takimhane'], [takim()], [teslim()]);
    expect(within(satir('ORN Freze 10')).queryByRole('button', { name: /Teslim/ })).toBeNull();
  });

  it('tabloda satır eylemi sağa sabit simge düğmedir: tablo kaysa da ayrıntı açıkken de görünür', () => {
    genisEkran(true);
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim()], [teslim()]);
    const dugme = within(satir('ORN Freze 10')).getByRole('button', { name: 'Teslim et' });
    expect(dugme.textContent?.trim()).toBe('');
    expect(dugme.getAttribute('title')).toBe('Teslim et');
    expect(dugme.closest('td')!.classList.contains('tc-tablo-sabit-sag')).toBe(true);
    expect(within(screen.getByRole('table')).getByRole('columnheader', { name: 'Raf gözü' })).toBeTruthy();
  });

  it('tablette (1024 altı) raf gözü, bilemede ve ömür gizlenir; tezgâh ve kişi "Dışarıda"da, durum kalemin altında; eylem sütunu kalır', () => {
    genisEkran(false);
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim()], [teslim()]);
    const tablo = screen.getByRole('table');
    for (const ad of ['Raf gözü', 'Tezgâhta', 'Kişide', 'Bilemede', 'Ömür', 'Durum']) expect(within(tablo).queryByRole('columnheader', { name: ad })).toBeNull();
    expect(within(tablo).getByRole('columnheader', { name: 'Rafta' })).toBeTruthy();
    const basliklar = within(tablo).getAllByRole('columnheader').map((b) => b.textContent);
    expect(satir('ORN Freze 10').querySelectorAll('td')[basliklar.indexOf('Dışarıda')]!.textContent).toBe('3');
    expect(satir('ORN Freze 10').querySelectorAll('td')[basliklar.indexOf('Kalem')]!.querySelector('.tc-rozet')).not.toBeNull();
    expect(within(satir('ORN Freze 10')).getByRole('button', { name: 'Teslim et' })).toBeTruthy();
  });

  it('masaüstünde seçilen satırın ayrıntısı sağda: nerede, ne zamandır, uzun teslim işaretli', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SIMDI);
    genisEkran(true);
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim()], [teslim(), teslim({ konumKimligi: 22, adet: 1, alan: 'ORN Kişi A', alanTuru: 'kisi', verildi: '2026-12-01T07:00:00Z' })]);
    fireEvent.click(within(satir('ORN Freze 10')).getAllByText('ORN Freze 10')[0]!);
    const yan = screen.getByRole('complementary', { name: 'Takım ayrıntısı' });
    const liste = within(yan).getByRole('list', { name: 'Nerede, ne zamandır' });
    const ogeler = within(liste).getAllByRole('listitem');
    expect(ogeler.map((o) => o.textContent)).toEqual([
      expect.stringMatching(/ORN-CNC-02.*Tezgâhta · 2 adet · 3 gündür/), expect.stringMatching(/ORN Kişi A.*Kişide · 1 adet · 5 saattir/), expect.stringMatching(/ORN-TH-A1-03.*Rafta · 4 adet/),
    ]);
    expect(ogeler[0]!.hasAttribute('data-uzun')).toBe(true);
    expect(ogeler[1]!.hasAttribute('data-uzun')).toBe(false);
    expect(within(yan).getByRole('button', { name: 'Teslim et' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('tek açık teslimde satırdaki Teslim al iade penceresini doğrudan açar; birden çoksa ayrıntı açılır', () => {
    genisEkran(true);
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim()], [teslim()]);
    fireEvent.click(within(satir('ORN Freze 10')).getByRole('button', { name: 'Teslim al' }));
    expect(within(screen.getByRole('dialog')).getByText(/ORN-CNC-02 üzerinde 2 adet/)).toBeTruthy();
    cleanup();
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim()], [teslim(), teslim({ konumKimligi: 22, alan: 'ORN Kişi A', alanTuru: 'kisi' })]);
    fireEvent.click(within(satir('ORN Freze 10')).getByRole('button', { name: 'Teslim al' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(screen.getByRole('complementary', { name: 'Takım ayrıntısı' })).getAllByRole('button', { name: 'Teslim al' })).toHaveLength(2);
  });

  it('satırdaki Teslim et takım seçili çıkış formunu açar', () => {
    genisEkran(true);
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim()], []);
    fireEvent.click(within(satir('ORN Freze 10')).getByRole('button', { name: 'Teslim et' }));
    const p = screen.getByRole('dialog', { name: 'Teslim et' });
    expect(within(p).getAllByText(/ORN Freze 10/).length).toBeGreaterThan(0);
    expect(within(p).getByLabelText('Alan (kişi ya da istasyon)')).toBeTruthy();
  });

  // 4090-2: Çıkış ve iade, açılış ve sayım ayrı sayfa değil; Envanter'de pencere açılır, sayfa değişmez.
  it('"Çıkış yap" bütün takım ve aparatlarla çıkış formunu bu sayfada açar; yetkisizde düğme yok', () => {
    genisEkran(true);
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim()], []);
    fireEvent.click(screen.getByRole('button', { name: /Çıkış yap/ }));
    const p = screen.getByRole('dialog', { name: 'Teslim et' });
    expect(within(p).getByLabelText('Alan (kişi ya da istasyon)')).toBeTruthy();
    cleanup();
    ac(['sayfa.takimhane'], [takim()], []);
    expect(screen.queryByRole('button', { name: /Çıkış yap/ })).toBeNull();
  });

  it('bekleyen iade çipi teslimdekiler listesini bu sayfada açar; listeden iade penceresi açılır', () => {
    genisEkran(true);
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim()], [teslim()], 1);
    fireEvent.click(screen.getByRole('button', { name: '1 bekleyen iade' }));
    const liste = screen.getByRole('dialog', { name: 'Teslimdekiler' });
    fireEvent.click(within(liste).getAllByRole('button', { name: /İade/ })[0]!);
    expect(screen.queryByRole('dialog', { name: 'Teslimdekiler' })).toBeNull();
    expect(screen.getByRole('dialog', { name: /İade/ })).toBeTruthy();
  });

  it('Excel\'den açılış ve sayım Envanter\'de pencerede açılır, yalnız stok girişi yetkisinde', () => {
    genisEkran(true);
    ac(['sayfa.takimhane', 'stok.giris'], [takim()], []);
    fireEvent.click(screen.getByRole('button', { name: /Excel'den giriş/ }));
    expect(within(screen.getByRole('dialog', { name: "Excel'den açılış ve sayım" })).getByRole('button', { name: 'Şablonu indir' })).toBeTruthy();
    cleanup();
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim()], []);
    expect(screen.queryByRole('button', { name: /Excel'den giriş/ })).toBeNull();
  });
});
