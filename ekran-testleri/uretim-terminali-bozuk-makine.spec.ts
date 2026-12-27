import type { Page } from '@playwright/test';
import { expect, panelKapali, test, yazi130 } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';
import { tasmaOlc } from './tasma.ts';

// 5311: başlayacak makine arızalı ya da bakımdaysa düğmede yazar, düğme açık kalır. İş, makineler ve hâlleri tarayıcıda uydurulur (ORN- sentetik).
test.use({ hesap: 'ornek.operator1' });
const UZUN = 'ORN-ISLEME-MERKEZI-5EKSEN-0012';
const YAZI = `${UZUN} bakımda; iş yine de başlatılabilir`;

async function kur(page: Page, mc: string, bozuklar: object[]): Promise<void> {
  await sahteTerminal(page, { mc }, { durum: 'queued' });
  await page.route(/\/api\/arkon\/belgeler\/kv\/plant(\?.*)?$/, async (r) => {
    const c = await r.fetch();
    const j = await c.json() as { belge: { govde: { v: { mcs: { id: string; name: string; st: string }[] } } } };
    for (const kod of [UZUN, 'ORN-CNC-T8', 'ORN-CNC-T9']) j.belge.govde.v.mcs.push({ id: kod, name: `Örnek ${kod}`, st: 'ORN-TORNA-1' });
    await r.fulfill({ response: c, json: j });
  });
  await page.route('**/api/arkon/makine-ayrimlari*', (r) => r.fulfill({ json: { planMakinesi: mc, ayrimlar: [], bozuklar } }));
  await panelKapali(page);
}

for (const buyukYazi of [false, true]) {
  test(`uzun makine kodu düğmenin içinde tam okunur, düğme açık ve görünürdür${buyukYazi ? ' (%130 yazı)' : ''}`, async ({ page, ac }) => {
    if (buyukYazi) await yazi130(page);
    await kur(page, UZUN, [{ mc: UZUN, durum: 'bakim', aciklama: 'Haftalık yağlama' }]);
    await ac('/uretim-terminali');
    const buyuk = page.locator('.tc-ie-buyuk');
    await expect(buyuk).toContainText(YAZI, { timeout: 20_000 });
    await expect(buyuk).toBeEnabled();
    await expect(buyuk).toBeInViewport({ ratio: 1 });
    const { yazi, dugme, kesik } = await buyuk.locator('small').evaluate((e) => {
      const alan = document.createRange();
      alan.selectNodeContents(e);
      const y = alan.getBoundingClientRect(), d = e.closest('button')!.getBoundingClientRect();
      return { yazi: [y.left, y.top, y.right, y.bottom], dugme: [d.left, d.top, d.right, d.bottom], kesik: e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible' };
    });
    expect(kesik).toBe(false);
    expect(yazi[0]!).toBeGreaterThanOrEqual(dugme[0]!);
    expect(yazi[1]!).toBeGreaterThanOrEqual(dugme[1]!);
    expect(yazi[2]!).toBeLessThanOrEqual(dugme[2]!);
    expect(yazi[3]!).toBeLessThanOrEqual(dugme[3]!);
    // Büyüyen düğme sık işlerin üstüne binmez.
    const sik = await page.locator('.tc-ie-sik').boundingBox(), kutu = await buyuk.boundingBox();
    expect(sik!.y + sik!.height <= kutu!.y + 1 || sik!.y >= kutu!.y + kutu!.height - 1 || sik!.x >= kutu!.x + kutu!.width - 1 || sik!.x + sik!.width <= kutu!.x + 1).toBe(true);
    expect(await tasmaOlc(page)).toMatchObject({ belgeFazla: 0, anaFazla: 0, kirpilan: [] });
  });
}

test('makine seçiminde arızalı ve bakımdaki makine nedeniyle kilitlidir, çalışır makine seçilince yazı kalkar', async ({ page, ac }) => {
  await kur(page, 'ORN-CNC-T8', [{ mc: 'ORN-CNC-T8', durum: 'ariza', aciklama: 'Fener mili ses yapıyor' }, { mc: UZUN, durum: 'bakim', aciklama: null }]);
  await ac('/uretim-terminali');
  const buyuk = page.locator('.tc-ie-buyuk');
  await expect(buyuk).toContainText('ORN-CNC-T8 arızalı; iş yine de başlatılabilir', { timeout: 20_000 });
  await page.locator('button.tc-ay1-istasyon, button.tc-ay1-yer[title^="Makine"]').first().click();
  const pencere = page.getByRole('dialog', { name: 'İstasyon ve makine' });
  const makine = (kod: string) => pencere.getByRole('radio', { name: new RegExp(kod) });
  await expect(makine('ORN-CNC-T8')).toBeDisabled();
  await expect(makine('ORN-CNC-T8')).toContainText('Makine arızalı: Fener mili ses yapıyor. Seçilemez.');
  await expect(makine(UZUN)).toBeDisabled();
  await expect(makine(UZUN)).toContainText('Makine bakımda. Seçilemez.');
  await expect(pencere.getByText('Seçilmezse arızalı ORN-CNC-T8 makinesinde başlar')).toBeVisible();
  expect(await pencere.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
  await makine('ORN-CNC-T9').click();
  await page.keyboard.press('Escape');
  await expect(buyuk).toContainText("ORN-CNC-T9'da başlayacak");
});
