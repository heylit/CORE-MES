import type { Page } from '@playwright/test';
import type { KlasorlerCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { ADRES, expect } from './ortak.ts';

// Ortak Dosyalar testlerinin klasörü: adıyla bulunur ve adresiyle açılır, yoksa fihristten bir kez açılır.
export async function klasoruAc(page: Page, ac: (yol: string) => Promise<void>, ad: string): Promise<void> {
  const cevap = await page.request.get(`${ADRES}/api/ortak-dosyalar/klasorler`);
  const klasor = (await cevap.json() as KlasorlerCevabi).klasorler.find((k) => k.ad === ad);
  if (klasor !== undefined) {
    await ac(`/ortak-dosyalar?klasor=${String(klasor.id)}`);
  } else {
    await ac('/ortak-dosyalar');
    await page.getByRole('button', { name: 'Klasör aç', exact: true }).first().click();
    await page.getByLabel('Klasör adı').fill(ad);
    await page.getByRole('dialog').getByRole('button', { name: 'Aç', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Yeni üst klasör Yetkiler sekmesiyle açılır; adresinden açılınca Dosyalar sekmesindedir.
    await expect(page).toHaveURL(/klasor=\d+/);
    const { search } = new URL(page.url());
    // Aynı adres yeniden açılınca gezinme geçmişi kalır ve telefonda Geri, üst başlığın yerini alır; klasör her koşuda temiz açılır.
    await page.goto('about:blank');
    await ac(`/ortak-dosyalar${search}`);
  }
  await expect(page.getByRole('navigation', { name: 'Klasör yolu' }).getByRole('button', { name: ad, exact: true })).toBeVisible();
}

// Ağaç dar ekranda, önizleme açıkken ve klasörde alanlı dosya varken (4188) düğmeye döner; katlanma veri gelince olabildiği için yeniden denenir.
export async function agaciGoster(page: Page): Promise<void> {
  const agac = page.getByRole('navigation', { name: 'Klasör ağacı' });
  const agacAc = page.getByRole('button', { name: 'Klasörler ve listeler', exact: true });
  await expect(async () => {
    if (!(await agac.isVisible()) && await agacAc.isVisible()) await agacAc.click();
    await expect(agac).toBeVisible({ timeout: 1000 });
  }).toPass();
}
