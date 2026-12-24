import { expect, tasmaOlc, test } from './ortak.ts';

// 4947 madde 22: bütçeyi yalnız muhasebe ve Genel Müdür görür. Bütçe sahte cevapla, izin gerçek sunucudan.
const KISI = { id: 1, ad: 'ORN Kişi' };
const AYLAR = Array.from({ length: 12 }, (_, i) => i + 1);
const CEVAP = {
  yil: 2027, eskidenDolacak: 12, birimler: [{ no: 1, ad: 'ORN Üretim', kapali: false }],
  butce: {
    id: 1, yil: 2027, surumNo: 1, durum: 'taslak', surum: 1, hazirlayan: KISI, olusturma: '2026-12-01T07:00:00.000Z', olaylar: [],
    hucreler: AYLAR.map((ay) => ({ birimNo: null, kalem: 'genel_yonetim', ay, tutar: '12345678.90' })),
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
