import type { Page } from '@playwright/test';
import type { HaftaCevabi, HaftaOgesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// Sevk planı haftayla açılır (4316): yedi gün, her günde Gidecek/Gelecek sayısı, plan durumu ve kartlar; gün başlığı günün planını açar.
// 899 px ve altında aynı günler alt alta açılır kapanır listedir; bugün açık gelir.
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
  test('hafta açılır: yedi gün, sayılar, plan durumu ve kartlar; yatay taşma yok', async ({ page, ac: git, ag }) => {
    const istenen = await ac(page, git);
    const pano = page.getByRole('region', { name: 'Haftalık sevk planı' });
    await expect(pano.locator('.tc-hf-sutun')).toHaveCount(7, { timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Hafta', exact: true, pressed: true })).toBeVisible();
    const car = pano.locator('.tc-hf-sutun').nth(2);
    await expect(car.locator('.tc-hf-gun-sayi [title="Gidecek"]')).toHaveText('1');
    await expect(car.locator('.tc-hf-gun-sayi [title="Gelecek"]')).toHaveText('1');
    await expect(car).toContainText('Bugün');
    await expect(car).toContainText('Taslak · 1 araç');
    await expect(pano.locator('.tc-hf-sutun').nth(4).locator('.tc-hf-kart')).toHaveCount(0);
    await expect(pano).toContainText('Plana alınacak 1');
    // Geniş ekranda kartlar gün sütununda, dar ekranda (899 ve altı) açık gelen bugünün listesinde görünür.
    const genis = (page.viewportSize()?.width ?? 1280) >= 900;
    const bugunYeri = genis ? car : pano.locator('.tc-hf-gun').nth(2);
    await expect(bugunYeri.locator('.tc-hf-kart').filter({ hasText: 'ORN-P1' })).toBeVisible();
    await expect(bugunYeri.locator('.tc-hf-bolum[data-yon="gelis"] .tc-hf-kart')).toContainText('Yolda');
    await expect(pano.locator(genis ? '.tc-hf-gunler' : '.tc-hf-pano')).toBeHidden();
    expect(istenen[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('gün başlığına basınca o günün planı açılır; Hafta düğmesi geri getirir', async ({ page, ac: git }) => {
    const istenen = await ac(page, git);
    const pano = page.getByRole('region', { name: 'Haftalık sevk planı' });
    await expect(pano.locator('.tc-hf-sutun')).toHaveCount(7, { timeout: 20_000 });
    const per = gun(istenen[0]!, 3);
    if ((page.viewportSize()?.width ?? 1280) >= 900) await pano.locator('.tc-hf-sutun').nth(3).locator('.tc-hf-gun-baslik').click();
    else {
      const per = pano.locator('.tc-hf-gun').nth(3);
      await per.locator('summary').click();
      await per.getByRole('button', { name: 'Günün planı' }).click();
    }
    await expect(page).toHaveURL(new RegExp(`tarih=${per}`));
    await expect(page.getByRole('button', { name: 'Gün', exact: true, pressed: true })).toBeVisible();
    await expect(pano).toHaveCount(0);
    await page.getByRole('button', { name: 'Hafta', exact: true, pressed: false }).click();
    await expect(page.getByRole('region', { name: 'Haftalık sevk planı' }).locator('.tc-hf-sutun')).toHaveCount(7);
    await expect(page.getByRole('region', { name: 'Haftalık sevk planı' }).locator('.tc-hf-gun-sayi').first()).toBeAttached();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('sonraki hafta bir hafta ileri gider', async ({ page, ac: git }) => {
    const istenen = await ac(page, git);
    await expect(page.locator('.tc-hf-sutun')).toHaveCount(7, { timeout: 20_000 });
    await page.getByRole('button', { name: 'Sonraki hafta' }).click();
    await expect.poll(() => istenen.includes(gun(istenen[0]!, 7))).toBe(true);
    await expect(page.getByRole('button', { name: 'Bu hafta' })).toBeEnabled();
  });

  test('Güne al: şeritteki kalem seçilip bir güne alınır (tek komut)', async ({ page, ac: git }) => {
    const govdeler: unknown[] = [];
    await page.route('**/api/sevkiyat/tum-isler/plana-al', (r) => { govdeler.push(r.request().postDataJSON()); return r.fulfill({ json: { isIdleri: [41], noktasiz: [] } }); });
    const istenen = await ac(page, git);
    const serit = page.getByRole('group', { name: 'Plana alınacak' });
    await expect(serit.locator('.tc-hf-kart')).toHaveCount(1, { timeout: 20_000 });
    await serit.getByRole('checkbox', { name: 'ORN-P4 seç' }).check();
    await serit.getByRole('button', { name: 'Seçilenleri güne al' }).click();
    const menu = page.getByRole('menu', { name: 'Seçilenleri güne al' });
    await expect(menu).toBeVisible();
    // Menü üst çubuğun altında kalır (Arayüz tur 1, madde 2).
    const kutu = await menu.boundingBox();
    expect(kutu?.y ?? 0).toBeGreaterThan(56);
    await menu.getByRole('menuitem', { name: /^Per / }).click();
    await expect.poll(() => govdeler.length).toBe(1);
    expect(govdeler[0]).toEqual({ anahtarlar: ['k:4'], tarih: gun(istenen[0]!, 3), erkenGerekce: null });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
