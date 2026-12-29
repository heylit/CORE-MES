import { gosterimler } from '../istemci/src/moduller/malzemeler/izle.ts';
import { expect, test } from './ortak.ts';
import { gosterimTestleri } from './gosterim-testleri.ts';

// 5542: Logo'dan malzeme alıp doldurmanın anlatımlı gösterimi; asıl sunucudaki yürüyüşü benzetim/tiklama/kosu.tiklama-gosterim.ts.
test.use({ hesap: 'ornek.planlama' });
gosterimTestleri(gosterimler[3]!);

// Arama ayarı kapalı kurulumda gösterimin ikinci adımı ekrana hiç gelmez; yazılı tarif ekrandaki sözle nedenini söyler.
test('ayar kapalıyken ekran Logo\'da aranmadığını yazar; tarif aynı sözü ve açılacak iki ayarı verir', async ({ page, ac }) => {
  await ac('/malzemeler');
  await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORN-LG-100');
  const not = page.getByText('Logo\'da aranmadı').first();
  await expect(not).toBeVisible();
  await expect(page.locator('.tc-mk-logo-serit')).toHaveCount(0);
  const ayarlar = ['"Logo bağlantısı"', '"Logo: malzeme araması"'];
  for (const ayar of ayarlar) await expect(not).toContainText(ayar);
  await page.keyboard.press('F1');
  const tarif = page.getByRole('dialog', { name: 'Yardım ve rehber' }).getByRole('listitem').filter({ hasText: '"Logo\'da aranmadı"' });
  for (const ayar of ayarlar) await expect(tarif).toContainText(ayar);
});
