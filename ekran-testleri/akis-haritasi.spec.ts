import { expect, test } from './ortak.ts';

// Akış haritası (3874 a): akışlar menüde değil haritadadır; kişi yalnız açabildiği adımları görür. Düzenleme yalnız ayar
// yazana (yönetici) görünür. Kayıt herkesin haritasını değiştirdiğinden test kaydetmez; Vazgeç kipten çıkar.
test.describe('satış rolü', () => {
  test.use({ hesap: 'ornek.satis' });

  test('Satış akışını açık adımlarıyla görür, düzenleme düğmesi yoktur', async ({ page, ac }) => {
    await ac('/is-akisi');
    const satis = page.getByRole('region', { name: 'Satış' });
    await expect(satis.getByRole('link', { name: '1. Müşteri' })).toBeVisible();
    await expect(satis.getByRole('link', { name: '4. Sipariş' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Akışları düzenle' })).toHaveCount(0);
  });
});

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('düzenleme kipini açar, adım adını düzenler, sayfa arayıcısında sayfa bulur, Vazgeç ile değiştirmeden çıkar', async ({ page, ac }) => {
    await ac('/is-akisi');
    await page.getByRole('button', { name: 'Akışları düzenle' }).click();
    await expect(page.getByRole('region', { name: 'Düzenleme' })).toBeVisible();
    const satis = page.getByRole('region', { name: 'Satış akışı' });
    await expect(satis.getByRole('textbox', { name: 'Akış adı' })).toHaveValue('Satış');
    // 4311: eklenmiş sayfanın haritadaki adı da düzenlenir.
    const ilkAdim = satis.getByRole('textbox', { name: '1. sayfanın haritadaki adı' });
    await expect(ilkAdim).toHaveValue('Müşteri');
    await ilkAdim.fill('ORN-Müşteri');
    await expect(ilkAdim).toHaveValue('ORN-Müşteri');
    await satis.getByRole('button', { name: 'Sayfa ekle' }).click();
    const secici = page.getByRole('group', { name: 'Sayfa ekle' });
    await secici.getByRole('searchbox', { name: 'Sayfa ara' }).fill('araçlar');
    await expect(secici.getByRole('button', { name: /Araçlar/ }).first()).toBeVisible();
    // 4312: liste sınırsız ve gruplu; akışta olan sayfa uyarıyla yine eklenir, iki adım da "Aynı sayfa" notunu taşır.
    await secici.getByRole('searchbox', { name: 'Sayfa ara' }).fill('');
    await expect(secici.getByRole('list', { name: 'Satış siparişleri ve alt sayfaları' })).toBeVisible();
    // Uzun liste sayfayı değil kendi kutusunu kaydırır; kutu ekran genişliğini aşmaz.
    const kutu = secici.locator('.tc-akis-duzen-adaylar');
    expect(await kutu.evaluate((x) => x.scrollHeight > x.clientHeight && getComputedStyle(x).overflowY === 'auto')).toBe(true);
    expect(await kutu.evaluate((x) => x.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
    await secici.getByRole('button').filter({ hasText: 'Akışta 1. adım' }).first().click();
    await expect(secici.getByRole('status')).toContainText('Bu sayfa akışta zaten 1. adımda.');
    await secici.getByRole('button', { name: 'Ekle', exact: true }).click();
    await expect(satis.getByText(/^Aynı sayfa 1 ve \d+\. adımda$/)).toHaveCount(2);
    await page.getByRole('region', { name: 'Düzenleme' }).getByRole('button', { name: 'Vazgeç' }).click();
    await expect(page.getByRole('button', { name: 'Akışları düzenle' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});
