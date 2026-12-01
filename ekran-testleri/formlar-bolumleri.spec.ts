import type { Locator, Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4102-1: Form bölümleri ayarı ve Yeni şablon formu. İpucu olan alanın kutusu yanındaki kutularla aynı hizada durur
// (Arayüz bakışı: ipucu kutuyu yukarı itiyordu). Uçlar sahte cevapla gelir: ekran testi veriyi değiştirmez.

const BOLUMLER = { kategoriler: [
  { id: 1, kod: 'KAL', ad: 'ORN-Kalite', sablonSayisi: 2, surum: 1 },
  { id: 2, kod: 'URT', ad: 'ORN-Üretim', sablonSayisi: 0, surum: 1 },
] };

async function sahteUclar(page: Page): Promise<void> {
  await page.route('**/api/formlar/kategoriler', (r) => r.fulfill({ json: BOLUMLER }));
  await page.route('**/api/formlar/tasarim/ayar', (r) => r.fulfill({ json: { numaraOneki: 'ORN', surum: 1 } }));
  await page.route('**/api/formlar/tasarim', (r) => r.fulfill({ json: { sablonlar: [] } }));
  await page.route('**/api/formlar/tasarim/siradaki-no?*', (r) => r.fulfill({ json: { numara: 'ORN.KAL.FR.003' } }));
  await page.route('**/api/formlar/tasarim/temel-sablonlar', (r) => r.fulfill({ json: { sablonlar: [
    { anahtar: 'tutanak', ad: 'Tutanak', aciklama: 'Olay, tespit ve imzalar', yon: 'dikey', icerik: { ogeler: [] } },
  ] } }));
}

// Aynı satırdaki (dikeyde bir kutu boyundan az kaymış) kutuların üst kenarları eşittir; dar ekranda alt alta dizilenler karşılaştırılmaz.
async function ayniHizada(kutular: Locator[]): Promise<void> {
  const kenar = await Promise.all(kutular.map(async (k) => {
    const b = await k.boundingBox();
    if (!b) throw new Error('kutu görünmüyor');
    return b;
  }));
  for (const a of kenar) {
    for (const b of kenar) {
      if (Math.abs(a.y - b.y) < Math.min(a.height, b.height) + 30 && Math.abs(a.x - b.x) > 1) {
        expect(Math.abs(a.y - b.y), `üst kenarlar ${kenar.map((k) => Math.round(k.y)).join(', ')}`).toBeLessThanOrEqual(1);
      }
    }
  }
}

async function ayarEkrani(page: Page, ac: (yol: string) => Promise<void>, ad: string): Promise<void> {
  await ac('/ayarlar');
  await page.getByRole('tab', { name: 'Formlar', exact: true }).click();
  await page.getByRole('tab', { name: ad, exact: true }).click();
}

test('Form bölümleri: ipucu olan Kod ve Ad kutuları ile Kaydet düğmesi aynı hizada', async ({ page, ac }) => {
  await sahteUclar(page);
  await ayarEkrani(page, ac, 'Form bölümleri');
  const satir = page.getByRole('form', { name: 'Bölüm ORN-Kalite' });
  await expect(satir.getByRole('textbox', { name: /Kod/ })).toHaveValue('KAL');
  await ayniHizada([satir.getByRole('textbox', { name: /Kod/ }), satir.getByRole('textbox', { name: /Ad/ }), satir.getByRole('button', { name: 'Kaydet' })]);
  const yeni = page.getByRole('form', { name: 'Yeni bölüm' });
  await ayniHizada([yeni.getByRole('textbox', { name: /Kod/ }), yeni.getByRole('textbox', { name: /Ad/ }), yeni.getByRole('button', { name: 'Bölüm ekle' })]);
});

test('Yeni form: Bölüm, Başlangıç, Form adı ve ipucu olan Doküman no aynı hizada', async ({ page, ac }) => {
  await sahteUclar(page);
  await ayarEkrani(page, ac, 'Şirket formları');
  await page.getByRole('button', { name: 'Yeni form' }).click();
  await page.getByRole('combobox', { name: /Bölüm/ }).selectOption('1');
  await expect(page.getByText('Boş bırakılırsa ORN.KAL.FR.003 verilir.')).toBeVisible();
  await expect(page.getByRole('combobox', { name: /Başlangıç/ }).locator('option', { hasText: 'Temel: Tutanak' })).toHaveCount(1);
  // Seçenek metni kısa (dar ekranda kapalı seçim kırpılmaz); ailenin açıklaması seçimin altında görünür.
  await page.getByRole('combobox', { name: /Başlangıç/ }).selectOption('temel:tutanak');
  await expect(page.getByText('Olay, tespit ve imzalar')).toBeVisible();
  await ayniHizada([
    page.getByRole('combobox', { name: /Bölüm/ }), page.getByRole('combobox', { name: /Başlangıç/ }), page.getByRole('textbox', { name: /Form adı/ }),
    page.getByRole('textbox', { name: /Doküman no/ }), page.getByRole('button', { name: 'Taslak aç' }),
  ]);
});
