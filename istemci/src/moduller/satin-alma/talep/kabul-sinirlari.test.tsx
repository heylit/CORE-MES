import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { AlternatifZarfi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import type { KabulZarfiCevabi, MalzemeSecenekleriCevabi, Talebim, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepAc } from './TalepAc.tsx';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';
import { TEK_KATEGORI } from './kategori-test-ortak.ts';

// 3437-2: talep formunda kalemin kabul sınırı kartın zarfından gelir; talep eden daraltır, gövdeye yalnız değişen sınır girer.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const KARTLAR = { malzemeler: [
  { no: 21, kod: 'ORN-HM-00021', ad: 'Deneme çubuk 6082', birim: 'adet', kategori: null, katalogId: null, hammadde: true },
  { no: 7, kod: 'ORN-SR-00007', ad: 'Deneme eldiven', birim: 'çift', kategori: null, katalogId: null },
] } satisfies MalzemeSecenekleriCevabi;
const ZARF: AlternatifZarfi = {
  kapali: false, gerekce: null, kapaliKaynak: null, sartliAcik: false, sartliKaynak: null,
  kalite: { istenen: '6082', acik: true, kaynak: null, secenekler: [{ deger: '6061', tur: 'tam', notu: null }, { deger: '7075', tur: 'ust', notu: null }, { deger: '6060', tur: 'sartli', notu: 'Deneme not' }], sinir: false },
  durum: { istenen: 'T6', acik: true, kaynak: null, secenekler: [{ deger: 'T651', tur: 'ust', notu: null }], sinir: false },
  form: 'cubuk', olcu: [{ anahtar: 'd', istenen: 50, enAz: 50, enCok: 55, sinirKaynak: null }], pay: { tur: 'mm', deger: 5, enAzMm: 0, kaynak: null },
  boy: { anahtar: 'l', istenen: 3000, uzunKesilir: true, kaynak: null, enAz: null, enCok: null, sinirKaynak: null }, yuzey: { istenen: 'Ham', serbest: false, kaynak: null, secenekler: [], sinir: false },
};
let zarf: AlternatifZarfi | null = ZARF;
const talep = (kalemler: Talebim['kalemler']): Talebim => ({
  id: '00000000-0000-4000-8000-000000000001', no: 'ST-2026-001', baslik: 'Deneme talep', durum: 'taslak', ihtiyacTarihi: null,
  olusturma: '2026-11-19T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', kalemler,
});

function sunucuKur() {
  const cagrilar: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    cagrilar.push({ yol, govde: istek?.body ? JSON.parse(String(istek.body)) : null });
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) return json(200, KARTLAR);
    if (yol === '/satin-alma-talepleri/kategori-secenekleri') return json(200, TEK_KATEGORI);
    if (yol === '/satin-alma-acik-emirler') return json(200, { emirler: [] });
    if (yol === '/satin-alma-kabul-zarfi/21') return json(200, { zarf } satisfies KabulZarfiCevabi);
    if (yol === '/satin-alma-talepleri/hizli-ac') return json(200, talep([]));
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}
const sar = (cocuk: ReactNode) => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>{cocuk}</BildirimSaglayici></QueryClientProvider></MemoryRouter>,
);
// 4414: kalem tablosu talebin sayfasındadır; liste ucu tek talebi, süreç ucu boş süreci döner.
async function talebinKalemleri(kalemler: Talebim['kalemler']) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    if (adres.includes('/satin-alma-taleplerim?')) return json(200, { talepler: [talep(kalemler)], toplam: 1 } satisfies TaleplerimCevabi);
    if (/\/surec$/.test(adres)) return json(200, { talepId: talep([]).id, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] } satisfies TalepSureci);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  sar(<TaleplerimSayfasi />);
  fireEvent.click(await within(await screen.findByRole('table', { name: 'Talepler' })).findByText('ST-2026-001'));
  return screen.findByRole('table', { name: 'ST-2026-001 kalemleri' });
}
async function kartSec(ad: RegExp) {
  fireEvent.focus(screen.getByRole('combobox', { name: 'Malzeme' }));
  fireEvent.click(await screen.findByRole('option', { name: ad }));
}
// Sınırlar kalem satırının altındaki ayrıntıda açılır (4439: Alternatif sütunu yok, ayrıntı düğmesiyle).
async function sinirlariAc() {
  fireEvent.click(await screen.findByRole('button', { name: /^Kalem 1 ayrıntı/ }));
  return screen.findByRole('region', { name: 'Kabul sınırları' });
}
const zarfOkumalari = (cagrilar: { yol: string }[]) => cagrilar.filter((c) => c.yol.startsWith('/satin-alma-kabul-zarfi/')).map((c) => c.yol);
const gonder = async (cagrilar: { yol: string; govde: unknown }[]) => {
  fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '6' } });
  fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
  await screen.findByText(/açıldı; satın almaya düştü/);
  return (cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as { kalemler: Record<string, unknown>[] }).kalemler[0]!;
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); zarf = ZARF; });

describe('3437-2: talep formunda kabul sınırları', () => {
  it('hammadde kartında zarf görünür; dokunulmazsa gövdede sınır yok', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    await kartSec(/ORN-HM-00021/);
    const bolum = await sinirlariAc();
    expect(within(bolum).getByRole('radio', { name: /Alternatif kabul/ })).toBeTruthy();
    expect(within(bolum).getByText('d 50 – 55 mm')).toBeTruthy();
    expect(within(bolum).getByText('3.000 ve uzun (kesilir)')).toBeTruthy();
    // Şartlı muadil varsayılan kapalı: seçilemez.
    expect((within(bolum).getByRole('button', { name: /6060/ }) as HTMLButtonElement).disabled).toBe(true);
    expect('kabul' in await gonder(cagrilar)).toBe(false);
  });

  it('talep eden daraltır: muadil çıkar, pay küçülür, şartlı kabul açılır; gövde sınırı taşır', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    await kartSec(/ORN-HM-00021/);
    const bolum = await sinirlariAc();
    fireEvent.click(within(bolum).getByRole('button', { name: /7075/ }));
    expect(within(bolum).getByRole('button', { name: /7075/ }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(within(bolum).getByRole('button', { name: /T651/ }));
    fireEvent.change(within(bolum).getByLabelText('En çok fazla (mm)'), { target: { value: '2' } });
    expect(within(bolum).getByText('d 50 – 52 mm')).toBeTruthy();
    // Zarfınkinden geniş pay kırpılmaz: alan hata gösterir, form gönderilmez.
    fireEvent.change(within(bolum).getByLabelText('En çok fazla (mm)'), { target: { value: '9' } });
    expect(within(bolum).getByRole('alert').textContent).toMatch(/en çok 5 mm/);
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
    expect(await screen.findByText(/ölçü payını düzeltin/)).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/satin-alma-talepleri/hizli-ac')).toBe(false);
    fireEvent.change(within(bolum).getByLabelText('En çok fazla (mm)'), { target: { value: '2,5' } });
    expect(within(bolum).getByText('d 50 – 52,5 mm')).toBeTruthy();
    // Şartlı kabul açılınca şartlı muadil seçilebilir olur ama kendiliğinden listeye girmez; kapanınca listeden düşer.
    const sartli = () => within(bolum).getByRole('button', { name: /6060/ }) as HTMLButtonElement;
    fireEvent.click(within(bolum).getByLabelText(/Şartlı kalite ve durum muadillerini de kabul ediyorum/));
    expect(sartli().disabled).toBe(false);
    expect(sartli().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(sartli());
    fireEvent.click(within(bolum).getByLabelText(/Şartlı kalite ve durum muadillerini de kabul ediyorum/));
    expect(sartli().disabled).toBe(true);
    fireEvent.click(within(bolum).getByLabelText(/Şartlı kalite ve durum muadillerini de kabul ediyorum/));
    expect(sartli().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(sartli());
    expect((await gonder(cagrilar)).kabul).toEqual({ yalnizAyni: false, sartliKabul: true, kaliteler: ['6061', '6060'], durumlar: [], payMm: 2.5 });
  });

  it('4439: kabul sınırı hatalıyken ayrıntı açık kalır, düğme kapatamaz; düzeltilince kapanır', async () => {
    sunucuKur();
    sar(<TalepAc />);
    await kartSec(/ORN-HM-00021/);
    const bolum = await sinirlariAc();
    const dugme = () => screen.getByRole('button', { name: /^Kalem 1 ayrıntı/ }) as HTMLButtonElement;
    fireEvent.change(within(bolum).getByLabelText('En çok fazla (mm)'), { target: { value: '9' } });
    expect(dugme().getAttribute('aria-expanded')).toBe('true');
    expect(dugme().disabled).toBe(true);
    fireEvent.click(dugme());
    expect(screen.getByRole('region', { name: 'Kabul sınırları' })).toBeTruthy();
    fireEvent.change(within(bolum).getByLabelText('En çok fazla (mm)'), { target: { value: '2' } });
    expect(dugme().disabled).toBe(false);
    fireEvent.click(dugme());
    expect(dugme().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'Kabul sınırları' })).toBeNull();
  });

  it('yalnız aynı malzeme: tablo kapanır, gövdede yalnız bu işaret', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    await kartSec(/ORN-HM-00021/);
    const bolum = await sinirlariAc();
    fireEvent.click(within(bolum).getByLabelText(/Yalnız aynı malzeme/));
    expect(within(bolum).queryByRole('table')).toBeNull();
    expect(within(bolum).getByText('Satın alma alternatif seçemez.')).toBeTruthy();
    expect((await gonder(cagrilar)).kabul).toEqual({ yalnizAyni: true, sartliKabul: false, kaliteler: null, durumlar: null, payMm: null });
  });

  it('yalnız aynı kaldırılınca önceki daraltma geri gelir', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    await kartSec(/ORN-HM-00021/);
    const bolum = await sinirlariAc();
    fireEvent.click(within(bolum).getByRole('button', { name: /7075/ }));
    fireEvent.click(within(bolum).getByLabelText(/Yalnız aynı malzeme/));
    fireEvent.click(within(bolum).getByRole('radio', { name: /Alternatif kabul/ }));
    expect(within(bolum).getByRole('button', { name: /7075/ }).getAttribute('aria-pressed')).toBe('false');
    expect((await gonder(cagrilar)).kabul).toEqual({ yalnizAyni: false, sartliKabul: false, kaliteler: ['6061'], durumlar: null, payMm: null });
  });

  it('kapalı kartta gerekçe görünür, seçim yok; hammadde dışı kartta bölüm yok ve zarf okunmaz', async () => {
    zarf = { ...ZARF, kapali: true, gerekce: 'Deneme müşteri şartı' };
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    await kartSec(/ORN-HM-00021/);
    await waitFor(() => expect(zarfOkumalari(cagrilar)).toEqual(['/satin-alma-kabul-zarfi/21']));
    fireEvent.click(await screen.findByRole('button', { name: /^Kalem 1 ayrıntı/ }));
    expect(await screen.findByText(/alternatif kapalı: Deneme müşteri şartı/)).toBeTruthy();
    expect(screen.queryByLabelText(/Yalnız aynı malzeme/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /kartı değiştir/ }));
    await kartSec(/ORN-SR-00007/);
    expect(screen.queryByRole('region', { name: 'Kabul sınırları' })).toBeNull();
    // 4439: zarf kart seçilince bir kez, ayrıntı açılınca bir kez okunur (en çok iki); hammadde dışı kartın zarfı hiç okunmaz.
    expect(zarfOkumalari(cagrilar)).toEqual(['/satin-alma-kabul-zarfi/21', '/satin-alma-kabul-zarfi/21']);
  });

  it('talebin sayfası daraltılmış sınırı tek satırda gösterir; sınırsız kalemde boş', async () => {
    const tablo = await talebinKalemleri([
      { ad: 'Deneme çubuk', miktar: '6', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzemeNo: 21,
        kabul: { yalnizAyni: false, sartliKabul: false, kaliteler: ['6061'], durumlar: [], payMm: 2 } },
      { ad: 'Deneme lama', miktar: '1', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzemeNo: 22, kabul: null },
    ]);
    // 4086: sınır kalem tablosunda kendi sütunundadır; sınırsız kalemin hücresi boştur.
    expect([...tablo.querySelectorAll('td[data-sutun="kabul"]')].map((td) => td.textContent)).toEqual(['kalite muadili 6061 · durum yalnız istenen · ölçü en çok +2 mm', '—Girilmemiş']);
  });
});

describe('3462 a: talebin sayfasında kalem termini ve üretim emri', () => {
  it('her kalem kendi istenen günü ve emriyle sütunda görünür; değeri olmayan kalemde boş', async () => {
    const tablo = await talebinKalemleri([
      { ad: 'Deneme çubuk', miktar: '6', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzemeNo: 21, kabul: null,
        ihtiyacTarihi: '2026-12-05', uretimEmriId: 41, uretimEmriNo: 'UE-ORN-0412' },
      { ad: 'Deneme lama', miktar: '1', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzemeNo: 22, kabul: null,
        ihtiyacTarihi: null, uretimEmriId: null, uretimEmriNo: null },
    ]);
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    const hucre = (satir: HTMLElement, sutun: string) => satir.querySelector(`td[data-sutun="${sutun}"]`)!.textContent;
    expect(hucre(satirlar[0]!, 'emir')).toBe('UE-ORN-0412');
    expect(hucre(satirlar[0]!, 'istenen')).toBe(new Date('2026-12-05T00:00:00').toLocaleDateString('tr-TR'));
    // 3748-2: değeri olmayan hücre ortak tablonun boş işaretidir.
    expect(hucre(satirlar[1]!, 'emir')).toContain('Girilmemiş');
    expect(hucre(satirlar[1]!, 'istenen')).toContain('Girilmemiş');
  });
});

