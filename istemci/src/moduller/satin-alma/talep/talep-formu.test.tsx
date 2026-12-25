import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { AcikEmirlerCevabi, MalzemeSecenekleriCevabi, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepAc } from './TalepAc.tsx';
import { malzemeLogoParcalariniKur } from '../../../ortak/arayuz/index.ts';
import { MALZEME_LOGO_PARCALARI } from '../../malzemeler/disari.ts';

// 4088, 4439: Yeni talep formu tek çerçevede üç kısım (talep bilgisi, kalemler, çizim), zorunlu işareti, alanın altında hata ve eylem çubuğunda özet.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const KARTLAR = { malzemeler: [{ no: 7, kod: 'ORN-MLZ-0007', ad: 'ORN rulman', birim: 'adet', kategori: null, katalogId: null, tur: 'hammadde' }] } satisfies MalzemeSecenekleriCevabi;
const LOGO = { durum: 'tamam', ileti: null, kartlar: [{ logoKayitNo: 40, kod: 'ORN-LG-1040', ad: 'ORN rulman 40', birimSeti: 'ADET', kartTuru: '13', aktif: true, durum: 'yeni', koduUyar: true, tmi: null }] } satisfies LogoSeciciAramaCevabi;
const EMIRLER = { emirler: [{ id: 31, emirNo: 'ORN-UE-0031', parcaNo: 'ORN-P-31', parcaAd: 'ORN parça', proje: { id: 5, kod: 'ORN-PRJ-5', ad: 'ORN proje' } }] } satisfies AcikEmirlerCevabi;
const PROJELER = { projeler: [{ id: 6, kod: 'ORN-PRJ-6', ad: 'ORN diğer proje' }] };

const TALEP = {
  id: '00000000-0000-4000-8000-000000000001', no: 'ORN-ST-001', baslik: 'ORN talep', durum: 'taslak', ihtiyacTarihi: null, olusturma: '2026-12-01T08:00:00Z',
  uretimEmriNo: null, kaynak: 'elle', surum: 1, duzenlenebilir: true,
  kalemler: [{ id: '00000000-0000-4000-8000-0000000000a1', ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, aciklama: 'ORN 6 m boy' }],
} as unknown as Talebim;

// 4533 a: Logo'dan alınan kart CORE'da başka stok koduyla, onay bekler hâlde aranır (Logo kodu eski kod olarak eşleşir).
const ALINAN = { malzemeler: [{ no: 40, kod: 'SR-ORN-00040', ad: 'ORN rulman 40', birim: 'adet', kategori: null, katalogId: null, onayBekliyor: true }] } satisfies MalzemeSecenekleriCevabi;

function kur({ basarili = false, duzenlenen = null as Talebim | null, islemler = ['satin-alma.talep-ac'], alinanBulunur = false, emirler = EMIRLER as AcikEmirlerCevabi } = {}) {
  const gonderilen: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?ara=ORN-LG-1040')) return json(200, alinanBulunur ? ALINAN : { malzemeler: [] });
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) return json(200, KARTLAR);
    if (yol === '/satin-alma-acik-emirler') return json(200, emirler);
    if (yol === '/satin-alma-talepleri/proje-secenekleri') return json(200, PROJELER);
    if (yol === '/oturum') return json(200, { kullanici: { id: 2, ad: 'ORN talepçi', islemler } });
    if (yol === '/logo-gecisi/malzeme-ekle') return json(200, { eklenen: 1 });
    if (yol === '/malzeme-logo-durumu') return json(200, { kartlar: [], karsiliklar: [], kartTuruSecenekleri: [], karsilikYazabilir: false });
    if (yol === '/malzeme-birimleri') return json(200, { birimler: [{ kod: 'adet', aktif: true }] });
    if (yol === '/malzeme-logo-kartlari/40/al') return json(200, { id: 'k40', stok_kodu: 'SR-ORN-00040', eslendi: false });
    if (yol.startsWith('/malzeme-secici-logo?')) return json(200, LOGO);
    if (yol.startsWith('/satin-alma-cizim') || yol.startsWith('/cizim')) return json(200, { cizimler: [] });
    if (yol === '/satin-alma-talepleri/kategori-secenekleri') return json(200, { kategoriler: ['Malzeme', 'Takımhane'] });
    if (yol.endsWith('/talebimi-duzenle')) { gonderilen.push(JSON.parse(String(istek?.body))); return json(200, TALEP); }
    if (yol === '/satin-alma-talepleri/hizli-ac' && basarili) { gonderilen.push(JSON.parse(String(istek?.body))); return json(200, TALEP); }
    if (yol === '/satin-alma-talepleri/hizli-ac') { gonderilen.push(JSON.parse(String(istek?.body))); return json(409, { kod: 'CAKISMA', mesaj: 'ORN sunucu reddetti.' }); }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc duzenlenen={duzenlenen} /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  return gonderilen;
}
const bolum = (ad: string) => screen.getAllByRole('region', { name: ad }).find((b) => b.tagName === 'SECTION')!;
const miktar = () => screen.getByLabelText(/^Miktar/) as HTMLInputElement;

// 4439: "Adıyla yazın" kart arama listesinin altındadır; liste kalemin arama kutusuna odaklanınca açılır.
const adiylaYaz = () => {
  fireEvent.focus(screen.getAllByRole('combobox', { name: /^(Malzeme|Hizmet)$/ }).at(-1)!);
  fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
};
beforeAll(() => { malzemeLogoParcalariniKur(MALZEME_LOGO_PARCALARI); });
afterAll(() => { malzemeLogoParcalariniKur(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4088 Yeni talep formu düzeni', () => {
  it('4702: seçilen emrin sipariş termini ihtiyaç tarihinin altında yazılır; tarih yetişmiyorsa uyarır; siparişsiz emirde yazı yok', async () => {
    kur({ emirler: { emirler: [
      { id: 71, emirNo: 'ORN-UE-71', parcaNo: 'ORN-P', parcaAd: 'ORN mil', musteriTermini: '2027-02-10' },
      { id: 72, emirNo: 'ORN-UE-72', parcaNo: 'ORN-P', parcaAd: 'ORN mil', musteriTermini: null },
    ] } });
    const ust = within(bolum('Talep bilgisi'));
    await ust.findByRole('option', { name: /ORN-UE-71/ });
    const tarih = ust.getByLabelText('İhtiyaç tarihi') as HTMLInputElement;
    const g = new Date('2027-02-10T00:00:00').toLocaleDateString('tr-TR');
    fireEvent.change(ust.getByLabelText('Üretim emri'), { target: { value: '71' } });
    expect(ust.getByText(`Sipariş termini ${g}`)).toBeTruthy();
    expect(tarih.value).toBe('');
    fireEvent.change(tarih, { target: { value: '2027-02-10' } });
    expect(ust.getByText(`Sipariş termini ${g}; ihtiyaç tarihi aynı gün, üretime süre kalmaz`)).toBeTruthy();
    fireEvent.change(tarih, { target: { value: '2027-02-12' } });
    expect(ust.getByText(`Sipariş termini ${g}; ihtiyaç tarihi 2 gün sonra`)).toBeTruthy();
    fireEvent.change(ust.getByLabelText('Üretim emri'), { target: { value: '72' } });
    expect(ust.queryByText(/Sipariş termini/)).toBeNull();
  });

  it('4702: kalemde seçilen emrin sipariş termini kalemin tarihinin altında yazılır; üsttekiyle aynıysa yinelenmez', async () => {
    kur({ emirler: { emirler: [
      { id: 71, emirNo: 'ORN-UE-71', parcaNo: 'ORN-P', parcaAd: 'ORN mil', musteriTermini: '2027-02-10' },
      { id: 72, emirNo: 'ORN-UE-72', parcaNo: 'ORN-P', parcaAd: 'ORN mil', musteriTermini: null },
    ] } });
    const ust = within(bolum('Talep bilgisi')), kalem = within(bolum('Kalemler'));
    await ust.findByRole('option', { name: /ORN-UE-71/ });
    const not = `Sipariş termini ${new Date('2027-02-10T00:00:00').toLocaleDateString('tr-TR')}`;
    const sayi = () => [ust.queryAllByText(not).length, kalem.queryAllByText(not).length];
    fireEvent.change(ust.getByLabelText('Üretim emri'), { target: { value: '72' } });
    fireEvent.change(kalem.getByLabelText('Kalemin üretim emri'), { target: { value: '71' } });
    expect(sayi()).toEqual([0, 1]);
    fireEvent.change(kalem.getByLabelText('Kalemin üretim emri'), { target: { value: '72' } });
    expect(sayi()).toEqual([0, 0]);
    fireEvent.change(ust.getByLabelText('Üretim emri'), { target: { value: '71' } });
    expect(sayi()).toEqual([1, 0]);
    fireEvent.change(kalem.getByLabelText('Kalemin ihtiyaç tarihi'), { target: { value: '2027-01-20' } });
    expect(sayi()).toEqual([1, 1]);
  });

  it('üç bölüm sırayla gelir; talep açıklaması Talep bilgisi bölümünde, kalemlerin üstündedir', () => {
    kur();
    const bolumler = screen.getAllByRole('region').filter((b) => b.tagName === 'SECTION').map((b) => b.getAttribute('aria-label'));
    expect(bolumler).toEqual(['Talep bilgisi', 'Kalemler', 'Çizim']);
    expect(within(bolum('Talep bilgisi')).getByLabelText('Açıklama')).toBeTruthy();
    expect(within(bolum('Talep bilgisi')).getByLabelText('İhtiyaç tarihi')).toBeTruthy();
    expect(within(bolum('Talep bilgisi')).getByLabelText('Üretim emri')).toBeTruthy();
    // Tek kalemde uygulanacak başka kalem yoktur; düğme ikinci kalemle gelir.
    expect(within(bolum('Kalemler')).queryByRole('button', { name: 'Tümüne uygula' })).toBeNull();
    fireEvent.click(within(bolum('Kalemler')).getByRole('button', { name: 'Kalem ekle' }));
    expect(within(bolum('Kalemler')).getByRole('button', { name: 'Tümüne uygula' })).toBeTruthy();
  });

  it('zorunlu alanlar işaretlidir: talep türü, malzeme ve miktar sütunu; formun başında tek not', () => {
    kur();
    expect(screen.getAllByText('zorunlu alan')).toHaveLength(1);
    const basliklar = [...bolum('Kalemler').querySelectorAll('.tc-kt-baslik > .tc-kt-hucre')].filter((h) => h.querySelector('.tc-alan-zorunlu') !== null).map((h) => h.textContent?.replace('*', '').trim());
    expect(basliklar).toEqual(['Malzeme', 'Miktar']);
    expect(within(bolum('Talep bilgisi')).getByText(/Talep türü/).querySelector('.tc-alan-zorunlu')).not.toBeNull();
  });

  it('kalemin üretim emri ana satırdadır; açıklaması Ayrıntı açılınca etiketiyle görünür', () => {
    kur();
    const satir = miktar().closest('li')!;
    expect(within(satir).getByLabelText('Kalemin üretim emri')).toBeTruthy();
    expect(screen.queryByLabelText('Kalem açıklaması')).toBeNull();
    fireEvent.click(within(satir).getByRole('button', { name: /^Kalem 1 ayrıntı/ }));
    expect(screen.getByLabelText('Kalem açıklaması')).toBeTruthy();
  });

  it('eksik kalem: hata alanın altında yazar, kutu hatalı işaretlenir, özet alana götürür; gönderilmez', async () => {
    const gonderilen = kur();
    expect(miktar().getAttribute('aria-invalid')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    const ozet = await screen.findByRole('alert');
    expect(ozet.textContent).toContain('Gönderilmedi: 2 alanı düzeltin.');
    expect(miktar().getAttribute('aria-invalid')).toBe('true');
    expect(within(miktar().closest('.tc-kt-hucre')!).getByText('Miktarı girin.')).toBeTruthy();
    fireEvent.click(within(ozet).getByRole('link', { name: 'Kalem 1: miktarı girin.' }));
    expect(document.activeElement).toBe(miktar());
    expect(gonderilen).toHaveLength(0);
  });

  it('eksik düzelince özetteki madde düşer', async () => {
    kur();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByRole('alert');
    fireEvent.change(miktar(), { target: { value: '3' } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Gönderilmedi: bir alanı düzeltin.'));
    expect(miktar().getAttribute('aria-invalid')).toBeNull();
  });

  it('sunucu hatası eylem çubuğunda yazar', async () => {
    const gonderilen = kur();
    adiylaYaz();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'ORN serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(miktar(), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    const ozet = await screen.findByRole('alert');
    expect(ozet.textContent).toContain('ORN sunucu reddetti.');
    expect(ozet.closest('.tc-feylem')).toBeNull();
    expect(ozet.nextElementSibling?.classList.contains('tc-feylem')).toBe(true);
  });

  const serbestDoldur = (miktarDegeri: string) => {
    adiylaYaz();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'ORN serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(miktar(), { target: { value: miktarDegeri } });
  };

  it('başarılı gönderimden sonra boş formda hata ve özet görünmez', async () => {
    const gonderilen = kur({ basarili: true });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByRole('alert');
    serbestDoldur('2');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    await waitFor(() => expect(miktar().value).toBe(''));
    expect(screen.queryByText(/Gönderilmedi/)).toBeNull();
    expect(miktar().getAttribute('aria-invalid')).toBeNull();
  });

  it('4439: ayrıntı kapalı gelir; açıklaması dolu kalemde düğme bunu söyler, açılınca açıklama görünür', () => {
    kur({ duzenlenen: TALEP });
    expect(screen.queryByLabelText('Kalem açıklaması')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Kalem 1 ayrıntı: Açıklama yazılı/ }));
    expect((screen.getByLabelText('Kalem açıklaması') as HTMLInputElement).value).toBe('ORN 6 m boy');
  });

  it('kalem iletileri: serbest kalemde ad ve birim, hizmette hizmet, malzemede malzeme', async () => {
    kur();
    adiylaYaz();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Kalem 1: kart seçin ya da adını ve birimini yazın.');
    cleanup();
    kur();
    fireEvent.click(screen.getByRole('button', { name: 'Hizmet' }));
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Kalem 1: hizmeti seçin ya da adıyla yazın.');
    cleanup();
    kur();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Kalem 1: malzemeyi seçin ya da adıyla yazın.');
  });
});

describe('4543 düzenlemede kategori', () => {
  it('kategorili talep düzenlenince alan dolu gelir ve kayıt aynı kategoriyi gönderir (boş gidip silinmez)', async () => {
    const gonderilen = kur({ duzenlenen: { ...TALEP, kategori: 'Takımhane' } as Talebim });
    const alan = screen.getByLabelText(/^Kategori/) as HTMLInputElement;
    expect(alan.value).toBe('Takımhane');
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect((gonderilen[0] as { kategori?: unknown }).kategori).toBe('Takımhane');
  });
});

describe('4540 kalem arama listesi', () => {
  it('(2) hizmet kalemindeki "Uygulanacak malzeme" listesi formun içinde değil gövdede açılır; (5) seçenekte malzeme cinsi yazar', async () => {
    kur();
    fireEvent.click(screen.getByRole('button', { name: 'Hizmet' }));
    const kutu = screen.getByRole('combobox', { name: 'Uygulanacak malzeme' });
    fireEvent.focus(kutu);
    const liste = await screen.findByRole('listbox', { name: /Bulunan uygulanacak malzeme/ });
    expect(liste.parentElement).toBe(document.body);
    expect(liste.closest('form')).toBeNull();
    expect(liste.classList.contains('tc-acilir-katman')).toBe(true);
    const secenek = await within(liste).findByRole('option', { name: /ORN rulman/ });
    expect(secenek.textContent).toContain('Hammadde · adet');
  });
});

describe('4463 talep kalem seçicisinde Logo bölümü', () => {
  it('üç harf yazınca kendiliğinden Logo\'da bölümü gelir; talepçi CORE\'a alamaz, kart açılmasını ister', async () => {
    kur();
    const kutu = screen.getAllByRole('combobox', { name: /^(Malzeme|Hizmet)$/ }).at(-1)!;
    fireEvent.focus(kutu);
    fireEvent.change(kutu, { target: { value: 'rulman' } });
    const logo = await screen.findByRole('region', { name: "Logo'da" }, { timeout: 3000 });
    expect(await within(logo).findByText('ORN rulman 40', {}, { timeout: 3000 })).toBeTruthy();
    expect(within(logo).queryByRole('button', { name: /CORE'a al/ })).toBeNull();
    expect(within(logo).getByRole('link', { name: /Kart açılmasını iste/ })).toBeTruthy();
  });

  const logodanAl = async () => {
    const kutu = screen.getAllByRole('combobox', { name: /^(Malzeme|Hizmet)$/ }).at(-1)!;
    fireEvent.focus(kutu);
    fireEvent.change(kutu, { target: { value: 'rulman' } });
    fireEvent.click(await screen.findByRole('button', { name: "ORN-LG-1040 CORE'a al" }, { timeout: 3000 }));
    const pencere = await screen.findByRole('dialog', { name: /Logo'dan al/ });
    fireEvent.change(within(pencere).getByLabelText(/^CORE türü/), { target: { value: 'sarf' } });
    await within(pencere).findByRole('option', { name: /adet/ });
    fireEvent.change(within(pencere).getByLabelText(/^Birim/), { target: { value: 'adet' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslak aç' }));
  };

  it('4533 a: Logo\'dan alınan kart onay bekler hâlde kaleme seçilir, "Kart onay bekliyor" yazar; talep kartla gönderilir', async () => {
    const gonderilen = kur({ basarili: true, islemler: ['satin-alma.talep-ac', 'malzemeler.yaz'], alinanBulunur: true });
    await logodanAl();
    expect(await screen.findByText('SR-ORN-00040', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('Kart onay bekliyor')).toBeTruthy();
    expect(screen.queryByLabelText('Kalem adı')).toBeNull();
    fireEvent.change(miktar(), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ kalemler: [{ malzemeNo: 40, miktar: '2' }] });
  });

  it('alınan kart CORE aramasında bulunamazsa kalem Logo adıyla "kart bekliyor" yazılır (4463)', async () => {
    const gonderilen = kur({ islemler: ['satin-alma.talep-ac', 'malzemeler.yaz'] });
    const kutu = screen.getAllByRole('combobox', { name: /^(Malzeme|Hizmet)$/ }).at(-1)!;
    fireEvent.focus(kutu);
    fireEvent.change(kutu, { target: { value: 'rulman' } });
    fireEvent.click(await screen.findByRole('button', { name: "ORN-LG-1040 CORE'a al" }, { timeout: 3000 }));
    expect(await screen.findByRole('dialog', { name: "Logo'dan al" })).toBeTruthy();
    const pencere = screen.getByRole('dialog', { name: /Logo'dan al/ });
    fireEvent.change(within(pencere).getByLabelText(/^CORE türü/), { target: { value: 'sarf' } });
    await within(pencere).findByRole('option', { name: /adet/ });
    fireEvent.change(within(pencere).getByLabelText(/^Birim/), { target: { value: 'adet' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect((screen.getByLabelText('Kalem adı') as HTMLInputElement).value).toBe('ORN rulman 40'));
    expect(screen.getByText('Kartsız kalem')).toBeTruthy();
    // Alma penceresinin gönderimi talep formunu göndermez (pencere kalem içinden açılır).
    expect(gonderilen).toEqual([]);
    expect(screen.queryByText(/Gönderilmedi/)).toBeNull();
  });
});

describe('4507 madde 1: talebin projesi', () => {
  it('emirsiz talepte proje seçilir ve gönderilir; emir seçilince proje emirden gelir, salt okunurdur, önce seçilen proje gönderilmez', async () => {
    const gonderilen = kur({ basarili: true });
    const bilgi = bolum('Talep bilgisi');
    await waitFor(() => expect(within(bilgi).getAllByRole('option').some((o) => o.textContent === 'ORN-PRJ-6 · ORN diğer proje')).toBe(true));
    fireEvent.change(within(bilgi).getByLabelText(/^Proje/), { target: { value: '6' } });
    adiylaYaz();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'ORN serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(miktar(), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ uretimEmriId: null, projeId: 6 });
    await waitFor(() => expect(within(bilgi).getAllByRole('option').some((o) => o.textContent === 'ORN-UE-0031 · ORN-P-31 ORN parça')).toBe(true));
    // Önce proje seçilir, sonra emir: emrin projesi geçerlidir, seçilen proje gönderilmez.
    fireEvent.change(within(bilgi).getByLabelText(/^Proje/), { target: { value: '6' } });
    fireEvent.change(within(bilgi).getByLabelText('Üretim emri'), { target: { value: '31' } });
    const proje = within(bilgi).getByLabelText(/^Proje/) as HTMLInputElement;
    expect([proje.tagName, proje.value, proje.readOnly]).toEqual(['INPUT', 'ORN-PRJ-5 · ORN proje', true]);
    adiylaYaz();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'ORN serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(miktar(), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(2));
    expect(gonderilen[1]).toMatchObject({ uretimEmriId: 31, projeId: null });
    // Emir kalkınca proje seçimi boş gelir; önce seçilen proje geri gelmez ve gönderilmez.
    await waitFor(() => expect(within(bilgi).getAllByRole('option').some((o) => o.textContent === 'ORN-UE-0031 · ORN-P-31 ORN parça')).toBe(true));
    fireEvent.change(within(bilgi).getByLabelText(/^Proje/), { target: { value: '6' } });
    fireEvent.change(within(bilgi).getByLabelText('Üretim emri'), { target: { value: '31' } });
    fireEvent.change(within(bilgi).getByLabelText('Üretim emri'), { target: { value: '' } });
    expect((within(bilgi).getByLabelText(/^Proje/) as HTMLSelectElement).value).toBe('');
    adiylaYaz();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'ORN serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(miktar(), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(3));
    expect(gonderilen[2]).toMatchObject({ uretimEmriId: null, projeId: null });
  });
});
