import { randomUUID } from 'node:crypto';
import { expect, tasmaOlc, test } from './ortak.ts';

// İç denetimin soru listeleri (4881 D2a): liste açılır, taslak yazılır ve yapıştırılır, yayımlanır. Her genişlik kendi listesini açar.
test.describe('4881 soru listeleri', () => {
  test.use({ hesap: 'ornek.kalite' });

  test('liste açılır, taslak yazılır, Excel satırı eklenir, yayımlanır; hiçbir adımda yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
    // Liste adı tektir; aynı veritabanında yeniden koşan deneme kendi adını açar.
    const ad = `ORN- Sorular ${bilgi.project.name} ${randomUUID().slice(0, 6)}`;
    const tasma = async (yer: string) => { expect((await tasmaOlc(page)).belge, `${yer}: yatay taşma`).toBeLessThanOrEqual(0); };
    await ac('/denetim-hazirlik/yeni/soru-listeleri');
    await page.getByRole('button', { name: 'Yeni liste' }).click();
    await page.getByLabel('Liste adı').fill(ad);
    await page.getByRole('dialog', { name: 'Yeni soru listesi' }).getByRole('button', { name: 'Kaydet' }).click();
    await expect(page.getByRole('heading', { name: ad })).toBeVisible();

    await page.getByRole('button', { name: 'Taslağı düzenle' }).click();
    const taslak = page.getByRole('dialog', { name: `${ad}: taslak` });
    await taslak.getByRole('button', { name: 'Soru ekle' }).click();
    await taslak.getByLabel('Soru 1 metni').fill('ORN- Onaylı tedarikçi listesi güncel mi?');
    await taslak.getByRole('button', { name: 'Excel\'den yapıştır' }).click();
    const yapistir = page.getByRole('dialog', { name: 'Excel\'den yapıştır' });
    await yapistir.getByLabel('Sorular').fill('ORN- Siparişte teknik şartlar yazılı mı?\t8.4.3\t8.4.3\nORN- Tedarikçi başarısı izleniyor mu?\t8.4.1');
    await tasma('yapıştırma');
    await yapistir.getByRole('button', { name: '2 soru ekle' }).click();
    await expect(taslak.getByLabel('Soru 3 metni')).toHaveValue('ORN- Tedarikçi başarısı izleniyor mu?');
    await taslak.getByRole('button', { name: /^Soru 2 ayrıntı/ }).click();
    await expect(taslak.getByLabel('AS9100 maddesi')).toHaveValue('8.4.3');
    await tasma('taslak');
    await taslak.getByRole('button', { name: 'Taslağı kaydet' }).click();
    await expect(page.getByRole('list', { name: 'Taslaktaki sorular' }).getByRole('listitem')).toHaveCount(3);

    await page.getByRole('button', { name: 'Yayımla' }).click();
    await page.getByRole('dialog', { name: 'Sürümü yayımla' }).getByRole('button', { name: 'Yayımla' }).click();
    await expect(page.getByRole('list', { name: 'Yayındaki sorular' }).getByRole('listitem')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Yeni sürüm hazırla' })).toBeVisible();
    await tasma('yayındaki sürüm');
    await page.goBack();
    await expect(page.getByRole('button', { name: ad })).toContainText('Yayında: sürüm 1, 3 soru');
    await tasma('liste');
    expect(ag.hatalar).toEqual([]);
  });
});
