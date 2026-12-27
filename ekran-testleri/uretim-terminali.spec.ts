import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// Kaynak: kayit/uretim-terminali/akislar.md A0 (operatör açar), A2 adım 1 (yönetici istasyon seçer).
// Bilinen yanlış davranışlar (360 taşması) burada sınanmaz: degisecek.spec.ts.

// Boş istasyon burada kurulur: yan yana koşan denemeler ortak veritabanında aynı istasyona iş gönderebilir.
const istasyonuBosalt = (page: Page) => page.route((u) => u.pathname === '/api/arkon/belgeler/pkgs', (r) => r.fulfill({ json: { belgeler: [] } }));

// Eski çerçeve kalktı (1418, karar 1392 a): davranış yeni ekranda sınanır; kişi menüsünde görünüm geçişi yoktur.
test.describe('operatör', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('kendi istasyonunda açılır; iş yokken sayım tuşu yok; Özetim açılır', async ({ page, ag, ac }, bilgi) => {
    await istasyonuBosalt(page);
    await ac('/uretim-terminali');
    const terminal = page.getByRole('region', { name: 'Üretim Terminali' });
    // Makine ataması istasyon yetkisi sayılır (#1433): operatör 1 ORN-TORNA-1 ile açılır. Genişte terminal şeridi (istasyon,
    // Özetim) kabuğun üst çubuğundadır (2052-1 a).
    // 4870: telefonda ve dik tablette Özetim Hesap menüsündedir.
    const serit = page.locator('.tc-kabuk-ust');
    await expect(serit.getByText('ORN-TORNA-1').first()).toBeVisible();
    if (bilgi.project.name === 'g1280') {
      for (const ad of ['İyi +1', 'Hurda +1']) await expect(terminal.getByRole('button', { name: ad })).toHaveCount(0);
      await serit.getByRole('button', { name: 'Özetim' }).click();
    } else {
      await page.getByRole('button', { name: 'Hesap' }).click();
      await page.getByRole('menuitem', { name: 'Özetim' }).click();
    }
    await expect(page.getByText('Kendi özetin').first()).toBeVisible();
    // İçerik pencerenin ya da sayfanın kenarına yapışmaz.
    expect(await page.locator('.tc-ay1-ozetim').first().evaluate((e) => { const s = getComputedStyle(e); return Math.min(...[...e.children].map((c) => c.getBoundingClientRect().left), e.getBoundingClientRect().left + parseFloat(s.paddingLeft)); })).toBeGreaterThanOrEqual(8);
    await expect(page.getByRole('group', { name: 'Dönem' }).getByRole('button', { name: 'Bugün' })).toHaveAttribute('aria-pressed', 'true');
    expect(ag.hatalar).toEqual([]);
  });

  // A0.3, T5 (uçtan uca test raporu 2026-10-25): iş yokken hedef uydurulmaz; sayaç ve iş tuşu çizilmez.
  test('A0.3: istasyonda iş yokken "İşi Başlat" ve sayaç yok', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'telefonda ve dik tablette iş yokken İşi Başlat çizilmez');
    await istasyonuBosalt(page);
    await ac('/uretim-terminali');
    const terminal = page.getByRole('region', { name: 'Üretim Terminali' });
    await expect(terminal.getByText('Bu istasyonda iş yok').first()).toBeVisible();
    await expect(terminal.getByRole('button', { name: /İşi Başlat/ })).toHaveCount(0);
    await expect(terminal.locator('.tc-ie-sayi')).toHaveCount(0);
  });

  // 3298: üst şeritte tema, Menü ve vardiya kişi düğmesi yok; Vardiya özeti ve devir kabuğun Hesap menüsünden açılır.
  test('3298: Vardiya özeti ve devir Hesap menüsünden açılır; şeritte tema ve Menü yok', async ({ page, ag, ac }) => {
    await ac('/uretim-terminali');
    // 3883: iş kartı okutma genişte Okut'un içindedir; şeritte yalnız telefonda ayrı düğme.
    await expect(page.getByRole('button', { name: 'Hesap' })).toBeVisible({ timeout: 15_000 });
    for (const ad of ['Tema değiştir', 'Menü']) await expect(page.getByRole('button', { name: ad, exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Hesap' }).click();
    await page.getByRole('menuitem', { name: 'Vardiya özeti ve devir' }).click();
    await expect(page.getByRole('dialog', { name: /Vardiya/ })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
  });

  test('eski terminal adresi çerçeve açmaz; kişi menüsünde görünüm geçişi yoktur', async ({ page, ac }) => {
    await ac('/uretim-terminali/eski');
    await expect(page.getByRole('heading', { name: 'Yetkiniz yok' }).or(page.getByRole('region', { name: 'Üretim Terminali' })).first()).toBeVisible();
    await expect(page.locator('main iframe')).toHaveCount(0);
    await ac('/uretim-terminali');
    await page.getByRole('button', { name: 'Hesap' }).click();
    await expect(page.getByRole('menuitem').first()).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /görünüm$/ })).toHaveCount(0);
  });
});

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('cihazda istasyon yokken istasyon penceresi kendiliğinden açılır ve bütün istasyonları listeler', async ({ page, ag, ac }) => {
    await ac('/uretim-terminali');
    // İstasyon yetkilisi ilk açılışta cihazın istasyonunu kaydeder; eski istasyon seçicisi açılmaz.
    const secici = page.getByRole('dialog', { name: 'Cihazın istasyonu' }).getByRole('radiogroup', { name: 'İstasyon' });
    await expect(secici).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Hangi istasyonda?' })).toHaveCount(0);
    for (const istasyon of ['ORN-TORNA-1', 'ORN-TORNA-2', 'ORN-FREZE-1', 'ORN-FREZE-2', 'ORN-KONTROL']) await expect(secici).toContainText(istasyon);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler')), 'seçici açmak yazmaz').toEqual([]);
  });
});
