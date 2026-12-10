import { expect, tasmaOlc, test } from './ortak.ts';

// 4352: rota adımının çıktısında "YM kartı oluştur" Malzeme Ekle'yi önden dolu açar (ad "<ürün> OP <no> <operasyon>", çıktığı operasyon,
// ait olduğu mamul). Kart burada kaydedilmez: ortak ekran veritabanına kart eklenmesin; kayıt ve rotaya dönüş istemci testlerindedir
// (rota-donusu.test.tsx, YmDonusu4352.test.tsx). Rota içeriği de kaydedilmez (değişiklik yapılmaz). 360, 768 ve 1280'de yatay taşma yok.
test.describe('4352 rotadan YM kartı oluştur', () => {
  test('adım çıktısındaki düğme Malzeme Ekle\'yi tür YM, ad, operasyon ve mamulle açar', async ({ page, ag, ac }) => {
    const kayitlar: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && /\/api\/(rota|malzeme-katalogu-kartlari)\//.test(r.url())) kayitlar.push(r.url()); });
    await ac('/recete-rota/schema');
    const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
    await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 15_000 });
    await sema.getByRole('button', { name: 'Akış şeması' }).click();
    const kutu = sema.locator('.tc-rr1-opbox').first();
    await expect(kutu).toBeVisible({ timeout: 15_000 });
    const duzenle = sema.getByRole('button', { name: 'Düzenle', exact: true });
    if (await duzenle.count()) await duzenle.click();
    await kutu.click();
    await sema.getByRole('button', { name: 'Düzenleme paneli', exact: true }).click();
    const panel = sema.getByRole('complementary', { name: 'Düzenleme paneli' });
    await expect(panel).toBeVisible();
    await panel.getByRole('tab', { name: /^Malzeme/ }).click();
    const dugme = panel.getByRole('button', { name: 'YM kartı oluştur' });
    await expect(dugme).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await dugme.click();

    await expect(page).toHaveURL(/\/malzemeler\/yeni/);
    const ad = page.getByLabel(/^Parça adı/);
    await expect(ad).toHaveValue(/ OP \d+ /, { timeout: 15_000 });
    await expect(page.getByRole('radiogroup', { name: 'Çıktığı operasyon' }).getByRole('radio', { checked: true })).toHaveCount(1);
    await expect(page.getByLabel('Ait olduğu mamul')).toHaveValue(/\S/);
    await expect(page.getByRole('radiogroup', { name: 'Parça tipi' }).getByRole('radio', { name: 'Tornalanmış parça' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(kayitlar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});
