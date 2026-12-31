import type { Locator, Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5767: iş emri tablosunda satıra basınca işin bütün bilgisi pencerede açılır; konular sekmededir, operasyonlar pencere kapanmadan değişir.
// Örnek emir ORN tohumundandır; hiçbir test yazmaz.
test.use({ hesap: 'ornek.yonetici' });

const emirAc = async (page: Page, ac: (yol: string) => Promise<void>): Promise<Locator> => {
  await ac('/uretim-emirleri');
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-00002/ }).first().click();
  const tablo = page.getByRole('table', { name: 'İş emirleri' });
  await expect(tablo.locator('tr[data-satir="20"]')).toBeVisible();
  return tablo;
};
const isAdi = (page: Page, op: number) => page.locator(`.tc-iet tr[data-satir="${String(op)}"] .tc-iet-is`);
const pencere = (page: Page) => page.getByRole('dialog', { name: /^OP \d+ / });
const beklenmeyen = (hatalar: readonly string[]) => hatalar.filter((h) => !h.includes('409 GET /api/plan/motor-yerlesimi') && !h.includes('status of 409'));
// Pencerenin kendisi ve kaydırılan gövdesi yana taşmaz; tablo kendi kabında kayabilir.
const yanaTasma = (p: Locator) => p.evaluate((e) => Math.max(...[e, ...e.querySelectorAll('.tc-ip-ana, .tc-ip-konu')].map((x) => x.scrollWidth - x.clientWidth)));

for (const yazi of [100, 130]) test(`her operasyonun her konusu taşmadan açılır, yazmaz (yazı %${String(yazi)})`, async ({ page, ac, ag }) => {
  if (yazi === 130) await yazi130(page);
  await emirAc(page, ac);
  await isAdi(page, 10).click({ position: { x: 3, y: 3 } });
  const p = pencere(page);
  await expect(p).toBeVisible();
  const isler = p.getByRole('navigation', { name: 'Emrin operasyonları' }).getByRole('button');
  for (let i = 0; i < await isler.count(); i += 1) {
    await isler.nth(i).click();
    await expect(isler.nth(i)).toHaveAttribute('aria-current', 'true');
    await expect(p.getByText('Okunuyor…')).toHaveCount(0);
    const konular = await p.getByRole('tab').evaluateAll((l) => l.map((x) => x.getAttribute('data-sekme')));
    for (const konu of konular) {
      const sekme = p.locator(`[data-sekme="${konu!}"]`);
      // Dar şeritte sıradaki sekme kaydırma okunun altında kalabilir; klavyeyle geçilir.
      if (konu !== 'ozet') await page.keyboard.press('ArrowRight'); else await sekme.focus();
      await expect(sekme).toHaveAttribute('aria-selected', 'true');
      await expect(p.getByRole('tabpanel')).not.toBeEmpty();
      expect(await yanaTasma(p), `${String(i)} ${konu!}: yana taşma`).toBeLessThanOrEqual(1);
    }
    await page.keyboard.press('ArrowRight');
    await expect(p.locator('[data-sekme="ozet"]')).toHaveAttribute('aria-selected', 'true');
  }
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await p.getByRole('button', { name: 'Kapat' }).click();
  await expect(p).toBeHidden();
  expect(beklenmeyen(ag.hatalar)).toEqual([]);
  expect(ag.yazmalar, 'bakmak yazmaz').toEqual([]);
});

test('özet kaydırmadan okunur: durum, adetler ve ilk hareket ilk ekrandadır', async ({ page, ac }) => {
  await emirAc(page, ac);
  await isAdi(page, 10).click({ position: { x: 3, y: 3 } });
  const p = pencere(page);
  await expect(p.getByRole('group', { name: 'Şimdi' })).toBeInViewport({ ratio: 1 });
  await expect(p.getByRole('tab', { name: 'Özet', selected: true })).toBeInViewport({ ratio: 1 });
  await expect(p.getByRole('img', { name: /^Adetler: / })).toBeInViewport({ ratio: 1 });
  // Telefonda operasyon üstteki listeden değişir, düğmeler geniş başlıktadır.
  await expect(p.getByRole('button', { name: 'Sonraki operasyon' })).toHaveCount((page.viewportSize()?.width ?? 0) >= 768 ? 1 : 0);
  if ((page.viewportSize()?.width ?? 0) >= 768) await expect(p.getByRole('region', { name: 'Son hareketler' }).getByRole('listitem').first()).toBeInViewport({ ratio: 1 });
});

test('klavyeyle açılır, kapanınca odak satırdadır; yazılan gerekçe sorulmadan kaybolmaz', async ({ page, ac, ag }) => {
  const tablo = await emirAc(page, ac);
  const satir = tablo.locator('tr[data-satir="20"]');
  await satir.focus();
  await page.keyboard.press('Enter');
  const p = pencere(page);
  await expect(p).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(p).toBeHidden();
  await expect(satir).toBeFocused();

  await tablo.getByRole('button', { name: /^OP 20 hazırlık: / }).click();
  await p.getByRole('button', { name: /^Elle değiştir…/ }).first().click();
  const gerekce = p.getByRole('textbox', { name: /Gerekçe/ });
  await gerekce.fill('ORN deneme gerekçesi');
  await p.getByRole('tab', { name: 'Bilgi' }).click();
  const soru = page.getByRole('dialog', { name: 'Yazdıklarınız kaydedilmedi' });
  await soru.getByRole('button', { name: 'Yazmaya dön' }).click();
  await expect(gerekce).toHaveValue('ORN deneme gerekçesi');
  await page.keyboard.press('Escape');
  await soru.getByRole('button', { name: 'Kaydetmeden çık' }).click();
  await expect(p).toBeHidden();
  expect(ag.yazmalar).toEqual([]);
});
