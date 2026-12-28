import type { Locator, Page } from '@playwright/test';
import { expect } from './ortak.ts';

// Teklif karşılaştırma ekranının ortak seçicileri: kutu teklifi açar, daire seçer, tedarikçinin işlemleri menüdedir (telefonda katlı bölümde).
const yazi = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const teklifKutusu = (page: Page, kalem: string, firma: string): Locator => page.getByRole('button', { name: new RegExp(`^${yazi(kalem)}: ${yazi(firma)}[, ].*(teklifi aç|teklif gir)$`) });
export const secimDairesi = (page: Page, kalem: string, firma: string): Locator => page.getByRole('button', { name: new RegExp(`^${yazi(kalem)}: ${yazi(firma)} (seç|seçilemez)`) });
export const secimCubugu = (page: Page): Locator => page.getByRole('region', { name: 'Seçim ve onay' });
export const kalemFormu = (page: Page, kalem: string, firma: string): Locator => page.getByRole('dialog', { name: `${kalem} · ${firma}` });

/** Karşılaştırma çizildi: geniş ekranda tablo, telefonda kalem kartları. */
export async function karsilastirmaAcik(page: Page): Promise<Locator> {
  const l = page.getByRole('table', { name: 'Teklif karşılaştırma' }).or(page.locator('.tk-kartlar'));
  await expect(l).toBeVisible({ timeout: 15_000 });
  return l;
}
/** Tedarikçinin işlem menüsünü açar. */
export async function tedarikciMenusu(page: Page, firma: string): Promise<Locator> {
  await karsilastirmaAcik(page);
  const dugme = page.getByRole('button', { name: `${firma} işlemleri` });
  if (!(await dugme.isVisible())) await page.locator('summary', { hasText: /^Tedarikçiler/ }).click();
  await dugme.click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  return menu;
}
export async function tedarikciIslemi(page: Page, firma: string, ad: string): Promise<void> {
  await (await tedarikciMenusu(page, firma)).getByRole('menuitem', { name: ad }).click();
}
