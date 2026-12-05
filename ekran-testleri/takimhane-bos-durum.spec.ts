import { expect, tasmaOlc, test } from './ortak.ts';

// 4230-2 dilim 1: "Önce bunlar" kartı eşik altında kalem yokken ortak boş durum kutusunu gösterir (modülün kendi düz yazısı değil).
// Kart başlığındaki sayaç sıfırsa kutu, değilse liste beklenir: paralel koşan testler stok yazsa da sonuç tutarlıdır.
test.use({ hesap: 'ornek.yonetici' });

test('Önce bunlar kartında eşik altı yoksa ortak boş durum kutusu', async ({ page, ac }) => {
  await ac('/takimhane');
  const kart = page.locator('section.tc-kart').filter({ has: page.getByRole('heading', { name: 'Önce bunlar' }) });
  await expect(kart).toBeVisible();
  const sayac = await kart.getByText(/\d+ kritik · \d+ stok yok/).first().innerText();
  if (sayac.startsWith('0 kritik · 0 stok yok')) {
    const kutu = kart.locator('.tc-durum-bos');
    await expect(kutu).toHaveText('Eşiğin altında kalem yok.');
    await expect(kutu).toHaveAttribute('role', 'status');
  } else {
    await expect(kart.locator('.tc-durum-bos')).toHaveCount(0);
    await expect(kart.locator('.tc-tkm-kritik')).toBeVisible();
  }
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
