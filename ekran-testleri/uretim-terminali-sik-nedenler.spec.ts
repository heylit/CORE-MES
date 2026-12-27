import { expect, test } from './ortak.ts';
import { writeFileSync } from 'node:fs';
import { tasmaOlc } from './tasma.ts';
import type { Page } from '@playwright/test';

// 4870 T2, 5354: Hatalı sayfasında bütün nedenler kaydırmadan görünür, istasyonun sık nedenleri işaretlidir; sıklık okunamazsa da hepsi görünür.
// Paket ve sonuç tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const paket = {
  id: 'ekran-sik-neden-99601', no: 'UE-ORN-SIK', opType: 'cnc', st: {}, partNo: 'ORN-PRC-6', part: 'ORN burç', rev: 'A', op: 'Op 10 · Tornalama',
  machine: 'ORN-TORNA-1', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [],
  tmi: { emirId: 9961, isEmriId: 99601, opNo: 10, hatali: 0, saglam: 5 },
  seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};
const sonuc = { id: paket.id, no: paket.no, state: 'running', good: 5, scrap: 0, meas: {}, pins: [], at: 1 };

async function kur(page: Page): Promise<void> {
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] } }));
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: sonuc }] } }));
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => r.fulfill({ json: { eklenen: 0 } }));
  await page.route(/\/api\/arkon\/belgeler\/results\/.*\/yaz$/, (r) => r.fulfill({ json: { sonuc: 'yazildi', surum: 2 } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
}

async function hataliAc(page: Page) {
  const hatali = page.getByRole('region', { name: 'Üretim Terminali' }).getByRole('button', { name: 'Hatalı', exact: true });
  await expect(hatali).toBeEnabled({ timeout: 15_000 });
  await hatali.click();
  return page.getByRole('dialog', { name: 'Hatalı parça' }).getByRole('radiogroup', { name: 'Hata nedeni' });
}

test.describe('sık nedenler önde (4870 T2)', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('bütün nedenler kaydırmadan sığar, sık seçilen işaretli ama seçili değil, hiçbiri kaybolmaz', async ({ page, ac }, bilgi) => {
    // Sayım düzeltme yetkisi kapalı operatör: neden seçimi yetkiye bağlı değildir.
    await page.route(/\/api\/arkon\/belgeler\/kv\/perms(\?.*)?$/, (r) => r.fulfill({ json: { belge: { surum: 1, govde: { v: { operator: ['page.op', 'prod.run', 'logi.req'] } } } } }));
    let sikligi = true;
    await page.route('**/api/uretim-emirleri/sik-nedenler*', (r) => (sikligi
      ? r.fulfill({ json: { durus: [], hatali: [{ kod: 'H-05', kayit: 6 }, { kod: 'H-08', kayit: 3 }] } })
      : r.fulfill({ status: 500, json: { kod: 'BEKLENMEYEN', mesaj: 'okunamadı' } })));
    await kur(page);
    const cevap = page.waitForResponse('**/api/uretim-emirleri/sik-nedenler*');
    await ac('/uretim-terminali');
    await cevap;
    const nedenler = await hataliAc(page);
    // Sığan ekranda bütün nedenler görünür ve sık seçilen işaretlidir; sığmayanda sık seçilen gruplardan önce gelir.
    const gruplu = await nedenler.getAttribute('data-duzen') === 'gruplar';
    const sik = gruplu ? nedenler.getByRole('group', { name: 'Sık seçilen' }).getByRole('radio') : nedenler.locator('[role="radio"][data-sik]');
    await expect(sik).toHaveCount(2);
    for (const r of await nedenler.getByRole('radio').all()) await expect(r).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Kaliteye ayır' })).toBeInViewport({ ratio: 1 });
    const kayma = await nedenler.evaluate((e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]);
    expect(Math.max(...kayma), 'neden sayfası kaydırma istemez').toBeLessThanOrEqual(1);
    await expect(nedenler.getByRole('radio', { checked: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'yatay kayma').toBeLessThanOrEqual(0);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) {
      const ad = `${klasor}/${bilgi.project.name.slice(1)}-yetkisiz-1-sik-nedenler`;
      await page.screenshot({ path: `${ad}.png` });
      writeFileSync(`${ad}.tasma.json`, JSON.stringify(await tasmaOlc(page)));
    }
    const say = async (n: typeof nedenler): Promise<number> => {
      if (await n.getAttribute('data-duzen') !== 'gruplar') return n.getByRole('radio').count();
      const adlar = await n.getByRole('group', { name: 'Gruplar' }).getByRole('button').evaluateAll((l) => l.map((b) => b.getAttribute('aria-label') ?? ''));
      return adlar.reduce((t, ad) => t + Number(/, (\d+) neden/.exec(ad)?.[1]), 0);
    };
    const toplam = await say(nedenler);
    expect(toplam).toBeGreaterThan(10);

    sikligi = false;
    await page.reload();
    const hepsi = await hataliAc(page);
    expect(await say(hepsi)).toBe(toplam);
    await expect(hepsi.getByRole('group', { name: 'Sık seçilen' })).toHaveCount(0);
  });
});
