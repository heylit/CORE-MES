import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 5267: dokunmatikte sütun genişliği tutamağı geniştir; başlıktaki sıralama düğmesinin üstünü örtmemeli, kendisi de tutulabilir kalmalıdır.
test.use({ hesap: 'ornek.yonetici', hasTouch: true, isMobile: true });

const KATALOG = [1, 2].map((n) => ({
  id: `00000000-0000-4000-8000-00000052670${String(n)}`, kod: `ORN-52670${String(n)}`, ad: `Örnek malzeme ${String(n)}`, kategori: 'Hammadde', birim: 'kg',
  ozellik: '', notlar: '', takmaAdlari: [], malzemeNo: 52670 + n, surum: 1, olusturma: '2026-12-01T08:00:00.000Z',
}));

const basliklar = (page: Page) => page.locator('thead th:has(> .tc-tablo-genislik):has(.tc-tablo-sirala)').evaluateAll((l) => l.map((th) => {
  const orta = (e: Element, x: number): Element | null => { const k = e.getBoundingClientRect(); return document.elementFromPoint(x, k.top + k.height / 2); };
  const dugme = th.querySelector('.tc-tablo-sirala')!, tutamak = th.querySelector('.tc-tablo-genislik')!;
  dugme.scrollIntoView({ block: 'center', inline: 'center' });
  const d = dugme.getBoundingClientRect();
  let ortulen = 0, tutulan = 0;
  for (let x = Math.ceil(d.left) + 1; x < d.right - 1; x += 1) if (orta(dugme, x)?.closest('.tc-tablo-genislik') === tutamak) ortulen += 1;
  // Yapışık ilk ya da son sütun tutamağı örtebilir; kaydırmanın en açık yeri sayılır.
  for (const yer of ['center', 'start', 'end'] as const) {
    tutamak.scrollIntoView({ block: 'center', inline: yer });
    const t = tutamak.getBoundingClientRect();
    let acik = 0;
    for (let x = Math.ceil(t.left); x < t.right; x += 1) if (orta(tutamak, x)?.closest('.tc-tablo-genislik') === tutamak) acik += 1;
    tutulan = Math.max(tutulan, acik);
  }
  return { ad: th.getAttribute('aria-label'), ortulen, tutulan };
}));

test('Satın alma malzemeleri: kısa ve sağa yaslı "Alım" başlığının ortasına dokununca sıralar', async ({ page, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'telefonda bu liste kart olur');
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilisCevabi.parse({
    kullanici: { id: 1, ad: 'Örnek Yönetici' }, talepler: TALEPLER, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: KATALOG, ayarlar: AYARLAR,
  }) }));
  await ac('/satin-alma/malzemeler');
  const alim = page.getByRole('columnheader', { name: 'Alım', exact: true });
  await expect(alim).toBeVisible({ timeout: 15_000 });
  const once = await alim.getAttribute('aria-sort');
  await alim.locator('.tc-tablo-sirala').tap();
  await expect(alim).not.toHaveAttribute('aria-sort', once!);
});

for (const yol of ['/satin-alma/talepler', '/uretim-emirleri', '/stok/malzemeler', '/stok', '/malzemeler']) {
  test(`${yol}: tutamak hiçbir sıralama düğmesini örtmez, tutulacak yeri kalır`, async ({ page, ac }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 768, 'telefonda bu listeler kart olur');
    await ac(yol);
    await expect(page.locator('thead .tc-tablo-genislik').first()).toBeAttached({ timeout: 15_000 });
    await expect.poll(async () => (await basliklar(page)).length).toBeGreaterThan(0);
    const olculen = await basliklar(page);
    expect(olculen.filter((b) => b.ortulen > 0), 'örtülen düğme').toEqual([]);
    expect(olculen.filter((b) => b.tutulan < 6), 'tutulamayan sütun').toEqual([]);
  });
}

const surukle = async (page: Page, arac: 'fare' | 'parmak', x: number, y: number, fark: number) => {
  if (arac === 'fare') {
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + fark, y, { steps: 5 }); await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const gonder = (type: 'touchStart' | 'touchMove' | 'touchEnd', konum?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: konum === undefined ? [] : [{ x: konum, y }] });
  await gonder('touchStart', x);
  for (const pay of [0.25, 0.5, 0.75, 1]) await gonder('touchMove', x + fark * pay);
  await gonder('touchEnd');
};

for (const arac of ['fare', 'parmak'] as const) {
  for (const ad of ['Planlanan başlangıç', 'Emir adedi']) {
    test(`Üretim emirleri: başlık yazısından dar "${ad}" sütunu yeniden genişler (${arac})`, async ({ page, ac }) => {
      test.skip((page.viewportSize()?.width ?? 0) < 768, 'telefonda bu liste kart olur');
      await ac('/uretim-emirleri');
      const sutun = page.getByRole('columnheader', { name: ad, exact: true });
      const tutamak = sutun.locator('.tc-tablo-genislik');
      await expect(tutamak).toBeAttached({ timeout: 15_000 });
      const en = async () => (await sutun.boundingBox())!.width;
      const cek = async (fark: number) => {
        await tutamak.evaluate((e) => { e.scrollIntoView({ block: 'center', inline: 'end' }); });
        const k = (await tutamak.boundingBox())!;
        // Çizginin durduğu kenardan tutulur; insan da oradan tutar.
        await surukle(page, arac, k.x + k.width - 5, k.y + k.height / 2, fark);
      };
      await cek(64 - await en());
      await expect.poll(en).toBeLessThan(70);
      await cek(40);
      await expect.poll(en).toBeGreaterThan(100);
    });
  }
}
