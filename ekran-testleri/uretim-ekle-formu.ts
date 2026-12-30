import type { Locator, Page } from '@playwright/test';
import { expect } from './ortak.ts';

// Kayıtlar sayfasındaki "Üretim ekle" formunu dolduran yardımcılar.
export interface FormGirisi {
  emir?: string; operasyon?: string; giden?: string; saglam?: string; hurda?: string; neden?: string; ureten?: string; makine?: string;
  // Gün (YYYY-MM-DD) ve saat (SS:DD) ayrı kutudadır.
  baslangic?: readonly [string, string]; bitis?: readonly [string, string];
}

// Fason operasyonu seçilince formun başlığı değişir; ikisi aynı penceredir.
export const uretimFormu = (page: Page): Locator => page.getByRole('dialog', { name: /^(Üretim ekle|Fason hareketi ekle)$/ });

// Zorunlu alanın görünen etiketi yıldızlıdır.
export const uretimAlani = (page: Page, ad: string): Locator => uretimFormu(page).getByLabel(new RegExp(`^${ad}( \\*)?$`));

export async function uretimFormuAc(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Üretim ekle', exact: true }).click();
  const form = uretimFormu(page);
  await expect(form).toBeVisible();
  return form;
}

export async function emirSec(page: Page, metin: string): Promise<void> {
  await uretimFormu(page).getByRole('button', { name: 'Emir', exact: true }).click();
  await page.getByRole('listbox', { name: 'Emir', exact: true }).getByRole('option', { name: metin }).click();
}

export async function uretimFormuDoldur(page: Page, g: FormGirisi): Promise<void> {
  const form = uretimFormu(page);
  if (g.emir !== undefined) await emirSec(page, g.emir);
  if (g.operasyon !== undefined) await uretimAlani(page, 'Operasyon').selectOption({ label: g.operasyon });
  for (const [ad, deger] of [['Fasona giden', g.giden], ['Sağlam', g.saglam], ['Hurda', g.hurda]] as const) {
    if (deger === undefined) continue;
    const fason = { Sağlam: 'Dönen sağlam', Hurda: 'Dönen hasarlı', 'Fasona giden': 'Fasona giden' }[ad];
    await form.getByLabel(ad, { exact: true }).or(form.getByLabel(fason, { exact: true })).fill(deger);
  }
  for (const [ad, deger] of [['Hurda nedeni', g.neden], ['Üreten', g.ureten], ['Makine', g.makine]] as const) {
    if (deger !== undefined) await uretimAlani(page, ad).selectOption({ label: deger });
  }
  for (const [ad, z] of [['Başlangıç', g.baslangic], ['Bitiş', g.bitis]] as const) {
    if (z === undefined) continue;
    if (z[0] !== '') await form.getByLabel(`${ad} tarihi`).fill(z[0]);
    if (z[1] !== '') await form.getByLabel(`${ad} saati`).fill(z[1]);
  }
}

// Eksik varken düğme sayısını da yazar.
export const formuKaydet = (page: Page): Promise<void> => uretimFormu(page).getByRole('button', { name: /^Kaydet( \(\d+ eksik\))?$/ }).click();
