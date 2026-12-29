import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORNEK_AYAR, ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { YAZAN, bolumAc, json, sunucuKur, yeniEkranAc, type Istek } from '../test-ortak.tsx';

// Ayarda zorunlu işaretlenen alan kaydı değil onayı durdurur; alanın kendi zorunluluğu (ad, parça tipi) kayıtta aranır.
beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const REV_MUSTERI = { mamul: { zorunlu: { rev: true, musteri: true } } };
const genel = (g: Record<string, unknown>, durum: string, tur = 'mamul') => ({
  ...ornekKayit('mdz1', 'ORN-KOD-7', 'ORN pompa', tur), fam: null, cls: null, grade: null, form: null, dims: {}, g, onay: { durum },
});

async function ac(adres: string, s: { kayit?: Record<string, unknown>; kurallar?: Record<string, unknown>; onayAkisi?: boolean } = {}): Promise<Istek[]> {
  const satirlar = [...ORNEK_KARTLAR.satirlar, ...(s.kayit ? [{ kimlik: 'mdz1', no: 100, kayit: s.kayit, surum: 3 }] : [])];
  const istekler = sunucuKur(YAZAN, {
    'GET /malzeme-katalogu-ayarlari': () => json(200, {
      ...ORNEK_AYAR, genel: { ...ORNEK_AYAR.genel, onayAkisi: s.onayAkisi ?? true }, malzeme: { ...ORNEK_AYAR.malzeme, kurallar: s.kurallar ?? REV_MUSTERI },
    }),
    'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar, toplam: satirlar.length }),
  });
  const asil = fetch;
  vi.stubGlobal('fetch', vi.fn(async (yol: string, secenek?: RequestInit) => {
    if (!/\/kaydet$/.test(yol)) return asil(yol, secenek);
    istekler.push({ yontem: 'POST', yol, govde: JSON.parse(String(secenek!.body)) as unknown });
    return json(200, { id: 'mdz1', stok_kodu: 'ORN-KOD-7', surum: 4 });
  }));
  yeniEkranAc(adres);
  await screen.findByRole('group', { name: 'Kart bölümleri' });
  return istekler;
}
const yazilan = (l: readonly Istek[]) => l.filter((x) => x.yol.endsWith('/kaydet')).map((x) => (x.govde as { kayit: { onay: { durum: string }; talep?: { yeni: { g: Record<string, unknown> } }; g: Record<string, unknown> } }).kayit);
const kaydet = (ad: string) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
const yaz = (ad: RegExp, deger: string) => { fireEvent.change(screen.getByLabelText(ad), { target: { value: deger } }); };
const liste = (ad: string) => within(screen.getByRole('region', { name: ad })).getAllByRole('listitem').map((x) => x.textContent);

describe('ayarda zorunlu alan boşken kart sayfası', () => {
  test('yeni kart taslak kaydolur, onaya gitmez; eksik alanlar adıyla yazar', async () => {
    const l = await ac('/malzemeler/yeni?tur=mamul');
    bolumAc(/Tanım/);
    yaz(/^Ürün adı/, 'ORN pompa');
    expect(screen.queryByRole('region', { name: 'Eksikler' })).toBeNull();
    expect(screen.getByText('Onaya göndermek için gerekenler')).toBeTruthy();
    expect(liste('Boş zorunlu alanlar')).toEqual(['TanımBoş: Revizyon, Müşteri ürün kodu.']);
    kaydet('Taslak olarak kaydet');
    expect(await screen.findByText('ORN-KOD-7 taslak olarak kaydedildi. Onaya göndermek için doldur: Revizyon, Müşteri ürün kodu.')).toBeTruthy();
    expect(yazilan(l).map((k) => k.onay.durum)).toEqual(['taslak']);
    expect(screen.queryByText('Kart eksiksiz görünüyor.')).toBeNull();
    expect(screen.getByText('Taslak olarak kaydedildi; onaya gönderilmedi.')).toBeTruthy();
  });

  test('alanlar dolunca kayıt bugünkü gibi onaya gider', async () => {
    const l = await ac('/malzemeler/yeni?kart=mdz1', { kayit: genel({ ad: 'ORN pompa', rev: 'A' }, 'taslak') });
    bolumAc(/Tanım/);
    expect(liste('Boş zorunlu alanlar')).toEqual(['TanımBoş: Müşteri ürün kodu.']);
    yaz(/^Müşteri ürün kodu/, 'ORN-MUS-1');
    expect(screen.queryByRole('region', { name: 'Boş zorunlu alanlar' })).toBeNull();
    kaydet('Değişiklikleri kaydet');
    await waitFor(() => { expect(yazilan(l).map((k) => k.onay.durum)).toEqual(['onayda']); });
  });

  test('eksik taslak düzenlenince taslak kalır, red bilgisi düşmez', async () => {
    const kayit = { ...genel({ ad: 'ORN pompa' }, 'taslak'), onay: { durum: 'taslak', red: { neden: 'ORN neden' } } };
    const l = await ac('/malzemeler/yeni?kart=mdz1', { kayit });
    bolumAc(/Tanım/);
    yaz(/^Revizyon \*/, 'A');
    kaydet('Taslak olarak kaydet');
    await waitFor(() => { expect(yazilan(l)).toHaveLength(1); });
    expect(yazilan(l)[0]).toMatchObject({ onay: kayit.onay, g: { rev: 'A' } });
  });

  test('eski aktif kart eksikle düzenlenir: değişiklik talebi gider', async () => {
    const l = await ac('/malzemeler/yeni?kart=mdz1', { kayit: genel({ ad: 'ORN pompa' }, 'aktif') });
    bolumAc(/Tanım/);
    yaz(/^Ürün adı/, 'ORN pompa 2');
    expect(document.querySelector('.tc-my-tek-durum')?.textContent).toBe('Boş zorunlu alan var; kaydı durdurmaz.');
    kaydet('Değişiklikleri kaydet');
    await waitFor(() => { expect(yazilan(l)).toHaveLength(1); });
    expect(yazilan(l)[0]).toMatchObject({ onay: { durum: 'aktif' }, talep: { yeni: { g: { ad: 'ORN pompa 2' } } } });
  });

  test('onaydaki kart eksikle kaydedilmez, istek gitmez', async () => {
    const l = await ac('/malzemeler/yeni?kart=mdz1', { kayit: genel({ ad: 'ORN pompa', rev: 'A' }, 'onayda') });
    bolumAc(/Özet ve kayıt/);
    expect(liste('Eksikler')).toEqual(['TanımBoş: Müşteri ürün kodu.']);
    kaydet('Değişiklikleri kaydet');
    expect(await screen.findByText('Kart onayda; kaydetmek için önce doldur: Müşteri ürün kodu.')).toBeTruthy();
    expect(yazilan(l)).toEqual([]);
  });

  test('onay akışı kapalıyken eksik kart aktif açılmaz, taslak kalır', async () => {
    const l = await ac('/malzemeler/yeni?tur=mamul', { onayAkisi: false });
    bolumAc(/Tanım/);
    yaz(/^Ürün adı/, 'ORN pompa');
    kaydet('Taslak olarak kaydet');
    expect(await screen.findByText(/Aktifleştirmek için doldur: Revizyon/)).toBeTruthy();
    expect(yazilan(l).map((k) => k.onay.durum)).toEqual(['taslak']);
  });

  test.each([['mamul', {}, 'Ürün adı'], ['yarimamul', { ad: 'ORN flanş' }, 'Parça tipi']])('%s: alanın kendi zorunluluğu kayıtta aranır', async (tur, g, ad) => {
    const l = await ac('/malzemeler/yeni?kart=mdz1', { kayit: genel(g, 'taslak', tur) });
    bolumAc(/Tanım/);
    expect(liste('Eksikler')).toEqual([`TanımZorunlu alanı doldur: ${ad}.`]);
    fireEvent.click(screen.getByRole('button', { name: /kaydet$/ }));
    expect(await screen.findByText('Önce tanım bölümünü tamamla.')).toBeTruthy();
    expect(yazilan(l)).toEqual([]);
  });

  test('ayarda işaretli alan yokken yeni kart, ad boşken de bugünkü gibidir: ikinci liste ve taslak düğmesi çıkmaz', async () => {
    await ac('/malzemeler/yeni?tur=mamul', { kurallar: {} });
    expect(liste('Eksikler')).toEqual(['TanımZorunlu alanı doldur: Ürün adı.']);
    expect(screen.queryByRole('region', { name: 'Boş zorunlu alanlar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Kataloğa kaydet' })).toBeTruthy();
  });

  test('hem ad hem ayardaki alan boşken her alan tek listede yazar', async () => {
    await ac('/malzemeler/yeni?tur=mamul');
    expect(liste('Eksikler')).toEqual(['TanımZorunlu alanı doldur: Ürün adı.']);
    expect(liste('Boş zorunlu alanlar')).toEqual(['TanımBoş: Revizyon, Müşteri ürün kodu.']);
  });

  test('rotadan açılan eksik kart taslak kalınca rotaya dönülmez', async () => {
    const q = new URLSearchParams({ tur: 'yarimamul', ad: 'ORN Mil', donus: '/recete-rota/schema?urun=ORN' });
    const l = await ac(`/malzemeler/yeni?${q.toString()}`, { kurallar: { yarimamul: { zorunlu: { rev: true } } } });
    fireEvent.click(await screen.findByRole('radio', { name: 'Tornalanmış parça' }));
    kaydet('Taslak olarak kaydet');
    expect(await screen.findByText(/taslak olarak kaydedildi/)).toBeTruthy();
    expect(yazilan(l)).toHaveLength(1);
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni');
  });
});

describe('ayarda zorunlu alan boşken onaya gönderme', () => {
  test('malzeme sayfasında alan adıyla söylenir, istek gitmez', async () => {
    const satirlar = [{ kimlik: 'mdz1', no: 100, kayit: genel({ ad: 'ORN pompa' }, 'taslak'), surum: 3 }];
    const l = sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, genel: { ...ORNEK_AYAR.genel, onayAkisi: true }, malzeme: { ...ORNEK_AYAR.malzeme, kurallar: REV_MUSTERI } }),
      'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar, toplam: 1 }),
    });
    yeniEkranAc('/malzemeler/kart/mdz1');
    fireEvent.click(await screen.findByRole('button', { name: 'Onaya gönder' }));
    expect(await screen.findByText('Onaya göndermek için doldur: Revizyon, Müşteri ürün kodu.')).toBeTruthy();
    expect(l.filter((x) => x.yontem === 'POST')).toEqual([]);
  });
});
