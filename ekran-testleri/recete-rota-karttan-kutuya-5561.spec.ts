import { expect, test } from './ortak.ts';

// 5561: karttaki boş firma ve termin yazısı, panelde en son hangi sekme açık kalmış olursa olsun kutusunu açar; imleç kutudadır, kutu görünür.
test.use({ hesap: 'ornek.yonetici' });

interface Kaynak { items: { id: string; type: string; aktif: boolean }[]; routeRevs: { itemId: string; status: string; data: { steps: Record<string, unknown>[] } }[] }

test('karttan firma ve termin kutusuna, açık kalan sekmeden bağımsız gidilir', async ({ page, ac }) => {
  // Rota cevapta kurulur; sunucuya hiçbir şey yazılmaz.
  let urun = '';
  await page.route('**/api/plan/planlama-kaynagi*', async (r) => {
    const c = await r.fetch();
    const j = await c.json() as Kaynak;
    const rev = j.routeRevs.find((x) => x.data.steps.length > 0 && j.items.some((m) => m.id === x.itemId && m.aktif && m.type === 'mamul'));
    if (rev === undefined) { await r.fulfill({ response: c }); return; }
    urun = rev.itemId;
    const s = rev.data.steps[0];
    const steps = [{ ...s, id: 's1', seq: 10, opNo: 10 },
      { ...s, id: 's2', seq: 20, opNo: 20, ins: [], stationId: null, machineId: null, fason: true, fasonId: null, terminGun: null, setup: null, proc: null }];
    await r.fulfill({ response: c, json: { ...j, routeRevs: [...j.routeRevs.filter((x) => x.itemId !== rev.itemId), { ...rev, status: 'taslak', data: { ...rev.data, steps } }] } });
  });
  await ac('/recete-rota/schema');
  await expect.poll(() => urun, { timeout: 30_000 }).not.toBe('');
  await ac(`/recete-rota/schema?urun=${urun}`);
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  for (const sekme of [/^Akış/, /^Malzeme/]) for (const [alan, kutu] of [['firma', 'Fason firma'], ['termin', 'Termin (gün)']] as const) {
    await sema.getByRole('button', { name: /^OP 10 / }).first().click();
    await sema.getByRole('tab', { name: sekme }).click();
    await sema.getByRole('button', { name: 'Paneli kapat' }).click();
    await sema.locator(`.tc-rr1-hk [data-alan="${alan}"]`).click();
    await expect(sema.getByLabel(kutu, { exact: true })).toBeFocused();
    await expect(sema.getByLabel(kutu, { exact: true })).toBeInViewport();
    await sema.getByRole('button', { name: 'Paneli kapat' }).click();
  }
});
