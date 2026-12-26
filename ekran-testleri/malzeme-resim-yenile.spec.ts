import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 4365: STEP'ten üretilen malzeme resmi okunur görünür (orta ton gövde, yandan ışık, kenar çizgisi, dolu kadraj); eski kareler elle
// "Resmi yenile" ile yeniden üretilir. Model test içinde üretilen sentetik STL'dir (iki kutudan köşebent); depoda çizim dosyası yok.
interface KatalogSatiri { no: number; kimlik: string; kayit: { tur?: string } | null }

type Nokta = readonly [number, number, number];
function kutu([x0, y0, z0]: Nokta, [x1, y1, z1]: Nokta): string[] {
  const p = (x: number, y: number, z: number) => `${x} ${y} ${z}`;
  const yuzler: [string, string, string, string][] = [
    [p(x0, y0, z0), p(x1, y0, z0), p(x1, y1, z0), p(x0, y1, z0)], [p(x0, y0, z1), p(x0, y1, z1), p(x1, y1, z1), p(x1, y0, z1)],
    [p(x0, y0, z0), p(x0, y0, z1), p(x1, y0, z1), p(x1, y0, z0)], [p(x0, y1, z0), p(x1, y1, z0), p(x1, y1, z1), p(x0, y1, z1)],
    [p(x0, y0, z0), p(x0, y1, z0), p(x0, y1, z1), p(x0, y0, z1)], [p(x1, y0, z0), p(x1, y0, z1), p(x1, y1, z1), p(x1, y1, z0)],
  ];
  // Normal "0 0 0" yazılır; okuyucu normali yüzeyden hesaplar (model.ts).
  return yuzler.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]].map((u) => `facet normal 0 0 0\nouter loop\n${u.map((v) => `vertex ${v}`).join('\n')}\nendloop\nendfacet`));
}
const koseBent = (): Buffer => Buffer.from(['solid orn', ...kutu([0, 0, 0], [80, 50, 8]), ...kutu([0, 0, 8], [8, 50, 60]), 'endsolid orn'].join('\n'));

async function yarimamulKarti(page: Page): Promise<KatalogSatiri> {
  const liste = await (await page.request.get(`${ADRES}/api/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=500`)).json() as { satirlar: KatalogSatiri[] };
  const kart = liste.satirlar.find((k) => k.kayit?.tur === 'yarimamul');
  test.skip(kart === undefined, 'örnek veride yarı mamul kartı yok');
  return kart!;
}

const dosyaBolgesi = (page: Page): Locator => page.getByRole('region', { name: 'Resim, PDF ve 3B model' });

// Modeli yükler, yayınlar ve küçük resminin üretilmesini bekler; "Resmi yenile" düğmesini döner.
async function modelYukle(page: Page, ad: string): Promise<Locator> {
  const bolge = dosyaBolgesi(page);
  await bolge.scrollIntoViewIfNeeded();
  await bolge.getByRole('button', { name: 'Dosya ekle' }).click();
  const p = page.getByRole('dialog');
  await p.getByLabel('Tür').selectOption('3b-model');
  await p.locator('input[type=file]').setInputFiles({ name: 'ORN-4365-kosebent.stl', mimeType: 'model/stl', buffer: koseBent() });
  await p.getByLabel('Belge adı').fill(ad);
  await p.getByRole('button', { name: 'Yükle' }).click();
  await expect(p).toBeHidden({ timeout: 60_000 });
  const yayinla = bolge.getByRole('button', { name: `${ad} yayınla` });
  if (await yayinla.isVisible().catch(() => false)) await yayinla.click();
  const yenile = bolge.getByRole('button', { name: `${ad} için küçük resmi yeniden üret` });
  const uret = bolge.getByRole('button', { name: `${ad} için küçük resim üret` });
  await expect(yenile.or(uret)).toBeVisible({ timeout: 90_000 });
  if (await uret.isVisible()) await uret.click();
  await expect(yenile).toBeVisible({ timeout: 90_000 });
  return yenile;
}

test.describe('4365 malzeme resmi', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('3B model yüklenince resim üretilir; "Resmi yenile" kareleri yeniden üretir; taşma yok', async ({ page, ac, ag }, bilgi) => {
    test.setTimeout(180_000);
    await ac('/malzemeler');
    const kart = await yarimamulKarti(page);
    await ac(`/malzemeler/kart/${kart.kimlik}?sekme=dosyalar`);
    const bolge = dosyaBolgesi(page);
    const yenile = await modelYukle(page, `ORN-4365 kosebent ${randomUUID().slice(0, 6)}`);
    const kareler: string[] = [];
    page.on('response', (c) => { if (c.url().includes('/api/cizimler/kucuk-resim/') && c.status() === 200) kareler.push(c.url()); });
    const yazilar = ag.yazmalar.length;
    await yenile.click();
    await expect(page.getByText('Küçük resim yeniden üretildi.')).toBeVisible({ timeout: 90_000 });
    expect(ag.yazmalar.slice(yazilar).some((y) => /\/belgeler\/\d+\/revizyonlar\/\d+\/onizleme$/.test(y))).toBe(true);
    // Yenilenen kare yeniden istenir (aynı adres tarayıcıda eski kareyi gösterirdi).
    await expect.poll(() => kareler.some((a) => a.includes('?yenileme='))).toBe(true);
    await bolge.scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await bolge.screenshot({ path: bilgi.outputPath('resim-yenile.png') });
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('4365 malzeme resmi yetkisiz', () => {
  test.use({ hesap: 'ornek.depo' });
  test('yayınlayamayan kişide "Resmi yenile" yok', async ({ page, ac, browser }) => {
    test.setTimeout(180_000);
    await ac('/malzemeler');
    const kart = await yarimamulKarti(page);
    const ad = `ORN-4365 kosebent ${randomUUID().slice(0, 6)}`;
    const yonetici = await browser.newContext({ storageState: oturumDosyasi('ornek.yonetici') });
    const sayfa = await yonetici.newPage();
    await sayfa.goto(`${ADRES}/malzemeler/kart/${kart.kimlik}?sekme=dosyalar`);
    await modelYukle(sayfa, ad);
    await yonetici.close();
    await ac(`/malzemeler/kart/${kart.kimlik}?sekme=dosyalar`);
    const bolge = dosyaBolgesi(page);
    await expect(bolge).toBeVisible({ timeout: 20_000 });
    // Karesi olan yayındaki model görünür; düğme yine yok.
    await expect(bolge.getByText(ad).first()).toBeVisible();
    await expect(bolge.getByRole('button', { name: /için küçük resmi yeniden üret$/ })).toHaveCount(0);
  });
});
