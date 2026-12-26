import { expect, tasmaOlc, test } from './ortak.ts';
import { satisHesabiylaAc, satisKaydiAc } from './satis-kayitlari.ts';

// 4516 a (M2): sipariş ayrıntısındaki "Sipariş formu" penceresi; ön izleme indirilecek PDF'tir, satışta yazan metni yanda düzenler.
// Siparişi yalnız gören (depo: siparisler.oku) pencereyi açar ve PDF indirir; düzenleme ve kayıt düğmesi yoktur. 360, 768, 1280'de taşma yok.
test.describe('satışta yazan', () => {
  test.use({ hesap: 'ornek.satis' });
  test('Sipariş formu: pencere ön izlemeyle açılır, "Formu düzenle" metni yanda açar, kâğıt kaydetmeden yansır', async ({ page, ac }) => {
    const s = await satisKaydiAc(page, 'siparis');
    await ac(`/siparisler/${String(s.id)}`);
    await page.getByRole('button', { name: /Sipariş formu/ }).first().click();
    const pencere = page.getByRole('dialog', { name: new RegExp(`Sipariş formu · ${s.no}`) });
    await expect(pencere.getByRole('document', { name: `Sipariş ${s.no} formunun ön izlemesi` }).getByRole('img', { name: /sayfa 1 \/ \d+$/ })).toBeVisible({ timeout: 20_000 });
    await expect(pencere.getByRole('combobox', { name: /^Şablon/ })).toHaveValue(/\d+/);
    const kaydet = pencere.getByRole('button', { name: 'Bu sipariş için kaydet' });
    await expect(kaydet).toBeDisabled();
    await pencere.getByRole('button', { name: 'Formu düzenle' }).click();
    await pencere.getByLabel(/^Form başlığı/).fill('Ekran testi sipariş formu');
    await expect(pencere.getByText('Kaydedilmedi')).toBeVisible();
    await expect(kaydet).toBeEnabled();
    await expect(pencere.getByRole('group', { name: 'Alan ekle' }).getByRole('button')).toHaveText(['{MUSTERI}', '{YETKILI}', '{SIPARIS_NO}']);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});

test.describe('siparişi yalnız gören', () => {
  test.use({ hesap: 'ornek.depo' });
  test('Sipariş formu: pencere açılır, PDF indirilir; düzenleme ve kayıt yok', async ({ page, ac, browser }) => {
    const s = await satisHesabiylaAc(browser, 'siparis');
    await ac(`/siparisler/${String(s.id)}`);
    await page.getByRole('button', { name: /Sipariş formu/ }).first().click();
    const pencere = page.getByRole('dialog', { name: new RegExp(`Sipariş formu · ${s.no}`) });
    await expect(pencere.getByRole('document', { name: `Sipariş ${s.no} formunun ön izlemesi` }).getByRole('img', { name: /sayfa 1 \/ \d+$/ })).toBeVisible({ timeout: 20_000 });
    await expect(pencere.getByRole('button', { name: 'Formu düzenle' })).toHaveCount(0);
    await expect(pencere.getByRole('button', { name: 'Bu sipariş için kaydet' })).toHaveCount(0);
    await expect(pencere.getByRole('combobox', { name: /^Şablon/ })).toHaveCount(0);
    const indir = page.waitForEvent('download');
    await pencere.getByRole('button', { name: 'PDF indir' }).click();
    expect(await (await indir).path()).toBeTruthy();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
