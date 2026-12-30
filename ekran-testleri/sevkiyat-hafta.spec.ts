import type { Page } from '@playwright/test';
import type { HaftaCevabi, HaftaOgesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { expect, masaustuDesteksiz, tasmaOlc, test } from './ortak.ts';

// Hafta sayfası haftayla açılır (4316): yedi gün, her günde Gidecek/Gelecek sayısı, plan durumu ve kartlar; gün başlığı günün planını açar.
// 899 px ve altında aynı günler alt alta açılır kapanır listedir; bugün açık gelir.
// Hafta ağ katmanında uydurmadır (page.route, ORN- veri); veritabanına yazılmaz. Bugün haftanın çarşambasıdır.
test.use({ hesap: 'ornek.yonetici' });

const gun = (bas: string, n: number): string => {
  const t = new Date(`${bas}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const oge = (g: string, n: number, ek: Partial<HaftaOgesi> = {}): HaftaOgesi => ({
  anahtar: `k:${n}`, kalemId: n, isId: n, gun: g, yon: 'gidis', kaynak: null, durum: 'planda', tasima: 'biz',
  firmaAd: 'ORN Firma', parca: `ORN-P${n}`, adet: '5', birim: 'adet', belge: null, istenenTarih: null, gecikti: false, ...ek,
});
function hafta(bas: string): HaftaCevabi {
  return {
    baslangic: bas, bugun: gun(bas, 2),
    gunler: Array.from({ length: 7 }, (_, i) => ({ tarih: gun(bas, i), plan: i === 2 ? 'taslak' : 'yok', aracSayisi: i === 2 ? 1 : 0 })),
    ogeler: [oge(gun(bas, 2), 1), oge(gun(bas, 2), 2, { yon: 'gelis', durum: 'yolda' }), oge(gun(bas, 3), 3, { yon: 'gelis' }), oge(gun(bas, 4), 4, { durum: 'plana-alinacak' })],
  };
}
async function ac(page: Page, git: (yol: string) => Promise<void>): Promise<string[]> {
  const istenen: string[] = [];
  await page.route('**/api/sevkiyat/hafta?*', (r) => {
    const bas = new URL(r.request().url()).searchParams.get('baslangic') ?? '';
    istenen.push(bas);
    return r.fulfill({ json: hafta(bas) });
  });
  await git('/sevkiyat/hafta');
  return istenen;
}

test.describe('Sevkiyat · Hafta', () => {
  test('hafta açılır: yedi gün, sayılar, plan durumu ve kartlar; yatay taşma yok', async ({ page, ac: git, ag }) => {
    const istenen = await ac(page, git);
    const pano = page.getByRole('region', { name: 'Haftalık sevk planı' });
    await expect(pano.locator('.tc-hf-sutun')).toHaveCount(7, { timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Hafta', exact: true, pressed: true })).toBeVisible();
    const car = pano.locator('.tc-hf-sutun').nth(2);
    await expect(car.locator('.tc-hf-gun-sayi [title="Gidecek"]')).toHaveText('1');
    await expect(car.locator('.tc-hf-gun-sayi [title="Gelecek"]')).toHaveText('1');
    await expect(car).toContainText('Bugün');
    await expect(car).toContainText('Taslak · 1 araç');
    await expect(pano.locator('.tc-hf-sutun').nth(4).locator('.tc-hf-kart')).toHaveCount(0);
    await expect(pano).toContainText('Plana alınacak 1');
    // Geniş ekranda kartlar gün sütununda, dar ekranda (899 ve altı) açık gelen bugünün listesinde görünür.
    const genis = (page.viewportSize()?.width ?? 1280) >= 900;
    const bugunYeri = genis ? car : pano.locator('.tc-hf-gun').nth(2);
    await expect(bugunYeri.locator('.tc-hf-kart').filter({ hasText: 'ORN-P1' })).toBeVisible();
    await expect(bugunYeri.locator('.tc-hf-bolum[data-yon="gelis"] .tc-hf-kart')).toContainText('Yolda');
    await expect(pano.locator(genis ? '.tc-hf-gunler' : '.tc-hf-pano')).toBeHidden();
    expect(istenen[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('gün başlığına basınca o günün planı açılır; Hafta düğmesi geri getirir', async ({ page, ac: git }) => {
    const istenen = await ac(page, git);
    const pano = page.getByRole('region', { name: 'Haftalık sevk planı' });
    await expect(pano.locator('.tc-hf-sutun')).toHaveCount(7, { timeout: 20_000 });
    const per = gun(istenen[0]!, 3);
    if ((page.viewportSize()?.width ?? 1280) >= 900) await pano.locator('.tc-hf-sutun').nth(3).locator('.tc-hf-gun-baslik').click();
    else {
      const per = pano.locator('.tc-hf-gun').nth(3);
      await per.locator('summary').click();
      await per.getByRole('button', { name: 'Günün planı' }).click();
    }
    await expect(page).toHaveURL(new RegExp(`tarih=${per}`));
    await expect(page.getByRole('button', { name: 'Gün', exact: true, pressed: true })).toBeVisible();
    await expect(pano).toHaveCount(0);
    await page.getByRole('button', { name: 'Hafta', exact: true, pressed: false }).click();
    await expect(page.getByRole('region', { name: 'Haftalık sevk planı' }).locator('.tc-hf-sutun')).toHaveCount(7);
    await expect(page.getByRole('region', { name: 'Haftalık sevk planı' }).locator('.tc-hf-gun-sayi').first()).toBeAttached();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('sonraki hafta bir hafta ileri gider', async ({ page, ac: git }) => {
    const istenen = await ac(page, git);
    await expect(page.locator('.tc-hf-sutun')).toHaveCount(7, { timeout: 20_000 });
    await page.getByRole('button', { name: 'Sonraki hafta' }).click();
    await expect.poll(() => istenen.includes(gun(istenen[0]!, 7))).toBe(true);
    await expect(page.getByRole('button', { name: 'Bu hafta' })).toBeEnabled();
  });

  test('Güne al: şeritteki kalem seçilip bir güne alınır (tek komut)', async ({ page, ac: git }) => {
    const govdeler: unknown[] = [];
    await page.route('**/api/sevkiyat/tum-isler/plana-al', (r) => { govdeler.push(r.request().postDataJSON()); return r.fulfill({ json: { isIdleri: [41], noktasiz: [] } }); });
    const istenen = await ac(page, git);
    const serit = page.getByRole('group', { name: 'Plana alınacak' });
    await expect(serit.locator('.tc-hf-kart')).toHaveCount(1, { timeout: 20_000 });
    await serit.getByRole('checkbox', { name: 'ORN-P4 seç' }).check();
    await serit.getByRole('button', { name: 'Seçilenleri güne al' }).click();
    const menu = page.getByRole('menu', { name: 'Seçilenleri güne al' });
    await expect(menu).toBeVisible();
    // Menü üst çubuğun altında kalır (Arayüz tur 1, madde 2).
    const kutu = await menu.boundingBox();
    expect(kutu?.y ?? 0).toBeGreaterThan(56);
    await menu.getByRole('menuitem', { name: /^Per / }).click();
    await expect.poll(() => govdeler.length).toBe(1);
    expect(govdeler[0]).toEqual({ anahtarlar: ['k:4'], tarih: gun(istenen[0]!, 3), erkenGerekce: null });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
  test('Taşı: havuzdaki iş başka güne geçer (genişte sürükle-bırak, darda kartın menüsü)', async ({ page, ac: git }) => {
    const yazilan: { yol: string; govde: { tarih: string; surum: number } }[] = [];
    await page.route('**/api/sevkiyat/planlar/*', (r) => r.fulfill({ json: { isler: [{
      id: 3, tarih: new URL(r.request().url()).pathname.split('/').pop(), tur: 'alim', alisNoktasiId: 2, birakisNoktasiId: null, agirlikKilogram: '0', paletSayisi: 1,
      durakSuresiDakika: null, alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: 'ORN', sabitAracId: null,
      istenenTarih: null, durum: 'havuzda', yapilamadiSayisi: 0, sonNot: null, surum: 5,
    }] } }));
    await page.route('**/api/sevkiyat/isler/3/guncelle', (r) => {
      const govde = r.request().postDataJSON() as { tarih: string; surum: number };
      yazilan.push({ yol: new URL(r.request().url()).pathname, govde });
      return r.fulfill({ json: { is: { id: 3, tarih: govde.tarih, surum: 6 } } });
    });
    const istenen = await ac(page, git);
    const pano = page.getByRole('region', { name: 'Haftalık sevk planı' });
    await expect(pano.locator('.tc-hf-sutun')).toHaveCount(7, { timeout: 20_000 });
    const genis = (page.viewportSize()?.width ?? 1280) >= 900;
    if (genis) {
      const kart = pano.locator('.tc-hf-sutun').nth(3).locator('.tc-hf-kart').filter({ hasText: 'ORN-P3' });
      await kart.dragTo(pano.locator('.tc-hf-sutun').nth(4));
    } else {
      const per = pano.locator('.tc-hf-gun').nth(3);
      await per.locator('summary').click();
      await per.getByRole('button', { name: 'ORN-P3: başka güne taşı' }).click();
      await page.getByRole('menu', { name: 'ORN-P3: başka güne taşı' }).getByRole('menuitem', { name: /^Cum / }).click();
    }
    await expect.poll(() => yazilan.length).toBe(1);
    expect(yazilan[0]).toMatchObject({ yol: '/api/sevkiyat/isler/3/guncelle', govde: { tarih: gun(istenen[0]!, 4), surum: 5 } });
    await expect(page.getByText(/ORN-P3 Cum .* gününe taşındı/)).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  // 5467: gün satırları sayfanın sonuna kadar iner ama sayfa kaymaz; şeride boş yer kalmaz. Kur satırı sayfayı kısaltır, ağda sabitlenir.
  // 820'de satırın ortası şeridin sağında kalır; örtülen yalnız günün adıdır. 1040'ta son satırın yalnız alt kenarı örtülür.
  for (const [en, boy] of [[768, 1024], [820, 988], [768, 1040]] as const) {
    test(`${String(en)}x${String(boy)}: sayfa kaymasa da her gün satırı widget şeridinin altından çıkarılabilir`, async ({ page, ac: git }, bilgi) => {
      test.skip(bilgi.project.name !== 'g768', 'gün listesi ile şerit yalnız 768 genişlikte bir arada');
      await page.setViewportSize({ width: en, height: boy });
      await masaustuDesteksiz(page);
      await page.route('**/api/finans/oran-ozeti', (r) => r.fulfill({ json: { bugun: '2026-01-07', kurlar: [], faizler: [], sonGiris: null } }));
      await ac(page, git);
      const satirlar = page.locator('.tc-hf-gun > summary');
      await expect(satirlar).toHaveCount(7, { timeout: 20_000 });
      await expect(page.getByText('Bugünün kuru girilmedi')).toBeVisible();
      const serit = page.getByRole('region', { name: 'Widget şeridi' });
      await expect(serit).toBeVisible();
      const ust = () => serit.evaluate((s) => Math.round(s.getBoundingClientRect().top));
      const main = page.locator('main.tc-kabuk-icerik');
      // Listenin ortasına çıkmaz, sayfanın altında kalır.
      await expect.poll(ust).toBeGreaterThan((page.viewportSize()?.height ?? 0) - 80);
      await expect(main).toHaveAttribute('data-widget-altligi');
      await main.evaluate((m) => { m.scrollTo(0, m.scrollHeight); });
      const altta = () => satirlar.evaluateAll((l) => l.filter((d) => {
        const r = d.getBoundingClientRect(), s = document.querySelector('.tc-wg-serit')?.getBoundingClientRect();
        return s !== undefined && r.left < s.right && r.right > s.left && r.top < s.bottom && r.bottom > s.top;
      }).map((d) => d.textContent));
      await expect.poll(altta).toEqual([]);
      // Yer aranırken eklenen boşluk kalkar; kaydırırken aranmaz, yoksa süren kaydırma kesilir.
      const arama = await main.evaluateHandle((m) => {
        const sayac = { n: 0 };
        new MutationObserver((l) => { sayac.n += l.filter((k) => k.oldValue === null).length; }).observe(m, { attributeFilter: ['data-widget-altligi'], attributeOldValue: true });
        return sayac;
      });
      // Sayfa yüklenirken gelen veri de aratır; içeriğin değişmediği bir aralık yakalanınca kaydırma aratmamış olmalı.
      await expect(async () => {
        const once = await arama.evaluate((s) => s.n);
        await main.evaluate((m) => { m.scrollTop += m.scrollTop > 40 ? -4 : 4; });
        await page.waitForTimeout(700);
        expect(await arama.evaluate((s) => s.n)).toBe(once);
      }).toPass({ timeout: 15_000 });
      // Kaydırılmış sayfanın içi değişince yer yeniden aranır; sayfa başa atmaz, şerit yerinde kalır.
      const hal = async () => [await ust(), await main.evaluate((m) => Math.round(m.scrollTop))];
      const once = await hal();
      expect(once[1]).toBeGreaterThan(0);
      const aranan = await arama.evaluate((s) => s.n);
      await main.evaluate((m) => { m.append(document.createElement('i')); });
      await expect.poll(() => arama.evaluate((s) => s.n)).toBeGreaterThan(aranan);
      await page.waitForTimeout(600);
      expect(await hal()).toEqual(once);
      expect(await altta()).toEqual([]);
      for (let i = 3; i < 7; i++) await satirlar.nth(i).click({ position: { x: 40, y: 20 } });
      await expect(page.locator('.tc-hf-gun[open]')).toHaveCount(5);
    });
  }

  test('gün satırı açılıp sayfa uzayınca şerit payı kaydırmayı beklemeden eklenir', async ({ page, ac: git }, bilgi) => {
    test.skip(bilgi.project.name !== 'g768', 'gün listesi ile şerit yalnız 768 genişlikte bir arada');
    // Bu boyda kapalı satırların altında şeride yer vardır; pay ancak satır açılınca gerekir.
    await page.setViewportSize({ width: 800, height: 1064 });
    await masaustuDesteksiz(page);
    await page.route('**/api/finans/oran-ozeti', (r) => r.fulfill({ json: { bugun: '2026-01-07', kurlar: [], faizler: [], sonGiris: null } }));
    await ac(page, git);
    const satirlar = page.locator('.tc-hf-gun > summary');
    await expect(satirlar).toHaveCount(7, { timeout: 20_000 });
    await expect(page.getByText('Bugünün kuru girilmedi')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Widget şeridi' })).toBeVisible();
    const main = page.locator('main.tc-kabuk-icerik');
    await page.waitForTimeout(600);
    await expect(main).not.toHaveAttribute('data-widget-altligi');
    await satirlar.nth(3).click({ position: { x: 40, y: 20 } });
    await expect(main).toHaveAttribute('data-widget-altligi');
  });
});
