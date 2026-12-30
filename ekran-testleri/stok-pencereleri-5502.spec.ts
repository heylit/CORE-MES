import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { ArtikParcalarCevabi } from '#paylasilan/sozlesme/stok-kontrol.ts';
import type { EmirsizFasonSecenekleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: "Emirsiz fasona gönder" ve "Kesimden kalan parça" ortak özetli formda. Uçlar sahte değildir, kayıt örnek veritabanına yazılır.
test.use({ hesap: 'ornek.depo' });

const oku = async <T,>(page: Page, yol: string): Promise<T> => {
  const c = await page.request.get(`${ADRES}/api${yol}`);
  expect(c.status(), await c.text()).toBe(200);
  return await c.json() as T;
};
const gidenler = (page: Page, yol: string): string[] => {
  const istekler: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith(yol)) istekler.push(r.postData() ?? ''); });
  return istekler;
};

test('kesimden kalan parça: eksik ve belirsiz ölçü gitmez, kayıt listeye bir kez girer; telefonda büyük yazıyla taşmaz', async ({ page, ac }) => {
  if (page.viewportSize()!.width === 360) await yazi130(page);
  const giden = gidenler(page, '/stok/artik-parcalar');
  const konum = (await oku<{ satirlar: { kod: string; tur: string }[] }>(page, '/stok/konumlar?tur=raf_gozu&sayfaBoyu=100')).satirlar[0]!.kod;
  const not = `ORN ${randomUUID().slice(0, 8)}`;
  await ac('/stok/malzemeler?bolum=olcu');
  await page.getByRole('tab', { name: 'Artık parçalar' }).click();
  await page.getByRole('button', { name: 'Kalan parça kaydet' }).click();
  const p = page.getByRole('dialog', { name: 'Kesimden kalan parça' });
  const sakla = p.getByRole('button', { name: /^Artık olarak sakla/ });
  await expect(sakla).toBeInViewport({ ratio: 1 });
  await sakla.click();
  await expect(p.getByRole('button', { name: 'Malzeme kartı' })).toBeFocused();
  await p.getByRole('button', { name: 'Malzeme kartı' }).click();
  await page.getByRole('option', { name: /Yuvarlak çubuk/ }).first().click();
  await p.getByRole('combobox', { name: /^Konum/ }).fill(konum);
  await p.getByRole('option', { name: new RegExp(`^${konum}`) }).first().click();
  await p.getByLabel(/^Kalan boy/).fill('1.250');
  await p.getByLabel('Açıklama', { exact: true }).fill(not);
  await sakla.click();
  await expect(p.getByText(/^Nokta binlik mi/)).toBeVisible();
  await expect(p.getByLabel(/^Kalan boy/)).toBeFocused();
  expect(giden).toEqual([]);
  await p.getByLabel(/^Kalan boy/).fill('1250');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await sakla.dblclick();
  await expect(p).toHaveCount(0);
  expect(giden).toHaveLength(1);
  const { satirlar } = await oku<ArtikParcalarCevabi>(page, '/stok/artik-parcalar');
  expect(satirlar.filter((s) => JSON.stringify(s).includes(not))).toHaveLength(1);
});

test('emirsiz fason: eksikle iki düğme de istek yollamaz; "Biz götürürüz" listeye bir kez yazar, yerdeki stok araç yüklenene kadar değişmez', async ({ page, ac }) => {
  const telefon = page.viewportSize()!.width === 360;
  if (telefon) await yazi130(page);
  const giden = gidenler(page, '/stok/emirsiz-fason');
  const secenekler = (id: number) => oku<EmirsizFasonSecenekleriCevabi>(page, `/stok/emirsiz-fason/secenekler?malzemeId=${String(id)}`);
  const { satirlar } = await oku<{ satirlar: { malzemeId: number }[] }>(page, '/stok/malzemeler?sayfaBoyu=100');
  // emirsiz-fason-4731 en küçük numaralı üç malzemeyi kullanır; bu test sondakileri.
  const adaylar = [...new Set(satirlar.map((s) => s.malzemeId))].sort((a, b) => b - a);
  const uygun: { id: number; s: EmirsizFasonSecenekleriCevabi }[] = [];
  for (const id of adaylar) { const s = await secenekler(id); if (s.yerler.length > 0 && s.firmalar.length > 0) uygun.push({ id, s }); if (uygun.length === 3) break; }
  const { id, s } = uygun[{ 360: 0, 768: 1, 1280: 2 }[page.viewportSize()!.width] ?? 0]!;
  const bekleyen = async () => (await oku<{ satirlar: { malzemeId: number | null; is: string }[] }>(page, '/stok/depo-sevk')).satirlar.filter((x) => x.malzemeId === id && x.is === 'cikis').length;
  const once = await bekleyen();
  const yer = s.yerler[0]!, islem = `ORN kaplama ${randomUUID().slice(0, 8)}`;
  await ac('/stok');
  await page.getByRole('button', { name: 'Depo işleri: diğer işlemler' }).click();
  await page.getByRole('menuitem', { name: 'Emirsiz fasona gönder' }).click();
  const p = page.getByRole('dialog', { name: 'Emirsiz fasona gönder' });
  await p.getByRole('combobox', { name: /Malzeme/ }).fill(String(id));
  await p.getByLabel(/Nereden/).selectOption(`${String(yer.konumId)}:${yer.partiId === null ? 'yok' : String(yer.partiId)}`);
  const biz = p.getByRole('button', { name: /^Biz götürürüz/ }), firmaAlir = p.getByRole('button', { name: 'Firma alır' });
  await expect(biz).toHaveText('Biz götürürüz (3 eksik)');
  for (const d of [firmaAlir, biz]) {
    await d.click();
    await expect(p.getByLabel(/^Miktar/)).toBeFocused();
  }
  expect(giden).toEqual([]);
  // Üç düğme telefonda üst üste binmez, birincilin adı kutusundan taşmaz.
  await expect(biz).toBeInViewport({ ratio: 1 });
  expect(await biz.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await p.getByLabel(/^Miktar/).fill('1');
  await p.getByRole('button', { name: 'Firma', exact: true }).click();
  await page.getByRole('option', { name: s.firmalar[0]!.ad, exact: true }).click();
  await p.getByLabel(/Yapılacak işlem/).fill(islem);
  await biz.dblclick();
  await expect(p).toHaveCount(0);
  expect(giden).toHaveLength(1);
  expect(JSON.parse(giden[0]!)).toMatchObject({ malzemeId: id, tasima: 'biz', miktar: '1', islem });
  expect(await bekleyen(), 'gidiş listede bir kez bekler').toBe(once + 1);
  const sonra = (await secenekler(id)).yerler.find((y) => y.konumId === yer.konumId && y.partiId === yer.partiId);
  expect(sonra?.miktar, 'araç yüklenmeden stok düşmez').toBe(yer.miktar);
});
