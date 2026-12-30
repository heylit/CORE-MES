import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikEmirlerCevabi, MalzemeSecenekleriCevabi, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { listedenSec } from './secim-test-ortak.ts';
import { TalepAc } from './TalepAc.tsx';
import { TEK_KATEGORI } from './kategori-test-ortak.ts';

// 5124: talebin bütün alanlarını düzenleyen form. Kişi, kart ve emir uydurmadır (ORN-).
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const KARTLAR = { malzemeler: [{ no: 8, kod: 'ORN-MLZ-0008', ad: 'ORN yeni rulman', birim: 'kg', kategori: null, katalogId: null, tur: 'hammadde' }] } satisfies MalzemeSecenekleriCevabi;
const EMIRLER = { emirler: [{ id: 31, emirNo: 'ORN-UE-0031', parcaNo: 'ORN-P-31', parcaAd: 'ORN parça', proje: { id: 5, kod: 'ORN-PRJ-5', ad: 'ORN proje' } }] } satisfies AcikEmirlerCevabi;
const PROJELER = { projeler: [{ id: 6, kod: 'ORN-PRJ-6', ad: 'ORN diğer proje' }] };
const K1 = '00000000-0000-4000-8000-0000000000a1', K2 = '00000000-0000-4000-8000-0000000000a2';

const DUZENLEME = { tur: 'malzeme', birim: 'Bakım', talepEdenKisiId: 5, talepEdenDegisir: true, uretimEmriId: null, projeId: null, teklifVar: false, istekGitti: false } satisfies Talebim['duzenleme'];
const talep = (ek: Partial<Talebim> = {}, duzenleme: Partial<NonNullable<Talebim['duzenleme']>> = {}): Talebim => ({
  id: '00000000-0000-4000-8000-000000000001', no: 'ORN-ST-001', baslik: 'ORN talep', durum: 'talep_onayda', ihtiyacTarihi: null, olusturma: '2026-12-01T08:00:00Z',
  uretimEmriNo: null, kaynak: 'elle', surum: 4, duzenlenebilir: true, talepEdenAdi: 'ORN Kişi', oncelik: 'normal', aciklama: '', kategori: 'Malzeme',
  onayiKaldirildi: { kisiAdi: 'ORN Alıcı', zaman: '2026-12-02T09:00:00Z', gerekce: 'ORN ölçü değişti', kaydedildi: false, surdur: false },
  kalemler: [{ id: K1, ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzemeNo: 7, malzeme: { kod: 'ORN-MLZ-0007', kalite: null, ayrinti: [] } }],
  duzenleme: { ...DUZENLEME, ...duzenleme }, ...ek,
} as unknown as Talebim);
const FASON = { id: K2, ad: 'ORN kaplama', miktar: '12', birim: 'adet', kartBekliyor: true, uygulanan: 'ORN flanş', uygulananMalzemeNo: 9, uygulananKod: 'ORN-9', uygulananAd: 'ORN flanş', fasonAdim: 'ORN-UE-0040 · Op 30', kilit: 'fason', uretimEmriId: 40, uretimEmriNo: 'ORN-UE-0040' };

interface Govde { [k: string]: unknown; kalemler: Record<string, unknown>[] }
function kur(duzenlenen: Talebim, kartlar: typeof KARTLAR = KARTLAR) {
  const gonderilen: Govde[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) return json(200, kartlar);
    if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
    if (yol === '/satin-alma-talepleri/proje-secenekleri') return json(200, PROJELER);
    if (yol === '/satin-alma-talepleri/kategori-secenekleri') return json(200, { ...TEK_KATEGORI, birimler: ['Bakım', 'Kalite'] });
    if (yol.startsWith('/satin-alma-talepleri/talep-eden-ara')) return json(200, { sonuclar: [{ id: 6, kod: '', ad: 'ORN Öteki', aktif: true, ust: null }], dahaVar: false });
    if (yol === '/oturum') return json(200, { kullanici: { id: 7, ad: 'ORN Alıcı', islemler: ['satin-alma.yaz'] } });
    if (yol.includes('/cizimler')) return json(200, { cizimler: [], kaldirilanlar: [] });
    if (yol.endsWith('/talebimi-duzenle')) { gonderilen.push(JSON.parse(String(istek?.body)) as Govde); return json(200, duzenlenen); }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc duzenlenen={duzenlenen} /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  return gonderilen;
}
const yaz = (alan: RegExp | string, value: string) => { fireEvent.change(screen.getByLabelText(alan), { target: { value } }); };
const bas = (name: string) => { fireEvent.click(screen.getByRole('button', { name })); };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('5124 bütün alanları düzenleme', () => {
  it('üst alanlar ve kalemin kartı değişir; Kaydet onaya göndermez, kalem kimliğini korur', async () => {
    const gonderilen = kur(talep());
    await screen.findByRole('option', { name: 'Kalite' });
    yaz(/^Başlık/, 'ORN yeni başlık'); yaz('Bölüm', 'Kalite'); yaz('Öncelik', 'acil'); await listedenSec(screen.getByLabelText('Proje'), /^ORN-PRJ-6/); yaz('İhtiyaç tarihi', '2099-01-05'); yaz('Açıklama', 'ORN not');
    bas('Kalem 1: kartı değiştir');
    fireEvent.focus(screen.getByRole('combobox', { name: 'Malzeme' }));
    fireEvent.click(await screen.findByRole('option', { name: /ORN yeni rulman/ }));
    yaz(/^Miktar/, '7,5');
    bas('Kaydet');
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ tam: true, surum: 4, baslik: 'ORN yeni başlık', birim: 'Kalite', oncelik: 'acil', projeId: 6, uretimEmriId: null, ihtiyacTarihi: '2099-01-05', aciklama: 'ORN not', talepEdenKisiId: 5 });
    expect(gonderilen[0]!.kalemler).toEqual([expect.objectContaining({ id: K1, malzemeNo: 8, miktar: '7.5', ihtiyacTarihi: '2099-01-05' })]);
    expect(gonderilen[0]).not.toHaveProperty('gonder');
  });

  it('dokunulmayan başlık gönderilmez; ikinci düğme kaydedip onaya gönderir', async () => {
    const gonderilen = kur(talep());
    bas('Kaydet ve yeniden onaya gönder');
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.gonder).toBe(true);
    expect(gonderilen[0]).not.toHaveProperty('baslik');
    expect(gonderilen[0]!.kalemler[0]).toMatchObject({ id: K1, malzemeNo: 7, miktar: '3' });
    expect(await screen.findByText(/yeniden onaya gönderildi/)).toBeTruthy();
  });

  it('onay ayarı kapanmışsa düğme "Kaydet ve sürdür"; onaya girmemiş talepte tek düğme', () => {
    const t = talep();
    kur({ ...t, onayiKaldirildi: { ...t.onayiKaldirildi!, surdur: true } });
    expect(screen.getByRole('button', { name: 'Kaydet ve sürdür' })).toBeTruthy();
    cleanup();
    kur({ ...t, durum: 'taslak', onayiKaldirildi: undefined });
    expect(screen.getByRole('button', { name: /^Değişiklikleri kaydet/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
  });

  it('başlık boşsa gönderilmez, alanın altında yazar', () => {
    const gonderilen = kur(talep());
    yaz(/^Başlık/, ' ');
    bas('Kaydet');
    expect(screen.getAllByText('Başlık yazın.').length).toBeGreaterThan(0);
    expect(gonderilen).toHaveLength(0);
  });

  it('talep edeni yalnız satın alma değiştirir; değiştiremeyende salt okunur ve gönderilmez', async () => {
    const gonderilen = kur(talep({}, { talepEdenDegisir: false }));
    expect((screen.getByLabelText('Talep eden') as HTMLInputElement).readOnly).toBe(true);
    bas('Kaydet');
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).not.toHaveProperty('talepEdenKisiId');
  });

  it('fason kalemde miktar, malzeme ve emir kilitli, nedeni satırda yazar; hizmet kartı seçilebilir, serbest kalem açıktır', async () => {
    const serbest = { id: K1, ad: 'ORN taşlama', miktar: '2', birim: 'adet', kartBekliyor: true, uygulanan: null, fasonAdim: null };
    const gonderilen = kur(talep({ kalemler: [FASON, serbest] } as unknown as Partial<Talebim>, { tur: 'hizmet' }), { ...KARTLAR, malzemeler: [{ ...KARTLAR.malzemeler[0]!, birim: 'adet' }] });
    expect(screen.getByText('Miktar ve uygulanacak malzeme üretim emrinden gelir.')).toBeTruthy();
    const miktarlar = screen.getAllByLabelText(/^Miktar/) as HTMLInputElement[];
    expect(miktarlar.map((m) => m.disabled)).toEqual([true, false]);
    expect(screen.queryByRole('button', { name: 'Kalem 1: uygulanacak malzemeyi değiştir' })).toBeNull();
    expect(screen.getAllByLabelText('Kalemin üretim emri')).toHaveLength(1);
    expect(screen.getByText('ORN-UE-0040', { selector: '.sa-talep-no' })).toBeTruthy();
    fireEvent.focus(screen.getAllByRole('combobox', { name: 'Hizmet' })[0]!);
    fireEvent.click(await screen.findByRole('option', { name: /ORN yeni rulman/ }));
    bas('Kaydet');
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.kalemler[0]).toMatchObject({ id: K2, malzemeNo: 8, miktar: '12', uygulananMalzemeNo: 9, uretimEmriId: 40 });
    expect(gonderilen[0]!.kalemler[1]).toMatchObject({ id: K1, malzemeNo: null, ad: 'ORN taşlama' });
  });

  it('5591: kayıtlı fason kalemin kartı saatle alınırsa miktar boşalır ve açılır; kayıtta saatse yazılabilir', async () => {
    const saatlik = { ...KARTLAR, malzemeler: [{ ...KARTLAR.malzemeler[0]!, no: 19, kod: 'ORN-HZ-19', ad: 'ORN saatlik işlem', birim: 'saat' }] };
    const gonderilen = kur(talep({ kalemler: [FASON] } as unknown as Partial<Talebim>, { tur: 'hizmet' }), saatlik);
    const miktar = () => screen.getByLabelText<HTMLInputElement>(/^Miktar/);
    fireEvent.focus(screen.getByRole('combobox', { name: 'Hizmet' }));
    fireEvent.click(await screen.findByRole('option', { name: /ORN saatlik işlem/ }));
    expect([miktar().value, miktar().disabled]).toEqual(['', false]);
    expect(screen.getByText('Uygulanacak malzeme üretim emrinden gelir.')).toBeTruthy();
    fireEvent.change(miktar(), { target: { value: '3' } });
    bas('Kaydet');
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.kalemler[0]).toMatchObject({ id: K2, malzemeNo: 19, miktar: '3', uygulananMalzemeNo: 9 });
    cleanup();
    const kayitta = { kalemler: [{ ...FASON, ad: 'ORN saatlik işlem', malzemeNo: 19, birim: 'saat', miktar: '3', kartBekliyor: false }] } as unknown as Partial<Talebim>;
    const hal = () => [miktar().value, miktar().disabled];
    const adetliSec = async () => {
      bas('Kalem 1: kartı değiştir');
      fireEvent.focus(screen.getByRole('combobox', { name: 'Hizmet' }));
      fireEvent.click(await screen.findByRole('option', { name: /ORN adetli işlem/ }));
    };
    const adetli = { ...KARTLAR, malzemeler: [{ ...KARTLAR.malzemeler[0]!, no: 20, kod: 'ORN-HZ-20', ad: 'ORN adetli işlem', birim: 'adet' }] };
    kur(talep(kayitta, { tur: 'hizmet', fasonAdetleri: { [K2]: 12 } }), adetli);
    expect(hal()).toEqual(['3', false]);
    expect(screen.getByText(/^Emirde 12 adet\./)).toBeTruthy();
    await adetliSec();
    expect(hal(), 'adetli karta dönünce işin adedi gelir ve kilitlenir').toEqual(['12', true]);
    cleanup();
    kur(talep(kayitta, { tur: 'hizmet' }), adetli);
    await adetliSec();
    expect(hal(), 'işi kapanan kalemde adet uydurulmaz').toEqual(['', false]);
  });

  it('5591: kartsız fason kalemde birim elle değişince de miktar boşalır, adede dönünce geri gelir ve kilitlenir', async () => {
    const gonderilen = kur(talep({ kalemler: [FASON] } as unknown as Partial<Talebim>, { tur: 'hizmet' }), { ...KARTLAR, malzemeler: [{ ...KARTLAR.malzemeler[0]!, birim: 'saat' }] });
    const miktar = () => screen.getByLabelText<HTMLInputElement>(/^Miktar/);
    yaz('Birim', 'saat');
    expect([miktar().value, miktar().disabled]).toEqual(['', false]);
    expect(screen.getByText(/^Emirde 12 adet\. Miktarı saat olarak yazın\./)).toBeTruthy();
    yaz('Birim', 'adet');
    expect([miktar().value, miktar().disabled]).toEqual(['12', true]);
    yaz('Birim', 'saat');
    fireEvent.focus(screen.getByRole('combobox', { name: 'Hizmet' }));
    fireEvent.click(await screen.findByRole('option', { name: /ORN yeni rulman/ }));
    expect(miktar().value, 'saatlik kart sonradan seçilince de boş').toBe('');
    bas('Kaydet');
    expect(gonderilen).toHaveLength(0);
  });

  it('açık listede olmayan emir numarasıyla seçili gelir ve projesi kayıttan okunur', async () => {
    kur(talep({ kalemler: [FASON], proje: { id: 3, kod: 'ORN-PRJ-3', ad: 'ORN eski proje' } } as unknown as Partial<Talebim>, { tur: 'hizmet', uretimEmriId: 40 }));
    const emir = screen.getByLabelText('Üretim emri', { selector: '[data-git="emir"] button' });
    expect(emir.textContent).toBe('ORN-UE-0040');
    fireEvent.click(emir);
    expect(await screen.findByRole('option', { name: /^ORN-UE-0031/ })).toBeTruthy();
    fireEvent.click(emir);
    expect((screen.getByLabelText('Proje') as HTMLInputElement).value).toBe('ORN-PRJ-3 · ORN eski proje');
  });

  it('kalem eklenir ve silinir; kalan ve yeni kalem gider', async () => {
    const gonderilen = kur(talep({ kalemler: [talep().kalemler[0]!, { ...talep().kalemler[0]!, id: K2, ad: 'ORN pul' }] }));
    fireEvent.click(screen.getAllByRole('button', { name: /sil/i })[0]!);
    bas('Kaydet');
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.kalemler.map((k) => k.id)).toEqual([K2]);
  });

  it('teklifi olan talepte formun girişi fiyatın yeniden sorulacağını söyler', () => {
    kur(talep({}, { teklifVar: true }));
    expect(within(screen.getByRole('region', { name: 'Talep bilgisi' })).getByText(/Değişen kalemin fiyatını firmalara yeniden sorun/)).toBeTruthy();
  });
});
