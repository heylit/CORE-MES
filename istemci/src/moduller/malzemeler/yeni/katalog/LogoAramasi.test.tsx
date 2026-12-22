import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { LogoGecisCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { LogoHizmetAramaCevabi, LogoMalzemeAramaCevabi, LogoMalzemeAramaDurumuCevabi } from '#paylasilan/sozlesme/logo.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { ornekKayit } from '../ornek-veri.ts';
import type { KatalogKarti } from '../tipler.ts';
import { useKatalogLogoAramasi } from './LogoAramasi.tsx';
import { LOGO_GECIS_ANAHTARI } from '../../LogoMalzemeGecisi.tsx';
import { LOGO_GELEN_ANAHTARI } from '../../LogodanGelenler.tsx';
import { MALZEMELER_YENI } from '../veri.ts';

// 3319 a, 4463 B: katalogda Logo araması; yazma bitince kendiliğinden, düğme yeniden aramak için. Sonuç listenin üstünde şeritte, satır Logo geçişindeki satırdır.
type Satir = LogoGecisCevabi['kartlar'][number];
const ortak: Omit<Satir, 'logoKayitNo' | 'kod' | 'ad' | 'durum' | 'tmi' | 'aktif'> = {
  birimSeti: 'ADET', kartTuru: '13', stok: null, sonHareket: null, kullanimNedenleri: null, farklar: [], kararNedeni: null,
  topluBaglanir: false, topluAlinir: false, koduUyar: true, logoyaGonder: { gonderilebilir: false, durum: null, hata: null },
};
const tmi = (kimlik: string, stokKodu: string) => ({ kimlik, stokKodu, ad: 'CORE', birim: 'adet', onayDurumu: 'aktif' as const, surum: 3, logoKayitli: false });
const SATIRLAR: Satir[] = [
  { ...ortak, logoKayitNo: 40, kod: 'ORN-LG-1040', ad: 'Deneme mil 40', durum: 'yeni', aktif: true, tmi: null },
  { ...ortak, logoKayitNo: 41, kod: 'ORN-LG-1041', ad: 'Deneme mil 41', durum: 'bagli', aktif: true, tmi: { ...tmi('k41', 'HM-ORN-00412'), logoKayitli: true } },
  { ...ortak, logoKayitNo: 42, kod: 'ORN-LG-2210', ad: 'Deneme flans', durum: 'yeni', aktif: false, tmi: null },
  { ...ortak, logoKayitNo: 43, kod: 'HM-ORN-00043', ad: 'Deneme ayni kod', durum: 'bagsiz', aktif: true, tmi: tmi('k43', 'HM-ORN-00043') },
  { ...ortak, logoKayitNo: 44, kod: 'HM-ORN-00044', ad: 'Deneme cakisan kod', durum: 'kod-cakismasi', aktif: true, tmi: { ...tmi('k44', 'HM-ORN-00044'), logoKayitli: true } },
];
const LISTE = (kartlar: Satir[]): LogoGecisCevabi => ({
  baglanti: true, okuma: { acik: false, suruyor: false, okunan: 5, sonTamam: null },
  sayilar: { toplam: 5, stoklu: 0, yeni: 2, bagsiz: 1, bagli: 1, kodCakismasi: 1, kullanimDisi: 1, kullanilan: null, kararBekleyen: 0 },
  suzgec: 'tumu', kullanim: false, canliArama: true, uyan: kartlar.length, kartlar, sayfa: 0, sonrakiSayfa: null, logoyaGonderim: { acik: true, neden: null },
});
const YAZAN: Kullanici = { id: 1, ad: 'Deneme Yazan', islemler: ['sayfa.malzemeler', 'malzemeler.yaz'] };

const json = (kod: number, govde: unknown) => new Response(JSON.stringify(govde), { status: kod });

interface Kurulum {
  durum?: LogoMalzemeAramaDurumuCevabi;
  arama?: LogoMalzemeAramaCevabi | (() => Promise<Response>);
  hizmet?: LogoHizmetAramaCevabi | (() => Response | Promise<Response>);
}
function sunucuKur(k: Kurulum = {}) {
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push({ yontem, yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) : null });
    if (yol === '/oturum') return json(200, { kullanici: YAZAN } satisfies OturumCevabi);
    if (yol === '/logo-gecisi/malzeme-arama-durumu') return json(200, k.durum ?? { acik: true, neden: null });
    if (yol.startsWith('/logo-gecisi/malzeme-ara?')) {
      if (typeof k.arama === 'function') return k.arama();
      return json(200, k.arama ?? { durum: 'tamam', ileti: null, kartlar: SATIRLAR.map((s) => ({ logoKayitNo: s.logoKayitNo, kod: s.kod, ad: s.ad })) });
    }
    if (yol.startsWith('/logo/hizmet-ara?')) return typeof k.hizmet === 'function' ? k.hizmet() : json(200, k.hizmet ?? { durum: 'tamam', ileti: null, kartlar: [] });
    if (yol === '/logo-gecisi/malzeme-ekle') return json(200, { eklenen: 5 });
    if (yol.startsWith('/malzeme-logo-gecisi?')) return json(200, LISTE(SATIRLAR));
    if (yol === '/malzeme-logo-durumu') {
      return json(200, { kartlar: [], karsiliklar: [{ cesit: 'tur', tmiDegeri: 'sarf', logoDegeri: '13' }], kartTuruSecenekleri: [{ kod: '13', ad: 'Tüketim malı' }], karsilikYazabilir: false });
    }
    if (yol === '/malzeme-birimleri') return json(200, { birimler: [{ kod: 'adet', aktif: true }] });
    if (yontem === 'POST' && yol.endsWith('/bagla')) return json(200, { id: 'k43', surum: 4 });
    if (yontem === 'POST' && yol.endsWith('/al')) return json(200, { id: 'k40', stok_kodu: 'HM-ORN-00040' });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  return istekler;
}

const acilan: string[] = [];
function Deneme({ yazabilir = true, ilk = 'mil', kartlar = [], katalogdaVar = false }: { yazabilir?: boolean; ilk?: string; kartlar?: readonly KatalogKarti[]; katalogdaVar?: boolean }) {
  const [metin, metinYaz] = useState(ilk);
  const l = useKatalogLogoAramasi({ metin, yazabilir, kartlar, kartAc: (k) => acilan.push(k), katalogdaVar });
  const adres = useLocation();
  return (
    <div>
      <input aria-label="Katalogda ara" value={metin} onChange={(o) => metinYaz(o.target.value)} />
      {l.dugme}
      {l.serit}
      <output data-testid="adres">{adres.pathname + adres.search}</output>
    </div>
  );
}
function ac(ekran = <Deneme />) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istemci;
}
// Alma ve bağlamadan sonra katalog, Logo geçişi ve Logo'dan gelenler yeniden okunur.
const yenilenenler = (yoklama: { mock: { calls: readonly (readonly unknown[])[] } }) => yoklama.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
const YENILENMELI = [LOGO_GECIS_ANAHTARI, LOGO_GELEN_ANAHTARI, MALZEMELER_YENI].map((k) => JSON.stringify(k));
const dugme = () => screen.getByRole('button', { name: "Logo'da da ara" });
const satir = (kod: string) => screen.getByText(kod).closest('li')!;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); acilan.length = 0; });

describe('Katalogda Logo araması (3319 a)', () => {
  it('malzeme kartı açamayana düğme yok ve hiçbir istek gitmez', async () => {
    const istekler = sunucuKur();
    ac(<Deneme yazabilir={false} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('button', { name: "Logo'da da ara" })).toBeNull();
    expect(istekler).toEqual([]);
  });

  it('4463 B: yazma bitince 0,8 sn sonra Logo\'da kendiliğinden arar; 3 karakterden azsa ve ayar kapalıysa gitmez, düğme pasif ve nedeni yanında', async () => {
    const kapali = sunucuKur({ durum: { acik: false, neden: 'Logo bağlantısı kapalı (Sistem Ayarları).' } });
    ac(<Deneme ilk="mil" />);
    await screen.findByText('Logo bağlantısı kapalı (Sistem Ayarları).');
    expect((dugme() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { await new Promise((c) => setTimeout(c, 1000)); });
    expect(kapali.filter((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?'))).toEqual([]);
    cleanup(); vi.unstubAllGlobals();
    const istekler = sunucuKur();
    const aramalar = () => istekler.filter((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?')).map((i) => i.yol);
    // Olumlu denetim: aynı kurulumda 3 harf gider (Logo durumu yüklendi), sonra 2 harf gitmez.
    ac(<Deneme ilk="mil" />);
    await waitFor(() => expect(aramalar()).toEqual(['/logo-gecisi/malzeme-ara?q=mil']), { timeout: 2000 });
    fireEvent.change(screen.getByLabelText('Katalogda ara'), { target: { value: 'mi' } });
    await screen.findByText('En az 3 karakter yazın.');
    expect((dugme() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { await new Promise((c) => setTimeout(c, 1000)); });
    expect(aramalar(), '2 harf gitmez').toEqual(['/logo-gecisi/malzeme-ara?q=mil']);
    istekler.length = 0;
    fireEvent.change(screen.getByLabelText('Katalogda ara'), { target: { value: 'mil' } });
    await act(async () => { await new Promise((c) => setTimeout(c, 300)); });
    fireEvent.change(screen.getByLabelText('Katalogda ara'), { target: { value: 'mili' } });
    await act(async () => { await new Promise((c) => setTimeout(c, 300)); });
    expect(istekler.filter((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?')), 'yazarken gitmez').toEqual([]);
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?')).map((i) => i.yol)).toEqual(['/logo-gecisi/malzeme-ara?q=mili']), { timeout: 2000 });
    expect(await screen.findByRole('region', { name: "Logo'da bulunanlar" })).toBeTruthy();
  });

  it('4463 B (T9): arama sürerken yazılan yeni metin, cevap gelince aranır; şeritte yeni metnin sonucu kalır', async () => {
    let ilkCoz: (() => void) | null = null;
    const cevap = (no: number) => json(200, { durum: 'tamam', ileti: null, kartlar: [{ logoKayitNo: no, kod: `ORN-LG-${String(no)}`, ad: `Deneme ${String(no)}` }] });
    let sira = 0;
    const istekler = sunucuKur({
      arama: () => {
        sira += 1;
        if (sira === 1) return new Promise<Response>((c) => { ilkCoz = () => c(cevap(40)); });
        return Promise.resolve(cevap(41));
      },
    });
    const aramalar = () => istekler.filter((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?')).map((i) => i.yol);
    ac(<Deneme ilk="mil" />);
    await waitFor(() => expect(aramalar()).toEqual(['/logo-gecisi/malzeme-ara?q=mil']), { timeout: 2000 });
    fireEvent.change(screen.getByLabelText('Katalogda ara'), { target: { value: 'mili' } });
    await act(async () => { await new Promise((c) => setTimeout(c, 1000)); });
    expect(aramalar(), 'sürerken ikinci istek gitmez').toHaveLength(1);
    await act(async () => { ilkCoz!(); await Promise.resolve(); });
    await waitFor(() => expect(aramalar()).toEqual(['/logo-gecisi/malzeme-ara?q=mil', '/logo-gecisi/malzeme-ara?q=mili']), { timeout: 2000 });
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/malzeme-logo-gecisi?')).at(-1)?.yol).toContain('41'));
    expect(istekler.filter((i) => i.yol.startsWith('/malzeme-logo-gecisi?')).at(-1)?.yol).not.toContain('40');
  });

  it('4463 B: "Gizle"den sonra aynı metin yeniden sorulmaz; meşgulde neden ve Tekrar dene', async () => {
    const istekler = sunucuKur({ arama: { durum: 'mesgul', ileti: 'Logo meşgul; birazdan tekrar deneyin. CORE araması etkilenmez.', kartlar: [] } });
    ac();
    expect(await screen.findByRole('alert', {}, { timeout: 2500 })).toHaveProperty('textContent', 'Logo meşgul; birazdan tekrar deneyin. CORE araması etkilenmez.');
    fireEvent.click(screen.getByRole('button', { name: 'Gizle' }));
    await act(async () => { await new Promise((c) => setTimeout(c, 1200)); });
    expect(istekler.filter((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?'))).toHaveLength(1);
  });

  it('düğmeyle arar, bulunanları kopyaya ekler ve şeritte tür, CORE karşılığı ve satır eylemleriyle gösterir', async () => {
    const istekler = sunucuKur();
    const yoklama = vi.spyOn(ac(), 'invalidateQueries');
    await waitFor(() => expect((dugme() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme());
    const serit = await screen.findByRole('region', { name: "Logo'da bulunanlar" });
    await within(serit).findByText('ORN-LG-1040');
    expect(istekler.filter((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?')).map((i) => i.yol)).toEqual(['/logo-gecisi/malzeme-ara?q=mil']);
    expect(istekler.find((i) => i.yol === '/logo-gecisi/malzeme-ekle')?.govde).toEqual({ kartlar: [40, 41, 42, 43, 44] });
    expect(istekler.some((i) => i.yol === '/malzeme-logo-gecisi?kayitlar=40%2C41%2C42%2C43%2C44&sayfa=0')).toBe(true);
    await waitFor(() => expect(within(satir('ORN-LG-1040')).getByText('Tüketim malı (CORE: Sarf)')).toBeTruthy());
    expect(within(satir('ORN-LG-1040')).getByRole('button', { name: "ORN-LG-1040 CORE'a al" })).toBeTruthy();
    expect(within(satir('ORN-LG-1040')).queryByRole('button', { name: /var olan karta bağla/ })).toBeNull();
    expect(within(satir('ORN-LG-1041')).getByText("CORE'da: HM-ORN-00412")).toBeTruthy();
    fireEvent.click(within(satir('ORN-LG-1041')).getByRole('button', { name: 'Kartı aç' }));
    expect(acilan).toEqual(['k41']);
    expect(within(satir('ORN-LG-2210')).getByText("Logo'da pasif")).toBeTruthy();
    expect(within(satir('ORN-LG-2210')).queryByRole('button')).toBeNull();
    // 3629: aynı kodlu kart başka bir Logo kaydına bağlıysa bağlama yok; neden yazar.
    expect(within(satir('HM-ORN-00044')).getByText('Kod çakışması')).toBeTruthy();
    expect(within(satir('HM-ORN-00044')).getByText("Bu kod CORE'da başka bir Logo kaydına bağlı kartta")).toBeTruthy();
    expect(within(satir('HM-ORN-00044')).queryByRole('button')).toBeNull();
    // Not sütun genişliğini bozmasın diye eylem hücresinde değil, satırın altında ayrı hücrededir.
    expect(within(satir('HM-ORN-00044')).getByText("Bu kod CORE'da başka bir Logo kaydına bağlı kartta").className).toContain('tc-mk-logo-satir-not')
    // Aynı kodlu CORE kartı varsa bağlama; Logo'ya yazılmaz, yalnız CORE'da bağ kurulur.
    fireEvent.click(within(satir('HM-ORN-00043')).getByRole('button', { name: 'HM-ORN-00043 var olan karta bağla' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bağla' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-logo-kartlari/43/bagla')?.govde).toEqual({ surum: 3 }));
    await waitFor(() => expect(yenilenenler(yoklama)).toEqual(expect.arrayContaining(YENILENMELI)));
    yoklama.mockClear();
    // "CORE'a al" Logo geçişindeki alma penceresini açar.
    fireEvent.click(within(satir('ORN-LG-1040')).getByRole('button', { name: "ORN-LG-1040 CORE'a al" }));
    expect(await screen.findByRole('dialog', { name: "Logo'dan al" })).toBeTruthy();
    await screen.findByRole('option', { name: /adet/ });
    fireEvent.change(screen.getByLabelText(/^Birim/), { target: { value: 'adet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/malzeme-logo-kartlari/40/al')).toBe(true));
    await waitFor(() => expect(yenilenenler(yoklama)).toEqual(expect.arrayContaining(YENILENMELI)));
    // Gizle sonucu silmez; yeniden açılır ve Logo'ya ikinci istek gitmez.
    fireEvent.click(within(serit).getByRole('button', { name: 'Gizle' }));
    fireEvent.click(await screen.findByRole('button', { name: "Logo'da bulunanları göster (5)" }));
    expect(await screen.findByRole('region', { name: "Logo'da bulunanlar" })).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?'))).toHaveLength(1);
  });

  it('bekliyorken geçen süre yazar, düğme meşgul ve ikinci arama gitmez; ekran okuyucuya yalnız başta ve sonda söylenir', async () => {
    let coz: (r: Response) => void = () => {};
    const istekler = sunucuKur({ arama: () => new Promise<Response>((c) => { coz = c; }) });
    ac();
    await waitFor(() => expect((dugme() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme());
    const serit = await screen.findByRole('region', { name: "Logo'da bulunanlar" });
    expect(serit.getAttribute('aria-busy')).toBe('true');
    expect(within(serit).getByText("Logo'da aranıyor…")).toBeTruthy();
    expect(dugme().getAttribute('aria-busy')).toBe('true');
    fireEvent.click(dugme());
    expect(istekler.filter((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?'))).toHaveLength(1);
    await waitFor(() => expect(within(serit).getByText('0:01')).toBeTruthy(), { timeout: 2500 });
    expect(within(serit).getByText('0:01').getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText("Logo'da aranıyor.").getAttribute('aria-live')).toBe('polite');
    await act(async () => { coz(json(200, { durum: 'tamam', ileti: null, kartlar: [] })); await Promise.resolve(); });
    expect(await screen.findByText('Logo\'da da bulunamadı')).toBeTruthy();
    expect(screen.getByText('"mil" Logo\'da da yok. Kod ya da adın bir parçasıyla deneyin.')).toBeTruthy();
  });

  it('hata: sunucunun nedeni yazar ve "Tekrar dene" aynı metinle yeniden arar', async () => {
    const istekler = sunucuKur({ arama: { durum: 'hata', ileti: "Logo yardımcısına ulaşılamadı (ECONNREFUSED).", kartlar: [] } });
    ac();
    await waitFor(() => expect((dugme() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme());
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Logo yardımcısına ulaşılamadı.');
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/logo-gecisi/malzeme-ara?q=mil')).toHaveLength(2));
  });

  it('20 kart dönerse "İlk 20 kart" ve daraltma notu çıkar', async () => {
    const yirmi = Array.from({ length: 20 }, (_, i) => ({ logoKayitNo: 100 + i, kod: `ORN-Y-${i}`, ad: null }));
    sunucuKur({ arama: { durum: 'tamam', ileti: null, kartlar: yirmi } });
    ac();
    await waitFor(() => expect((dugme() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme());
    expect(await screen.findByText(/İlk 20 kart/)).toBeTruthy();
    expect(screen.getByText('Daha çok sonuç olabilir; aramayı daraltın.')).toBeTruthy();
  });
});

// 4701: Logo'nun hizmet kartları malzemeden ayrı aranır, aynı listede "Hizmet" olarak durur.
describe('Katalogda Logo hizmet kartları (4701)', () => {
  const HIZMETLER: LogoHizmetAramaCevabi = {
    durum: 'tamam', ileti: null,
    kartlar: [
      { logoKayitNo: 40, kod: 'ORN-LGH-1', ad: 'ORN kaplama', coreda: false },
      { logoKayitNo: 91, kod: 'ORN-LGH-2', ad: 'ORN taşıma', coreda: false },
      { logoKayitNo: 92, kod: 'ORN-LGH-3', ad: null, coreda: true },
    ],
  };
  const BOS: LogoMalzemeAramaCevabi = { durum: 'tamam', ileti: null, kartlar: [] };
  const kart = (kimlik: string, tur: string, eskiKod: string): KatalogKarti => {
    const kayit = ornekKayit(kimlik, `KOD-${kimlik}`, 'ORN', tur as 'hizmet');
    return { kimlik, no: 1, kayit: { ...kayit, com: { ...(kayit['com'] as object), eskiKod } } } as unknown as KatalogKarti;
  };
  const hizmetIstekleri = (l: { yol: string }[]) => l.filter((i) => i.yol.startsWith('/logo/hizmet-ara?')).map((i) => i.yol);
  const ara = async () => { await waitFor(() => expect((dugme() as HTMLButtonElement).disabled).toBe(false)); fireEvent.click(dugme()); };

  it("Logo'da malzeme yokken hizmet kartları listelenir; CORE'da olan açılır, olmayan dolu hizmet kartı açar", async () => {
    const istekler = sunucuKur({ arama: BOS, hizmet: HIZMETLER });
    ac(<Deneme kartlar={[kart('m1', 'hammadde', 'ORN-LGH-1'), kart('h2', 'hizmet', 'orn-lgh-2')]} />);
    await ara();
    const serit = await screen.findByRole('region', { name: "Logo'da bulunanlar" });
    expect(await within(serit).findByText(/^3 hizmet kartı · "mil" için$/)).toBeTruthy();
    expect(hizmetIstekleri(istekler)).toEqual(['/logo/hizmet-ara?q=mil']);
    expect(within(satir('ORN-LGH-1')).getByText('Hizmet')).toBeTruthy();
    expect(within(satir('ORN-LGH-1')).getByText("CORE'da yok"), 'aynı kodlu malzeme kartı hizmetin karşılığı değildir').toBeTruthy();
    expect(within(satir('ORN-LGH-2')).getByText("CORE'da: KOD-h2"), 'Logo kodu kartın ERP kodunda').toBeTruthy();
    fireEvent.click(within(satir('ORN-LGH-2')).getByRole('button', { name: 'Kartı aç' }));
    expect(acilan).toEqual(['h2']);
    expect(within(satir('ORN-LGH-3')).getByText("CORE'da")).toBeTruthy();
    expect(within(satir('ORN-LGH-3')).queryByRole('button')).toBeNull();
    fireEvent.click(within(satir('ORN-LGH-1')).getByRole('button', { name: 'ORN-LGH-1 için hizmet kartı aç' }));
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni?tur=hizmet&ad=ORN+kaplama&logoKodu=ORN-LGH-1');
  });

  it('malzeme ve hizmet aynı listede, sayıları ayrı yazar', async () => {
    sunucuKur({ hizmet: HIZMETLER });
    ac();
    await ara();
    expect(await screen.findByText(/^5 malzeme, 3 hizmet kartı · /)).toBeTruthy();
    expect(await screen.findByText('ORN-LG-1040')).toBeTruthy();
    expect(screen.getByText('ORN-LGH-1')).toBeTruthy();
    expect(screen.getByText("Logo'da 5 malzeme, 3 hizmet kartı bulundu.").getAttribute('aria-live')).toBe('polite');
  });

  it('katalogda kart varken tek satır hizmetleri de sayar', async () => {
    sunucuKur({ arama: BOS, hizmet: HIZMETLER });
    ac(<Deneme katalogdaVar />);
    await ara();
    fireEvent.click(await screen.findByRole('button', { name: "Logo'da bulunanları göster (3)" }));
    expect(await screen.findByText('ORN-LGH-1')).toBeTruthy();
  });

  it('hizmet aramasını beklerken "bulunamadı" denmez; hata notta yazar ve yeniden aranır', async () => {
    let birak: (r: Response) => void = () => {};
    let sira = 0;
    const istekler = sunucuKur({ arama: BOS, hizmet: () => { sira += 1; return sira === 1 ? new Promise<Response>((c) => { birak = c; }) : json(200, HIZMETLER); } });
    ac();
    await ara();
    expect(await screen.findByText('Logo hizmet kartlarında aranıyor…')).toBeTruthy();
    expect(screen.queryByText("Logo'da da bulunamadı")).toBeNull();
    await act(async () => { birak(json(200, { durum: 'hata', ileti: 'ORN', kartlar: [] })); await Promise.resolve(); });
    expect(await screen.findByText(/Logo hizmet kartları aranamadı/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hizmetlerde yeniden ara' }));
    expect(await screen.findByText('ORN-LGH-1')).toBeTruthy();
    expect(hizmetIstekleri(istekler)).toHaveLength(2);
  });

  it.each([['kapalı', () => json(200, { durum: 'kapali', ileti: null, kartlar: [] })], ['yetkisiz', () => json(403, { kod: 'YETKI', mesaj: 'yok' })]])('hizmet araması %s ise not çıkmaz', async (_ad, hizmet) => {
    sunucuKur({ arama: BOS, hizmet });
    ac();
    await ara();
    expect(await screen.findByText("Logo'da da bulunamadı")).toBeTruthy();
    expect(screen.queryByText(/hizmet kartları aranamadı/)).toBeNull();
  });

  it('malzeme araması hata verirse hizmet için de istek gitmez', async () => {
    const istekler = sunucuKur({ arama: { durum: 'hata', ileti: 'ORN hata', kartlar: [] }, hizmet: HIZMETLER });
    ac();
    await ara();
    await screen.findByRole('alert');
    expect(hizmetIstekleri(istekler)).toEqual([]);
  });

  it('20 hizmet dönerse daraltma notu çıkar', async () => {
    sunucuKur({ arama: BOS, hizmet: { durum: 'tamam', ileti: null, kartlar: Array.from({ length: 20 }, (_, i) => ({ logoKayitNo: i, kod: `ORN-Y-${String(i)}`, ad: null, coreda: false })) } });
    ac();
    await ara();
    expect(await screen.findByText('Daha çok sonuç olabilir; aramayı daraltın.')).toBeTruthy();
  });
});
