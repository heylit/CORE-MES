import type { Locator } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5561: "+ Giren" penceresinde malzeme seçenekleri uzun kod ve adla da kesilmeden okunur; adlar cevapta uzatılır, kayda yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

interface Kaynak {
  items: { id: string; name: string; type: string; aktif: boolean }[];
  routeRevs: { itemId: string; status: string; data: { steps: { ins: unknown[] }[] } }[];
}
const UZUN = 'ORN Uzun adlı çubuk Ø50 x 3000 mm çekilmiş ve gerilimi alınmış, özel yüzeyli';
// Yazı kendi kutusunda kesilmiyor ve görünen alanın (kaydıran pencerenin) içinde duruyor mu.
const okunur = (l: Locator) => l.evaluate((e) => {
  const k = e.getBoundingClientRect();
  const p = e.closest('[role="dialog"]')!.getBoundingClientRect();
  return e.scrollWidth <= e.clientWidth && k.left >= p.left && k.right <= p.right && k.top >= p.top && k.bottom <= p.bottom + 1;
});

test('"+ Giren" penceresinde seçeneklerin kodu ve adı kesilmeden okunur, seçilen malzemenin adı da', async ({ page, ac }) => {
  // Rota cevapta kurulur (malzemesiz tek adımlı açık taslak); sunucuya hiçbir şey yazılmaz.
  let urun = '';
  await page.route('**/api/plan/planlama-kaynagi*', async (r) => {
    const c = await r.fetch();
    const j = await c.json() as Kaynak;
    const rev = j.routeRevs.find((x) => x.data.steps.length > 0 && j.items.some((m) => m.id === x.itemId && m.aktif && m.type === 'mamul'));
    if (rev === undefined) { await r.fulfill({ response: c }); return; }
    urun = rev.itemId;
    const taslak = { ...rev, status: 'taslak', data: { ...rev.data, steps: rev.data.steps.slice(0, 1).map((x) => ({ ...x, ins: [] })) } };
    await r.fulfill({ response: c, json: { ...j,
      items: j.items.map((x) => (x.type === 'ham' ? { ...x, name: `${UZUN} ${x.id}` } : x)),
      routeRevs: [...j.routeRevs.filter((x) => x.itemId !== rev.itemId), taslak] } });
  });
  await page.route(/\/api\/rota\/(urunler|revizyonlar)\//, (r) => (r.request().method() === 'POST' ? undefined : r.continue()));
  await ac('/recete-rota/schema');
  await expect.poll(() => urun, { timeout: 30_000 }).not.toBe('');
  await ac(`/recete-rota/schema?urun=${urun}`);
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await sema.getByRole('button', { name: /^OP 10 / }).first().click();
  await sema.getByRole('button', { name: /^Giren ekle: / }).click();
  const pencere = page.getByRole('dialog', { name: /girenleri$/ });
  await pencere.getByRole('textbox', { name: 'Giren malzeme', exact: true }).fill('Uzun adlı');
  const ilk = pencere.getByRole('option').first();
  await expect(ilk).toContainText('özel yüzeyli');
  expect(await okunur(ilk.locator('.tc-rr1-pn'))).toBe(true);
  await ilk.click();
  await pencere.getByRole('button', { name: 'Ekle' }).click();
  expect(await okunur(pencere.locator('.tc-rr1-kpen-ad > small').first())).toBe(true);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
