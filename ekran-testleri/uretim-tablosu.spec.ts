import type { Page } from '@playwright/test';
import { ornekCevap } from '../istemci/src/moduller/arkon/yeni/uretim-panosu/ornek.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4714: Üretim > Tablo. İşlem düğmeleri kişinin yetkisine bağlıdır: hazırlama, gönderme ve bakım yetkisi olmayan kişi aynı satırları
// düğmesiz görür. Cevap ORN- sahtedir; bütün bölümler açık verilir ki düğmenin yokluğu verinin yokluğundan gelmesin.
async function tablo(page: Page, ac: (yol: string) => Promise<void>, kume = '') {
  await page.route('**/api/arkon/uretim-panosu*', (r) => r.fulfill({ json: ornekCevap() }));
  await ac(`/arkon/uretim?bolum=tablo${kume}`);
  const t = page.getByRole('region', { name: 'Üretim tablosu' }).getByRole('table', { name: 'Üretim' });
  await expect(t).toBeVisible({ timeout: 20_000 });
  // Telefonda işler kapalı gelir.
  if ((page.viewportSize()?.width ?? 0) < 768) {
    const kapali = t.locator('td.tc-tablo-ac button[aria-expanded="false"]');
    for (let n = await kapali.count(); n > 0; n -= 1) { await kapali.first().click(); await expect(kapali).toHaveCount(n - 1); }
  }
  await expect(t.getByText('ORN-UE-2')).toBeVisible();
  return t;
}
// "Kapat: ORN-M2" satırı daraltan ortak düğmedir; işlem düğmesinin adı eylemin tam adıyla başlar.
const ISLEM = /^(Hazırla|Gönder|Geri çek|Arızayı kapat|Bakım yapıldı olarak işle)(:|$)/;

test('yetkili kişi satırda sıradaki adımı görür; satır penceresi açılır, taşma ve yazma yok', async ({ page, ac, ag }) => {
  const t = await tablo(page, ac);
  await expect(t.getByRole('button', { name: /^Hazırla/ })).toHaveCount(1);
  await expect(t.getByRole('button', { name: /^Geri çek/ })).toHaveCount(3);
  await expect(t.getByRole('button', { name: 'Arızayı kapat: ORN-M2' })).toHaveCount(1);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await t.getByText('ORN-M2', { exact: true }).click();
  await expect(page.getByRole('dialog', { name: /ORN-M2/ }).getByText('Sıradaki işler')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('group', { name: 'Üretim özeti' }).getByRole('button', { name: /Sapan iş/ }).click();
  await page.getByRole('button', { name: /Açık sapmaları listele/ }).click();
  const sapmalar = page.getByRole('dialog', { name: 'Açık sapmalar' });
  await expect(sapmalar.getByText('Canlı plan')).toBeVisible();
  // Etiket kendi rengini taşır; varsayılan gri kural onu ezmez (4729).
  const renkler = await sapmalar.getByText('Plan bayat').evaluate((e) => ['--c', '--uyari-ink', '--idle'].map((d) => getComputedStyle(e).getPropertyValue(d)));
  expect(renkler[0]).toBe(renkler[1]);
  expect(renkler[0]).not.toBe(renkler[2]);
  expect((await tasmaOlc(page)).belge, 'pencerede yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
});

const HAZIRLIK = '&satirlar=makine&sutunlar=hazirlik';

test('toplu seçim: dalın kutusu işlerini seçer, çubuk alt menüyü örtmez ve telefonda tek satırdır, seçmek yazmaz', async ({ page, ac, ag }) => {
  const t = await tablo(page, ac, HAZIRLIK);
  await t.getByRole('checkbox', { name: 'ORN-M1: görünen işleri seç' }).check();
  const cubuk = page.getByRole('toolbar', { name: 'Seçilen işler' });
  await expect(cubuk.getByRole('status')).toHaveText('2 iş seçili');
  await expect(cubuk.getByRole('button', { name: '1 işi gönder' })).toBeInViewport({ ratio: 1 });
  const ustler = await cubuk.getByRole('button').evaluateAll((l) => new Set(l.map((e) => { const k = e.getBoundingClientRect(); return Math.round(k.top + k.height / 2); })).size);
  expect(ustler, 'düğmeler tek satırda').toBe(1);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await cubuk.getByRole('button', { name: 'Seçimi kaldır' }).click();
  await expect(cubuk).toHaveCount(0);
  expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
});

test('5560: gönderebilen kişide sayfa gönderme bilgisi ve kutularla açılır; sütun yana kaydırmadan görünür, seçmek yazmaz', async ({ page, ac, ag }) => {
  const t = await tablo(page, ac);
  const sutun = t.getByRole('columnheader', { name: /^Gönderme/ });
  if ((page.viewportSize()?.width ?? 0) >= 768) await expect(sutun).toBeInViewport({ ratio: 1 });
  await expect(t.getByText('Gönderilmedi').first()).toBeVisible();
  await expect(t.getByText('ORN Gönderen').first()).toBeVisible();
  await page.getByRole('button', { name: 'Gönderilecekleri seç (1)' }).click();
  await expect(t.getByRole('checkbox', { name: 'Seç: ORN-UE-2 OP 10' })).toBeChecked();
  await expect(page.getByRole('toolbar', { name: 'Seçilen işler' }).getByRole('button', { name: '1 işi gönder' })).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('hazırlık ve bakım yetkisi olmayan kişide düğme yok, satırlar aynı', async ({ page, ac }) => {
    const t = await tablo(page, ac);
    await expect(t.getByText('Arıza: İş mili sesi')).toBeVisible();
    await expect(t.getByRole('button', { name: ISLEM })).toHaveCount(0);
    await t.getByText('ORN-UE-2').click();
    const pencere = page.getByRole('dialog', { name: /ORN-UE-2/ });
    await expect(pencere).toBeVisible();
    await expect(pencere.getByRole('button', { name: ISLEM })).toHaveCount(0);
  });
  test('hazırlık yetkisi olmayan kişide seçim kutusu yok', async ({ page, ac }) => {
    const t = await tablo(page, ac, HAZIRLIK);
    await expect(t.getByRole('checkbox', { includeHidden: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Gönderilecekleri seç/, includeHidden: true })).toHaveCount(0);
  });
});
