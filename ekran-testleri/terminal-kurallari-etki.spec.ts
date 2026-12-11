import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4273 (karar 07.12 madde 1-3): Arkon Ayarlar › Üretim › Başlatma ve bitirme kuralları satır başına etki taşır. Kurulumda alışma
// satırları Uyarır gelir (4271 varsayılanı); terminal üst çubuğu gevşek satır sayısını yazar. Yazma yapılmaz (pencere Vazgeç'le kapanır).
const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function kart(page: Page) {
  await page.evaluate(() => { window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim')); });
  await page.reload();
  const k = page.locator('.tc-ay6-kart', { has: page.getByRole('heading', { name: 'Başlatma ve bitirme kuralları' }) });
  await expect(k.getByRole('group', { name: 'Başlatırken' })).toBeVisible({ timeout: 20_000 });
  return k;
}

test.describe('4273 terminal kuralları satır başına etki', () => {
  test('bölümler, kilitli madde, NC program etkisi; Kurulum varsayılanları değişecek satırları gösterir; sayfa taşmaz', async ({ page, ac }) => {
    await ac('/arkon/ayarlar');
    const k = await kart(page);
    await expect(k.getByRole('group', { name: 'Üretim sırasında' })).toContainText('7 kural + 2 kilitli');
    const cizim = k.locator('.tc-ay6-satir', { hasText: 'Çizim revizyonu' });
    await expect(cizim.getByText('Kilitli · Yanlış revizyonla üretilir.')).toBeVisible();
    await expect(cizim.getByRole('button')).toHaveCount(0);
    const dar = (page.viewportSize()?.width ?? 1280) < 600;
    if (dar) {
      await expect(k.getByRole('combobox', { name: 'NC program' })).toHaveValue('gec');
    } else {
      const nc = k.getByRole('group', { name: 'NC program' });
      await expect(nc.getByRole('button')).toHaveText(['Uyarır', 'Gerekçeyle geç', 'Durdurur']);
      await expect(nc.getByRole('button', { name: 'Uyarır' })).toHaveAttribute('aria-pressed', 'true');
    }
    await expect(k.locator('.tc-ay6-satir', { hasText: 'İstasyon kapsamı dışında' }).getByText('● Varsayılan: Durdurur · alışma ön ayarından')).toBeVisible();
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
