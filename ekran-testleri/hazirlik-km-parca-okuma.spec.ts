import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 3895 a (dar yol): Hazırlık'ı açan, Kalite Merkezi okuma işlemi olmayan rol (planlama_proje) parçanın planını okur;
// Kalite Merkezi'nin geri kalanı istenmez. Paket tarayıcıda uydurulur (sentetik); parça okuması gerçek sunucuya gider.
const PAKET = {
  id: 'ekran-km-1', no: 'ORN-UE-0901', opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN-Parça', rev: 'A', op: 'Op 10', machine: '',
  target: 10, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  from: 'tmi', malzemeNo: 909901, status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'Ekran',
};
const tasma = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('3895 a Hazırlık Kalite Merkezi parça okuması', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('planlamacı parçanın planını 200 ile okur; "okuma yetkin yok" yazılmaz; başka Kalite Merkezi ucu istenmez; yazma gitmez', async ({ page, ag, ac }) => {
    const km: string[] = [];
    page.on('request', (r) => { const yol = new URL(r.url()).pathname; if (yol.startsWith('/api/kalite-merkezi/')) km.push(yol); });
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }] } }));
    const parca = page.waitForResponse((c) => new URL(c.url()).pathname === `/api/kalite-merkezi/studyo/parcalar/${String(PAKET.malzemeNo)}`, { timeout: 20_000 });
    await ac('/arkon/hazirlik');
    await page.getByRole('table', { name: 'Hazırlık listesi' }).getByRole('button', { name: /^Op 10/ }).click();
    const duzen = page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'dialog' : 'region', { name: 'İş paketi' });
    await expect(duzen.getByRole('heading', { name: /ORN-UE-0901/ })).toBeVisible();
    expect((await parca).status()).toBe(200);
    const adimlar = duzen.getByRole('list', { name: 'Hazırlık adımları' });
    await adimlar.getByRole('button', { name: 'Dokümanlar' }).click();
    await expect(duzen.getByRole('region', { name: 'Kalite Merkezi’nden' })).toBeVisible();
    await expect(duzen.getByText(/Kalite Merkezi’ni okuma yetkin yok/)).toHaveCount(0);
    await adimlar.getByRole('button', { name: 'Kontrol planı' }).click();
    await expect(duzen.getByText(/Kalite Merkezi’ni okuma yetkin yok/)).toHaveCount(0);
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    expect(km.every((y) => y.startsWith('/api/kalite-merkezi/studyo/parcalar/'))).toBe(true);
    expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});
