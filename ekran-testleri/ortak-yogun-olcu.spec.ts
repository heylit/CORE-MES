import type { Locator } from '@playwright/test';
import { expect, test } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';

// Yoğun ölçü (kullanıcı kararı 25.10.2026): fareyle denetimler yoğun (düğme 32, işaret satırı 28), dokunmatikte ve `data-dokunmatik`
// kökte 44 px kalır. Üretim Terminali parmakla kullanılır; masaüstünde de dokunma ölçüsünde kalmalıdır.
const boy = async (l: Locator): Promise<number> => (await l.boundingBox())?.height ?? 0;

test.describe('fare', () => {
  test('ortak düğme ve işaret satırı yoğun; data-dokunmatik kök 44 px’e döner', async ({ page, ag, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'fare ölçüsü masaüstünde sınanır');
    await ac('/malzemeler');
    const dugme = page.getByRole('button', { name: 'Diğer', exact: true });
    const isaret = page.locator('.tc-tablo .tc-isaret').first();
    await expect(dugme).toBeVisible();
    expect(await boy(dugme)).toBe(32);
    expect(await boy(isaret)).toBe(28);
    await page.evaluate(() => { document.body.setAttribute('data-dokunmatik', ''); });
    expect(await boy(dugme)).toBeGreaterThanOrEqual(44);
    expect(await boy(isaret)).toBeGreaterThanOrEqual(44);
    expect(ag.hatalar).toEqual([]);
  });

  test('modül araç düğmeleri de ortak düğme boyundadır', async ({ page, ag, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'fare ölçüsü masaüstünde sınanır');
    await ac('/malzemeler');
    await page.getByRole('button', { name: 'Diğer', exact: true }).click();
    const birim = page.getByRole('group', { name: 'Birim sistemi' }).getByRole('button');
    await expect(birim.first()).toBeVisible();
    for (const d of await birim.all()) expect(await boy(d)).toBeGreaterThanOrEqual(32);
    expect(ag.hatalar).toEqual([]);
  });

  test.describe('Üretim Terminali', () => {
    test.use({ hesap: 'ornek.operator1' });
    test('masaüstünde de terminal düğmeleri dokunma ölçüsünde kalır', async ({ page, ag, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'fare ölçüsü masaüstünde sınanır');
      // Operatör yalnız yeni terminali görür (681 a).
      // İş yokken terminal sayım düğmesi çizmez (5148).
      await sahteTerminal(page);
      await ac('/uretim-terminali');
      const dugme = page.getByRole('region', { name: 'Üretim Terminali' }).getByRole('button', { name: 'İyi +1' });
      await expect(dugme).toBeVisible();
      expect(await boy(dugme)).toBeGreaterThanOrEqual(44);
      expect(ag.hatalar).toEqual([]);
    });
  });
});

test.describe('dokunmatik', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('parmakla kullanılan cihazda ortak düğme ve işaret satırı 44 px kalır', async ({ page, ac }) => {
    await ac('/malzemeler');
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const dugme = page.getByRole('button', { name: 'Diğer', exact: true });
    await expect(dugme).toBeVisible();
    expect(await boy(dugme)).toBeGreaterThanOrEqual(44);
  });
});
