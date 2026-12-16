import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { YAZAN, json, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const adimlar = () => within(screen.getByRole('navigation', { name: 'Adımlar' }));
const ac = async () => {
  sunucuKur(YAZAN);
  yeniEkranAc('/malzemeler/yeni?kopya=mornek1');
  await screen.findAllByRole('heading', { name: /Form, ölçü, tolerans|Özet ve kayıt/ });
};

describe('3476 a: hammadde kartı eksen düzeni', () => {
  test('4158 a: adım şeridinde her geçilen adımın altında seçilen değer; seçim özeti çipe tıklayınca o adıma gider', async () => {
    await ac();
    for (const ad of ['Kalite ve standart', 'Form, ölçü, tolerans', 'Kondisyon, üretim, yüzey', 'Ticari ve sertifika']) expect(adimlar().getByRole('button', { name: new RegExp(ad) })).toBeTruthy();
    expect(adimlar().getByRole('button', { name: /Tür ve aile/ }).textContent).toMatch(/Metal/);
    expect(adimlar().getByRole('button', { name: /Kalite ve standart/ }).textContent).toMatch(/C45/);
    expect(adimlar().getByRole('button', { name: /Form, ölçü, tolerans/ }).textContent).toMatch(/Yuvarlak çubuk · Ø50/);
    expect(screen.queryByRole('region', { name: 'Kartın eksenleri' })).toBeNull();
    const ozet = screen.getByRole('group', { name: 'Seçimler' });
    fireEvent.click(within(ozet).getByRole('button', { name: /^Kalite: C45/ }));
    expect(await screen.findByRole('heading', { name: 'Kalite ve standart', level: 2 })).toBeTruthy();
  });

  test('durum adımı Kondisyon, Üretim ve iç yapı, Yüzey ve kaplama bölümlerine ayrılır; kesim form adımında, ambalaj ticari adımda', async () => {
    await ac();
    fireEvent.click(adimlar().getByRole('button', { name: /Kondisyon, üretim, yüzey/ }));
    for (const ad of ['Kondisyon', 'Üretim ve iç yapı', 'Yüzey ve kaplama']) expect(await screen.findByRole('region', { name: ad })).toBeTruthy();
    expect(screen.queryAllByText('Kesim ve şekillendirme')).toHaveLength(0);
    expect(screen.queryAllByText('Ambalaj')).toHaveLength(0);
    fireEvent.click(adimlar().getByRole('button', { name: /Form, ölçü, tolerans/ }));
    expect((await screen.findAllByText('Kesim ve şekillendirme')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ölçü standardı').length).toBeGreaterThan(0);
    fireEvent.click(adimlar().getByRole('button', { name: /Ticari ve sertifika/ }));
    expect((await screen.findAllByText('Ambalaj')).length).toBeGreaterThan(0);
  });

  test('kompozitte bölüme yazılmayan seçenekler "Diğer seçimler"de kalır; hiçbir seçenek kaybolmaz', async () => {
    const k = { ...ornekKayit('mkmp1', 'HM-KMP-0001', 'Örnek CFRP levha'), fam: 'kompozit', cls: 'karbon', grade: 'UD', form: 'levha', dims: { t: 2, w: 500, l: 1000 } };
    sunucuKur(YAZAN, { 'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [...ORNEK_KARTLAR.satirlar, { kimlik: 'mkmp1', no: 90, kayit: k, surum: 1 }], toplam: ORNEK_KARTLAR.satirlar.length + 1 }) });
    yeniEkranAc('/malzemeler/yeni?kopya=mkmp1');
    await screen.findAllByRole('heading', { name: /Form, ölçü, tolerans|Özet ve kayıt/ });
    fireEvent.click(adimlar().getByRole('button', { name: /Kondisyon, üretim, yüzey/ }));
    const diger = await screen.findByRole('region', { name: 'Diğer seçimler' });
    for (const ad of ['Reçine (matris)', 'Elyaf yapısı', 'Katman dizilimi']) expect(within(diger).getAllByText(ad).length).toBeGreaterThan(0);
  });

  test('Özet adımında tam teknik tanım satırı kaliteyi ve eşdeğerini yazar; öteki adımlarda yoktur', async () => {
    await ac();
    expect(screen.queryByText('Tam teknik tanım')).toBeNull();
    fireEvent.click(adimlar().getByRole('button', { name: /Özet ve kayıt/ }));
    const tanim = (await screen.findByText('Tam teknik tanım')).parentElement!;
    expect(tanim.textContent).toMatch(/Malzeme:\s*C45 \(AISI\/SAE 1045\)/);
  });
});

describe('4158 a: kompakt şerit düzeni', () => {
  const deger = (ad: RegExp) => adimlar().getByRole('button', { name: ad }).querySelector('.tc-my-adim-deger')?.textContent;

  test('gelinmemiş adımın altında değer yazmaz; adıma gelince yazar', async () => {
    await ac();
    fireEvent.click(adimlar().getByRole('button', { name: /Kalite ve standart/ }));
    await screen.findByRole('heading', { name: 'Kalite ve standart', level: 2 });
    expect(deger(/Kondisyon, üretim, yüzey/)).toBe('—');
    fireEvent.click(adimlar().getByRole('button', { name: /Kondisyon, üretim, yüzey/ }));
    await screen.findByRole('heading', { name: 'Kondisyon, üretim, yüzey', level: 2 });
    expect(deger(/Kondisyon, üretim, yüzey/)).not.toBe('—');
  });

  test('"Adım n/N" listesi açılır, adıma basınca kapanır', async () => {
    await ac();
    const dar = adimlar().getByRole('button', { name: /adım listesi/ });
    fireEvent.click(dar);
    expect(dar.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(adimlar().getByRole('button', { name: /Kalite ve standart/ }));
    expect(dar.getAttribute('aria-expanded')).toBe('false');
  });

  test('alt çubuk eksik olanı yazar; yeni kartta üst baş tek satır; katalog tek satırlık panel başlığıdır (4520 a)', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    const alt = await screen.findByRole('navigation', { name: 'Sihirbaz' });
    await vi.waitFor(() => { expect(alt.textContent).toContain('Bir malzeme ailesi seç.'); });
    expect(screen.getByRole('heading', { name: 'Malzeme Kataloğu', level: 1 }).getAttribute('title')).toMatch(/adım adım tanımla/);
    expect(screen.queryByText(/Her kayıt kodlu bir katalog kalemine dönüşür/)).toBeNull();
    expect(screen.queryByText('Kartlar CORE veritabanında')).toBeNull();
    cleanup();
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler');
    expect(await screen.findByRole('heading', { name: 'Malzeme Kataloğu', level: 2 })).toBeTruthy();
    expect(screen.queryByText(/Her kayıt kodlu bir katalog kalemine dönüşür/)).toBeNull();
    expect(screen.queryByText('Kartlar CORE veritabanında')).toBeNull();
  });
});
