import { mkdirSync } from 'node:fs';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4360: fason adımında "Fason türü" seçilir (Dış üretim / Dış muayene); "Dış kontrol" düğmesi yeni adımda yoktur. 4477: "Dönüşte kontrol"
// (boşsa GKK) geri geldi; ipucu ayrı GKK operasyonu eklenmeyeceğini söyler. Kalite kontrol operasyonunda tür varsayılanı Dış muayene; akış şeması kutusu türü
// yazar. 360, 768 ve 1280 genişlikte yatay taşma yok, rota içeriği kaydedilmez (değişiklik taslakta kalır).
// Düzenleyici her değişikliği 800 ms sonra kendisi kaydeder (useRotaDuzeni KAYIT_GECIKMESI); sayfa saati ilk değişiklikten önce
// durdurulur: otomatik kayıt koşu hızından bağımsız olarak hiç çalışmaz.
// Görüntü klasörü TMIV2_EKRAN_GORUNTU ile verilirse üç genişliğin çekimi oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();

test.describe('4360 fason türü', () => {
  test('fasonda Fason türü ve Dönüşte kontrol (GKK); kalite operasyonunda Dış muayene, şema kutusu türü yazar; Dış kontrol yok', async ({ page, ag, ac }, bilgi) => {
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
    const ic = panel.getByRole('button', { name: /İç üretim/ });
    if ((await ic.getAttribute('aria-pressed')) !== 'true') await ic.click();
    // Operasyon kalite kontrol grubuna (GKK) çevrilir: yeni adımda "Dış kontrol" çıkmaz.
    await panel.getByRole('button', { name: 'Operasyon', exact: true }).click();
    await page.getByRole('combobox', { name: 'Operasyon ara' }).fill('GKK');
    await page.getByRole('option', { name: /GKK/ }).first().click();
    // Seçim kapanmadan Fason'a basılırsa tür önceki operasyonun varsayılanını alırdı (Test bakışında bir kez görüldü).
    await expect(page.getByRole('combobox', { name: 'Operasyon ara' })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Operasyon', exact: true })).toContainText('GKK');
    await expect(panel.getByRole('button', { name: /Dış kontrol/ })).toHaveCount(0);
    await panel.getByRole('button', { name: /Fason \(dış\)/ }).click();
    const tur = panel.getByLabel('Fason türü');
    await expect(tur).toHaveValue('muayene');
    // 4477: fason adımı dönüşte kontrolü yeniden taşır; boş GKK'dır, ayrı GKK operasyonu eklenmez.
    await expect(panel.getByLabel('Dönüşte kontrol')).toHaveValue('gkk');
    await expect(panel.getByText(/Ayrı GKK operasyonu eklemeyin/)).toBeVisible();
    await expect(sema.locator('.tc-rr1-opbox').first()).toContainText('Dış muayene:');
    await tur.selectOption('uretim');
    await expect(sema.locator('.tc-rr1-opbox').first()).toContainText('Dış üretim:');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    if (GORUNTU) {
      mkdirSync(GORUNTU, { recursive: true });
      await tur.selectOption('muayene');
      await tur.evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
      await page.screenshot({ path: `${GORUNTU}/fason-turu-${bilgi.project.name.replace('g', '')}.png` });
    }
    expect(kayitlar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});
