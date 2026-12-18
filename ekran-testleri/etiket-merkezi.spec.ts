import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Kart 3025: Etiket Merkezi Pano ile açılır; tek "Bas" düğmesi ve tek yazıcı listesi; "Otomatik baskılar" olaydan doğan etiketleri gösterir.
// 4603: Etiket bas, Basılacaklar ve geçmiş tek Etiketler tablosudur; kayıt seçimi yan pencerede basılır.

test('Pano açılır, sayılar ve hızlı bas görünür; okuma yazmaz, yatay taşma yok', async ({ page, ag, ac }) => {
  await ac('/etiket-merkezi');
  await expect(page.getByRole('link', { name: /^Tek dokunuşla basan iş/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Basılacak etiket/ })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Etiket türü' }).getByRole('link').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('Otomatik baskılar olay tablosunu ve kendiliğinden basılmadığını gösterir', async ({ page, ag, ac }) => {
  await ac('/etiket-merkezi/otomatik');
  await expect(page.getByText(/Malzeme etiketi dışında etiket kendiliğinden basılmaz.*Refakat kartı açılınca basılmaz/)).toBeVisible();
  await expect(page.getByText('Mal kabul kaydedilince').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

// 3306 a: Şablonlar'da varsayılan ölçü; girilen ölçü önizlenir, kaydedilmez (örnek veri değişmez).
test('Şablonlar\'da varsayılan ölçü denenir; ölçek yazılır, kaydet açılır; sayfa yatay taşmaz', async ({ page, ag, ac }) => {
  await ac('/etiket-merkezi/sablonlar');
  await page.getByRole('button', { name: /^Lot 100x50 (?!·)/ }).click();
  const bolum = page.getByRole('region', { name: 'Varsayılan ölçü' });
  await expect(bolum).toBeVisible();
  await bolum.getByLabel('Etiket boyu (mm)').fill('60');
  await expect(bolum.getByText(/Ölçek %100/)).toBeVisible();
  await expect(bolum.getByRole('button', { name: 'Ölçüyü kaydet' })).toBeEnabled();
  // Tek önizleme: ölçü yazan baskı denetimlerini görmez. Telefonda alt çubuk Kaydet'in üstüne binmez.
  await expect(page.getByRole('img', { name: /önizleme$/ })).toHaveCount(1);
  await expect(page.getByRole('checkbox', { name: 'Standart dışı etikete bas' })).toHaveCount(0);
  const kaydet = bolum.getByRole('button', { name: 'Ölçüyü kaydet' });
  await kaydet.scrollIntoViewIfNeeded();
  expect(await kaydet.evaluate((d) => { const r = d.getBoundingClientRect(); return d.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), 'Kaydet örtülmez').toBe(true);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('eski adres seçimiyle Etiketler tablosuna gider; kimliksiz tür Formdan seç\'i o türle açar', async ({ page, ac }) => {
  await ac('/etiket-merkezi?tur=lot');
  await expect(page).toHaveURL(/\/etiket-merkezi\/etiketler\?tur=lot$/);
  const form = page.getByRole('dialog', { name: 'Formdan seç' });
  await expect(form).toBeVisible();
  await expect(form.getByRole('button', { name: 'Lot etiketleri', pressed: true })).toBeVisible();
});

// 4603: kayıt seçimi yan penceredir. Bas düğmesi pencerenin alt şeridinde kalır; şerit son satırı örtmez.
async function konumPenceresi(page: Page, ac: (yol: string) => Promise<void>) {
  const cevap = await page.request.get('/api/stok/konumlar?sayfa=1&sayfaBoyu=2');
  expect(cevap.ok()).toBe(true);
  const { satirlar } = await cevap.json() as { satirlar: { id: number }[] };
  test.skip(satirlar.length === 0, 'örnek veride konum yok');
  await ac(`/etiket-merkezi/etiketler?tur=konum&id=${satirlar.map((s) => s.id).join(',')}`);
  const pencere = page.getByRole('dialog', { name: `Bas · ${String(satirlar.length)} kayıt` });
  await expect(pencere).toBeVisible();
  return pencere;
}

// 3011 ve 3544 lot şablonuyla çalışır: ilk partinin lot etiketi penceresi açılır.
async function lotPenceresi(page: Page, ac: (yol: string) => Promise<void>) {
  const cevap = await page.request.get('/api/stok/partiler?sayfa=1&sayfaBoyu=1');
  expect(cevap.ok()).toBe(true);
  const { satirlar } = await cevap.json() as { satirlar: { id: number }[] };
  test.skip(satirlar.length === 0, 'örnek veride parti yok');
  await ac(`/etiket-merkezi/etiketler?tur=lot&id=${String(satirlar[0]!.id)}`);
  const pencere = page.getByRole('dialog', { name: 'Bas · 1 kayıt' });
  await expect(pencere).toBeVisible();
  return pencere;
}

test('kayıt seçiliyken Bas düğmesi pencerenin ilk ekranında görünür ve örtülmez; şerit son satırı örtmez; yazıcı tek listededir', async ({ page, ag, ac }) => {
  const pencere = await konumPenceresi(page, ac);
  const secim = pencere.getByRole('combobox', { name: 'Yazıcı' });
  await expect(secim).toBeVisible();
  await expect(secim.getByRole('option', { name: 'Bu bilgisayar · Windows yazdırma' })).toBeAttached();
  const bas = pencere.getByRole('button', { name: /^Bas · \d+ etiket$/ });
  await expect(bas).toBeInViewport();
  const ustte = (d: Element) => {
    const k = d.getBoundingClientRect();
    return [0.1, 0.5, 0.9].every((x) => {
      const e = document.elementFromPoint(k.left + k.width * x, k.top + k.height / 2);
      return e !== null && (d === e || d.contains(e));
    });
  };
  expect(await bas.evaluate(ustte), 'Bas düğmesinin üstünde başka öğe var').toBe(true);
  await page.screenshot({ path: test.info().outputPath('bas-pencere.png') });
  // Pencere sonunda son satır (Gelişmiş) şeridin altında kalmaz.
  const son = pencere.locator('.tc-etk-gelismis > summary').first();
  await son.scrollIntoViewIfNeeded();
  await expect(son).toBeInViewport();
  expect(await son.evaluate(ustte), 'son satırın üstünde Bas şeridi var').toBe(true);
  await expect(bas).toBeInViewport();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

// Yetkiye göre görünenler (yönetici olmayan hesap): depocu basar ve okur, yazıcı tanımlayamaz. "Yazıcı ata" yalnız bu cihazın seçimidir
// (etiket-merkezi.bas); Pano'nun sayıları okuma ister.
test.describe('depocu (bas + oku, yazıcı yazmaz)', () => {
  test.use({ hesap: 'ornek.depo' });

  test('Pano sayıları ve Otomatik baskılar\'da açılan satırda yazıcı seçimi görünür; Yazıcılar\'da ekleme yoktur', async ({ page, ag, ac }) => {
    await ac('/etiket-merkezi');
    await expect(page.getByRole('link', { name: /^Basılacak etiket/ })).toBeVisible();
    await ac('/etiket-merkezi/otomatik');
    await page.getByText('Mal kabul kaydedilince').click();
    await expect(page.getByRole('combobox', { name: 'Yazıcı' })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await ac('/etiket-merkezi/yazicilar');
    await expect(page.getByRole('heading', { name: 'Yazıcılar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Yazıcı ekle' })).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

// 3011 a: standart dışı rulo. Bas penceresinde girilen ölçüye tasarım orantılı ölçeklenir; okunmayan ölçü basılmaz.
// Yalnız önizleme istenir; baskı düğmesine basılmaz (örnek veri değişmez).
test.describe('Standart dışı ölçü (3011)', () => {
  test('ölçü girilince önizleme o ölçüde çizilir, oran yazılır; ölçü bu cihazda kalır; sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    await lotPenceresi(page, ac);
    const kutu = page.getByLabel('Standart dışı etikete bas');
    await expect(kutu).not.toBeChecked();
    await kutu.check();
    await page.getByLabel('Etiket eni (mm)').fill('80');
    await page.getByLabel('Etiket boyu (mm)').fill('60');
    await expect(page.getByText(/tasarım 80x60 mm etikete orantılı küçültülür ve ortalanır/)).toBeVisible();
    await expect(page.locator('svg[viewBox="0 0 80 60"]').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Standart ölçüye dön (100x100 mm)' })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.reload();
    await expect(page.getByLabel('Standart dışı etikete bas')).toBeChecked();
    await expect(page.getByLabel('Etiket eni (mm)')).toHaveValue('80');
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });

  test('okunmayan ölçüde sunucu iletisi görünür, yeniden deneme sunulmaz', async ({ page, ag, ac }) => {
    await lotPenceresi(page, ac);
    await page.getByLabel('Standart dışı etikete bas').check();
    await page.getByLabel('Etiket eni (mm)').fill('20');
    await page.getByLabel('Etiket boyu (mm)').fill('10');
    await expect(page.getByText(/Bu ölçüde (QR|kod|yazı) okunmaz .* Bu etiket için en küçük ölçü \d+x\d+ mm\./)).toBeVisible();
    await expect(page.getByRole('button', { name: /Yeniden dene/ })).toHaveCount(0);
    // Yazarken geçen ara ölçüler de (20x50) reddedilir; beklenen yalnız bu ölçü isteklerinin 400'üdür.
    const beklenen = (h: string) => /^400 GET \/api\/etiket-merkezi\/sablonlar\/malzeme-etiketi-100x100\/kayit-cikti\?.*&en=20&boy=(10|100)$/.test(h)
      || h === 'konsol: Failed to load resource: the server responded with a status of 400 (Bad Request)';
    expect(ag.hatalar.some((h) => h.endsWith('&en=20&boy=10'))).toBe(true);
    expect(ag.hatalar.filter((h) => !beklenen(h))).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

// 3544 (Arayüz Z7): katalogda Varsayılan yerleşim bölümü üç genişlikte taşmadan çizilir (yerleşim kartları birim testlerinde: kayıt seçimi gerekir).
test('Şablonlar\'da tür ve ölçü başına Varsayılan yap görünür; sayfa yatay taşmaz', async ({ page, ag, ac }) => {
  await ac('/etiket-merkezi/sablonlar');
  await page.getByRole('button', { name: /^Yer 100x50/ }).first().click();
  await expect(page.getByRole('region', { name: 'Varsayılan yerleşim' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 3564 (4603 pencere): baskı penceresinde yazıcı en üstte, önizlemenin altında sıra Ölçü, sonra Yerleşim; kartlar taşmaz.
test('Bas penceresi: Yazıcı Ölçü\'nün, Ölçü Yerleşim\'in üstünde; üç genişlikte yatay taşma yok', async ({ page, ag, ac }) => {
  const pencere = await konumPenceresi(page, ac);
  const olcu = pencere.getByRole('region', { name: 'Ölçü', exact: true });
  const yerlesim = pencere.getByRole('group', { name: 'Yerleşim' });
  const yazici = pencere.getByRole('combobox', { name: 'Yazıcı' });
  await expect(olcu).toBeVisible();
  await expect(yerlesim).toBeVisible();
  const y = async (k: typeof olcu | typeof yazici) => (await k.boundingBox())?.y ?? Number.NaN;
  expect(await y(yazici)).toBeLessThan(await y(olcu));
  expect(await y(olcu)).toBeLessThan(await y(yerlesim));
  const onizleme = await pencere.getByRole('img', { name: /önizleme$/ }).first().boundingBox();
  expect((onizleme?.y ?? 0) + (onizleme?.height ?? 0)).toBeLessThanOrEqual(await y(olcu) + 1);
  await expect(yerlesim.getByRole('radio').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  // Yapışık Bas şeridi "ne basılacak"ı söyler ve DOM'da da sondadır (Tab sırası görsel sıra).
  await expect(pencere.getByLabel('Basılacak ölçü ve yerleşim')).toContainText(/mm · /);
  const sonda = await pencere.locator('.tc-etk-bas-cubuk').evaluate((d) => !!(document.querySelector('.tc-etk-gelismis')!.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING));
  expect(sonda, 'Bas şeridi Gelişmiş\'ten sonra').toBe(true);
  await yerlesim.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('bas-olcu-yerlesim.png') });
  expect(ag.hatalar).toEqual([]);
});
