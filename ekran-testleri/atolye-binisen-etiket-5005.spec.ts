import type { Page } from '@playwright/test';
import type { YerlesimCevabi } from '#paylasilan/sozlesme/atolye.ts';
import { expect, test } from './ortak.ts';

// 5005: bölümün içeriği okuma cevabında binişen istasyonlarla değiştirilir; veritabanına yazılmaz, örnek verideki yerleşime bağlı değildir.
// Dönüş: bölümün kimliği.
async function kaydir(page: Page): Promise<() => number> {
  let bolum = 0;
  await page.route('**/api/atolye/fabrika', async (r) => {
    const c = await r.fetch();
    const j = await c.json() as { bolumler: YerlesimCevabi[] };
    const y = j.bolumler[0];
    if (!y) throw new Error('örnek veride bölüm yok');
    bolum = y.salon.id;
    Object.assign(y.salon, { genislik: '40.00', derinlik: '24.00' });
    const yer = (n: number, x: string, z: string) => ({
      istasyonId: 900 + n, kod: `ORN-E${n}`, ad: 'Örnek Tezgah', tip: 'talasli' as const, aktif: true, x, z, donus: '0.0', genislik: '3.00', derinlik: '3.00',
      hucre: 'A1', makineler: [], model: null, merkezModeli: null,
    });
    const bos = { makineYerleri: [], raflar: [], alanlar: [], duvarlar: [], gecisler: [] };
    const istasyonYerleri = [yer(1, '20.00', '5.00'), yer(2, '21.00', '5.00'), yer(3, '20.00', '16.00'), yer(4, '21.00', '16.00'), yer(5, '22.00', '16.00')];
    j.bolumler[0] = { salon: y.salon, ...bos, istasyonYerleri };
    await r.fulfill({ response: c, json: j });
  });
  return () => bolum;
}

test('binişen istasyonlar tek etikette yazılır, hiçbiri kaybolmaz; +N dokununca açılır', async ({ page, ag, ac }) => {
  const bolum = await kaydir(page);
  await ac('/atolye');
  // Sayfa açıldığında okuma cevabı henüz gelmemiş olabilir; bölümün kimliği cevapla belli olur.
  await expect.poll(bolum, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.getByLabel('Bölüm', { exact: true }).selectOption(String(bolum()));
  // Telefonda sahne kısadır, üstünü araçlar kaplar; harita tam ekranda kullanılır.
  if ((page.viewportSize()?.width ?? 0) < 700) await page.getByRole('button', { name: /Tam ekran/ }).first().click();
  const kume = page.locator('.tc-atolye-etiket-kume');
  const iki = kume.filter({ hasText: 'ORN-E1' });
  const uc = kume.filter({ hasText: 'ORN-E3' });
  await expect(iki.getByRole('button')).toHaveText(['ORN-E1', 'ORN-E2'], { timeout: 30_000 });
  await expect(uc.getByRole('button')).toHaveText(['ORN-E3ORN-E4+1']);
  // Kümeye giren adın tek başına etiketi ayrıca görünmez.
  await expect(page.locator('button.tc-atolye-etiket', { hasText: 'ORN-E' }).filter({ visible: true })).toHaveCount(0);

  await uc.getByRole('button').click();
  await expect(uc.getByRole('button')).toHaveText([/^ORN-E3/, /^ORN-E4/, /^ORN-E5/]);
  // Listenin dışına dokununca kapanır.
  await page.locator('body').dispatchEvent('pointerdown');
  await expect(uc.getByRole('button')).toHaveCount(1);
  await uc.getByRole('button').click();
  await uc.getByRole('button', { name: /ORN-E5/ }).click();
  // Seçilen istasyon "+N" arkasında kalmaz.
  await expect(uc.locator('.tc-atolye-kume-ad-secili')).toHaveText('ORN-E5');
  await expect(uc.getByRole('button')).toHaveText(['ORN-E5ORN-E3+1']);
  // Seçmek grupları değiştirmez.
  await expect(iki.getByRole('button')).toHaveText(['ORN-E1', 'ORN-E2']);
  expect(ag.hatalar).toEqual([]);
});
