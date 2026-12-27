import type { Page } from '@playwright/test';
import { expect, test, YAZI_130 } from './ortak.ts';

// 3978: ortak kayıt seçicinin listesi pencerenin alt düğmelerine (Vazgeç, Kaydet) binmez ve ezilmez. Toplantı formunda Konu=Firma;
// düğmeler listeden sonra da tıklanabilir kalır (merkezlerindeki öğe düğmenin kendisidir). %130 yazı boyunda da.

async function olc(page: Page) {
  await page.getByRole('button', { name: 'Toplantı ekle' }).click();
  const pencere = page.getByRole('dialog', { name: 'Yeni toplantı' });
  await pencere.getByLabel('Konu', { exact: true }).selectOption('firma');
  await pencere.getByRole('button', { name: 'Firma' }).click();
  await expect(page.getByRole('listbox', { name: 'Firma' }).getByRole('option').first()).toBeVisible();
  return page.evaluate(() => {
    const k = document.querySelector('.tc-ksecici-acilir')!.getBoundingClientRect();
    const l = document.querySelector('.tc-ksecici-liste')!.getBoundingClientRect();
    const ilk = document.querySelector('.tc-ksecici-secenek')!.getBoundingClientRect();
    const dugmeler = [...document.querySelectorAll<HTMLElement>('.tc-pencere-alt > .tc-dugme, .tc-pencere-alt button')];
    const acik = dugmeler.map((d) => { const r = d.getBoundingClientRect(); return d.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); });
    return { dugmeSayisi: dugmeler.length, acik, listeBoyu: l.height, satirBoyu: ilk.height, ekranda: k.top >= 0 && k.bottom <= window.innerHeight };
  });
}

test.describe('3978 ortak kayıt seçici yönü', () => {
  test.use({ hesap: 'ornek.planlama' });
  for (const yazi of ['%100', '%130'] as const) {
    test(`toplantı formunda Konu=Firma listesi alt düğmelere binmez, satırları görünür (${yazi})`, async ({ page, ag, ac }) => {
      await ac('/toplantilar');
      if (yazi === '%130') await page.addStyleTag({ content: YAZI_130 });
      const o = await olc(page);
      expect(o.dugmeSayisi).toBeGreaterThan(0);
      expect(o.acik.every(Boolean)).toBe(true);
      expect(o.ekranda).toBe(true);
      expect(o.listeBoyu).toBeGreaterThanOrEqual(o.satirBoyu * 3);
      // 5307: telefonda satır parmakla seçilecek boydadır.
      if (page.viewportSize()!.width === 360) expect(o.satirBoyu).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
      expect(ag.hatalar).toEqual([]);
    });
  }

  test('5307: okla gezerken liste kayınca işaret duran farenin altındaki satıra geçmez; Enter işaretli kaydı yazar', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 1280, 'fare yalnız masaüstünde');
    await page.route('**/toplantilar/konu-ara?*', (r) => r.fulfill({ json: {
      sonuclar: Array.from({ length: 30 }, (_, i) => ({ id: i + 1, kod: `ORN-${String(i + 1).padStart(2, '0')}`, ad: 'ORN Firma', aktif: true, ust: null })), dahaVar: false,
    } }));
    await ac('/toplantilar');
    await page.getByRole('button', { name: 'Toplantı ekle' }).click();
    const pencere = page.getByRole('dialog', { name: 'Yeni toplantı' });
    await pencere.getByLabel('Konu', { exact: true }).selectOption('firma');
    await pencere.getByRole('button', { name: 'Firma' }).click();
    const secenekler = page.getByRole('listbox', { name: 'Firma' }).getByRole('option');
    await secenekler.nth(2).hover();
    await expect(secenekler.nth(2)).toHaveAttribute('data-etkin', 'true');
    for (let i = 0; i < 20; i += 1) { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(30); }
    await expect(secenekler.nth(22)).toHaveAttribute('data-etkin', 'true');
    await expect(secenekler.nth(22)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await expect(pencere.getByRole('button', { name: /^Firma: ORN-23/ })).toBeVisible();
  });
});
