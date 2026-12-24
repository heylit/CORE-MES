import { expect, test, yazi130 } from './ortak.ts';

// 4910: telefonda %130 yazıda alt menünün iki satırlı adları kesiliyor ve simgenin üstüne biniyordu; katalogda "stok takibinde değil" kodun üstüne biniyordu.
for (const buyuk of [false, true]) {
  const ad = buyuk ? '%130' : '%100';
  for (const hesap of ['ornek.operator1', 'ornek.yonetici'] as const) {
    test.describe(`${ad} ${hesap}`, () => {
      test.use({ hesap });
      test('alt menüde adlar kesilmez, simgeye ve komşusuna binmez', async ({ page, ac }, bilgi) => {
        test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
        if (buyuk) await yazi130(page);
        await ac('/malzemeler');
        const kutular = page.locator('.tc-kabuk-alt > .tc-kabuk-bag');
        await expect(kutular.first()).toBeVisible();
        const kusur = await kutular.evaluateAll((bs) => bs.flatMap((b) => {
          const m = b.querySelector<HTMLElement>('.tc-kabuk-bag-metin')!;
          const s = b.querySelector('.tc-simge')!.getBoundingClientRect();
          const aralik = document.createRange(); aralik.selectNodeContents(m);
          const y = [...aralik.getClientRects()];
          const k = b.getBoundingClientRect();
          const o = { ad: m.textContent, simge: Math.min(...y.map((r) => r.top)) < s.bottom - 1, alt: Math.max(...y.map((r) => r.bottom)) > innerHeight + 1,
            kesik: m.scrollHeight > m.clientHeight + 1, yan: Math.min(...y.map((r) => r.left)) < k.left - 1 || Math.max(...y.map((r) => r.right)) > k.right + 1 };
          return o.simge || o.alt || o.kesik || o.yan ? [o] : [];
        }));
        await page.screenshot({ path: bilgi.outputPath('alt-menu.png') });
        expect(kusur).toEqual([]);
      });
    });
  }
  test(`${ad} katalog kartında stok yazısı malzeme kodunun üstüne binmez`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
    if (buyuk) await yazi130(page);
    await ac('/malzemeler');
    const satir = page.getByRole('row').filter({ hasText: 'stok takibinde değil' }).first();
    await satir.scrollIntoViewIfNeeded();
    const [kod, stok] = await Promise.all(['.tc-tk-kod', 'td[data-sutun="stok"]'].map((sec) => satir.locator(sec).evaluate((e) => {
      const r = document.createRange(); r.selectNodeContents(e);
      const k = [...r.getClientRects()].filter((x) => x.width > 0);
      return { sag: Math.max(...k.map((x) => x.right)), sol: Math.min(...k.map((x) => x.left)), ust: Math.min(...k.map((x) => x.top)), alt: Math.max(...k.map((x) => x.bottom)) };
    })));
    await page.screenshot({ path: bilgi.outputPath('katalog.png') });
    expect(stok!.sol >= kod!.sag || stok!.ust >= kod!.alt - 1, JSON.stringify({ kod, stok })).toBe(true);
  });
}
