import type { Locator, Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5559: iş panosu ile Sıra tek tahtada. Gerçek sunucuda: sıra düğmeyle ve sürükleyerek değişir, yeniden açınca ve öteki dizilişte aynıdır;
// sunucunun reddinde kart yerinde kalır.
test.use({ hesap: 'ornek.yonetici' });
// İlk deneme sırayı değiştirip geri alır; ikincisi aynı sütunu okur.
test.describe.configure({ mode: 'serial' });
const pano = (page: Page) => page.getByRole('region', { name: 'İş panosu' });
const sutunSec = (page: Page, ad: string) => pano(page).getByRole('group', { name: 'Sütunlar' }).getByRole('button', { name: ad }).click();
const sira = (s: Locator) => s.locator('.tc-ip-kart').evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset['kayma'] ?? ''));

// İstasyon sırasına yazılan en az iki işi olan ilk sütun.
async function doluSutun(page: Page): Promise<Locator> {
  await expect(pano(page).locator('.tc-ip-kart').first()).toBeVisible();
  const ad = await pano(page).locator('section[aria-label^="Sütun "]').evaluateAll((l) => l
    .find((s) => [...s.querySelectorAll<HTMLElement>('.tc-ip-kart[draggable="true"]')].filter((k) => k.dataset['kayma']?.startsWith('tmi-ie-')).length > 1)?.getAttribute('aria-label') ?? null);
  expect(ad, 'örnek veride iki işi olan istasyon').not.toBeNull();
  return pano(page).getByRole('region', { name: ad!, exact: true });
}

test('sıra ayrıntıdaki düğmeyle ve sürükleyerek değişir, yeniden açınca aynıdır', async ({ page, ac, ag }) => {
  await ac('/arkon/uretim?bolum=kuyruk');
  const s = await doluSutun(page);
  const ilk = await sira(s);
  const [a, b] = ilk as [string, string];
  await s.locator(`[data-kayma="${a}"] .tc-ip-kart-ac`).click();
  const p = page.getByRole('dialog');
  await p.getByRole('button', { name: 'Aşağı' }).click();
  await expect.poll(() => sira(s)).toEqual([b, a, ...ilk.slice(2)]);
  await page.keyboard.press('Escape');
  await expect(p).toHaveCount(0);

  await ac('/arkon/uretim?bolum=is-panosu');
  await expect.poll(() => sira(s)).toEqual([b, a, ...ilk.slice(2)]);
  await s.locator(`[data-kayma="${a}"]`).dragTo(s.locator(`[data-kayma="${b}"]`));
  await expect.poll(() => sira(s)).toEqual(ilk);
  // Öteki dizilişte iş kaybolmaz.
  const toplam = await pano(page).locator('.tc-ip-kart').count();
  await sutunSec(page, 'Makine');
  await expect(pano(page).locator('.tc-ip-kart')).toHaveCount(toplam);
  expect(ag.hatalar).toEqual([]);
});

test('sunucu sırayı reddederse kart yerinde kalır, nedeni yazar', async ({ page, ac }) => {
  await ac('/arkon/uretim?bolum=kuyruk');
  const s = await doluSutun(page);
  const ilk = await sira(s);
  await page.route(/\/arkon\/kuyruk-sira\/sirala$/, (r) => r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Sıra bu arada değişti (deneme)' } }));
  await s.locator(`[data-kayma="${ilk[0]!}"] .tc-ip-kart-ac`).focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.getByText('Sıra bu arada değişti (deneme)').first()).toBeVisible();
  expect(await sira(s)).toEqual(ilk);
});

for (const [genislik, yukseklik] of [[1280, 800], [768, 1024], [360, 740]] as const) {
  test(`${String(genislik)} genişlikte dört diziliş taşmaz, ayrıntı penceresi Escape ile kapanır`, async ({ page, ac, ag }) => {
    await page.setViewportSize({ width: genislik, height: yukseklik });
    await ac('/arkon/uretim?bolum=is-panosu');
    for (const d of ['İstasyon', 'Makine', 'Kişi', 'Durum', 'İstasyon']) {
      await sutunSec(page, d);
      await expect(pano(page)).toHaveAttribute('data-dizilim', { İstasyon: 'istasyon', Makine: 'makine', Kişi: 'kisi', Durum: 'durum' }[d]!);
      expect((await tasmaOlc(page)).belge, d).toBeLessThanOrEqual(0);
      expect(await page.locator('main.tc-kabuk-icerik').evaluate((e) => e.scrollWidth - e.clientWidth), d).toBeLessThanOrEqual(0);
    }
    await pano(page).locator('.tc-ip-kart-ac').first().click();
    const p = page.getByRole('dialog');
    await expect(p.getByRole('region', { name: 'Sıra' })).toBeVisible();
    // Kapalı sıra düğmesi odağı düşürmez; pencere yine klavyeyle kapanır.
    await p.getByRole('button', { name: 'En başa' }).focus();
    await page.keyboard.press('Escape');
    await expect(p).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
}
