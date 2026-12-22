import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { bolumAc, YAZAN, json, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const adimlar = () => within(screen.getByRole('group', { name: 'Kart bölümleri' }));
const ac = async () => {
  sunucuKur(YAZAN);
  yeniEkranAc('/malzemeler/yeni?kopya=mornek1');
  await screen.findAllByRole('heading', { name: /Form, ölçü, tolerans|Özet ve kayıt/ });
};

describe('3476 a: hammadde kartı eksen düzeni', () => {
  test('4158 a, 4520 a: kapalı bölümün başlığında seçilen değer; başlığa basınca o bölüm açılır; Seçimler satırı yok', async () => {
    await ac();
    for (const ad of ['Kalite ve standart', 'Form, ölçü, tolerans', 'Kondisyon, üretim, yüzey', 'Ticari ve sertifika']) expect(adimlar().getByRole('button', { name: new RegExp(ad) })).toBeTruthy();
    expect(adimlar().getByRole('button', { name: /Tür ve aile/ }).textContent).toMatch(/Metal/);
    expect(adimlar().getByRole('button', { name: /Kalite ve standart/ }).textContent).toMatch(/C45/);
    expect(screen.queryByRole('region', { name: 'Kartın eksenleri' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Seçimler' })).toBeNull();
    bolumAc(/Kalite ve standart/);
    expect(await screen.findByRole('heading', { name: 'Kalite ve standart', level: 2 })).toBeTruthy();
    expect(adimlar().getByRole('button', { name: /Form, ölçü, tolerans/ }).textContent).toMatch(/Yuvarlak çubuk · Ø50/);
  });

  test('durum adımı Kondisyon, Üretim ve iç yapı, Yüzey ve kaplama bölümlerine ayrılır; kesim form adımında, ambalaj ticari adımda', async () => {
    await ac();
    bolumAc(/Kondisyon, üretim, yüzey/);
    for (const ad of ['Kondisyon', 'Üretim ve iç yapı', 'Yüzey ve kaplama']) expect(await screen.findByRole('region', { name: ad })).toBeTruthy();
    expect(screen.queryAllByText('Kesim ve şekillendirme')).toHaveLength(0);
    expect(screen.queryAllByText('Ambalaj')).toHaveLength(0);
    bolumAc(/Form, ölçü, tolerans/);
    expect((await screen.findAllByText('Kesim ve şekillendirme')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ölçü standardı').length).toBeGreaterThan(0);
    bolumAc(/Ticari ve sertifika/);
    expect((await screen.findAllByText('Ambalaj')).length).toBeGreaterThan(0);
  });

  test('kompozitte bölüme yazılmayan seçenekler "Diğer seçimler"de kalır; hiçbir seçenek kaybolmaz', async () => {
    const k = { ...ornekKayit('mkmp1', 'HM-KMP-0001', 'Örnek CFRP levha'), fam: 'kompozit', cls: 'karbon', grade: 'UD', form: 'levha', dims: { t: 2, w: 500, l: 1000 } };
    sunucuKur(YAZAN, { 'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [...ORNEK_KARTLAR.satirlar, { kimlik: 'mkmp1', no: 90, kayit: k, surum: 1 }], toplam: ORNEK_KARTLAR.satirlar.length + 1 }) });
    yeniEkranAc('/malzemeler/yeni?kopya=mkmp1');
    await screen.findAllByRole('heading', { name: /Form, ölçü, tolerans|Özet ve kayıt/ });
    bolumAc(/Kondisyon, üretim, yüzey/);
    const diger = await screen.findByRole('region', { name: 'Diğer seçimler' });
    for (const ad of ['Reçine (matris)', 'Elyaf yapısı', 'Katman dizilimi']) expect(within(diger).getAllByText(ad).length).toBeGreaterThan(0);
  });

  test('Özet adımında tam teknik tanım satırı kaliteyi ve eşdeğerini yazar; öteki adımlarda yoktur', async () => {
    await ac();
    expect(screen.queryByText('Tam teknik tanım')).toBeNull();
    bolumAc(/Özet ve kayıt/);
    const tanim = (await screen.findByText('Tam teknik tanım')).parentElement!;
    expect(tanim.textContent).toMatch(/Malzeme:\s*C45 \(AISI\/SAE 1045\)/);
  });
});

describe('4715: tek sayfada bölüm başlıkları', () => {
  const baslik = (ad: RegExp) => adimlar().getByRole('button', { name: ad });

  // Açılmamış bölümün varsayılanı da kayda gider: kişi onu açmadan görür.
  test('açılmamış bölüm kayda gidecek varsayılanını yazar; açılınca değer başlıktan kalkar', async () => {
    await ac();
    expect(baslik(/Kondisyon, üretim, yüzey/).textContent).toMatch(/EN/);
    expect(baslik(/Teknik özellikler/).textContent).toContain('Kaliteden gelen değerler');
    bolumAc(/Teknik özellikler/);
    expect(await screen.findByRole('heading', { name: 'Teknik özellikler', level: 2 })).toBeTruthy();
    expect(baslik(/Teknik özellikler/).textContent).not.toContain('Kaliteden gelen değerler');
  });

  test('aynı anda bir bölüm açıktır; açık başlığa yeniden basınca kapanır', async () => {
    await ac();
    bolumAc(/Kalite ve standart/);
    expect(adimlar().getAllByRole('button', { expanded: true }).filter((x) => x.closest('h2'))).toHaveLength(1);
    fireEvent.click(baslik(/Kalite ve standart/));
    expect(baslik(/Kalite ve standart/).getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.tc-my-kaliteler')).toBeNull();
    fireEvent.click(baslik(/Kalite ve standart/));
    expect(document.querySelector('.tc-my-kaliteler')).not.toBeNull();
  });

  test('yeni kartta üst satır "Yeni malzeme", ilk bölüm açık, ötekiler tür seçilince gelir; katalog adını yinelemez (4520 a, 4715)', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile', level: 2 });
    expect(adimlar().getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Yeni malzeme', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Malzeme Kataloğu', level: 1 })).toBeNull();
    expect(screen.queryByText(/Her kayıt kodlu bir katalog kalemine dönüşür/)).toBeNull();
    expect(screen.queryByText('Kartlar CORE veritabanında')).toBeNull();
    cleanup();
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler');
    // 4715: sayfa adını üst çubuk yazar; katalog arama satırıyla başlar, adını yinelemez.
    expect(await screen.findByRole('searchbox', { name: 'Katalogda ara' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Malzeme Kataloğu' })).toBeNull();
    expect(screen.queryByText(/Her kayıt kodlu bir katalog kalemine dönüşür/)).toBeNull();
    expect(screen.queryByText('Kartlar CORE veritabanında')).toBeNull();
  });
});

// 4520 a: yeni malzeme kabuğu: üst satırda başlık, ASTM / EN (tek yer), birim ve Vazgeç; Vazgeç onay ister, yarım taslak saklanır.
describe('4520 a: yeni malzeme kabuğu', () => {
  test('ASTM / EN yalnız üst satırda, adım başlığında yok; adım değişince yerinde kalır', async () => {
    await ac();
    const ust = screen.getByRole('heading', { name: 'Yeni malzeme', level: 1 }).closest('header')!;
    expect(within(ust).getByRole('group', { name: 'Bu kartta durum ve işlem adlarının standardı' })).toBeTruthy();
    expect(within(ust).getByRole('group', { name: 'Birim sistemi' })).toBeTruthy();
    expect(screen.getAllByRole('group', { name: 'Bu kartta durum ve işlem adlarının standardı' })).toHaveLength(1);
    bolumAc(/Kondisyon, üretim, yüzey/);
    const adimBasi = (await screen.findByRole('heading', { name: 'Kondisyon, üretim, yüzey', level: 2 })).closest('section')!;
    expect(within(adimBasi).queryByRole('group', { name: 'Bu kartta durum ve işlem adlarının standardı' })).toBeNull();
    expect(screen.getAllByRole('group', { name: 'Bu kartta durum ve işlem adlarının standardı' })).toHaveLength(1);
  });

  test('Vazgeç onay ister; "Vazgeç" kalır, onayda kataloğa döner ve yarım taslak saklıdır', async () => {
    await ac();
    bolumAc(/Kalite ve standart/);
    await screen.findByRole('heading', { name: 'Kalite ve standart', level: 2 });
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/Yarım kalan kart bu tarayıcıda saklanır/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Kalite ve standart', level: 2 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kataloğa dön' }));
    await vi.waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler'); });
    expect(localStorage.getItem('tmi-malzemeler-yarim-taslak')).toContain('C45');
  });

  test('adım içinde numaralı alt başlık ve "?" işareti yok', async () => {
    await ac();
    bolumAc(/Kondisyon, üretim, yüzey/);
    await screen.findByRole('region', { name: 'Kondisyon' });
    expect(document.querySelectorAll('.tc-ek-no')).toHaveLength(0);
    expect(document.querySelectorAll('.tc-my-ipucu-isaret')).toHaveLength(0);
    const ipuclari = [...document.querySelectorAll('.tc-my-ipucu-satir')].map((p) => p.textContent!.trim());
    expect(ipuclari.length).toBeGreaterThan(0);
    expect(ipuclari.filter((t) => t.startsWith('?'))).toEqual([]);
    bolumAc(/Teknik özellikler/);
    await screen.findByRole('heading', { name: 'Mekanik ve fiziksel', level: 3 });
    expect(document.querySelectorAll('.tc-ek-no')).toHaveLength(0);
  });
});
