import { mkdirSync } from 'node:fs';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4298: fason sonrası kontrol rotada ayrı "Dış kontrol" adımıdır; fason adımında kontrol seçimi yoktur, yalnız yol gösteren ipucu kalır.
// GKK tipindeki adımda "Nerede yapılır" üçüncü seçeneği açar; seçilince istasyon gizlenir, bekleme günü alanı gelir. 360, 768 ve 1280
// genişlikte yatay taşma yok, rota içeriği kaydedilmez (değişiklik taslakta kalır).
// Düzenleyici her değişikliği 800 ms sonra kendisi kaydeder (useRotaDuzeni KAYIT_GECIKMESI); sayfa saati ilk değişiklikten önce
// durdurulur: otomatik kayıt koşu hızından bağımsız olarak hiç çalışmaz.
// Görüntü klasörü TMIV2_EKRAN_GORUNTU ile verilirse üç genişliğin çekimi oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();

test.describe('4298 dış kontrol adımı', () => {
  test('fason adımında kontrol seçimi yok; GKK adımında Dış kontrol bekleme günü açar, istasyonu gizler', async ({ page, ag, ac }, bilgi) => {
    const kayitlar: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && /\/api\/rota\/.*(icerik|kaydet|onaya)/.test(r.url())) kayitlar.push(r.url()); });
    await page.clock.install();
    await ac('/recete-rota/schema');
    const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
    await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 15_000 });
    await sema.getByRole('button', { name: 'Akış şeması' }).click();
    const kutu = sema.locator('.tc-rr1-opbox').first();
    await expect(kutu).toBeVisible({ timeout: 15_000 });
    // Yürürlükteki revizyon salt okunurdur; Düzenle taslak açar (bu testte değişiklik kaydedilmez).
    const duzenle = sema.getByRole('button', { name: 'Düzenle', exact: true });
    if (await duzenle.count()) await duzenle.click();
    await kutu.click();
    await sema.getByRole('button', { name: 'Düzenleme paneli', exact: true }).click();
    const panel = sema.getByRole('complementary', { name: 'Düzenleme paneli' });
    await expect(panel).toBeVisible();
    // pauseAt yalnız ileri gider; 5 sn pay, sayfa saati çağrı sürerken ilerlese de hedefi geçmesin diye (değişiklik henüz yok).
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5_000));
    await panel.getByRole('button', { name: /Dış üretim \(fason\)/ }).click();
    await expect(panel.getByText(/kontrol rotada ayrı adımdır/)).toBeVisible();
    await expect(panel.getByRole('radiogroup', { name: 'Kontrol' })).toHaveCount(0);
    await panel.getByRole('button', { name: /İç üretim/ }).click();
    // Operasyon GKK'ya çevrilince üçüncü seçenek gelir.
    await panel.getByRole('button', { name: 'Operasyon', exact: true }).click();
    await page.getByRole('combobox', { name: 'Operasyon ara' }).fill('GKK');
    await page.getByRole('option', { name: /GKK/ }).first().click();
    const disKontrol = panel.getByRole('button', { name: /Dış kontrol/ });
    await expect(disKontrol).toBeVisible();
    await disKontrol.click();
    await expect(disKontrol).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByLabel('Bekleme (gün)')).toBeVisible();
    await expect(panel.getByLabel('İstasyon')).toHaveCount(0);
    await panel.getByLabel('Bekleme (gün)').fill('3');
    await page.keyboard.press('Tab');
    await expect(panel.getByLabel('Bekleme (gün)')).toHaveValue('3');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    if (GORUNTU) {
      mkdirSync(GORUNTU, { recursive: true });
      await disKontrol.evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
      await page.screenshot({ path: `${GORUNTU}/dis-kontrol-${bilgi.project.name.replace('g', '')}.png` });
    }
    expect(kayitlar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});
