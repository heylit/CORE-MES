import { expect, tasmaOlc, test } from './ortak.ts';

// 4414 T26: yalnız talep açan kişi (kalite) Satın Alma'yı yalnız Talepler maddesiyle görür; satın alma merkezinin açılış verisi
// (fiyat, firma) hiç istenmez. Kök adres Talepler'e, eski Taleplerim adresi Talepler'e gider. Gerçek örnek veriyle, yazma yok.
test.use({ hesap: 'ornek.kalite' });

test('talep açan: /satin-alma ve /taleplerim Talepler tek sayfasına gider; merkez açılışı istenmez, menüde yalnız Talepler, taşma yok', async ({ page, ac, ag }) => {
  const acilis: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/satin-alma-acilis')) acilis.push(r.url()); });
  await ac('/satin-alma');
  await expect(page).toHaveURL(/\/satin-alma\/talepler(\?|$)/);
  // 4541 a: kalite ön talebi görmez; örnek veride kendi talebi yoksa tablo yerine boş ileti gelir.
  const liste = () => page.getByRole('table', { name: 'Talepler' }).or(page.getByText('Bu süzgeçle talep yok.'));
  await expect(liste()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Yeni talep' })).toBeVisible();
  // İkinci menü (ya da telefonda menü) yalnız Talepler maddesini taşır.
  const ikinci = page.getByRole('navigation', { name: /Satın Alma/ });
  if (await ikinci.count() > 0) {
    await expect(ikinci.getByRole('link', { name: 'Siparişler' })).toHaveCount(0);
    await expect(ikinci.getByRole('link', { name: 'Bugün' })).toHaveCount(0);
  }
  await ac('/taleplerim');
  await expect(page).toHaveURL(/\/satin-alma\/talepler(\?|$)/);
  await expect(liste()).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(acilis, 'talep açan merkezin açılış verisini istemez').toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});
