import type { Locator, Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Ön rota formu (4183): bütün operasyon türleri gruplu tip listesinden seçilir; talaşlıya özgü alanlar (tezgâh sınıfı, takım) yalnız
// talaşlı tipte görünür; ısıl işlem, kaplama ve fason dışarıda başlar. Kart seçilince parça adı ayrıca sorulmaz, karttan gelir.
// Üç genişlikte satırın hiçbir alanı ve sil düğmesi satır kutusundan taşmaz.
test.use({ hesap: 'ornek.yonetici' });

async function formuAc(page: Page, ac: (yol: string) => Promise<void>): Promise<Locator> {
  await ac('/proses/on-rota');
  await page.getByRole('button', { name: 'Yeni ön rota' }).click();
  return page.getByRole('dialog');
}

// Satırın alanları ve sil düğmesi, satır içindeki ızgaranın sağ ve sol kenarını aşıyor mu (yarım piksel pay).
const tasanlar = (satir: Locator): Promise<string[]> => satir.evaluate((kok) => [...kok.children].flatMap((izgara) => {
  const k = izgara.getBoundingClientRect();
  return [...izgara.querySelectorAll('input, select, button')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && (r.left < k.left - 0.5 || r.right > k.right + 0.5);
  }).map((e) => e.getAttribute('aria-label') ?? e.id);
}));

test('operasyon tipi bütün türleri verir; talaşlı alanlar yalnız talaşlıda, kaplama dışarıda başlar; satır taşmaz', async ({ page, ag, ac }, bilgi) => {
  const d = await formuAc(page, ac);
  const op = (n: string) => d.getByRole('group', { name: n });
  const tip = op('OP 10').getByLabel('Operasyon tipi');
  for (const grup of ['Talaşlı imalat', 'Kaynak', 'Kaplama', 'Montaj', 'Kalite kontrol']) await expect(tip.locator(`optgroup[label="${grup}"]`)).toHaveCount(1);

  await tip.selectOption({ label: 'TRN · Torna (CNC)' });
  await expect(op('OP 10').getByLabel('Tezgâh sınıfı')).toHaveValue('torna');
  await expect(op('OP 10').getByLabel('Takım', { exact: true })).toBeVisible();

  await d.getByRole('button', { name: 'Operasyon ekle' }).click();
  await op('OP 20').getByLabel('Operasyon tipi').selectOption({ label: 'TIG · Kaynak (TIG)' });
  await expect(op('OP 20').getByLabel('Tezgâh sınıfı')).toHaveCount(0);
  await expect(op('OP 20').getByLabel('Takım', { exact: true })).toHaveCount(0);
  await expect(op('OP 20').getByLabel('Yer')).toHaveValue('ic');

  await d.getByRole('button', { name: 'Operasyon ekle' }).click();
  await op('OP 30').getByLabel('Operasyon tipi').selectOption({ label: 'ELX · Eloksal' });
  await expect(op('OP 30').getByLabel('Yer')).toHaveValue('dis');
  await expect(op('OP 30').getByLabel('Dış işlem türü')).toHaveValue('yuzey-kaplama');
  await expect(op('OP 30').getByLabel('İstasyon')).toHaveCount(0);

  for (const n of ['OP 10', 'OP 20', 'OP 30']) expect(await tasanlar(op(n)), `${n} satırı`).toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await d.screenshot({ path: bilgi.outputPath('on-rota-operasyonlar.png') });
  expect(ag.hatalar).toEqual([]);
});

test('kart seçilince parça adı sorulmaz; kaydedilen tanım kartın adıdır', async ({ page, ag, ac }) => {
  const d = await formuAc(page, ac);
  await expect(d.getByLabel('Parça adı (kartı yoksa)')).toBeVisible();
  await d.getByRole('button', { name: 'Parça kartı' }).click();
  const secenek = page.getByRole('listbox', { name: 'Parça kartı' }).getByRole('option').first();
  await expect(secenek).toBeVisible();
  await secenek.click();
  await expect(d.getByLabel('Parça adı (kartı yoksa)')).toHaveCount(0);
  await expect(d.getByText('Parça adı karttan gelir.')).toBeVisible();
  const kart = (await d.getByRole('button', { name: /^Parça kartı: / }).getAttribute('aria-label')) ?? '';
  await d.getByRole('group', { name: 'OP 10' }).getByLabel('Operasyon tipi').selectOption({ label: 'MNT · Montaj' });
  const istek = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/proses/on-rotalar/ekle'));
  await d.getByRole('button', { name: 'Kaydet' }).click();
  const govde = (await istek).postDataJSON() as { tanim: string; malzemeNo: number | null };
  expect(govde.malzemeNo).not.toBeNull();
  expect(kart, 'seçici kartın adını gösterir').toContain(govde.tanim);
  await expect(d).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
});
