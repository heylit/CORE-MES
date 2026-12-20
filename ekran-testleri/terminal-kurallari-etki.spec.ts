import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4273, 4471: Arkon Ayarlar › Üretim › Üretim kuralları tek tablo (satır kural, sütun aşama); hücre o aşamanın etkisi. Kurulumda alışma
// satırları Uyarır gelir (4271 varsayılanı), kurulumdan gevşek hücre "Kurulum: X" notu taşır. 360'ta satır açılır, aşamalar alt alta (T19).
// Yazma yapılmaz (pencere Vazgeç'le kapanır).
const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function kart(page: Page) {
  await page.evaluate(() => { window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim')); });
  await page.reload();
  const k = page.locator('.tc-ay6-kart', { has: page.getByRole('heading', { name: 'Üretim kuralları' }) });
  await expect(k.getByRole('table', { name: 'Üretim kuralları' })).toBeVisible({ timeout: 20_000 });
  return k;
}

test.describe('4471 Üretim kuralları tablosu', () => {
  test('aşama hücreleri, kilitli madde, gevşek işareti; Kurulum varsayılanları değişecek satırları gösterir; sayfa taşmaz', async ({ page, ac }, bilgi) => {
    await ac('/arkon/ayarlar');
    const k = await kart(page);
    await expect(page.getByRole('heading', { name: 'Başlatma ve bitirme kuralları' })).toHaveCount(0);
    await expect(k.getByRole('combobox', { name: 'NC program: Başlatırken' })).toHaveValue('gec');
    await expect(k.getByRole('combobox', { name: 'Teknik resim yok: Gönderirken' })).toHaveValue('gec');
    const cizim = k.locator('tr', { hasText: 'Çizim revizyonu' });
    await expect(cizim.getByText('Yalnız Durdurur: Yanlış revizyonla üretilir.')).toBeVisible();
    await expect(k.getByRole('combobox', { name: 'Çizim revizyonu: Başlatırken' })).toHaveCount(0);
    await expect(k.locator('tr', { hasText: 'İstasyon kapsamı dışında' }).getByText('Kurulum: Durdurur')).toBeVisible();
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/uretim-kurallari-${bilgi.project.name}.png`, fullPage: true });
    await k.getByRole('button', { name: 'Kurulum varsayılanları' }).click();
    const p = page.getByRole('dialog', { name: 'Kurulum varsayılanlarına dönülsün mü?' });
    await expect(p.getByRole('listitem')).toHaveCount(7);
    await expect(p.getByRole('listitem').first()).toContainText('Uyarır → Durdurur');
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    await p.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(p).toBeHidden();
  });
});

// 4637 F2 madde 3 a (20.12): gevşek kural sayısı terminalde gösterilmez; yalnız yönetici ekranında (Terminal kuralları) kalır.
test.describe('4273 terminal gevşek işareti yok (4637)', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('kurulumda yedi alışma satırı Uyarır: terminal "kural gevşek" yazmaz', async ({ page, ac }) => {
    await ac('/uretim-terminali');
    await expect(page.locator('.tc-ay1-istasyon, .tc-ay1-yer').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.tc-ay1-gevsek, .tc-ay1-alisma-cip')).toHaveCount(0);
    await expect(page.getByText(/kural gevşek/)).toHaveCount(0);
  });
});
