import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { PlanAdediGovdesi, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { UrunKapasitesi } from './UrunKapasitesi.tsx';
import { AYLAR, ayli, cevap, istasyon, op, planli, urun } from './test-veri.ts';

let yazilan: PlanAdediGovdesi[] = [];
let yazma: () => Response | Promise<Response> = () => json(200, { surum: 9 });
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function kur(cevapVer: (yol: string) => Response, adres = '/plan/urun-kapasitesi', islemler: string[] = ['sayfa.recete-rota']): string[] {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn((a: string, secenek?: RequestInit) => {
    const yol = a.replace(/^\/api/, '');
    if (secenek?.method === 'POST') { yazilan.push(JSON.parse(String(secenek.body)) as PlanAdediGovdesi); return Promise.resolve(yazma()); }
    if (yol === '/oturum') return Promise.resolve(json(200, { kullanici: { id: 1, ad: 'ORN', islemler } }));
    istekler.push(yol);
    return Promise.resolve(cevapVer(yol));
  }));
  const Adres = () => <output data-testid="adres">{useLocation().search}</output>;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[adres]}><BildirimSaglayici><UrunKapasitesi /><Adres /></BildirimSaglayici></MemoryRouter></QueryClientProvider>);
  return istekler;
}
const goster = (c: UrunKapasitesiCevabi, adres?: string, islemler?: string[]) => kur(() => json(200, c), adres, islemler);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); yazilan = []; yazma = () => json(200, { surum: 9 }); });

// Ayda 100 saatlik tek istasyon: ORN-1 ayda 60 + 60 saat, ORN-2 80 saat ister.
const iki = cevap([
  urun(2, ayli({ 0: 80 }), [op(10, 1, ayli({ 0: 80 }))]),
  urun(1, ayli({ 0: 1300 }), [op(10, 1, ayli({ 0: 1300 })), op(20, null, ayli({ 0: 1300 }), { fason: true, terminGun: 7, dkAdet: null, birimDk: null, yukDk: ayli({}) })]),
], [istasyon({ id: 1 })]);
const satiri = (ad: string | RegExp): HTMLElement => screen.getByRole('rowheader', { name: ad }).closest('tr')!;

describe('Ürün kapasite planı ekranı (5548)', () => {
  it('yetişmeyen ürün önce açılır; başlık, darboğaz ve paylaşım cümlesi; fason satırı sayı uydurmaz', async () => {
    goster(iki);
    const s = await screen.findByRole('region', { name: 'Sonuç' });
    expect(within(s).getByText('ORN-1')).toBeTruthy();
    expect(within(s).getByRole('heading').textContent).toBe('Yetişmiyor: Aralık 2027 sonunda 170 adet eksik kalır');
    expect(s.textContent).toContain('Darboğaz ORN İstasyon 1');
    expect(screen.getByText('Dönüş 7 gün; firmanın adet sınırı bilinmiyor')).toBeTruthy();
    expect(within(satiri(/Plan adedi/)).getAllByRole('textbox')[0]).toHaveProperty('value', '1.300');
  });

  it('operasyon açılınca adedin nereden çıktığı görünür; öteki ürünler sayılmayınca saat tek ürünündür', async () => {
    goster(iki);
    fireEvent.click(await screen.findByRole('button', { name: /OP 10/ }));
    expect(within(satiri('Tezgâhın toplam saati')).getAllByRole('cell')[0]!.textContent).toBe('100');
    expect(within(satiri('Etkinlik')).getAllByRole('cell')[0]!.textContent).toBe('%80');
    expect(within(satiri('Bu ürüne düşen saat')).getAllByRole('cell')[0]!.textContent).toBe('94bölündü');
    // 480 dk x 20 gün x 2 tezgâh x %80 / 60 dk.
    expect(within(satiri(/günde 1 vardiyayla/)).getAllByRole('cell')[0]!.textContent).toBe('256');
    fireEvent.click(screen.getByRole('checkbox', { name: /Öteki ürünlerin işini de say/ }));
    expect(within(satiri('Bu ürüne düşen saat')).getAllByRole('cell')[0]!.textContent).toBe('100');
    expect(within(satiri('Öteki ürünlere giden saat')).getAllByRole('cell')[0]!.textContent).toBe('—');
  });

  it('ürün, dönem ve etkinlik adrestedir; dönem ve etkinlik sunucudan yeniden okunur', async () => {
    const istekler = goster(iki, '/plan/urun-kapasitesi?urun=2');
    expect(within(await screen.findByRole('region', { name: 'Sonuç' })).getByText('ORN-2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '3 ay ileri' }));
    await waitFor(() => { expect(istekler.at(-1)).toBe('/plan/urun-kapasitesi?ilkAy=2027-04'); });
    fireEvent.click(screen.getByRole('button', { name: 'Gerçekleşen, son 3 ay' }));
    await waitFor(() => { expect(istekler.at(-1)).toBe('/plan/urun-kapasitesi?ilkAy=2027-04&etkinlik=gerceklesen'); });
    expect(screen.getByTestId('adres').textContent).toBe('?urun=2&ilkAy=2027-04&etkinlik=gerceklesen');
    fireEvent.click(within(screen.getByRole('group', { name: 'Yetişmeyen ürünler' })).getByRole('button', { name: /ORN-1/ }));
    expect(within(screen.getByRole('region', { name: 'Sonuç' })).getByText('ORN-1')).toBeTruthy();
  });

  it('geri kaldığı kesin ürün sonucu eksik olsa da listededir; kesin olan yoksa sonucu eksik ürün sayısı yazar', async () => {
    const adet = ayli({ 0: 220 });
    goster(cevap([urun(1, adet, [op(10, 1, adet)], { terminsiz: 5 })], [istasyon({ id: 1 })]));
    expect(within(await screen.findByRole('group', { name: 'Yetişmeyen ürünler' })).getByRole('button', { name: /ORN-1.*Geriden gelir, sonuç eksik/ })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    goster(cevap([urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 }))], { terminsiz: 5 })], [istasyon({ id: 1 })]));
    expect(await screen.findByText('1 ürünün sonucu eksik; geri kaldığı kesin olan yok.')).toBeTruthy();
  });

  it('önceki boş ayda yapılan iş kendi satırında yazar; öne üretme kapanınca satır kalkar', async () => {
    const adet = ayli({ 1: 250 });
    goster(cevap([urun(1, adet, [op(10, 1, adet)])], [istasyon({ id: 1 })]));
    await screen.findByRole('region', { name: 'Rota ve aylar' });
    const sut = (ad: RegExp) => within(satiri(ad)).getAllByRole('cell')[1]!.textContent;
    expect([sut(/OP 10/), sut(/^Önceden yapılan/), sut(/^Çıkabilecek adet/), sut(/Birikmiş açık/)]).toEqual(['100−50', '100', '200', '−50']);
    fireEvent.click(screen.getByRole('checkbox', { name: /Boş ayda öne üret/ }));
    expect(screen.queryByRole('rowheader', { name: /^Önceden yapılan/ })).toBeNull();
  });

  it('yarı yoldaki işte fark ve renk operasyonun kalanına göredir: başlık yetişir derken hücre kırmızı olmaz', async () => {
    const t = ayli({ 0: 130 }), kalan = ayli({ 0: 10 });
    goster(cevap([urun(1, ayli({}), [op(10, 1, kalan), op(20, 2, t, { dkAdet: 6, birimDk: 6, yukDk: t.map((x) => x * 6) })], { emirli: t })], [istasyon({ id: 1 }), istasyon({ id: 2 })]));
    expect(within(await screen.findByRole('region', { name: 'Sonuç' })).getByRole('heading').textContent).toBe('Her ay yetişir');
    const h = within(satiri(/OP 10/)).getAllByRole('cell')[0]!;
    expect([h.textContent, h.getAttribute('data-ton')]).toEqual(['100+90', null]);
  });

  it('K18: geçmiş ayda plan ve sonuç yazılmaz, "geçti" yazar', async () => {
    goster({ ...iki, ilkAy: '2026-11' });
    await screen.findByRole('region', { name: 'Rota ve aylar' });
    expect(screen.getAllByText('geçti')).toHaveLength(2);
    expect(within(satiri(/Plan adedi/)).getAllByRole('cell').slice(0, 3).map((x) => x.querySelector('input')?.value ?? x.textContent)).toEqual(['—', '—', '1.300']);
    expect(within(satiri(/Birikmiş açık/)).getAllByRole('cell')[0]!.textContent).toBe('—');
  });

  it('süresi olmayan operasyonda neden ve rotanın bağlantısı; rotayı göremeyende bağlantı yok; "yetişir" yazmaz', async () => {
    const c = cevap([urun(5, ayli({ 0: 10 }), [op(30, 1, ayli({}), { suresizAdet: 10, dkAdet: null, birimDk: null })])], [istasyon({ id: 1 })]);
    goster(c);
    expect((await screen.findByRole('region', { name: 'Sonuç' })).textContent).toContain('Sonuç eksik');
    expect((await screen.findByRole('link', { name: 'Rotayı aç' })).getAttribute('href')).toBe('/recete-rota/schema?urun=5');
    expect(document.body.textContent).not.toMatch(/Her ay yetişir/);
    cleanup(); vi.unstubAllGlobals();
    goster(c, undefined, []);
    await screen.findByText(/OP 30 İş 30: süresi yok/);
    expect(screen.queryByRole('link', { name: 'Rotayı aç' })).toBeNull();
  });

  it('bugünkü rotada olmayan iş ayrı başlıktadır; stok okuyamayana stok yazılmaz; Gerçekleşen yetkisizde nedenini söyler', async () => {
    goster(cevap([urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 })), op(15, 1, ayli({ 0: 5 }), { tur: 'eski' })], { serbestStok: null })], [istasyon({ id: 1 })], { gerceklesenAcik: false, stokGorunur: false }));
    expect(await screen.findByText('Bugünkü rotada olmayan işler')).toBeTruthy();
    expect(screen.queryByText('Serbest stok')).toBeNull();
    expect(screen.queryByRole('button', { name: /Gerçekleşen/ })).toBeNull();
    expect(screen.getByText(/Gerçekleşen için tezgâh verimliliğini/)).toBeTruthy();
  });

  it('boş veride tablo çizilmez; hata iletisi yeniden denenir; dokuz geri kalan üründe ilk üçü görünür', async () => {
    goster(cevap([], []));
    expect(await screen.findByText('Açık sipariş ve üretim emri yok')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    let n = 0;
    kur(() => { n += 1; return n === 1 ? json(500, {}) : json(200, iki); });
    fireEvent.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByRole('region', { name: 'Sonuç' })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    goster(cevap(Array.from({ length: 9 }, (_, i) => urun(i + 1, ayli({ 0: 2000 + i }), [op(10, 1, ayli({ 0: 2000 + i }))])), [istasyon({ id: 1 })], { aylar: AYLAR }));
    const g = await screen.findByRole('group', { name: 'Yetişmeyen ürünler' });
    expect(within(g).getAllByRole('button')).toHaveLength(4);
    fireEvent.click(within(g).getByRole('button', { name: 'Tümünü göster (9)' }));
    expect(within(g).getAllByRole('button')).toHaveLength(10);
  });

  // ---------- D2: elle yazılan plan ----------
  const kutu = (ad: string): HTMLInputElement => screen.getByRole('textbox', { name: `${ad} plan adedi` });
  const yaz = (k: HTMLInputElement, deger: string, tus?: string): void => { fireEvent.focus(k); fireEvent.change(k, { target: { value: deger } }); if (tus === undefined) fireEvent.blur(k); else fireEvent.keyDown(k, { key: tus }); };
  const bitti = () => waitFor(() => { expect(screen.queryByText('Kaydediliyor')).toBeNull(); });
  const uc = urun(1, ayli({ 0: 100, 1: 100 }), [op(10, 1, ayli({ 0: 100, 1: 100 }))]);

  it('D2: kutudan çıkınca ürünün bütün planı ve bugünkü geleni gider; değişmediyse, Escape ve geçersiz yazıda istek yoktur', async () => {
    goster(cevap([uc], [istasyon({ id: 1 })]));
    await screen.findByRole('region', { name: 'Sonuç' });
    yaz(kutu('Ocak 2027'), '100');
    yaz(kutu('Ocak 2027'), '70', 'Escape');
    expect(kutu('Ocak 2027').value).toBe('100');
    yaz(kutu('Ocak 2027'), '10,5');
    expect(screen.getByRole('alert').textContent).toBe('Tam sayı yazın');
    expect([yazilan, kutu('Ocak 2027').value]).toEqual([[], '10,5']);
    yaz(kutu('Ocak 2027'), '60');
    await waitFor(() => { expect(yazilan).toEqual([{ malzemeNo: 1, surum: null, aylar: [{ ay: '2027-01', adet: 60, gelen: 100 }, { ay: '2027-02', adet: 100, gelen: 100 }] }]); });
    await bitti();
  });

  it('D2 K5: başkası yazdıysa yazılan kutuda kalır, nedeni altında yazar ve kutudan çıkınca kendiliğinden yeniden gönderilmez', async () => {
    const istekler = goster(cevap([planli(uc, { 0: 100, 1: 100 })], [istasyon({ id: 1 })]));
    await screen.findByRole('region', { name: 'Sonuç' });
    yazma = () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti', ayrinti: { neden: 'eski-surum' } });
    yaz(kutu('Ocak 2027'), '60', 'Enter');
    expect((await screen.findByRole('alert')).textContent).toContain('Başkası değiştirdi');
    await waitFor(() => { expect(istekler.length).toBe(2); });
    await bitti();
    fireEvent.blur(kutu('Ocak 2027'));
    // Gönderim bir sonraki turda çıkar; gitmediği ancak o turdan sonra bilinir.
    await act(() => new Promise((t) => { setTimeout(t, 30); }));
    expect([yazilan.length, yazilan[0]!.surum, kutu('Ocak 2027').value]).toEqual([1, 3, '60']);
    fireEvent.keyDown(kutu('Ocak 2027'), { key: 'Enter' });
    await waitFor(() => { expect(yazilan).toHaveLength(2); });
  });

  it('D2: kayıt sürerken yazılan aylar yutulmaz; sıraya girer, dönen sürümle tek istekte gider; süren ay yeniden yazılırsa son yazılan kalır', async () => {
    const dort = urun(1, ayli({ 0: 100, 1: 100, 2: 100, 3: 100 }), [op(10, 1, ayli({ 0: 100, 1: 100, 2: 100, 3: 100 }))]);
    goster(cevap([dort], [istasyon({ id: 1 })]));
    await screen.findByRole('region', { name: 'Sonuç' });
    const acik: (() => void)[] = [];
    yazma = () => new Promise((t) => { acik.push(() => { t(json(200, { surum: 8 + acik.length })); }); });
    yaz(kutu('Ocak 2027'), '150');
    await waitFor(() => { expect(acik).toHaveLength(1); });
    yaz(kutu('Şubat 2027'), '250'); yaz(kutu('Mart 2027'), '350'); yaz(kutu('Nisan 2027'), '410');
    // Ocak eski değerine döndürülür: ekrandaki eski sayıya eşit olması "değişmedi" demek değildir.
    yaz(kutu('Ocak 2027'), '100');
    yaz(kutu('Şubat 2027'), '999', 'Escape');
    expect(['Ocak', 'Şubat', 'Mart', 'Nisan'].map((a) => kutu(`${a} 2027`).value)).toEqual(['100', '250', '350', '410']);
    expect((screen.getByRole('button', { name: 'Kalanı güne göre dağıt' }) as HTMLButtonElement).disabled).toBe(true);
    acik[0]!();
    await waitFor(() => { expect(acik).toHaveLength(2); });
    expect(yazilan.map((g) => [g.surum, g.aylar.map((a) => a.adet)])).toEqual([[null, [150, 100, 100, 100]], [9, [100, 250, 350, 410]]]);
    acik[1]!();
    await bitti();
    expect(yazilan).toHaveLength(2);
  });

  it('5687: kayıt bitip yeni sayılar ekrana gelmeden yazılan ay son kaydın sürümü ve aylarıyla gider; yeni sayılar gelince dayanak onlardır', async () => {
    let c = cevap([uc], [istasyon({ id: 1 })]), surum = 8;
    kur(() => json(200, c));
    await screen.findByRole('region', { name: 'Sonuç' });
    yazma = () => { surum += 1; return json(200, { surum }); };
    yaz(kutu('Ocak 2027'), '60');
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    await bitti();
    // Yenilenen cevap hâlâ kayıttan önceki sayılardır: ekran kaydın gerisindedir.
    yaz(kutu('Şubat 2027'), '70');
    await waitFor(() => { expect(yazilan).toHaveLength(2); });
    await bitti();
    expect(yazilan.map((g) => [g.surum, g.aylar.map((a) => a.adet)])).toEqual([[null, [60, 100]], [9, [60, 70]]]);
    // Başkası daha yeni bir plan yazdı ve ekrana geldi.
    c = cevap([planli(uc, { 0: 10, 1: 20 }, { surum: 14 })], [istasyon({ id: 1 })]);
    fireEvent.click(screen.getByRole('button', { name: '3 ay ileri' })); fireEvent.click(await screen.findByRole('button', { name: '3 ay geri' }));
    await waitFor(() => { expect(kutu('Ocak 2027').value).toBe('10'); });
    yaz(kutu('Ocak 2027'), '11');
    await waitFor(() => { expect(yazilan).toHaveLength(3); });
    expect([yazilan[2]!.surum, yazilan[2]!.aylar.map((a) => a.adet)]).toEqual([14, [11, 20]]);
  });

  it('D2: sıradaki aylar reddedilince hepsi kutuda ve nedeniyle kalır; biri kaydolunca ötekinin uyarısı silinmez', async () => {
    goster(cevap([uc], [istasyon({ id: 1 })]));
    await screen.findByRole('region', { name: 'Sonuç' });
    const acik: (() => void)[] = [];
    yazma = () => new Promise((t) => { acik.push(() => { t(json(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti', ayrinti: { neden: 'eski-surum' } })); }); });
    yaz(kutu('Ocak 2027'), '60');
    await waitFor(() => { expect(acik).toHaveLength(1); });
    yaz(kutu('Şubat 2027'), '70');
    acik[0]!();
    await waitFor(() => { expect(screen.getAllByRole('alert')).toHaveLength(2); });
    await bitti();
    expect([yazilan.length, kutu('Ocak 2027').value, kutu('Şubat 2027').value]).toEqual([1, '60', '70']);
    yazma = () => json(200, { surum: 9 });
    yaz(kutu('Ocak 2027'), '61');
    await waitFor(() => { expect(yazilan).toHaveLength(2); });
    await bitti();
    expect([screen.getAllByRole('alert').length, kutu('Şubat 2027').value, yazilan[1]!.aylar[1]!.adet]).toEqual([1, '70', 100]);
  });

  it('D2: ret sonrası sayılar yenilenirken yazılan ay da ya gider ya nedeniyle kalır; sessizce beklemez', async () => {
    let oku: (() => void) | null = null, okuma = 0;
    kur(() => json(200, cevap([uc], [istasyon({ id: 1 })])));
    await screen.findByRole('region', { name: 'Sonuç' });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (a: string, s?: RequestInit) => {
      if (s?.method !== 'POST' && a.includes('/plan/urun-kapasitesi')) { okuma += 1; await new Promise<void>((t) => { oku = t; }); }
      return asil(a, s);
    }));
    yazma = () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti', ayrinti: { neden: 'eski-surum' } });
    yaz(kutu('Ocak 2027'), '60');
    await waitFor(() => { expect(okuma).toBe(1); });
    yaz(kutu('Şubat 2027'), '70');
    oku!();
    await bitti();
    await act(() => new Promise((t) => { setTimeout(t, 30); }));
    const uyarili = kutu('Şubat 2027').getAttribute('aria-invalid') === 'true', gitti = yazilan.some((g) => g.aylar[1]!.adet === 70);
    expect([kutu('Şubat 2027').value, uyarili || gitti]).toEqual(['70', true]);
  });

  it('D2: kayıt sürerken başka ürüne geçilirse reddedilen kayıt yine haber verir', async () => {
    goster(iki, '/plan/urun-kapasitesi?urun=1');
    await screen.findByRole('region', { name: 'Sonuç' });
    let cevapla: (() => void) | null = null;
    yazma = () => new Promise((t) => { cevapla = () => { t(json(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti', ayrinti: { neden: 'eski-surum' } })); }; });
    yaz(kutu('Ocak 2027'), '60');
    await waitFor(() => { expect(cevapla).not.toBeNull(); });
    fireEvent.click(within(screen.getByRole('group', { name: 'Yetişmeyen ürünler' })).getByRole('button', { name: /ORN-2/ }));
    cevapla!();
    expect(await screen.findByText(/Başkası değiştirdi/)).toBeTruthy();
  });

  it('D2: "siparişten gelene dön" sürerken yazılan ay, öteki ayların siparişten gelenini silmez', async () => {
    goster(cevap([planli(uc, { 0: 150, 1: 50 })], [istasyon({ id: 1 })]));
    await screen.findByRole('region', { name: 'Sonuç' });
    const acik: (() => void)[] = [];
    yazma = () => new Promise((t) => { acik.push(() => { t(json(200, { surum: 8 + acik.length })); }); });
    fireEvent.click(screen.getByRole('button', { name: 'Siparişten gelene dön' }));
    await waitFor(() => { expect(acik).toHaveLength(1); });
    yaz(kutu('Ocak 2027'), '70');
    acik[0]!();
    await waitFor(() => { expect(acik).toHaveLength(2); });
    expect(yazilan[1]).toEqual({ malzemeNo: 1, surum: 9, aylar: [{ ay: '2027-01', adet: 70, gelen: 100 }, { ay: '2027-02', adet: 100, gelen: 100 }] });
    acik[1]!();
    await bitti();
  });

  it('D2: kutu en çok plan adedini aşan yazıyı göndermez, sınırı yazar', async () => {
    goster(cevap([uc], [istasyon({ id: 1 })]));
    await screen.findByRole('region', { name: 'Sonuç' });
    yaz(kutu('Ocak 2027'), '99999999');
    expect(screen.getByRole('alert').textContent).toContain('En çok');
    await act(() => new Promise((t) => { setTimeout(t, 30); }));
    expect(yazilan).toEqual([]);
  });

  it('D2: elle yazılan ayın ipucu siparişten geleni söyler; yalnız renkle ayrılmaz', async () => {
    goster(cevap([planli(uc, { 0: 60, 1: 100 })], [istasyon({ id: 1 })]));
    await screen.findByRole('region', { name: 'Sonuç' });
    expect(['Ocak', 'Şubat'].map((a) => kutu(`${a} 2027`).title)).toEqual(['Siparişten gelen 100', '']);
    expect(document.getElementById(kutu('Ocak 2027').getAttribute('aria-describedby')!)!.textContent).toBe('Siparişten gelen 100');
  });

  it('D2 K6, K7: dağıtım toplamı korur; geri al önceki planı kendi dayanağıyla ve dönen sürümle yazar; boş kutu ve "siparişten gelene dön"', async () => {
    const p = planli(uc, { 0: 150, 1: 50 }, { aylar: [{ ay: '2027-01', adet: 190, gelen: 140 }, { ay: '2027-02', adet: 50, gelen: 100 }] });
    goster(cevap([p], [istasyon({ id: 1, gun: AYLAR.map((_, i) => (i < 7 ? 20 : 0)) })]));
    fireEvent.click(await screen.findByRole('button', { name: 'Kalanı güne göre dağıt' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    const adetler = yazilan[0]!.aylar.map((a) => a.adet);
    expect([adetler.length, adetler.reduce((a, b) => a + b, 0), Math.max(...adetler) - Math.min(...adetler)]).toEqual([7, 200, 1]);
    fireEvent.click(await screen.findByRole('button', { name: 'geri al' }));
    await waitFor(() => { expect(yazilan[1]).toEqual({ malzemeNo: 1, surum: 9, aylar: p.plan!.aylar }); });
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'geri al' })).toBeNull(); });
    yaz(kutu('Ocak 2027'), '');
    await waitFor(() => { expect(yazilan[2]!.aylar[0]).toEqual({ ay: '2027-01', adet: 100, gelen: 100 }); });
    await bitti();
    fireEvent.click(screen.getByRole('button', { name: 'Siparişten gelene dön' }));
    await waitFor(() => { expect(yazilan[3]).toEqual({ malzemeNo: 1, surum: 3, aylar: [] }); });
  });

  it('D2: elle yazılan plan kimin ne zaman yazdığıyla, siparişten gelen ve geç satırıyla görünür; fazlası tek basışla kalkar; yazamayan kutu görmez', async () => {
    const p = planli(uc, { 0: 50, 1: 150, 2: 40 }, { gec: ayli({ 1: 50 }), gecToplam: 50, tahmin: 40 });
    goster(cevap([p], [istasyon({ id: 1 })]));
    expect((await screen.findByRole('rowheader', { name: /Plan adedi/ })).textContent).toContain('Elle yazıldı: ORN Planlamacı, 04.01.2027 09:30');
    expect(within(satiri(/Siparişten gelen/)).getAllByRole('cell')[0]!.textContent).toBe('100');
    expect(within(satiri(/Teslimden geç planlanan/)).getAllByRole('cell')[1]!.textContent).toBe('50');
    fireEvent.click(screen.getByRole('button', { name: 'Fazlasını kaldır' }));
    await waitFor(() => { expect(yazilan[0]!.aylar).toEqual([{ ay: '2027-01', adet: 50, gelen: 100 }, { ay: '2027-02', adet: 150, gelen: 100 }]); });
    cleanup(); vi.unstubAllGlobals();
    goster(cevap([p], [istasyon({ id: 1 })], { yazabilir: false }));
    expect(within((await screen.findByRole('rowheader', { name: /Plan adedi/ })).closest('tr')!).getAllByRole('cell')[0]!.textContent).toBe('50');
    expect([screen.queryAllByRole('textbox', { name: /plan adedi/ }).length, screen.queryByRole('button', { name: /dağıt|Fazlasını|gelene dön/ })]).toEqual([0, null]);
  });

  it('D2 K13: düğme sonucunu basmadan yazar; basınca ekran denemeye geçer, istek gitmez; kaldırınca döner; plan yazılırsa deneme sayısı kaydolmaz', async () => {
    const istekler = goster(iki);
    const b = await screen.findByRole('region', { name: 'Ne yaparsam yetişir?' });
    const baslik = () => within(screen.getByRole('region', { name: 'Sonuç' })).getByRole('heading').textContent;
    const tezgah = within(b).getByRole('button', { name: /1 tezgâh daha/ });
    const once = baslik(), n = istekler.length;
    expect(tezgah.textContent).toContain('Geriden gelir');
    expect(within(b).getByText(/süresi en çok .* dk olmalı|parça süresi ne kadar kısalsa/)).toBeTruthy();
    fireEvent.click(tezgah);
    expect(baslik()).not.toBe(once);
    const denenen = screen.getByRole('region', { name: 'Denenen' });
    expect(denenen.textContent).toContain('plana ve vardiyalara dokunmaz');
    yaz(kutu('Ocak 2027'), '1200');
    await waitFor(() => { expect(yazilan[0]!.aylar).toEqual([{ ay: '2027-01', adet: 1200, gelen: 1300 }]); });
    fireEvent.click(await within(screen.getByRole('region', { name: 'Denenen' })).findByRole('button', { name: 'Hepsini kaldır' }));
    expect([baslik(), screen.queryByRole('region', { name: 'Denenen' })]).toEqual([once, null]);
    await waitFor(() => { expect(istekler.length).toBe(n + 1); });
  });

  it('D2: açık yoksa deneme bölümü çizilmez; dolu vardiyada düğme kapalı ve nedeni yazar', async () => {
    goster(cevap([uc], [istasyon({ id: 1 })]));
    await screen.findByRole('region', { name: 'Sonuç' });
    expect(screen.queryByRole('region', { name: 'Ne yaparsam yetişir?' })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    const t = ayli({ 0: 5000 });
    goster(cevap([urun(1, t, [op(10, 1, t)])], [istasyon({ id: 1, takvimDk: AYLAR.map(() => 40 * 1440), bosCumartesi: AYLAR.map(() => 0) })]));
    const b = await screen.findByRole('region', { name: 'Ne yaparsam yetişir?' });
    expect([/vardiya daha/, /Cumartesi/].map((x) => { const d = within(b).getByRole('button', { name: x }); return [(d as HTMLButtonElement).disabled, d.querySelector('small')!.textContent]; })).toEqual([[true, 'Bir vardiya daha sığmıyor; gün zaten dolu'], [true, 'Boş Cumartesi yok']]);
  });
});
