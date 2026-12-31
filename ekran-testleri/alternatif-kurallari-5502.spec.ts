import type { Page } from '@playwright/test';
import type { AlternatifTanimlariCevabi, GrupSinirlariCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: alternatif kuralı ve grup sınırı pencereleri ortak özetli formda. Uçlar gerçektir; kayıt örnek veritabanına yazılır ve kaldırılır.
test.describe.configure({ mode: 'serial' });

const oku = async <T,>(page: Page, yol: string): Promise<T> => {
  const c = await page.request.get(`${ADRES}/api/malzeme-alternatifleri${yol}`);
  expect(c.status(), await c.text()).toBe(200);
  return await c.json() as T;
};
const gidenler = (page: Page, son: string): string[] => {
  const istekler: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith(son)) istekler.push(r.postData() ?? ''); });
  return istekler;
};
const ekranAc = async (page: Page, ac: (yol: string) => Promise<void>, sekme: RegExp) => {
  if (page.viewportSize()!.width === 360) await yazi130(page);
  await ac('/malzemeler/alternatifler');
  await page.getByRole('tab', { name: /Genel kurallar/ }).click();
  await page.getByRole('tab', { name: sekme }).click();
};
// Üç genişlik aynı veritabanına yazar: her biri başka kapsamı kullanır.
const sira = (page: Page): number => ({ 360: 0, 768: 1 }[page.viewportSize()!.width] ?? 2);

test('kural: eksikler alanında yazar, belirsiz sayı durur, iki basış bir kez yazar; kaldırma sorulur', async ({ page, ac }) => {
  const { kapsamlar } = await oku<GrupSinirlariCevabi>(page, '/siniri');
  const { kurallar } = await oku<AlternatifTanimlariCevabi>(page, '');
  const { kapsamTuru, kapsam } = kapsamlar.filter((k) => !kurallar.some((r) => r.kapsam === k.kapsam))[sira(page)]!;
  const giden = gidenler(page, '/kurallar/kaydet');
  await ekranAc(page, ac, /^Kurallar/);
  await page.getByRole('button', { name: 'Kural ekle' }).click();
  const p = page.getByRole('dialog', { name: 'Kural ekle' });
  const kaydet = p.getByRole('button', { name: /^Kaydet/ });
  await p.getByLabel('Ölçü payı').selectOption('yuzde');
  await p.getByLabel('Kapsam', { exact: true }).selectOption(kapsamTuru);
  await expect(kaydet).toHaveText('Kaydet (2 eksik)');
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  await kaydet.click();
  await expect(p.getByLabel(/^Uygulandığı yer/)).toBeFocused();
  await p.getByLabel(/^Uygulandığı yer/).fill(kapsam);
  await p.getByLabel(/^Pay \(%\)/).fill('1.250');
  await kaydet.click();
  await expect(p.getByText('Nokta belirsiz: 1250 ya da 1,25 gibi yazın.')).toBeInViewport({ ratio: 1 });
  expect(giden).toEqual([]);
  await p.getByLabel(/^Pay \(%\)/).fill('12,5');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await kaydet.dblclick();
  await expect(p).toHaveCount(0);
  expect(giden).toHaveLength(1);
  const yazilan = (await oku<AlternatifTanimlariCevabi>(page, '')).kurallar.filter((r) => r.kapsamTuru === kapsamTuru && r.kapsam === kapsam);
  expect(yazilan.map((r) => [r.payTuru, r.payDeger, r.payEnAzMm])).toEqual([['yuzde', 12.5, null]]);

  await page.getByRole('table', { name: /kural/i }).getByText(kapsam, { exact: true }).or(page.getByRole('list').getByText(kapsam, { exact: true })).first().click();
  const d = page.getByRole('dialog', { name: 'Kuralı düzenle' });
  await expect(d.getByLabel(/^Pay \(%\)/)).toHaveValue('12,5');
  await d.getByRole('button', { name: 'Kuralı kaldır' }).click();
  const onay = page.getByRole('dialog', { name: 'Kuralı kaldır' });
  await onay.getByRole('button', { name: 'Kaldır', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect((await oku<AlternatifTanimlariCevabi>(page, '')).kurallar.filter((r) => r.kapsam === kapsam)).toEqual([]);
  expect(giden).toHaveLength(1);
});

test('grup sınırı: eklenmemiş değer durur, Enter ekler; boş ölçü yazılmaz, kayıt bir kez gider', async ({ page, ac }) => {
  const { kapsamlar, siniri } = await oku<GrupSinirlariCevabi>(page, '/siniri');
  const { kapsamTuru, kapsam: yer } = kapsamlar.filter((k) => !siniri.some((s) => s.kapsam === k.kapsam))[sira(page)]!;
  const giden = gidenler(page, '/siniri/kaydet');
  await ekranAc(page, ac, /Grup sınırları/);
  await page.getByRole('button', { name: 'Sınır ekle' }).click();
  const p = page.getByRole('dialog', { name: 'Grup sınırı ekle' });
  const kaydet = p.getByRole('button', { name: /^Kaydet/ });
  await p.getByLabel('Kapsam', { exact: true }).selectOption(kapsamTuru);
  await p.getByLabel(/^Uygulandığı yer/).selectOption(yer);
  await p.getByLabel('İzinli değer ekle').fill('ORN-K1');
  await kaydet.click();
  await expect(p.getByText(/^Bu değer listeye eklenmedi/)).toBeInViewport({ ratio: 1 });
  await p.getByLabel('İzinli değer ekle').press('Enter');
  await expect(p.getByText('1 izinli değer')).toBeVisible();
  await p.getByLabel('İzinli değer ekle').fill('ORN-UZUN-KALITE-KODU');
  await p.getByLabel('İzinli değer ekle').press('Enter');
  await expect(p.getByText('2 izinli değer')).toBeVisible();
  // Kodun uzunluğu tür kutusunu ve çarpıyı kaydırmaz, kod kutunun altına girmez.
  const satirlar = await p.locator('.tc-kalt-satir').evaluateAll((l) => l.map((s) => { const [kod, tur, sil] = [...s.children].map((x) => x.getBoundingClientRect()); return { tur: Math.round(tur!.left), sil: Math.round(sil!.left), ust: sil!.top < tur!.bottom, ayri: kod!.right <= tur!.left }; }));
  expect(satirlar[1]).toEqual(satirlar[0]);
  expect(satirlar[0]).toMatchObject({ ust: true, ayri: true });
  await p.getByLabel('Nitelik').selectOption('d');
  await kaydet.click();
  await expect(p.getByLabel('En az (mm)')).toBeFocused();
  expect(giden).toEqual([]);
  await p.getByLabel('En az (mm)').fill('0');
  await p.getByLabel('En çok (mm)').fill('56,5');
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await kaydet.dblclick();
  await expect(p).toHaveCount(0);
  expect(giden).toHaveLength(1);
  const [yazilan] = (await oku<GrupSinirlariCevabi>(page, '/siniri')).siniri.filter((s) => s.kapsamTuru === kapsamTuru && s.kapsam === yer);
  expect(yazilan).toMatchObject({ nitelik: 'd', degerler: null, alt: 0, ust: 56.5 });
  expect((await page.request.post(`${ADRES}/api/malzeme-alternatifleri/siniri/${String(yazilan!.id)}/kaldir`, { data: { surum: yazilan!.surum }, headers: { origin: ADRES } })).status()).toBe(200);
});
