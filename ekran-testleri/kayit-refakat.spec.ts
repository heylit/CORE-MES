import { ADRES, expect, test } from './ortak.ts';
import { tasmaOlc } from './tasma.ts';
import { SATIRLAR, refakatBesle } from './kayit-refakat.veri.ts';

// 5425: Kayıtlar'ın refakat görünümü. Biçim uydurma emirle, liste ile refakatın aynı kayıtları gösterdiği örnek veriyle denenir.
test.use({ hesap: 'ornek.yonetici' });

test('Refakat: operasyon başına tek satır, yana kaymadan sığar; hepsi açılınca bütün hareketler durur', async ({ page, ac, ag }) => {
  await refakatBesle(page);
  const boy = page.viewportSize()!;
  // 1024'te menü açıkken tabloya kalan yer 768'deki kadardır.
  for (const width of boy.width === 1280 ? [1280, 1024] : [boy.width]) {
    await page.setViewportSize({ width, height: boy.height });
    await ac('/uretim-emirleri/kayitlar?gorunum=refakat&emir=7');
    const tablo = page.getByRole('table', { name: 'Operasyon operasyon' });
    await expect(tablo.locator('tbody tr[data-satir]')).toHaveCount(6);
    await expect(page.getByText('4 g 14 sa')).toBeVisible();
    const kap = page.locator('.tc-kr .tc-tablo-kap');
    const kayma = () => kap.evaluate((e) => e.scrollWidth - e.clientWidth);
    await expect.poll(kayma, `${String(width)}: tablo yana kaymaz`).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Hepsini aç' }).click();
    await expect(tablo.locator('.tc-kr-an')).toHaveCount(SATIRLAR.length);
    expect(await kayma(), `${String(width)}: açıkken de yana kaymaz`).toBeLessThanOrEqual(0);
    const t = await tasmaOlc(page);
    expect([t.belgeFazla, t.anaFazla, t.kirpilan]).toEqual([0, 0, []]);
  }
  expect(ag.hatalar).toEqual([]);
});

// 5658: Refakat öteki iki görünümle aynı araç satırını taşır; süzgeç ve arama görünüm değişince kalır.
test('Refakat: arama ve Filtre operasyonları daraltır, uyan hareketler açık gelir; görünüm değişince süzgeç kalır; taşma yok', async ({ page, ac, ag }) => {
  await refakatBesle(page);
  await ac('/uretim-emirleri/kayitlar?gorunum=refakat&emir=7');
  const tablo = page.getByRole('table', { name: 'Operasyon operasyon' });
  await expect(tablo.locator('tbody tr[data-satir]')).toHaveCount(6);
  const arama = page.getByRole('searchbox', { name: 'Kayıtlarda ara' });
  await arama.fill('takım');
  await expect(tablo.locator('tbody tr[data-satir]')).toHaveCount(1);
  await expect(tablo.locator('.tc-kr-an')).toHaveCount(1);
  await expect(tablo.locator('.tc-kr-an')).toContainText('ORN Takım değişimi');
  await expect(tablo.getByText('1 / 9 hareket')).toBeVisible();
  await expect(page.getByText('4 g 14 sa'), 'toplam kutuları süzülmez').toBeVisible();
  // Kaydı olmayan operasyon adıyla bulunur.
  await arama.fill('paketleme');
  await expect(tablo.locator('tbody tr[data-satir]')).toHaveCount(1);
  await expect(tablo.getByText('ORN Paketleme')).toBeVisible();
  await arama.fill('');
  await expect(tablo.locator('tbody tr[data-satir]')).toHaveCount(6);
  await expect(tablo.locator('.tc-kr-an')).toHaveCount(0);

  await page.getByRole('button', { name: 'Filtre', exact: true }).click();
  const panel = page.getByRole('group', { name: 'Filtre', exact: true });
  await panel.getByRole('button', { name: 'Fason 2' }).click();
  await expect(tablo.locator('tbody tr[data-satir]')).toHaveCount(1);
  const g = page.viewportSize()!.width;
  const k = (await panel.boundingBox())!;
  expect(k.x >= 0 && k.x + k.width <= g, 'panel ekranın içinde').toBe(true);
  expect((await tasmaOlc(page)).belgeFazla).toBe(0);
  await panel.getByRole('button', { name: 'Kapat' }).click();
  expect((await tasmaOlc(page)).anaFazla).toBe(0);
  await page.getByRole('button', { name: 'Saat sırası' }).click();
  await expect(page.getByRole('table', { name: 'Üretim kayıtları' })).toBeVisible();
  await expect(page).toHaveURL(/asama=fason/);
  await page.getByRole('button', { name: 'Refakat', exact: true }).click();
  await expect(tablo.locator('tbody tr[data-satir]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Aşama: Fason süzgecini kaldır' }).click();
  await expect(tablo.locator('tbody tr[data-satir]')).toHaveCount(6);
  expect((await tasmaOlc(page)).belgeFazla).toBe(0);
  expect(ag.hatalar).toEqual([]);
});

test('Kayıtlar: araç satırı üç görünümde aynı yerde ve en üsttedir; yazarken çıkan not arama kutusunu oynatmaz', async ({ page, ac }) => {
  await refakatBesle(page, 'ORN Bağlantı flanşı Ø80 uzun boyunlu, dört delikli, kaplamalı ve taşlanmış');
  await ac('/uretim-emirleri/kayitlar?gorunum=refakat&emir=7');
  const ust = async (ad: string) => (await page.getByRole('button', { name: ad, exact: true }).boundingBox())!.y;
  const arama = page.getByRole('searchbox', { name: 'Kayıtlarda ara' });
  const kutular = page.locator('.tc-kr-toplam');
  await expect(kutular).toBeVisible();
  await expect(page.locator('.tc-kr-emir')).toContainText('kaplamalı ve taşlanmış');
  const [dugme, kutu] = [await ust('Refakat'), (await arama.boundingBox())!.y];
  expect((await kutular.boundingBox())!.y, 'kutular araç satırının altında').toBeGreaterThan(kutu);
  await arama.fill('takım');
  await expect(page.getByText('Süre ve adetler bütün kayıtlardandır')).toBeVisible();
  expect((await arama.boundingBox())!.y, 'arama kutusu yerinde').toBe(kutu);
  for (const ad of ['Emre göre', 'Saat sırası']) {
    await page.getByRole('button', { name: ad, exact: true }).click();
    await expect(page.getByRole('table', { name: 'Üretim kayıtları' })).toBeVisible();
    expect(await ust('Refakat'), `${ad}: görünüm düğmeleri yerinde`).toBe(dugme);
  }
  // Telefonda Filtre ayrı satır açmaz.
  if (page.viewportSize()!.width < 768) expect(await ust('Filtre')).toBe(await ust('Refakat'));
});

test('Emrin Kayıtlar sekmesi: tablo, CSV ucu ve refakat aynı kayıtları gösterir; süre kutusu Akış Süresi ile aynı sayıyı okur', async ({ page, ac, ag }) => {
  const uc = async (yol: string) => (await (await page.request.get(`${ADRES}/api${yol}`)).json()) as { satirlar: { id: string; emir: { id: number } | null; emirsiz?: true }[] };
  const genel = (await uc('/akis/uretim-akisi/csv?aralik=tumu')).satirlar;
  const emrin = (id: number) => genel.filter((s) => s.emir?.id === id);
  // Tablo sayfa başına 50 satır gösterir; en çok hareketi olan, tek sayfaya sığan emir.
  const [id] = [...new Set(genel.flatMap((s) => s.emir?.id ?? []))].filter((x) => emrin(x).length < 50).sort((a, b) => emrin(b).length - emrin(a).length || a - b) as [number];
  await ac(`/uretim-emirleri/${String(id)}`);
  await page.getByRole('tab', { name: 'Kayıtlar' }).click();
  const liste = page.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(liste.locator('tbody tr[data-satir]').first()).toBeVisible();
  await expect(liste.getByRole('columnheader', { name: 'Emir', exact: true })).toHaveCount(0);
  const { satirlar } = await uc(`/akis/uretim-akisi/csv?emirId=${String(id)}&aralik=tumu`);
  expect(emrin(id).length).toBeGreaterThan(1);
  // Genel listedeki satırların hepsi emrin içinde de vardır; fazlası yalnız emrin malzemesinin emirsiz stok hareketidir (mal kabul).
  expect(emrin(id).filter((g) => !satirlar.some((s) => s.id === g.id))).toEqual([]);
  expect(satirlar.filter((s) => s.emir?.id !== id && s.emirsiz !== true), 'başka emrin kaydı yoktur').toEqual([]);
  await expect(liste.locator('tbody tr[data-satir]')).toHaveCount(satirlar.length);
  await page.getByRole('button', { name: 'Refakat', exact: true }).click();
  await expect(page).toHaveURL(/gorunum=refakat/);
  await page.getByRole('button', { name: 'Hepsini aç' }).click();
  await expect(page.locator('.tc-kr-an')).toHaveCount(satirlar.length);
  await expect(page.locator('.tc-kr-toplam > div')).toHaveCount(6);
  expect((await tasmaOlc(page)).belgeFazla).toBe(0);
  await page.getByRole('button', { name: 'Tablo', exact: true }).click();
  await expect(liste).toBeVisible();
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test.describe('Akış Süresi yetkisi olmayan kişi', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('hareketleri ve adedi görür, süreleri görmez; süre ucu çağrılmaz (yetkisiz)', async ({ page, ac }) => {
    await refakatBesle(page);
    let cagri = 0;
    page.on('request', (r) => { if (r.url().includes('/api/akis/emirler/')) cagri += 1; });
    await ac('/uretim-emirleri/kayitlar?gorunum=refakat&emir=7');
    await expect(page.getByText('Süre toplamı Akış Süresi yetkisiyle görünür.')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Operasyon operasyon' })).toBeVisible();
    await expect(page.locator('.tc-kr-toplam')).toHaveCount(0);
    expect(cagri).toBe(0);
  });
});
