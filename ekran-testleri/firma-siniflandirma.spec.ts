import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4466 T16: firma kartında "Ne yapar, ne satar": sektör ve kategori seçilir, nota yazılır, kaydedilir; kartta rozet, listede süzgeç.
// 5360: sınıflandırma firma formunun bölümüdür, kartla tek istekte kaydedilir. 4513 D7: tedarikçide faaliyet türü seçilmeden kayıt gitmez.
// Her koşu kendi firmasını açar: beş ölçü aynı anda koşar, ortak firma sürüm çakışması verirdi.
test.describe('Firma sınıflandırması (4466)', () => {
  test('seç, not yaz, kaydet; kartta rozet ve not, listede kategori süzgeci', async ({ page, ag, ac }) => {
    const ad = `ORN Sınıf ${randomUUID().slice(0, 8)}`;
    const c = await page.request.post(`${ADRES}/api/musteri-tedarikci/firmalar/ekle`, { headers: { 'istek-kimligi': randomUUID() }, data: { ad, tur: 'tedarikci' } });
    expect(c.status(), await c.text()).toBe(200);
    const id = (await c.json() as { firma: { id: number } }).firma.id;

    await ac(`/musteri-tedarikci?firma=${String(id)}`);
    const kart = page.getByRole('dialog', { name: ad });
    const bolum = kart.getByRole('region', { name: 'Ne yapar, ne satar' });
    await expect(bolum).toBeVisible();
    await bolum.getByRole('button', { name: 'Sınıflandırmayı düzenle' }).click();
    const pencere = page.getByRole('dialog', { name: `Düzenle: ${ad}` });
    await expect(pencere.getByRole('checkbox', { name: 'Savunma' })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'pencerede yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('siniflandirma-pencere.png') });
    await pencere.getByRole('checkbox', { name: 'Savunma' }).check();
    await pencere.getByRole('checkbox', { name: 'Isıl işlem', exact: true }).check();
    await pencere.getByLabel('Isıl işlem notu').fill('ORN en büyük parça 500 mm');
    await pencere.getByRole('button', { name: 'Kaydet' }).click();
    await expect(pencere.getByText('Tedarikçide en az bir faaliyet türü seçilir.')).toBeVisible();
    expect(ag.yazmalar).toEqual([]);
    await pencere.getByRole('group', { name: /Faaliyet türü/ }).getByRole('checkbox', { name: 'Üretim' }).check();
    await pencere.getByRole('button', { name: 'Kaydet' }).click();
    await expect(pencere).toHaveCount(0);
    await expect(bolum.getByText('Savunma')).toBeVisible();
    await expect(bolum.getByText('Isıl işlem')).toBeVisible();
    await expect(bolum.getByText('ORN en büyük parça 500 mm')).toBeVisible();
    await expect(bolum.getByText('Üretim', { exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'kartta yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('siniflandirma-kart.png') });
    expect(ag.yazmalar).toEqual([`POST /api/musteri-tedarikci/firmalar/${String(id)}/guncelle`]);

    await ac(`/musteri-tedarikci?ara=${encodeURIComponent(ad)}&kategori=${encodeURIComponent('hizmet|isil')}`);
    const satir = page.getByRole('row').filter({ hasText: ad }).filter({ visible: true });
    await expect(satir.first()).toBeVisible();
    await ac(`/musteri-tedarikci?ara=${encodeURIComponent(ad)}&kategori=${encodeURIComponent('hizmet|yuzey')}`);
    await expect(page.getByRole('button', { name: 'Bağlantı süzgeci olmadan 1 sonuç' })).toBeVisible();
    await expect(satir).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
});
