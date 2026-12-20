import { mkdirSync } from 'node:fs';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4338: rota adımının boş "Giriş yeri" kutusu önceki adımın istasyonunu, boş "Çıkış yeri" adımın kendi istasyonunu söyler; ilk adımda
// giriş adımın kendi istasyonudur. 360, 768 ve 1280 genişlikte görünür, yatay taşma yok; hiçbir şey kaydedilmez.
// Görüntü klasörü TMIV2_EKRAN_GORUNTU ile verilirse üç genişliğin çekimi oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();

test.describe('4338 rota giriş yeri varsayılanı', () => {
  test('ikinci adımda boş giriş "Önceki istasyonun yeri", ilk adımda "İstasyonun yeri"', async ({ page, ag, ac }, bilgi) => {
    const kayitlar: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && /\/api\/rota\/.*(icerik|kaydet|onaya)/.test(r.url())) kayitlar.push(r.url()); });
    await ac('/recete-rota/schema');
    const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
    await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 15_000 });
    await sema.getByRole('button', { name: 'Akış şeması' }).click();
    const kutular = sema.locator('.tc-rr1-opbox');
    await expect(kutular.nth(1)).toBeVisible({ timeout: 15_000 });
    await kutular.nth(1).click();
    await sema.getByRole('button', { name: 'Düzenleme paneli', exact: true }).click();
    const panel = sema.getByRole('complementary', { name: 'Düzenleme paneli' });
    const ilkSecenek = (ad: string) => panel.getByLabel(ad, { exact: true }).locator('option').first();
    // 4523: yer seçilmemiş adımda giriş/çıkış yeri katlı ayrıntıdadır; açıklama açınca görünür.
    // 4631: giriş ve çıkış yeri Ayrıntı sekmesinin "Daha fazla" katındadır.
    await panel.locator('summary', { hasText: 'Daha fazla' }).click();
    await expect(ilkSecenek('Giriş yeri')).toHaveText(/^Önceki istasyonun yeri/);
    await expect(ilkSecenek('Çıkış yeri')).toHaveText(/^İstasyonun yeri/);
    await expect(panel.getByText('Boşsa giriş önceki adımın istasyonu, çıkış bu adımın istasyonudur.', { exact: false })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    if (GORUNTU) {
      mkdirSync(GORUNTU, { recursive: true });
      await panel.getByLabel('Giriş yeri', { exact: true }).evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
      await page.screenshot({ path: `${GORUNTU}/giris-yeri-op2-${bilgi.project.name.replace('g', '')}.png` });
    }
    // Dar ekranda panel şemayı örter; ilk adımın metni geniş ekranda sınanır (birim testi her genişliği kapsar).
    if ((page.viewportSize()?.width ?? 0) >= 1280) {
      await kutular.nth(0).click();
      await expect(ilkSecenek('Giriş yeri')).toHaveText(/^İstasyonun yeri/);
    }
    expect(kayitlar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});
