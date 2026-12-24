import { expect, test } from './ortak.ts';

// NIZ-1: yazdırılan yoklama listesi boş sayfa çıkıyordu; kabuk hem gizliyor hem ekran yüksekliğinde kesiyordu.
test('acil durum listesi yazdırmada görünür, kabuk gizlenir, uzun liste kesilmez', async ({ page, ac }) => {
  await ac('/nizamiye/acil-durum');
  const liste = page.locator('.tc-nz-acil-sayfa');
  await expect(liste.getByRole('heading', { name: 'ACİL DURUM: yoklama listesi' })).toBeVisible();
  await expect(liste.getByRole('heading', { name: /İçeride olup olmadığı bilinmeyen personel/ })).toBeVisible();

  await page.emulateMedia({ media: 'print' });
  await expect(liste.getByRole('heading', { name: 'ACİL DURUM: yoklama listesi' })).toBeVisible();
  await expect(liste.locator('.tc-nz-acil-tablo tbody tr').last()).toBeVisible();
  await expect(page.getByRole('navigation').first()).toBeHidden();
  await expect(liste.getByRole('button', { name: 'Yazdır' })).toBeHidden();
  await expect(liste.getByText(/kişi işaretlendi/)).toBeHidden();
  await expect(liste.getByRole('checkbox').first()).toBeVisible();
  const kesen = await liste.evaluate((e) => {
    const kesenler: string[] = [];
    for (let k = e.parentElement; k !== null; k = k.parentElement) if (getComputedStyle(k).overflowY !== 'visible') kesenler.push(k.className || k.tagName);
    return kesenler;
  });
  expect(kesen).toEqual([]);
});
