import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { kutuphaneRaflari, referansKatalogu } from '../cnc-kurulum/disari.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BOS_SUZGEC, kartliReferansRaflari, referansSuz, secenekler } from './referans.ts';
import { ReferansKutuphane } from './ReferansKutuphane.tsx';

// Kart açma ucunun kimlik kalıbı (paylasilan/sozlesme/takimhane.ts kartAcGovdesi).
const KIMLIK = /^[A-Za-z0-9_.-]{1,64}$/;
const katalog = referansKatalogu();
const seri = katalog.find((r) => r.kaynak === 'seri' && r.cins === 'Freze')!;
const takim = (t: Partial<TakimSatiri> = {}): TakimSatiri => ({
  kartKimlik: 7, kod: 'SF-TKM-00007', ad: 'ORN Freze', kategori: 'Kütüphane', sinif: 'freze', capMm: null, kesiciSayisi: null, isoKodu: null, malzemeGruplari: [],
  yenidenBilenir: false, izleme: 'adet', rafKodu: null, konumlar: { raf: 1, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null }, toplam: 1, kritikSeviye: null, kullanilabilir: 1, saglam: 1, tasinabilir: [],
  kutuphaneKimligi: seri.kimlik, kartDurumu: 'aktif', gozler: [], omurYuzde: null, ...t,
});

function ac(islemler: string[], takimlar: TakimSatiri[] = []) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  istemci.setQueryData(anahtarlar.takimlar, { takimlar });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ReferansKutuphane /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
function genisEkran(genis: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: genis, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
}
function seriyiAc() {
  fireEvent.change(screen.getByLabelText('Ara'), { target: { value: seri.ad } });
  fireEvent.click(screen.getAllByRole('button', { name: seri.ad })[0]!);
  return screen.getByRole('dialog');
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Takım referans kütüphanesi (4073)', () => {
  it('tek kaynak: CNC Kurulum kataloğunun kesici kalemleri kimlikleriyle referansta, üstüne normlu seriler', () => {
    const cnc = katalog.filter((r) => r.kaynak === 'cnc');
    const cncKimlikleri = new Set(kutuphaneRaflari([]).flatMap((r) => r.kalemler.map((k) => k.kimlik)));
    expect(cnc.length).toBeGreaterThan(10);
    expect(cnc.every((r) => cncKimlikleri.has(r.kimlik))).toBe(true);
    expect(katalog.length).toBeGreaterThan(300);
    expect(new Set(katalog.map((r) => r.cins))).toEqual(new Set(['Freze', 'Delme', 'Diş', 'Tornalama', 'Kesici uç']));
  });

  it('her kayıt kart açma ucunun kimlik kalıbına uyar ve kimlikler tektir', () => {
    expect(katalog.every((r) => KIMLIK.test(r.kimlik))).toBe(true);
    expect(new Set(katalog.map((r) => r.kimlik)).size).toBe(katalog.length);
  });

  it('her kayıtta takım malzemesi, iş malzemesi ve norm vardır', () => {
    expect(katalog.every((r) => r.takimMalzemesi !== '' && r.norm !== '' && /^[PMKNSH]+$/.test(r.isoGruplari))).toBe(true);
    // Veri yoksa null; sıfır ölçü uydurulmaz.
    expect(katalog.filter((r) => [r.cap, r.sapCap, r.kesmeBoyu, r.toplamBoy, r.agiz].some((x) => x === 0)).map((r) => r.kimlik)).toEqual([]);
  });

  it('süzgeç: cins, seçilen her ISO grubu ve Ø aralığı birlikte uygulanır', () => {
    const freze = referansSuz(katalog, { ...BOS_SUZGEC, cins: 'Freze' });
    expect(freze.length).toBeGreaterThan(0);
    expect(freze.every((r) => r.cins === 'Freze')).toBe(true);
    const ph = referansSuz(katalog, { ...BOS_SUZGEC, iso: ['P', 'H'] });
    expect(ph.length).toBeGreaterThan(0);
    expect(ph.every((r) => r.isoGruplari.includes('P') && r.isoGruplari.includes('H'))).toBe(true);
    expect(ph.length).toBeLessThan(referansSuz(katalog, { ...BOS_SUZGEC, iso: ['P'] }).length);
    const ara = referansSuz(katalog, { ...BOS_SUZGEC, capEnAz: 6, capEnCok: 10 });
    expect(ara.length).toBeGreaterThan(0);
    expect(ara.every((r) => r.cap !== null && r.cap >= 6 && r.cap <= 10)).toBe(true);
  });

  it('kart açılan referans takım stok listesinde kendi rafında durur; CNC rafındaki kalem tekrar edilmez', () => {
    const raflar = kartliReferansRaflari(katalog, [takim()], new Set());
    expect(raflar).toEqual([expect.objectContaining({ baslik: `Referans · ${seri.tur}`, kalemler: [expect.objectContaining({ kimlik: seri.kimlik, ornek: false })] })]);
    expect(kartliReferansRaflari(katalog, [takim()], new Set([seri.kimlik]))).toEqual([]);
    expect(kartliReferansRaflari(katalog, [], new Set())).toEqual([]);
  });

  it('telefonda satır seçilince ayrıntı açılır: önce 2B çizim, bütün özellikler, Referans rozeti', () => {
    genisEkran(false);
    ac(['sayfa.takimhane']);
    expect(screen.getByText(new RegExp(`Referans katalog: ${String(katalog.length)} takım`))).toBeTruthy();
    const pencere = seriyiAc();
    expect(pencere.querySelector('[data-cizim="2b"] svg path')).not.toBeNull();
    expect(pencere.querySelector('[data-cizim="3d"]')).toBeNull();
    for (const b of ['Takım malzemesi', 'Kaplama', 'İş malzemesi', 'Norm', 'Toplam boy']) expect(within(pencere).getByText(b)).toBeTruthy();
    expect(within(pencere).getByText('Referans')).toBeTruthy();
    expect(within(pencere).getByText(seri.norm)).toBeTruthy();
  });

  it('Stok kartı aç yalnız Malzemeler yazma yetkisinde ve kartı olmayan takımda görünür', () => {
    genisEkran(false);
    ac(['sayfa.takimhane']);
    expect(within(seriyiAc()).queryByRole('button', { name: 'Stok kartı aç' })).toBeNull();
    cleanup();
    ac(['sayfa.takimhane', 'malzemeler.yaz']);
    fireEvent.click(within(seriyiAc()).getByRole('button', { name: 'Stok kartı aç' }));
    expect(screen.getByRole('dialog', { name: 'Kart aç' })).toBeTruthy();
  });

  it('stok kartı olan takım "Stokta kartı var" ile işaretlenir, kart açma düğmesi çıkmaz', () => {
    genisEkran(false);
    ac(['sayfa.takimhane', 'malzemeler.yaz'], [takim()]);
    const pencere = seriyiAc();
    expect(within(pencere).getByText('Stokta kartı var')).toBeTruthy();
    expect(within(pencere).queryByText('Referans')).toBeNull();
    expect(within(pencere).queryByRole('button', { name: 'Stok kartı aç' })).toBeNull();
  });

  it('masaüstünde tablo ve sağda ilk takımın ayrıntısı 2B çizimle açık gelir', () => {
    genisEkran(true);
    ac(['sayfa.takimhane']);
    const tablo = screen.getByRole('table');
    for (const b of ['Cins', 'Takım malz.', 'Kaplama', 'İş malzemesi', 'Ø', 'Norm']) expect(within(tablo).getAllByText(b).length).toBeGreaterThan(0);
    const yan = screen.getByRole('complementary', { name: 'Takım ayrıntısı' });
    expect(within(yan).getByText(katalog[0]!.ad)).toBeTruthy();
    expect(yan.querySelector('[data-cizim="2b"] svg path')).not.toBeNull();
  });
  it('Stok kartı aç gönderimi referansın kimliğini taşır: açılan kart referansa bağlanır', async () => {
    genisEkran(false);
    const post = vi.spyOn(api, 'post').mockResolvedValue({ kartKimlik: 9, stokKodu: 'SF-TKM-00009', onayDurumu: 'aktif' });
    ac(['sayfa.takimhane', 'malzemeler.yaz']);
    fireEvent.click(within(seriyiAc()).getByRole('button', { name: 'Stok kartı aç' }));
    const kart = screen.getByRole('dialog', { name: 'Kart aç' });
    fireEvent.click(within(kart).getByRole('button', { name: 'Kartı aç' }));
    await vi.waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(post.mock.calls[0]![0]).toBe('/takimhane/kutuphane/kart-ac');
    expect(post.mock.calls[0]![1]).toEqual(expect.objectContaining({ kimlik: seri.kimlik, ad: seri.ad }));
  });

  it('tür seçenekleri cinse göre daralır; cins değişince tür sıfırlanır', () => {
    const delmeTurleri = secenekler(katalog, 'tur', { cins: 'Delme' });
    expect(delmeTurleri.length).toBeGreaterThan(0);
    expect(delmeTurleri.length).toBeLessThan(secenekler(katalog, 'tur').length);
    expect(delmeTurleri.every((t) => katalog.some((r) => r.cins === 'Delme' && r.tur === t))).toBe(true);
    genisEkran(true);
    ac(['sayfa.takimhane']);
    fireEvent.change(screen.getByLabelText('Cins'), { target: { value: 'Delme' } });
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: delmeTurleri[0] } });
    expect((screen.getByLabelText('Tür') as HTMLSelectElement).value).toBe(delmeTurleri[0]);
    fireEvent.change(screen.getByLabelText('Cins'), { target: { value: 'Freze' } });
    expect((screen.getByLabelText('Tür') as HTMLSelectElement).value).toBe('');
    // Eski tür süzgeçte kalsaydı Freze'de hiç takım çıkmazdı.
    expect(screen.queryByText('Bu süzgeçte takım yok.')).toBeNull();
  });

  it('süzgeç değişince liste ilk sayfaya döner ve ayrıntı süzgeçte kalan takıma geçer', () => {
    genisEkran(true);
    ac(['sayfa.takimhane']);
    const freze = katalog.find((r) => r.cins === 'Freze')!;
    fireEvent.click(within(screen.getByRole('table')).getAllByText(freze.ad)[0]!);
    expect(within(screen.getByRole('complementary', { name: 'Takım ayrıntısı' })).getAllByText(freze.ad).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: /Sonraki|sonraki sayfa/i })[0]!);
    expect(screen.getByText(/51–100/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Cins'), { target: { value: 'Delme' } });
    expect(screen.getByText(/1–50/)).toBeTruthy();
    const yan = screen.getByRole('complementary', { name: 'Takım ayrıntısı' });
    expect(within(yan).getByText(/Delme · /)).toBeTruthy();
  });
});
