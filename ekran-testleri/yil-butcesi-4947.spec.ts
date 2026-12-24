import { expect, tasmaOlc, test } from './ortak.ts';

// 4947 madde 22: bütçeyi yalnız muhasebe ve Genel Müdür görür. Bütçe sahte cevapla, izin gerçek sunucudan.
const KISI = { id: 1, ad: 'ORN Kişi' };
const AYLAR = Array.from({ length: 12 }, (_, i) => i + 1);
const CEVAP = {
  yil: 2027, eskidenDolacak: 12, kullanilan: [], degisebilenIlkAy: 1, gecerliSurumNo: null, surumler: [{ surumNo: 1, durum: 'taslak', tur: 'ilk', baslangicAyi: null }], birimler: [{ no: 1, ad: 'ORN Üretim', kapali: false }],
  butce: {
    id: 1, yil: 2027, surumNo: 1, durum: 'taslak', tur: 'ilk', baslangicAyi: null, onceki: null, surum: 1, hazirlayan: KISI, olusturma: '2026-12-01T07:00:00.000Z', olaylar: [],
    hucreler: AYLAR.map((ay) => ({ birimNo: null, kalem: 'genel_yonetim', ay, tutar: '12345678.90' })),
  },
};
const HUCRELER = CEVAP.butce.hucreler;
const ILK = { surumNo: 1, durum: 'onayli', tur: 'ilk', baslangicAyi: null }, REVIZYON = { surumNo: 2, durum: 'taslak', tur: 'revizyon', baslangicAyi: 7 };
const DEGISIKLIK = {
  ...CEVAP, eskidenDolacak: 0, degisebilenIlkAy: 7, gecerliSurumNo: 1, surumler: [REVIZYON, ILK], kullanilan: [{ birimNo: 1, kalem: 'egitim', tutar: '45000.00' }],
  butce: {
    ...CEVAP.butce, id: 2, ...REVIZYON, onceki: { surumNo: 1, hucreler: [...HUCRELER, { birimNo: 1, kalem: 'egitim', ay: 9, tutar: '50000.00' }] },
    hucreler: [...HUCRELER.map((h) => (h.ay < 7 ? h : { ...h, tutar: '13500000.00' })), { birimNo: 1, kalem: 'egitim', ay: 9, tutar: '30000.00' }],
  },
};

test.describe('muhasebe', () => {
  test.use({ hesap: 'ornek.muhasebe' });
  test('on iki ay bütün genişliklerde yazılır, sayfa yana taşmaz', async ({ page, ag, ac }) => {
    await page.route('**/api/finans/yil-butcesi?*', (r) => r.fulfill({ json: CEVAP }));
    await ac('/finans/butce?gorunum=yil');
    const kalem = page.locator('.tc-fc-yb-kalem').filter({ hasText: 'Genel yönetim' });
    await expect(kalem).toContainText('148.148.147');
    if (!await page.getByLabel(/^Genel yönetim.*, Oca$/).isVisible()) await kalem.locator('summary').click();
    for (const ay of ['Oca', 'Ara']) await expect(page.getByLabel(new RegExp(`^Genel yönetim.*, ${ay}$`))).toHaveValue('12.345.678,90');
    // Taşma ölçüsü kutunun içini görmez: uzun tutar kesilirse kişi yanlış sayı okur.
    expect(await page.getByLabel(/^Genel yönetim.*, Oca$/).evaluate((e) => e.scrollWidth - e.clientWidth), 'tutar kutuya sığar').toBeLessThanOrEqual(0);
    await page.getByLabel(/^Genel yönetim.*, Oca$/).fill('5');
    await expect(page.getByRole('button', { name: 'Kaydet' })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('değişiklikte bitmiş ay yazılmaz; fark listesi, gerekçe ve aktarma penceresi bütün genişliklerde taşmaz', async ({ page, ag, ac }) => {
    await page.route('**/api/finans/yil-butcesi?*', (r) => r.fulfill({ json: DEGISIKLIK }));
    await ac('/finans/butce?gorunum=yil');
    const fark = page.getByRole('region', { name: 'Ne değişiyor' });
    await expect(fark.getByRole('listitem')).toHaveCount(2);
    await expect(fark).toContainText('Kullanılan tutarın altında');
    expect(await fark.evaluate((e) => e.scrollWidth - e.clientWidth), 'fark listesi karta sığar').toBeLessThanOrEqual(0);
    const kalem = page.locator('.tc-fc-yb-kalem').filter({ hasText: 'Genel yönetim' });
    if (!await page.getByLabel(/^Genel yönetim.*, Ara$/).isVisible()) await kalem.locator('summary').click();
    await expect(page.getByLabel(/^Genel yönetim.*, Haz$/)).toHaveCount(0);
    await expect(page.getByLabel(/^Genel yönetim.*, Tem$/)).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Onaya gönder' }).click();
    const pencere = page.getByRole('dialog');
    await expect(pencere.getByLabel(/^Gerekçe/)).toBeVisible();
    expect(await pencere.evaluate((e) => e.scrollWidth - e.clientWidth), 'pencere yana taşmaz').toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await page.getByRole('button', { name: 'Aktar' }).click();
    await expect(pencere.getByLabel('Nereden, kalem')).toBeVisible();
    await pencere.getByLabel('Nereden, kalem').selectOption('genel_yonetim');
    await expect(pencere).toContainText('₺81.000.000');
    expect(await pencere.evaluate((e) => e.scrollWidth - e.clientWidth), 'aktarma penceresi yana taşmaz').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});

// 5053: bir kez onaylanmış bitmiş ay hiçbir yolla değişmez.
test.describe('bitmiş ay kilidi', () => {
  const YENI = { surumNo: 2, durum: 'taslak', tur: 'ilk', baslangicAyi: 7 };
  test.describe('muhasebe', () => {
    test.use({ hesap: 'ornek.muhasebe' });
    test('onayı geri alınan yılın yeni bütçesinde bitmiş ay kapalı, kalan aylar açıktır; sayfa taşmaz', async ({ page, ag, ac }) => {
      await page.route('**/api/finans/yil-butcesi?*', (r) => r.fulfill({ json: { ...CEVAP, degisebilenIlkAy: 7, surumler: [YENI, { ...ILK, durum: 'geri_alindi' }], butce: { ...CEVAP.butce, id: 2, ...YENI, onceki: { surumNo: 1, hucreler: HUCRELER } } } }));
      await ac('/finans/butce?gorunum=yil');
      await expect(page.getByText('Onaylanmış bitmiş ayların tutarı değişmez.')).toBeVisible();
      const kalem = page.locator('.tc-fc-yb-kalem').filter({ hasText: 'Genel yönetim' });
      if (!await page.getByLabel(/^Genel yönetim.*, Ara$/).isVisible()) await kalem.locator('summary').click();
      await expect(page.getByLabel(/^Genel yönetim.*, Haz$/)).toHaveCount(0);
      await expect(page.getByLabel(/^Genel yönetim.*, Tem$/)).toBeVisible();
      expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
      expect(ag.hatalar).toEqual([]);
    });
  });
  test.describe('yönetici', () => {
    test('onay beklerken biten ayı değiştiren bütçe onaylanmaz, geri gönderilir; sayfa taşmaz', async ({ page, ag, ac }) => {
      await page.route('**/api/finans/yil-butcesi?*', (r) => r.fulfill({ json: { ...DEGISIKLIK, degisebilenIlkAy: 8, surumler: [{ ...REVIZYON, durum: 'onayda' }, ILK], butce: { ...DEGISIKLIK.butce, durum: 'onayda' } } }));
      await ac('/finans/butce?gorunum=yil');
      await expect(page.getByText(/o ayın tutarını değiştiriyor/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Onayla', exact: true })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Geri gönder' })).toBeEnabled();
      expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
      expect(ag.hatalar).toEqual([]);
    });
  });
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.mudur' });
  test('müdür adresle açsa da yıl bütçesini görmez, bütçe istenmez', async ({ page, ac }) => {
    const istekler: string[] = [];
    page.on('request', (i) => { if (i.url().includes('/finans/yil-butcesi')) istekler.push(i.url()); });
    await ac('/finans/butce?gorunum=yil');
    await expect(page.getByRole('heading', { name: /Bütçe ve gerçekleşen/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Yıl bütçesi' })).toHaveCount(0);
    expect(istekler).toEqual([]);
  });
});
