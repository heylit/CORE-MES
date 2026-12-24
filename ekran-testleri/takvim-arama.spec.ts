import { expect, test } from './ortak.ts';

// 4974 TAK-3: arama adreste durur. Kutu değerini adresten okursa yalnız gerçek tarayıcıda görülen hata çıkar: hızlı yazılan harf
// düşer, ortaya yazınca imleç sona atlar.
test.use({ hesap: 'ornek.yonetici' });

test('takvim araması: harf harf yazılan ve ortaya eklenen metin tam kalır, adrese yazılır', async ({ page, ac }) => {
  const islemci = await page.context().newCDPSession(page);
  await islemci.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await ac('/takvim/tablo');
  const kutu = page.getByRole('searchbox', { name: 'Ara', exact: true });
  await kutu.click();
  await kutu.pressSequentially('ORN Siparis 12', { delay: 40 });
  await expect(kutu).toHaveValue('ORN Siparis 12');
  for (let i = 0; i < 3; i += 1) await kutu.press('ArrowLeft');
  await kutu.pressSequentially('abc', { delay: 40 });
  await expect(kutu).toHaveValue('ORN Siparisabc 12');
  await expect(page).toHaveURL(/ara=ORN\+Siparisabc\+12/);
});
