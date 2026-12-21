import type { Locator, Page } from '@playwright/test';

// 4662: Kokpit'in açılır Bakış ve Kip menülerinden seçim. Eski "Tezgâhlar" bakışının adı "İstasyonlar"dır.
async function sec(kok: Locator | Page, sinif: string, ad: string): Promise<void> {
  const dugme = kok.locator(`.${sinif} > button`).first();
  if ((await dugme.getAttribute('aria-expanded')) !== 'true') await dugme.click();
  await kok.getByRole('menuitemradio', { name: new RegExp(`^${ad}`) }).click();
}
export const bakisSec = (kok: Locator | Page, ad: 'Emirler' | 'Siparişler' | 'İstasyonlar'): Promise<void> => sec(kok, 'tc-pyq-kg-bakis', ad);
export const kipSec = (kok: Locator | Page, ad: 'Tablo' | 'Kanban' | 'Gantt'): Promise<void> => sec(kok, 'tc-pyq-kg-kip', ad);
// Kip menüsü: Matris, 3B, Motor tahtası ve görünüm seçenekleri (eski "Diğer" menüsünün görünüm işleri) burada.
export async function kipMenusu(kok: Locator | Page): Promise<Locator> {
  const dugme = kok.locator('.tc-pyq-kg-kip > button').first();
  if ((await dugme.getAttribute('aria-expanded')) !== 'true') await dugme.click();
  return kok.getByRole('menu', { name: 'Kip' });
}
// Süz menüsü: Durum süzgeci (Geç, Riskli, Plansız) ve Dikkat rozetleri (geride, hazırlıksız, ufuk dışı, engeller) burada; menü kapalıyken DOM'da yoktur.
export async function suzMenusu(kok: Locator | Page): Promise<Locator> {
  const dugme = kok.locator('.tc-pyq-suz-menu > button').first();
  if ((await dugme.getAttribute('aria-expanded')) !== 'true') await dugme.click();
  return kok.getByRole('menu', { name: 'Süzgeç' });
}
