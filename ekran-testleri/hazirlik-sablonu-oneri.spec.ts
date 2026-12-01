import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 3948, 4076-2: Adım Durumu › Şablon tek tabloda (satır tür, sütun madde). Grubun "Öneri" düğmesi yalnız işaretleri doldurur (yazma yok);
// grup satırındaki kutu gruptaki bütün türleri birlikte değiştirir. 360, 768 ve 1280'de sayfa yatay taşmaz, düğmeler parmak boyundadır.
// Yönetici müdürdür: durduran madde (CNC) öneriyle kapanır ve uyarısı görünür.
const turKutusu = (page: Page, madde: RegExp) => page.getByRole('checkbox', { name: madde });

test('önerilen liste yüklenir; kalite türünde CNC ve aparat gerekmez olur, ölçü aleti gerekli kalır', async ({ page, ac }) => {
  await ac('/adim-durumu?gorunum=sablon');
  const tablo = page.getByRole('region', { name: 'Hazırlık şablonu tablosu' });
  await expect(tablo).toBeVisible();
  await page.getByRole('searchbox', { name: 'Ara' }).fill('Giriş kalite');
  await expect(tablo.getByRole('row', { name: /^Giriş kalite kontrol/ }).first()).toBeVisible();
  const oneri = tablo.getByRole('button', { name: 'Kalite: önerileni yükle' });
  await oneri.click();
  await expect(turKutusu(page, /^Giriş kalite kontrol.*: CNC kurulumu$/).first()).not.toBeChecked();
  await expect(turKutusu(page, /^Giriş kalite kontrol.*: Aparat/).first()).not.toBeChecked();
  await expect(turKutusu(page, /^Giriş kalite kontrol.*: Ölçü aleti/).first()).toBeChecked();
  const cubuk = page.getByRole('region', { name: 'Kaydedilmemiş değişiklikler' });
  await expect(cubuk.getByText(/Başlatmayı durduran madde kapanıyor/)).toBeVisible();
  await expect(cubuk.getByLabel(/Gerekçe/)).toHaveValue('Önerilen liste');
  await expect(cubuk.getByRole('button', { name: /türe kaydet$/ })).toBeEnabled();
  for (const d of [oneri, page.getByRole('button', { name: /^Kalite, \d+ tür$/ }), ...await cubuk.getByRole('button').all()]) {
    expect((await d.boundingBox())?.height ?? 0, `düğme parmak boyunda: ${await d.textContent() ?? ''}`).toBeGreaterThanOrEqual(44);
  }
  const en = page.viewportSize()?.width ?? 0;
  const kutu = await cubuk.boundingBox();
  expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'kayıt çubuğu ekrana sığar').toBeLessThanOrEqual(en + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
});

test('grup kutusu gruptaki bütün türleri birlikte değiştirir; kayıt çubuğu değişen tür sayısını gösterir, Vazgeç geri alır', async ({ page, ac }) => {
  await ac('/adim-durumu?gorunum=sablon');
  const tablo = page.getByRole('region', { name: 'Hazırlık şablonu tablosu' });
  await page.getByRole('searchbox', { name: 'Ara' }).fill('Kalite');
  const grupKutusu = tablo.getByRole('checkbox', { name: 'Kalite grubundaki bütün türler: Ölçü aleti (kalibrasyon)' });
  await expect(grupKutusu).toBeVisible();
  const etiketler = await Promise.all((await tablo.getByRole('checkbox', { name: /: Ölçü aleti \(kalibrasyon\)$/ }).all()).map((k) => k.getAttribute('aria-label')));
  const adlar = etiketler.filter((a): a is string => a !== null && !a.includes('grubundaki'));
  expect(adlar.length, 'Kalite grubunda birden çok tür').toBeGreaterThan(1);
  const hedef = !(await grupKutusu.isChecked());
  await grupKutusu.setChecked(hedef);
  for (const a of adlar) await expect(tablo.getByRole('checkbox', { name: a, exact: true })).toBeChecked({ checked: hedef });
  const cubuk = page.getByRole('region', { name: 'Kaydedilmemiş değişiklikler' });
  await expect(cubuk.getByRole('button', { name: /^\d+ türe kaydet$/ })).toBeVisible();
  await cubuk.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(cubuk).toContainText('Değişiklik yok.');
});
