import { expect, test } from './ortak.ts';
import { writeFileSync } from 'node:fs';
import { tasmaOlc } from './tasma.ts';
import type { Page } from '@playwright/test';

// 5344: hazırlıkta Durdur, Hazırlığa devam ve İşi Başlat; durmuş hazırlık yenilenen sayfada da durmuş gelir.
// Paket tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const paket = (tmi: Record<string, unknown> = {}) => ({
  id: 'ekran-hazirlik-99701', no: 'UE-ORN-HAZ', opType: 'cnc', st: {}, partNo: 'ORN-PRC-7', part: 'ORN flanş', rev: 'A', op: 'Op 10 · Tornalama',
  machine: 'ORN-TORNA-1', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [],
  tmi: { emirId: 9971, isEmriId: 99701, opNo: 10, hatali: 0, saglam: 0, hal: 'queued', ...tmi },
  seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
});

async function kur(page: Page, tmi: Record<string, unknown> = {}) {
  const olaylar: Record<string, unknown>[] = [];
  const govde = paket(tmi);
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: govde.id, surum: 1, govde }] } }));
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [] } }));
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => {
    const satirlar = (r.request().postDataJSON() as { satirlar: Record<string, unknown>[] }).satirlar;
    if (r.request().url().includes('/events/')) olaylar.push(...satirlar);
    return r.fulfill({ json: { eklenen: satirlar.length } });
  });
  await page.route(/\/api\/arkon\/belgeler\/results\/.*\/yaz$/, (r) => r.fulfill({ json: { sonuc: 'yazildi', surum: 2 } }));
  return olaylar;
}

// Dar ekranda tuşlar "İş eylemleri", geniş ekranda "İş durumu" kümesindedir.
const eylem = (page: Page, ad: RegExp) => page.getByRole('group', { name: /^İş (eylemleri|durumu)$/ }).getByRole('button', { name: ad });
// Telefonda önce neden grubuna dokunulur; açan dokunuşun kilidi sürerken gruba yeniden dokunulur.
async function nedenSec(page: Page): Promise<void> {
  const pencere = page.getByRole('dialog', { name: 'Neden durdu?' }), neden = pencere.locator('.tc-dn-karo:not([data-kilitli])').first(), grup = pencere.locator('.tc-dn-grup-tusu').first();
  await expect(async () => { if (await grup.isVisible()) await grup.click(); await expect(neden).toBeVisible({ timeout: 1_000 }); }).toPass({ timeout: 15_000 });
  await neden.click();
}

const bas = async (page: Page, ad: RegExp) => { const b = eylem(page, ad); await expect(b).not.toHaveAttribute('data-kilitli', /.*/, { timeout: 15_000 }); await b.click(); };

test.describe('hazırlıkta duruş (5344)', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('Durdur nedeni tek sayfada sorar; Hazırlığa devam ve İşi Başlat yan yana tam görünür', async ({ page, ac }, bilgi) => {
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    const cek = async (ad: string) => {
      if (!klasor) return;
      const yol = `${klasor}/${bilgi.project.name.slice(1)}-${ad}`;
      await page.screenshot({ path: `${yol}.png` });
      writeFileSync(`${yol}.tasma.json`, JSON.stringify(await tasmaOlc(page)));
    };
    const olaylar = await kur(page);
    await ac('/uretim-terminali');
    await bas(page, /^Hazırlık/);
    await expect(eylem(page, /Durdur/)).toBeInViewport({ ratio: 1 });
    await expect(eylem(page, /İşi Başlat/)).toBeInViewport({ ratio: 1 });
    await cek('1-hazirlikta');
    await bas(page, /Durdur/);
    await nedenSec(page);
    await expect(eylem(page, /Hazırlığa devam/)).toBeInViewport({ ratio: 1 });
    await expect(eylem(page, /İşi Başlat/)).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('Hazırlık durdu').filter({ visible: true }).first()).toBeVisible();
    // Sayım ve bitirme başlamamış işin eylemi değildir.
    await expect(eylem(page, /İşi bitir|^Hatalı|^Toplu giriş/)).toHaveCount(0);
    await cek('2-hazirlik-durdu');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'yatay kayma').toBeLessThanOrEqual(0);
    await bas(page, /Hazırlığa devam/);
    await expect(eylem(page, /Durdur/)).toBeVisible();
    await expect.poll(() => olaylar.map((o) => o['state'])).toEqual(['setup', 'stopped', 'setup']);
    expect(olaylar[1]).toMatchObject({ hazirlik: true });
  });

  test('durmuş hazırlık sayfa açılınca durmuş gelir, düğme yazısı kesilmez', async ({ page, ac }) => {
    await kur(page, { ayarYapildi: true, hazirlikDurusu: { neden: 'D-01', at: Date.now() - 600_000 } });
    await ac('/uretim-terminali');
    const devam = eylem(page, /Hazırlığa devam/);
    await expect(devam).toBeInViewport({ ratio: 1, timeout: 15_000 });
    expect(await devam.evaluate((e) => [e, ...e.querySelectorAll('*')].some((x) => x.scrollWidth - x.clientWidth > 1 && getComputedStyle(x).overflow === 'hidden'))).toBe(false);
    await expect(page.getByText('Hazırlık durdu').filter({ visible: true }).first()).toBeVisible();
  });
});
