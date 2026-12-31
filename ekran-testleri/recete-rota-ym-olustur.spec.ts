import { expect, tasmaOlc, test } from './ortak.ts';

// 4352: rota adımının çıktısında "YM kartı oluştur" Malzeme Ekle'yi ürünün kartından dolu açar (5784: ad ürünün adı, operasyon yazılmaz;
// ait olduğu mamul). Kart burada kaydedilmez: ortak ekran veritabanına kart eklenmesin; kayıt ve rotaya dönüş istemci testlerindedir
// (rota-donusu.test.tsx, YmDonusu4352.test.tsx). Rota içeriği de kaydedilmez (değişiklik yapılmaz). 360, 768 ve 1280'de yatay taşma yok.
test.describe('4352 rotadan YM kartı oluştur', () => {
  test('adım çıktısındaki düğme Malzeme Ekle\'yi tür YM, ürünün adı ve mamulle açar', async ({ page, ag, ac }) => {
    const kayitlar: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && /\/api\/(rota|malzeme-katalogu-kartlari)\//.test(r.url())) kayitlar.push(r.url()); });
    await ac('/recete-rota/schema');
    const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
    await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 15_000 });
    const kutu = sema.locator('[data-hk]').first();
    await expect(kutu).toBeVisible({ timeout: 15_000 });
    await kutu.click();
    const panel = sema.getByRole('complementary', { name: 'Düzenleme paneli' });
    await expect(panel).toBeVisible();
    await panel.getByRole('tab', { name: /^Malzeme/ }).click();
    const dugme = panel.getByRole('button', { name: 'YM kartı oluştur' });
    await expect(dugme).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await dugme.click();

    await expect(page).toHaveURL(/\/malzemeler\/yeni/);
    const ad = page.getByLabel(/^Parça adı/);
    await expect(ad).toHaveValue(/\S/, { timeout: 15_000 });
    await expect(ad).not.toHaveValue(/ OP \d+/);
    await expect(page.getByText('Çıktığı operasyon')).toHaveCount(0);
    await expect(page.getByLabel('Ait olduğu mamul')).toHaveValue(/\S/);
    await expect(page.getByRole('radiogroup', { name: 'Parça tipi' }).getByRole('radio', { name: 'Tornalanmış parça', exact: true })).toBeChecked();
    await expect(page.getByRole('group', { name: 'Parça tipi grupları' }).getByRole('button', { name: 'Talaşlı imalat' })).toHaveAttribute('aria-pressed', 'true');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(kayitlar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});
