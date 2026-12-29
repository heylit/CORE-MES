import type { Locator, Page } from '@playwright/test';

// Kokpit'in bakış ve kip düğmelerinden seçim: her biri tek tıktır.
const sec = (kok: Locator | Page, sinif: string, ad: string): Promise<void> => kok.locator(`.${sinif}`).getByRole('button', { name: ad, exact: true }).click();
export const bakisSec = (kok: Locator | Page, ad: 'Emirler' | 'Siparişler' | 'İstasyonlar'): Promise<void> => sec(kok, 'tc-pyq-kg-bakis', ad);
export const kipSec = (kok: Locator | Page, ad: 'Tablo' | 'Kanban' | 'Gantt'): Promise<void> => sec(kok, 'tc-pyq-kg-kip', ad);
// "Diğer" menüsü: Dikkat süzgeçleri (geride, hazırlıksız, ufuk dışı, engeller), Matris, 3B, Motor tahtası, görünüm seçenekleri ve tam sayfa. Kapalıyken DOM'da yoktur.
export async function digerMenusu(kok: Locator | Page): Promise<Locator> {
  const dugme = kok.locator('.tc-pyq-kg-diger > button').first();
  if ((await dugme.getAttribute('aria-expanded')) !== 'true') await dugme.click();
  return kok.getByRole('menu', { name: 'Diğer görünümler ve süzgeçler' });
}
