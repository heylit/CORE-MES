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

test.describe('4273 terminal gevşek şeridi', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('kurulumda yedi alışma satırı Uyarır: terminal "7 kural gevşek" yazar', async ({ page, ac }, bilgi) => {
    await ac('/uretim-terminali');
    // 4294 (sürüm 3 a, V1): telefon ve dik tablette tam şerit yerine durum satırında "7 kural" çipi; tam yazı çipin adında ve dokununca.
    // 1440 altında kabuğun üst çubuğunda rozet kısa yazar ("7 kural"); tam yazı ipucundadır.
    if (bilgi.project.name === 'g1280') {
      const rozet = page.locator('.tc-ay1-kabukta .tc-ay1-gevsek');
      await expect(rozet).toHaveText(/^7 kural$/i, { timeout: 20_000, useInnerText: true });
      await expect(rozet).toBeVisible();
      await expect(rozet).toHaveAttribute('title', /^7 kural gevşek/);
    }
    else await expect(page.getByRole('button', { name: /^7 kural gevşek/ })).toHaveText('7 kural', { timeout: 20_000 });
  });
});
