import { expect, test, yazi130 } from './ortak.ts';

// Telefonda günlük işi durduran üç kusur: asılı duran Kabul et düğmesi alanları örtüyordu, çerçeveli sayfada üst çubuk iki satırdı, ekran klavyesi sabit düğmenin üstüne açılıyordu.

test('çalışma alanı ekran klavyesi açılınca küçülür (Android Chrome)', async ({ page, ac }) => {
  await ac('/stok');
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /interactive-widget=resizes-content/);
});

for (const yazi of [false, true]) {
  test(`telefonda çerçeveli sayfada adı düğmelerle aynı satırdadır${yazi ? ', %130 yazıda da kesilmez' : ''}; Tam ekran Hesap menüsünden açılır, üst çubuktan kapanır`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
    if (yazi) await yazi130(page);
    await ac('/malzemeler');
    const baslik = page.locator('h1.tc-kabuk-baslik');
    await expect(baslik).toHaveText('Malzeme Kataloğu');
    await expect(page.getByRole('banner').getByRole('button', { name: 'Tam ekran' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Hesap' }).click();
    await page.getByRole('menuitem', { name: 'Tam ekran' }).click();
    const cik = page.getByRole('banner').getByRole('button', { name: 'Tam ekrandan çık' });
    await expect(cik).toBeInViewport();
    // Telefonda Esc yoktur, çıkış yalnız bu simgedir: lacivert çubukta öteki simgelerle aynı açık renktedir.
    const renk = (d: typeof cik) => d.evaluate((e) => getComputedStyle(e).color);
    expect(await renk(cik)).toBe(await renk(page.locator('.tc-kabuk-ust .tc-arama-dugme')));
    await expect(page.locator('.tc-kabuk-alt')).toBeHidden();
    // Tam ekranda üst çubuk tek satır boyundadır; altıncı simge gelince satır kırılıp içeriğin üstüne binmemelidir.
    const alt = await page.locator('.tc-kabuk-ust').evaluate((u) => Math.max(...[...u.querySelectorAll('button')].map((b) => b.getBoundingClientRect().bottom)) - u.getBoundingClientRect().bottom);
    expect(alt).toBeLessThanOrEqual(0);
    await cik.click();
    await expect(page.locator('.tc-kabuk-alt')).toBeVisible();
  });
}

test.describe('depocu', () => {
  test.use({ hesap: 'ornek.depo' });

  test('mal kabul penceresinde Kabul et dipte dolu şerittedir; son alan şeridin altında kalmaz', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
    await ac('/stok');
    await page.getByRole('button', { name: 'Mal kabul', exact: true }).first().click();
    const govde = page.getByRole('dialog', { name: 'Mal kabul', exact: true }).locator('form');
    await expect(govde.getByRole('complementary', { name: 'Özet' }).getByRole('button', { name: /^Kabul et/ })).toBeVisible();
    await expect(async () => {
      const o = await govde.evaluate((g) => {
        const ana = g.querySelector('.tc-ozf-ana')!, k = g.querySelector('.tc-ozf-ozet')!;
        ana.scrollTop = ana.scrollHeight;
        const r = k.getBoundingClientRect();
        const alanlar = [...g.querySelectorAll('input, select, textarea, button')].filter((e) => !k.contains(e) && e.getClientRects().length > 0);
        return { sol: r.left, sag: innerWidth - r.right, alt: innerHeight - r.bottom, zemin: getComputedStyle(k).backgroundColor, ust: r.top, son: Math.max(...alanlar.map((e) => e.getBoundingClientRect().bottom)) };
      });
      expect(o).toMatchObject({ sol: 0, sag: 0, alt: 0 });
      expect(o.zemin).not.toBe('rgba(0, 0, 0, 0)');
      expect(o.son).toBeLessThanOrEqual(o.ust);
    }).toPass({ timeout: 10_000 });
  });
});
