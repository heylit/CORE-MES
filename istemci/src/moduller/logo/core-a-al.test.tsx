import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoAynaListesiCevabi } from '#paylasilan/sozlesme/logo.ts';
import { ApiHatasi, api } from '../../ortak/veri/api.ts';
import type * as CsvModulu from '../../ortak/veri/csv.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { LogoAynaTablosu, olasiEslesme } from './AynaTablosu.tsx';

const csvIndirSahte = vi.hoisted(() => vi.fn());
vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<typeof CsvModulu>(), csvIndir: csvIndirSahte }));

// 4515 D3a: "Logo'da eksik" tablosunda geçmiş fişin "CORE'a al" düğmesi; olası eşleşmede (R1) aday numarası onaylanınca yeniden gönderilir.
// Sunucu cevapları sahte (ORN-).
const satir = (n: number, gecmis: boolean): LogoAynaListesiCevabi['satirlar'][number] => ({
  logoKayitNo: n, logoNo: `ORN-${String(n)}`, tarih: '2026-10-10', cariKodu: 'ORN-C-1', firmaAdi: 'ORN Firma', durum: 'salt',
  nedenler: ['ORN neden'], sonDeneme: '2026-12-12T08:00:00Z', net: null, paraBirimi: null, satirlar: [], gecmis,
});
const LISTE: LogoAynaListesiCevabi = { satirlar: [satir(1, true), satir(2, false)], toplam: 2, sayfa: 1, sayfaBoyu: 25 };
const OLASI = new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'ORN olası', ayrinti: { olasiEslesme: 'SS-2026-001' } });

function ciz(alabilir: boolean, liste: LogoAynaListesiCevabi = LISTE) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const gecersiz = vi.spyOn(istemci, 'invalidateQueries');
  vi.spyOn(api, 'get').mockResolvedValue(liste as never);
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
      <LogoAynaTablosu tur="satis-siparisi" alabilir={alabilir} />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  return { gecersiz };
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
// 4540 (4): "CORE'a al" önce özet penceresini açar; gönderim pencerede onaylanınca gider.
async function almayiOnayla(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: "Siparişi CORE'a al" }));
  const ozet = await screen.findByRole('dialog', { name: /^CORE'a al: Logo / });
  fireEvent.click(within(ozet).getByRole('button', { name: 'Satış siparişi aç' }));
}

describe('4515 D3a "CORE\'a al"', () => {
  it('düğme yalnız alabilen kişide ve yalnız geçmiş satırda', async () => {
    ciz(false);
    await screen.findByText('ORN-1');
    expect(screen.queryByRole('button', { name: "Siparişi CORE'a al" })).toBeNull();
    cleanup();
    ciz(true);
    await screen.findByText('ORN-1');
    expect(screen.getAllByRole('button', { name: "Siparişi CORE'a al" })).toHaveLength(1);
    const satirlar = screen.getAllByRole('row');
    expect(within(satirlar.find((r) => within(r).queryByText('ORN-1') !== null)!).getByRole('button', { name: "Siparişi CORE'a al" })).toBeTruthy();
  });

  it('önce özet penceresi: açılacak kayıt ve kalemler görünür, Vazgeç göndermez (4540)', async () => {
    ciz(true);
    const post = vi.spyOn(api, 'post');
    fireEvent.click(await screen.findByRole('button', { name: "Siparişi CORE'a al" }));
    const ozet = await screen.findByRole('dialog', { name: /^CORE'a al: Logo / });
    expect(within(ozet).getByText(/CORE'da satış siparişi açılır\. Logo'daki fişe yazılmaz/)).toBeTruthy();
    fireEvent.click(within(ozet).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post).not.toHaveBeenCalled();
  });

  it('engelleyen kalem eksiğinde açma düğmesi kapalı; yalnız sevkli satır durdurmaz (4540 D4)', async () => {
    const kalem = (eksik: string | null) => ({ kod: 'ORN-K', ad: 'ORN mil', miktar: '4', birim: 'adet', birimFiyat: null, tutar: null, eksik });
    ciz(true, { ...LISTE, satirlar: [{ ...satir(1, true), satirlar: [kalem(null), kalem("CORE'da yok")] }] });
    fireEvent.click(await screen.findByRole('button', { name: "Siparişi CORE'a al" }));
    let ozet = await screen.findByRole('dialog', { name: /^CORE'a al: Logo / });
    expect(within(ozet).getByRole('alert').textContent).toContain('1 kalemde eksik var');
    expect((within(ozet).getByRole('button', { name: 'Satış siparişi aç' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    ciz(true, { ...LISTE, satirlar: [{ ...satir(1, true), satirlar: [kalem(null), kalem('Sevk edilmiş')] }] });
    fireEvent.click(await screen.findByRole('button', { name: "Siparişi CORE'a al" }));
    ozet = await screen.findByRole('dialog', { name: /^CORE'a al: Logo / });
    expect(within(ozet).queryByRole('alert')).toBeNull();
    expect(within(ozet).getByText('Sevk edilmiş, alınmaz')).toBeTruthy();
    expect((within(ozet).getByRole('button', { name: 'Satış siparişi aç' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('özet onaylanınca gönderir (tekrar kimliğiyle); açılan kaydı bildirir, satırı yan pencerede açmaz, liste ve sayılar tazelenir', async () => {
    const { gecersiz } = ciz(true);
    const post = vi.spyOn(api, 'post').mockResolvedValue({ coreId: 5, coreNo: 'SS-2026-005' } as never);
    await almayiOnayla();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0]?.[0]).toBe('/logo/ayna/satis-siparisi/1/al');
    expect(post.mock.calls[0]?.[1]).toEqual({ onay: null });
    expect(typeof post.mock.calls[0]?.[2]?.istekKimligi).toBe('string');
    expect(await screen.findByText('CORE satış siparişi açıldı: SS-2026-005.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(gecersiz).toHaveBeenCalledWith({ queryKey: ['logo', 'ayna', 'satis-siparisi'] }));
    expect(gecersiz).toHaveBeenCalledWith({ queryKey: ['siparisler'] });
  });

  it('olası eşleşmede aday numarası onay penceresinde; Vazgeç göndermez, "Yine de al" adayın numarasıyla yeniden gönderir', async () => {
    ciz(true);
    const post = vi.spyOn(api, 'post').mockRejectedValueOnce(OLASI).mockRejectedValueOnce(OLASI)
      .mockResolvedValueOnce({ coreId: 6, coreNo: 'SS-2026-006' } as never);
    await almayiOnayla();
    let pencere = await screen.findByRole('dialog', { name: "CORE'a al" });
    expect(within(pencere).getByText(/SS-2026-001 kaydında aynı kart ve miktar var/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post).toHaveBeenCalledTimes(1);
    await almayiOnayla();
    pencere = await screen.findByRole('dialog', { name: "CORE'a al" });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yine de al' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(post.mock.calls[2]?.[1]).toEqual({ onay: 'SS-2026-001' });
    expect(await screen.findByText('CORE satış siparişi açıldı: SS-2026-006.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('başka ret (eksik, çift sayım) iletiyle bildirilir; onay penceresi açılmaz', async () => {
    ciz(true);
    vi.spyOn(api, 'post').mockRejectedValue(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'ORN CORE\'a alınamadı; eksikler satırda yazılı.' }));
    await almayiOnayla();
    expect(await screen.findByText(/ORN CORE'a alınamadı/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('olası eşleşme yalnız çakışma hatasının ayrıntısından okunur', () => {
    expect(olasiEslesme(OLASI)).toBe('SS-2026-001');
    expect(olasiEslesme(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'x' }))).toBeNull();
    expect(olasiEslesme(new ApiHatasi(400, { kod: 'DOGRULAMA', mesaj: 'x', ayrinti: { olasiEslesme: 'SS-1' } }))).toBeNull();
    expect(olasiEslesme(new Error('x'))).toBeNull();
  });
});

// 4552/4553: firma sütunu Logo'daki adı yazar; CORE'da karşılığı yoksa "CORE'da yok" rozeti (eylemler ortak parçadan), varsa rozet yok.
describe('4552 firma sütunu ve kalem satırları', () => {
  it('Logo adı, cari kodu ve CORE firması ayrı sütunlarda (4605); CORE karşılığı olmayan satırda rozet', async () => {
    ciz(true, { ...LISTE, satirlar: [{ ...satir(1, true), coreFirma: null }, { ...satir(2, false), firmaAdi: 'ORN Bagli', coreFirma: { id: 4, ad: 'ORN Bagli CORE' } }] });
    const tablo = await screen.findByRole('table');
    const basliklar = within(tablo).getAllByRole('columnheader').map((b) => b.textContent);
    expect(basliklar).toEqual(expect.arrayContaining(['Logo no', 'Logo tarihi', 'Müşteri kodu', 'Müşteri adı', 'CORE firması', 'Kalemler', 'Durum', 'Neden']));
    const hucre = (tr: HTMLElement, baslik: string) => tr.querySelector(`td[data-baslik="${baslik}"]`)?.textContent ?? null;
    const yok = within(tablo).getByText('ORN-1').closest('tr')!;
    expect(hucre(yok, 'Müşteri adı')).toBe('ORN Firma');
    expect(hucre(yok, 'Müşteri kodu')).toBe('ORN-C-1');
    expect(within(yok).getByText("CORE'da yok")).toBeTruthy();
    const var_ = within(tablo).getByText('ORN-2').closest('tr')!;
    expect(within(var_).queryByText("CORE'da yok")).toBeNull();
    expect(hucre(var_, 'CORE firması')).toBe('ORN Bagli CORE');
  });

  it('teklifin kartsız kalemi almayı durdurmaz (tanım olur); kalem satırı açılınca görünür', async () => {
    const k = { kod: 'ORN-K-1', ad: 'ORN kalem', miktar: '2', birim: 'adet', birimFiyat: '5', tutar: '10', eksik: "CORE'da yok, tanım olur" };
    ciz(true, { ...LISTE, satirlar: [{ ...satir(1, true), satirlar: [k] }] });
    fireEvent.click(await screen.findByRole('button', { name: /^Aç: ORN-1/ }));
    expect(screen.getByText("CORE'da yok, tanım olur")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Siparişi CORE'a al" }));
    const ozet = await screen.findByRole('dialog', { name: /^CORE'a al: Logo / });
    expect((within(ozet).getByRole('button', { name: 'Satış siparişi aç' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('4605 tam ortak tablo: arama ve çipler bütün listede (sunucu)', () => {
  const KUMELI: LogoAynaListesiCevabi = {
    ...LISTE, toplam: 30, kumeler: [{ deger: '', sayi: 30 }, { deger: 'firma', sayi: 4 }, { deger: 'kalem', sayi: 0 }, { deger: 'gecmis', sayi: 12 }],
  };
  const yollar = (get: { mock: { calls: unknown[][] } }): string[] => get.mock.calls.map((c) => String(c[0])).filter((y) => y.startsWith('/logo/ayna/liste'));

  it('arama ve çip isteğe gider, sayfa 1\'e döner; sayısı sıfır çip gösterilmez; sayaç süzülmüş toplam', async () => {
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const get = vi.spyOn(api, 'get').mockResolvedValue(KUMELI as never);
    render(
      <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
        <LogoAynaTablosu tur="satis-siparisi" />
      </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: 'Firma eksik 4' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Senkron öncesi 12' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Kalem eksik/ })).toBeNull();
    expect(screen.getByText('30 sipariş', { selector: '[role=status]' })).toBeTruthy();
    expect(screen.getByText(/arama ve çipler bütün listede/)).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Sipariş içinde ara' }), { target: { value: 'ORN-C-1' } });
    await waitFor(() => expect(yollar(get).some((y) => y.includes('ara=ORN-C-1') && y.includes('sayfa=1&'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Firma eksik 4' }));
    await waitFor(() => expect(yollar(get).some((y) => y.includes('ara=ORN-C-1') && y.includes('kume=firma'))).toBe(true));
    expect(screen.getByRole('button', { name: 'Firma eksik 4' }).getAttribute('aria-pressed')).toBe('true');
  });

  // Sahte sunucu: isteğin sayfa ve sayfa boyuna göre `toplam` kadar fişten o sayfayı verir.
  const sayfali = (toplam: number) => vi.spyOn(api, 'get').mockImplementation((yol: string) => {
    const q = new URL(yol, 'http://orn').searchParams;
    const sayfa = Number(q.get('sayfa'));
    const boy = Number(q.get('sayfaBoyu'));
    const ilk = (sayfa - 1) * boy;
    const satirlar = Array.from({ length: Math.max(0, Math.min(boy, toplam - ilk)) }, (_x, i) => satir(ilk + i + 1, false));
    return Promise.resolve({ ...KUMELI, satirlar, toplam, sayfa, sayfaBoyu: boy } as never);
  });
  const ciz4605 = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><MemoryRouter>
      <LogoAynaTablosu tur="satis-siparisi" />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  const sonIstek = (get: { mock: { calls: unknown[][] } }) => new URL(yollar(get).at(-1) ?? '', 'http://orn').searchParams;

  it('ikinci sayfadayken arama ya da çip isteği sayfa 1\'e döndürür', async () => {
    const get = sayfali(30);
    ciz4605();
    await screen.findByText('ORN-1');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => expect(sonIstek(get).get('sayfa')).toBe('2'));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Sipariş içinde ara' }), { target: { value: 'ORN-C-1' } });
    await waitFor(() => expect(sonIstek(get).get('ara')).toBe('ORN-C-1'));
    expect(sonIstek(get).get('sayfa')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => expect(sonIstek(get).get('sayfa')).toBe('2'));
    fireEvent.click(screen.getByRole('button', { name: 'Firma eksik 4' }));
    await waitFor(() => expect(sonIstek(get).get('kume')).toBe('firma'));
    expect(sonIstek(get).get('sayfa')).toBe('1');
  });

  it('CSV bütün süzülmüş listeyi sayfa sayfa toplar; her istekte arama ve küme vardır', async () => {
    const get = sayfali(150);
    csvIndirSahte.mockClear();
    ciz4605();
    await screen.findByText('ORN-1');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Sipariş içinde ara' }), { target: { value: 'ORN-C-1' } });
    await waitFor(() => expect(sonIstek(get).get('ara')).toBe('ORN-C-1'));
    fireEvent.click(screen.getByRole('button', { name: 'Firma eksik 4' }));
    await waitFor(() => expect(sonIstek(get).get('kume')).toBe('firma'));
    const once = yollar(get).length;
    fireEvent.click(screen.getByRole('button', { name: 'CSV' }));
    await waitFor(() => expect(csvIndirSahte).toHaveBeenCalledTimes(1));
    const csvIstekleri = yollar(get).slice(once).map((y) => new URL(y, 'http://orn').searchParams).filter((q) => q.get('sayfaBoyu') === '100');
    expect(csvIstekleri.map((q) => [q.get('sayfa'), q.get('ara'), q.get('kume')])).toEqual([['1', 'ORN-C-1', 'firma'], ['2', 'ORN-C-1', 'firma']]);
    expect((csvIndirSahte.mock.calls[0]?.[2] as unknown[]).length).toBe(150);
  });

  it('4605 d2: CSV Malzeme sütunu fişin bütün kalemlerini yazar', async () => {
    const kalem = (kod: string, ad: string) => ({ kod, ad, miktar: '1', birim: 'adet', birimFiyat: null, tutar: null, eksik: null });
    vi.spyOn(api, 'get').mockResolvedValue({ ...KUMELI, toplam: 1, satirlar: [{ ...satir(1, false), satirlar: [kalem('ORN-K-1', 'ORN mil'), kalem('ORN-K-2', 'ORN pim')] }] } as never);
    csvIndirSahte.mockClear();
    ciz4605();
    await screen.findByText('ORN-1');
    fireEvent.click(screen.getByRole('button', { name: 'CSV' }));
    await waitFor(() => expect(csvIndirSahte).toHaveBeenCalledTimes(1));
    const [, basliklar, satirlar] = csvIndirSahte.mock.calls[0] as [string, string[], unknown[][]];
    expect(satirlar[0]?.[basliklar.indexOf('Malzeme')]).toBe('ORN-K-1 ORN mil; ORN-K-2 ORN pim');
  });

  it('talepte firma çipi ve cari sütunları yok', async () => {
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(api, 'get').mockResolvedValue(KUMELI as never);
    render(
      <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
        <LogoAynaTablosu tur="satin-alma-talebi" />
      </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: 'Senkron öncesi 12' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Firma eksik/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /kodu/ })).toBeNull();
  });
});
