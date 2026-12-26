import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 5237: pencerede yazılan sorulmadan silinmez, kayıttan sonra gereksiz soru çıkmaz; sayfalanan listenin CSV'si bütün kayıtları indirir.
test.use({ hesap: 'ornek.yonetici' });

const YENI = 'Yeni duruş nedeni';
const soru = (page: Page) => page.getByRole('dialog', { name: 'Yazdıklarınız kaydedilmedi' });
const pencereAc = async (page: Page) => {
  await page.getByRole('button', { name: YENI }).click();
  const pencere = page.getByRole('dialog', { name: YENI });
  await expect(pencere).toBeVisible();
  return pencere;
};

test('Esc, çarpı, dışarı basma ve Geri yazılanı sorar; yazılmamış pencere hemen kapanır', async ({ page, ac }) => {
  // Sayfaya uygulama içinden gidilir: tam yüklemede Geri'yi uygulama değil tarayıcı sorar.
  await ac('/profil');
  await page.evaluate(() => {
    const durum = { usr: null, key: 'orn', idx: 1 };
    history.pushState(durum, '', '/durus-nedenleri');
    dispatchEvent(new PopStateEvent('popstate', { state: durum }));
  });
  const pencere = await pencereAc(page);
  await page.keyboard.press('Escape');
  await expect(pencere).toBeHidden();

  await pencereAc(page);
  const alan = pencere.getByRole('textbox').first();
  await alan.fill('ORN deneme');
  const yollar = [
    () => page.keyboard.press('Escape'),
    () => pencere.getByRole('button', { name: 'Kapat' }).click(),
    () => page.mouse.click(3, 3),
    () => page.evaluate(() => { history.back(); }),
  ];
  for (const [i, kapat] of yollar.entries()) {
    await kapat();
    if (i < 3) {
      await expect(soru(page)).toBeVisible();
      await page.getByRole('button', { name: 'Yazmaya dön' }).click();
      await expect(soru(page)).toBeHidden();
    } else {
      await expect(page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' })).toBeVisible();
      await page.getByRole('button', { name: 'Burada kal' }).click();
    }
    await expect(alan).toHaveValue('ORN deneme');
  }
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Kaydetmeden çık' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('kayıt bitince pencere sorusuz kapanır', async ({ page, ac }, bilgi) => {
  await ac('/durus-nedenleri');
  const pencere = await pencereAc(page);
  const kutular = pencere.getByRole('textbox');
  for (let i = 0; i < await kutular.count(); i += 1) if (await kutular.nth(i).isEditable()) await kutular.nth(i).fill(`ORN${bilgi.project.name}${String(i)}-${String(Date.now()).slice(-6)}`);
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('duyuru listesinin CSV dosyasında ekrandaki sayfa değil bütün kayıtlar var', async ({ page, ac }) => {
  await page.route(/\/api\/bildirimler\/yayinlar\?/, async (r) => {
    const p = new URL(r.request().url()).searchParams;
    const sayfa = Number(p.get('sayfa') ?? 1);
    const sayfaBoyu = Number(p.get('sayfaBoyu') ?? 50);
    const n = Math.max(0, Math.min(sayfaBoyu, 430 - (sayfa - 1) * sayfaBoyu));
    const satirlar = Array.from({ length: n }, (_, i) => {
      const id = (sayfa - 1) * sayfaBoyu + i + 1;
      return {
        id, tur: 'bilgi', simge: 'info', baslik: `ORN duyuru ${String(id)}`, metin: null, gorselVar: false, yazan: { id: 1, ad: 'ORN Yazan' },
        hedef: { tur: 'herkes', idler: [], adlar: [] }, ortada: false, onayIstenir: false, yayinZamani: '2026-11-05T09:00:00+03:00', bitis: null,
        dagitildi: null, aliciSayisi: null, okuyanSayisi: null, onaylayanSayisi: null, olusturuldu: '2026-11-05T09:00:00+03:00', geriCekildi: null, geriCeken: null,
      };
    });
    await r.fulfill({ json: { satirlar, toplam: 430, sayfa, sayfaBoyu } });
  });
  await page.route(/\/api\/bildirimler\/yayinlar\/\d+\/alicilar/, (r) => r.fulfill({ json: { yayinId: 1, satirlar: [] } }));
  await ac('/bildirim-merkezi/yayinlar');
  await page.locator('summary[aria-label="Tablo seçenekleri"]').first().click();
  const inen = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV dışa aktar' }).click();
  const satirlar = readFileSync(await (await inen).path(), 'utf8').split('\r\n');
  expect(satirlar).toHaveLength(431);
  expect(satirlar.at(-1)).toContain('ORN duyuru 430');
});
