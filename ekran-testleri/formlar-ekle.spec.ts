import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4886 D3: kaydın penceresinden forma iki dokunuş. Uçlar sahte cevapla gelir: ekran testi veriyi değiştirmez.
test.use({ hesap: 'ornek.yonetici' });

async function formEkle(page: Page): Promise<unknown> {
  const form = (id: number, ad: string, doldurulur = true) => ({ id, kod: `ORN.URT.FR.${String(id).padStart(3, '0')}`, ad, kategori: 'ORN-Üretim', kategoriId: 1, durum: 'yayinda', yon: 'dikey', revNo: '00', revTarihi: '2026-12-24', guncelleme: null, surum: 1, doldurulur });
  await page.route('**/api/formlar/sablonlar', (r) => r.fulfill({ json: { sablonlar: [...Array.from({ length: 40 }, (_, i) => form(i + 1, `ORN-Form ${String(i + 1)}`)), form(41, 'ORN-Tezgâh temizlik formu'), form(42, 'ORN-Yalnız kalite', false)] } }));
  let baglam: unknown = null;
  await page.route('**/api/formlar/sablonlar/41/kayit-ac', (r) => { baglam = (r.request().postDataJSON() as { baglam: unknown }).baglam; return r.fulfill({ status: 422, json: { kod: 'GECERSIZ', mesaj: 'ORN-Deneme' } }); });
  await page.getByRole('button', { name: 'Form ekle' }).click();
  const pencere = page.getByRole('dialog', { name: /^Form ekle/ });
  await expect(pencere.getByRole('listitem'), 'dolduramayacağı form listede yok').toHaveCount(41);
  await pencere.getByRole('searchbox', { name: 'Form ara' }).fill('tezgah');
  await expect(pencere.getByRole('listitem'), 'şapkasız arama bulur').toHaveCount(1);
  await pencere.getByRole('button', { name: /^ORN-Tezgâh temizlik formu/ }).click();
  await expect(pencere.getByRole('alert')).toHaveText('ORN-Deneme');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  return baglam;
}

// Sayfayı düzenleyebilen ama form yetkisi olmayan kişi.
async function formYetkisiz(page: Page): Promise<string[]> {
  const istenen: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/formlar/')) istenen.push(r.url()); });
  await page.route('**/api/oturum', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const cevap = await r.fetch();
    const govde = await cevap.json() as { kullanici: { islemler: string[] } | null };
    if (govde.kullanici) govde.kullanici.islemler = govde.kullanici.islemler.filter((i) => !i.startsWith('formlar.'));
    return r.fulfill({ response: cevap, json: govde });
  });
  return istenen;
}

test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(10_000);
  await page.route('**/api/formlar/kayitlar?*', (r) => r.fulfill({ json: { kayitlar: [], dahaVar: false } }));
});

test('makine penceresinde "Form ekle": form aranır, dokununca istasyona bağlı açılır', async ({ page, ac }) => {
  await ac('/istasyonlar?suzgec=makine&ara=ORN-CNC-T1');
  await page.locator('tr[data-satir]').filter({ hasText: 'ORN-CNC-T1' }).first().click();
  await expect(page.getByText('İstasyonun formları: ORN-TORNA-1')).toBeVisible();
  expect(await formEkle(page)).toMatchObject({ tur: 'istasyon', ad: expect.stringContaining('ORN-TORNA-1') as unknown });
});

test.describe('form yetkisi olmayan', () => {
  test.use({ hesap: 'ornek.mudur' });

  test('makine penceresinde bölüm çizilmez, form istenmez', async ({ page, ac }) => {
    const istenen = await formYetkisiz(page);
    await ac('/istasyonlar?suzgec=makine&ara=ORN-CNC-T1');
    await page.locator('tr[data-satir]').filter({ hasText: 'ORN-CNC-T1' }).first().click();
    await expect(page.getByRole('heading', { name: 'Kişiler' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Formlar' })).toHaveCount(0);
    expect(istenen).toEqual([]);
  });
});

test('uygunsuzluk penceresinde "Form ekle": form uygunsuzluğa metin kimliğiyle bağlanır', async ({ page, ac }) => {
  let verildi = false;
  await page.route('**/api/kalite-merkezi/degisiklikler*', async (r) => {
    const cevap = await r.fetch();
    const govde = await cevap.json() as { degisiklikler: { surum: number }[] };
    if (!verildi) {
      verildi = true;
      govde.degisiklikler.unshift({ koleksiyon: 'ncr', kimlik: 'orn-ncr-1', surum: 1, govde: { no: 'ORN-NCR-1', tarih: '2026-12-24', durum: 'Açık', parcaNo: 'ORN-P-1', tanim: 'ORN-Çap ölçü dışı', mrb: 'Karar bekliyor' } } as { surum: number });
    }
    return r.fulfill({ response: cevap, json: govde });
  });
  await ac('/kalite-merkezi/uygunsuzluklar');
  // Aynı sunucuda koşan başka test, numarası 1 ile başlayan kayıt açmış olabilir.
  await page.getByRole('row', { name: /ORN-NCR-1\b/ }).getByRole('button', { name: /Düzenle/ }).click();
  expect(await formEkle(page)).toEqual({ tur: 'ncr', kimlik: 'orn-ncr-1', ad: 'ORN-NCR-1' });
});
