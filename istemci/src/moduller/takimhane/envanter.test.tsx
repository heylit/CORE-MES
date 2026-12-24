import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { AcikTeslim, TakimHareketi, TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { anahtarlar } from './anahtarlar.ts';
import { TakimhaneGenel } from './Ekranlar.tsx';
import { aparatSatiri, kartTeslimleri, sureMetni, teslimAlinir, teslimEdilir, uzunTeslim } from './envanter.ts';
import { gozGelisi, hareketOlayi, iadeMetni } from './gecmis.ts';
import { satirDurumu, satirEylemi, suz } from './kutuphane.ts';

const SIMDI = new Date('2026-12-01T12:00:00Z');
const takim = (t: Partial<TakimSatiri> = {}): TakimSatiri => ({
  kartKimlik: 1, kod: 'SF-ORN-00001', ad: 'ORN Freze 10', kategori: 'Kütüphane', sinif: 'freze', capMm: null, kesiciSayisi: 4, isoKodu: null, malzemeGruplari: [],
  yenidenBilenir: false, izleme: 'adet', rafKodu: null, konumlar: { raf: 4, tezgah: 2, kisi: 1, bekler: null, bileme: null, ara: null }, toplam: 7, kritikSeviye: null, kullanilabilir: 4, saglam: 7, tasinabilir: [],
  kutuphaneKimligi: null, kartDurumu: 'aktif', gozler: [{ konumKimligi: 11, kod: 'ORN-TH-A1-03', adet: 4 }], omurYuzde: null, ...t,
});
const teslim = (t: Partial<AcikTeslim> = {}): AcikTeslim => ({
  konumKimligi: 21, kartKimlik: 1, kod: 'SF-ORN-00001', ad: 'ORN Freze 10', adet: 2, alan: 'ORN-CNC-02', alanTuru: 'istasyon', verildi: '2026-11-28T12:00:00Z', emirler: [], ...t,
});
const RAF = { kod: 'ORN-TH-A1-03', ad: null, tur: 'raf_gozu' } as const;
const ARA = { kod: 'ORN-ARA', ad: 'Ara alan', tur: 'ara_alan' } as const;
const KISI = { kod: 'KSI-3', ad: 'ORN Kişi A', tur: 'kisi' } as const;
const hareket = (h: Partial<TakimHareketi> = {}): TakimHareketi => ({
  id: 1, zaman: '2026-11-29T08:00:00Z', tur: 'transfer', adet: 1, emirNo: null, kisiAd: 'ORN Depocu', geriAlindi: false, iade: null, kaynak: RAF, hedef: ARA, ...h,
});
const aparat = { kartKimlik: 50, kod: 'AP-ORN-0003', ad: 'ORN Mengene 125', konumlar: { raf: null, tezgah: 1, kisi: null, bekler: null, bileme: null, ara: null }, toplam: 1, ayrilan: 0, serbest: 0, bekleyenIade: 0, rafKodu: null, tasinabilir: [] };

function Adres() { const l = useLocation(); return <output aria-label="Adres">{l.pathname + l.search}</output>; }
function ac(islemler: string[], takimlar: TakimSatiri[], teslimler: AcikTeslim[], bekleyenIade = 0, hareketler: TakimHareketi[] = [], hazirlanacak: { id: number; emirNo: string; kartlar: number[] }[] = []) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  istemci.setQueryData(anahtarlar.ozet, { kalem: 1, adet: 7, kritik: 0, sifir: 0, esiksiz: 1, konumlar: { raf: 4, tezgah: 3, kisi: 1, bekler: null, bileme: null, ara: null }, bekleyenIade, kategoriler: [] });
  istemci.setQueryData(anahtarlar.takimlar, { takimlar });
  istemci.setQueryData(anahtarlar.kutuphane, { ozelKalemler: [] });
  istemci.setQueryData(anahtarlar.aparat, { konumlar: aparat.konumlar, bekleyenIade: 0, satirlar: [aparat], karsilastirma: [] });
  istemci.setQueryData(anahtarlar.acikTeslimler, { teslimler });
  istemci.setQueryData(anahtarlar.hazirlanacaklar, { emirler: hazirlanacak });
  for (const t of takimlar) istemci.setQueryData(anahtarlar.gecmis(t.kartKimlik), { hareketler });
  istemci.setQueryData([...anahtarlar.ozet, 'secenekler'], { kisiler: [{ id: 3, ad: 'ORN Kişi A' }], istasyonlar: [{ id: 4, ad: 'ORN-CNC-02' }], emirler: [] });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><TakimhaneGenel /><Adres /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
function genisEkran(genis: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: genis, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
}
const satir = (ad: string) => within(screen.getByRole('table')).getAllByText(ad)[0]!.closest('tr')!;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Takımhane envanteri (4090)', () => {
  it('teslim et yalnız rafta adet ve aktif kartta; teslim al yalnız kişide ya da tezgâhta adet varken', () => {
    expect(teslimEdilir(takim())).toBe(true);
    expect(teslimEdilir(takim({ konumlar: { raf: 0, tezgah: 2, kisi: null, bekler: null, bileme: null, ara: null } }))).toBe(false);
    expect(teslimEdilir(takim({ kartDurumu: 'onayda' }))).toBe(false);
    expect(teslimAlinir(takim())).toBe(true);
    expect(teslimAlinir(takim({ konumlar: { raf: 4, tezgah: null, kisi: 0, bekler: null, bileme: 1, ara: null } }))).toBe(false);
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
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim(), takim({ kartKimlik: 2, kod: 'SF-ORN-00002', ad: 'ORN Matkap 8', konumlar: { raf: 3, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null } })], [teslim()]);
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

  it('geçmiş: hareket takımhane diliyle okunur (giriş, teslim, iade, sayım, kullanıldı, geri alma, taşıma)', () => {
    expect(hareketOlayi(hareket({ tur: 'giris', kaynak: null, hedef: RAF }))).toBe('giris');
    expect(hareketOlayi(hareket({ kaynak: RAF, hedef: KISI }))).toBe('teslim');
    expect(hareketOlayi(hareket())).toBe('tasima');
    expect(hareketOlayi(hareket({ kaynak: KISI, hedef: RAF }))).toBe('iade');
    expect(hareketOlayi(hareket({ tur: 'sayim_eksik', hedef: null }))).toBe('sayim');
    expect(hareketOlayi(hareket({ tur: 'cikis', hedef: null }))).toBe('kullanildi');
    expect(hareketOlayi(hareket({ tur: 'geri_alma' }))).toBe('geri-alma');
    expect(hareketOlayi(hareket({ kaynak: RAF, hedef: { ...RAF, kod: 'ORN-TH-B1-01' } }))).toBe('tasima');
  });

  it('raf gözünün gelişi: gözü hedef alan, geri alınmamış en yeni hareket; yoksa süre yazılmaz', () => {
    const l = [hareket({ id: 3, zaman: '2026-11-30T10:00:00Z', kaynak: null, hedef: RAF, tur: 'giris', geriAlindi: true }), hareket({ id: 2, zaman: '2026-11-29T10:00:00Z', kaynak: KISI, hedef: RAF })];
    expect(gozGelisi(l, 'ORN-TH-A1-03')).toBe('2026-11-29T10:00:00Z');
    expect(gozGelisi(l, 'ORN-TH-B1-01')).toBeNull();
  });

  it('ayrıntıda Geçmiş listesi yeniden eskiye; geri alınan işaretli; rafın süresi geçmişten', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SIMDI);
    genisEkran(true);
    ac(['sayfa.takimhane'], [takim()], [], 0, [
      hareket({ id: 3, zaman: '2026-11-30T12:00:00Z', kaynak: KISI, hedef: RAF, kisiAd: 'ORN Depocu', emirNo: 'ORN-UE-118' }),
      hareket({ id: 2, zaman: '2026-11-29T12:00:00Z', hedef: KISI, geriAlindi: true }),
      hareket({ id: 1, zaman: '2026-11-20T12:00:00Z', tur: 'giris', kaynak: null, hedef: RAF, adet: 4 }),
    ]);
    fireEvent.click(within(satir('ORN Freze 10')).getAllByText('ORN Freze 10')[0]!);
    const yan = screen.getByRole('complementary', { name: 'Takım ayrıntısı' });
    const gecmis = within(within(yan).getByRole('list', { name: 'Geçmiş' })).getAllByRole('listitem');
    expect(gecmis.map((o) => o.textContent)).toEqual([
      expect.stringMatching(/İade.*1 adet.*ORN Kişi A → ORN-TH-A1-03.*ORN Depocu · ORN-UE-118/),
      expect.stringMatching(/Teslim.*Geri alındı.*ORN-TH-A1-03 → ORN Kişi A/),
      expect.stringMatching(/Giriş.*4 adet(?!.*→).*ORN-TH-A1-03/),
    ]);
    expect(gecmis[1]!.hasAttribute('data-geri-alindi')).toBe(true);
    expect(within(within(yan).getByRole('list', { name: 'Nerede, ne zamandır' })).getByText(/Rafta · 4 adet · 1 gündür/)).toBeTruthy();
  });

  it('Geçmiş ilk 6 hareketle başlar; Tümünü göster 30a kadar açar, Daha az göster kapatır', () => {
    genisEkran(true);
    ac(['sayfa.takimhane'], [takim()], [], 0, Array.from({ length: 9 }, (_, i) => hareket({ id: 9 - i, zaman: `2026-11-${String(20 + i).padStart(2, '0')}T12:00:00Z` })));
    fireEvent.click(within(satir('ORN Freze 10')).getAllByText('ORN Freze 10')[0]!);
    const yan = screen.getByRole('complementary', { name: 'Takım ayrıntısı' });
    const liste = () => within(within(yan).getByRole('list', { name: 'Geçmiş' })).getAllByRole('listitem');
    expect(liste()).toHaveLength(6);
    fireEvent.click(within(yan).getByRole('button', { name: 'Tümünü göster (9)' }));
    expect(liste()).toHaveLength(9);
    fireEvent.click(within(yan).getByRole('button', { name: 'Daha az göster' }));
    expect(liste()).toHaveLength(6);
  });

  it('Hazırla (4090-5) yalnız tezgâha gönderilmemiş açık emrin listesindeki kartta ve teslim yetkisinde; emrin toplama listesine gider', () => {
    genisEkran(true);
    const emirler = [{ id: 7, emirNo: 'ORN-UE-7', kartlar: [1] }, { id: 9, emirNo: 'ORN-UE-9', kartlar: [1, 2] }];
    ac(['sayfa.takimhane', 'takimhane.cikis-iade'], [takim(), takim({ kartKimlik: 3, kod: 'SF-ORN-00003', ad: 'ORN Matkap 6' })], [], 0, [], emirler);
    expect(within(satir('ORN Matkap 6')).queryByRole('button', { name: 'Hazırla' })).toBeNull();
    fireEvent.click(within(satir('ORN Freze 10')).getByRole('button', { name: 'Hazırla' }));
    expect(screen.getByRole('status', { name: 'Adres' }).textContent).toBe('/takimhane/emirler?emir=7');
    cleanup();
    ac(['sayfa.takimhane'], [takim()], [], 0, [], emirler);
    expect(within(satir('ORN Freze 10')).queryByRole('button', { name: 'Hazırla' })).toBeNull();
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

  describe('4968: bileme bekleyen, bilemedeki ve hurdadaki takım', () => {
    const YER = [{ konumKimligi: 71, yer: 'bekler', adet: 3 }, { konumKimligi: 72, yer: 'bileme', adet: 2 }, { konumKimligi: 73, yer: 'hurda', adet: 1 }] as const;
    const bilenecek = takim({ gozler: [], konumlar: { raf: null, tezgah: null, kisi: null, bekler: 3, bileme: 2, ara: null }, toplam: 5, saglam: 0, kullanilabilir: 0, kritikSeviye: 1, tasinabilir: [...YER] });
    const yerler = () => within(screen.getByRole('list', { name: 'Bileme ve hurda' })).getAllByRole('listitem');

    it('yetkili kişi her yer için sıradaki işi görür, adet kısmi olabilir; istek doğru yere gider', async () => {
      const post = vi.spyOn(api, 'post').mockResolvedValue({});
      ac(['takimhane.cikis-iade'], [bilenecek], []);
      fireEvent.click(satir('ORN Freze 10'));
      expect(yerler().map((l) => within(l).getAllByRole('button')[0]!.textContent)).toEqual(['Bilemeye gönder', 'Rafa al', 'Bileme bekleyene al']);
      fireEvent.click(within(yerler()[0]!).getByRole('button', { name: 'Bilemeye gönder' }));
      const pencere = screen.getByRole('dialog', { name: /Taşı/ });
      fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '4' } });
      expect((within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '2' } });
      fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => { expect(post).toHaveBeenCalled(); });
      expect(post.mock.calls[0]?.[0]).toBe('/takimhane/tasima');
      expect(post.mock.calls[0]?.[1]).toMatchObject({ kartKimlik: bilenecek.kartKimlik, konumKimligi: 71, adet: 2, hedef: 'bileme', hedefKonumKimligi: null });
    });

    it('rafı bilinmeyen takım rafa alınırken göz seçilmeden onaylanmaz', async () => {
      vi.spyOn(api, 'get').mockImplementation((yol) => (yol.includes('raf-gozleri') ? Promise.resolve({ gozler: [{ konumKimligi: 9, kod: 'ORN-R9', dolu: false }] } as never) : new Promise(() => {})));
      const post = vi.spyOn(api, 'post').mockResolvedValue({});
      ac(['takimhane.cikis-iade'], [bilenecek], []);
      fireEvent.click(satir('ORN Freze 10'));
      fireEvent.click(within(yerler()[1]!).getByRole('button', { name: 'Rafa al' }));
      const pencere = screen.getByRole('dialog', { name: /Taşı/ });
      const onay = within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
      expect(onay.disabled).toBe(true);
      expect(within(pencere).getByText('Raf gözü seçin.')).toBeTruthy();
      fireEvent.click(await within(pencere).findByRole('button', { name: /ORN-R9/ }));
      fireEvent.click(onay);
      await waitFor(() => { expect(post).toHaveBeenCalled(); });
      expect(post.mock.calls[0]?.[1]).toMatchObject({ konumKimligi: 72, adet: 2, hedef: 'raf', hedefKonumKimligi: 9 });
    });

    it('yetkisi olmayan kişi yerleri görür, düğme görmez', () => {
      ac([], [bilenecek], []);
      fireEvent.click(satir('ORN Freze 10'));
      expect(yerler()).toHaveLength(3);
      expect(yerler().flatMap((l) => within(l).queryAllByRole('button'))).toEqual([]);
    });

    it('geçmişte neden ve sonuç okunur; eski iadede sonuç yazılmaz', () => {
      expect(iadeMetni({ durum: 'asinmis', neden: 'Çarpma', sonuc: 'bileme' }, false)).toBe('Aşınmış · Çarpma · Bilenecek');
      expect(iadeMetni({ durum: 'asinmis', neden: 'Çarpma', sonuc: 'bileme' }, true)).toBe('Aşınmış · Çarpma · Bakıma ayrılacak');
      expect(iadeMetni({ durum: 'kirik', neden: 'ORN neden', sonuc: null }, false)).toBe('Kırık · ORN neden');
    });

    it('Bileme süzgeci bekleyeni ve bilemedekini getirir', () => {
      const s = (t: TakimSatiri) => ({ anahtar: String(t.kartKimlik), raf: 'ORN', rafAnahtari: null, kimlik: 'x', ad: t.ad, kod: t.kod, takim: t, ornek: false });
      const bos = { raf: null, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null };
      const liste = [takim({ kartKimlik: 1 }), takim({ kartKimlik: 2, konumlar: { ...bos, bekler: 1 } }), takim({ kartKimlik: 3, konumlar: { ...bos, bileme: 1 } })].map(s);
      expect(suz(liste, { suzgec: 'bileme', raf: '', ara: '' }).map((x) => x.anahtar)).toEqual(['2', '3']);
    });
  });
});
