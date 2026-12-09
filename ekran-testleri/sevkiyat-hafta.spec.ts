import type { Page } from '@playwright/test';
import type { HaftaCevabi, HaftaOgesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// Sevk planı haftayla açılır (4316): yedi gün, her günde Gidecek/Gelecek sayısı ve plan durumu; gün başlığı günün planını açar.
// Hafta ağ katmanında uydurmadır (page.route, ORN- veri); veritabanına yazılmaz. Bugün haftanın çarşambasıdır.
test.use({ hesap: 'ornek.yonetici' });

const gun = (bas: string, n: number): string => {
  const t = new Date(`${bas}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const oge = (g: string, n: number, ek: Partial<HaftaOgesi> = {}): HaftaOgesi => ({
  anahtar: `k:${n}`, kalemId: n, isId: n, gun: g, yon: 'gidis', kaynak: null, durum: 'planda', tasima: 'biz',
  firmaAd: 'ORN Firma', parca: `ORN-P${n}`, adet: '5', birim: 'adet', belge: null, istenenTarih: null, gecikti: false, ...ek,
});
function hafta(bas: string): HaftaCevabi {
  return {
    baslangic: bas, bugun: gun(bas, 2),
    gunler: Array.from({ length: 7 }, (_, i) => ({ tarih: gun(bas, i), plan: i === 2 ? 'taslak' : 'yok', aracSayisi: i === 2 ? 1 : 0 })),
    ogeler: [oge(gun(bas, 2), 1), oge(gun(bas, 2), 2, { yon: 'gelis', durum: 'yolda' }), oge(gun(bas, 3), 3, { yon: 'gelis' }), oge(gun(bas, 4), 4, { durum: 'plana-alinacak' })],
  };
}
async function ac(page: Page, git: (yol: string) => Promise<void>): Promise<string[]> {
  const istenen: string[] = [];
  await page.route('**/api/sevkiyat/hafta?*', (r) => {
    const bas = new URL(r.request().url()).searchParams.get('baslangic') ?? '';
    istenen.push(bas);
    return r.fulfill({ json: hafta(bas) });
  });
  await git('/sevkiyat');
  return istenen;
}

test.describe('Sevk planı · Hafta', () => {
  test('hafta açılır: yedi gün, sayılar ve plan durumu; yatay taşma yok', async ({ page, ac: git, ag }) => {
    const istenen = await ac(page, git);
    const pano = page.getByRole('region', { name: 'Haftalık sevk planı' });
    await expect(pano.locator('.tc-hf-sutun')).toHaveCount(7, { timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Hafta', exact: true, pressed: true })).toBeVisible();
    const car = pano.locator('.tc-hf-sutun').nth(2);
    await expect(car.getByTitle('Gidecek')).toHaveText('1');
    await expect(car.getByTitle('Gelecek')).toHaveText('1');
    await expect(car).toContainText('Bugün');
    await expect(car).toContainText('Taslak · 1 araç');
    await expect(pano.locator('.tc-hf-sutun').nth(4)).toContainText('İş yok');
    await expect(pano).toContainText('Plana alınacak 1');
    expect(istenen[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('gün başlığına basınca o günün planı açılır; Hafta düğmesi geri getirir', async ({ page, ac: git }) => {
    const istenen = await ac(page, git);
    const pano = page.getByRole('region', { name: 'Haftalık sevk planı' });
    await expect(pano.locator('.tc-hf-sutun')).toHaveCount(7, { timeout: 20_000 });
    const per = gun(istenen[0]!, 3);
    await pano.locator('.tc-hf-sutun').nth(3).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`tarih=${per}`));
    await expect(page.getByRole('button', { name: 'Gün', exact: true, pressed: true })).toBeVisible();
    await expect(pano).toHaveCount(0);
    await page.getByRole('button', { name: 'Hafta', exact: true, pressed: false }).click();
    await expect(page.getByRole('region', { name: 'Haftalık sevk planı' }).locator('.tc-hf-sutun')).toHaveCount(7);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('sonraki hafta bir hafta ileri gider', async ({ page, ac: git }) => {
    const istenen = await ac(page, git);
    await expect(page.locator('.tc-hf-sutun')).toHaveCount(7, { timeout: 20_000 });
    await page.getByRole('button', { name: 'Sonraki hafta' }).click();
    await expect.poll(() => istenen.includes(gun(istenen[0]!, 7))).toBe(true);
    await expect(page.getByRole('button', { name: 'Bu hafta' })).toBeEnabled();
  });
});
