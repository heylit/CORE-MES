import type { Page } from '@playwright/test';
import { expect, test, yazi130 } from './ortak.ts';
import { tasmaOlc } from './tasma.ts';

// 5359: İstasyonlar sayfaları tek tablo kalıbında. Hiçbir adım yazmaz: hücreler açılır, değer değiştirilmez.
test.use({ hesap: 'ornek.yonetici' });

const YOLLAR = [
  '/istasyonlar', '/istasyonlar?suzgec=makine', '/istasyonlar/personel', '/istasyonlar/yetkinlik', '/istasyonlar/yetkinlik?sekme=makine', '/istasyonlar/yetkinlik?sekme=liste',
  '/istasyonlar/operasyon-tipleri',
] as const;

const tasmaz = async (page: Page, ne: string): Promise<void> => {
  const o = await tasmaOlc(page);
  expect([o.belgeFazla, o.anaFazla], ne).toEqual([0, 0]);
};

for (const yol of YOLLAR) {
  test(`düzenleme açıkken sayfa taşmaz, her alan ekrandadır ve adı vardır: ${yol}`, async ({ page, ac, ag }) => {
    await ac(yol);
    await expect(page.locator('tr[data-satir]').first()).toBeVisible();
    await tasmaz(page, 'okurken');
    // Telefonda düzenleme tablo seçeneklerindedir.
    const dugme = page.getByRole('button', { name: 'Düzenle', exact: true });
    if (await dugme.count() > 0) await dugme.click();
    else {
      await page.locator('summary[aria-label="Tablo seçenekleri"]').click();
      await page.getByRole('button', { name: 'Hücrelerde düzenle' }).click();
    }
    await expect(page.getByRole('button', { name: 'Bitti' })).toBeVisible();
    const hucreler = page.locator('tr[data-satir] td button');
    await expect(hucreler.first()).toBeVisible();
    expect(await hucreler.evaluateAll((l) => l.filter((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === '').length), 'adsız düğme').toBe(0);
    expect(await hucreler.evaluateAll((l) => l.filter((b) => !b.checkVisibility()).map((b) => b.getAttribute('aria-label'))), 'ekranda olmayan alan').toEqual([]);
    await tasmaz(page, 'düzenlerken');
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
}

// Telefon kartı taşanı kestiği için ezilen kutu taşma ölçüsünde görünmez; kutunun kendisi ölçülür.
for (const yazi of [100, 130] as const) {
  for (const sekme of ['', '?sekme=makine'] as const) {
    test(`uzun adlı istasyonda yetkinlik kutusu ezilmez ve kartın içindedir: yazı %${String(yazi)} ${sekme}`, async ({ page, ac, ag }) => {
      if (yazi === 130) await yazi130(page);
      for (const [yol, alan] of [['**/api/istasyonlar?*', 'istasyonlar'], ['**/api/makineler?*', 'makineler']] as const) {
        await page.route(yol, async (r) => {
          const cevap = await r.fetch();
          const govde = await cevap.json() as Record<string, { ad: string }[]>;
          await r.fulfill({ response: cevap, json: { ...govde, [alan]: govde[alan]?.map((x, sira) => ({ ...x, ad: `CNC Dik İşleme Merkezi ${String(sira + 1)}` })) } });
        });
      }
      await page.route('**/api/kisi-yetkinlikleri', async (r) => {
        const cevap = await r.fetch();
        const govde = await cevap.json() as { yetkinlikler: { ayrintilar: object[] }[] };
        await r.fulfill({ response: cevap, json: { ...govde, yetkinlikler: govde.yetkinlikler.map((y) => ({ ...y, ayrintilar: y.ayrintilar.map((a, sira) => (sira === 0 ? { ...a, gecerli: false, gecerlilikBitis: '2020-01-31' } : a)) })) } });
      });
      await ac(`/istasyonlar/yetkinlik${sekme}`);
      await expect(page.locator('tr[data-satir]').first()).toBeVisible();
      const dugme = page.getByRole('button', { name: 'Düzenle', exact: true });
      if (await dugme.count() > 0) await dugme.click();
      else {
        await page.locator('summary[aria-label="Tablo seçenekleri"]').click();
        await page.getByRole('button', { name: 'Hücrelerde düzenle' }).click();
      }
      const kutular = page.locator('tr[data-satir] td[data-sutun] button');
      await expect(kutular.first()).toBeVisible();
      await expect(page.locator('[data-sutun]').filter({ hasText: 'CNC Dik İşleme Merkezi 1' }).or(page.locator('[data-baslik^="CNC Dik İşleme Merkezi 1"]')).first()).toBeAttached();
      expect(await kutular.evaluateAll((l) => l.flatMap((b) => {
        const k = b.getBoundingClientRect();
        const satir = b.closest('tr')?.getBoundingClientRect();
        return satir !== undefined && k.width >= 44 && k.left >= satir.left && k.right <= satir.right + 0.5 ? [] : [`${b.getAttribute('aria-label') ?? ''}: ${String(Math.round(k.width))}`];
      }))).toEqual([]);
      await tasmaz(page, 'düzenlerken');
      expect(ag.yazmalar).toEqual([]);
    });
  }
}

test('adresle açılan süzgeç telefonda da ekrandadır', async ({ page, ac }) => {
  await ac('/istasyonlar?suzgec=girilmemis');
  const secili = page.getByRole('group', { name: 'Süzgeç' }).getByRole('button', { pressed: true });
  await expect(secili).toHaveText(/^Durumu girilmemiş/);
  await expect(secili).toBeInViewport({ ratio: 0.9 });
});

test('eski adresten gelince Geri önceki sayfaya döner', async ({ page, ac }) => {
  await ac('/profil');
  await page.evaluate(() => { history.pushState({ idx: 1 }, '', '/istasyonlar/makineler?ara=ORN'); dispatchEvent(new PopStateEvent('popstate', { state: { idx: 1 } })); });
  await expect(page).toHaveURL(/\/istasyonlar\?/);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ suzgec: 'makine', ara: 'ORN' });
  await page.goBack();
  await expect(page).toHaveURL(/\/profil$/);
});
