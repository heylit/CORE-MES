import { writeFileSync } from 'node:fs';
import { expect, tasmaOlc, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 5452: kalite panelinden ayrılan kusurlu parçanın penceresi panelin üstünde açılır ve her boyda tamamlanır. Paket, sonuç ve hatalı cevabı tarayıcıda uydurulur (ORN- sentetik).
const HATALI = '/api/uretim-emirleri/9945/hatali';
function paketi(id: string, opTipi: 'BM' | 'GM', hatali: number): object {
  return {
    id, no: 'UE-ORN-5452', opType: 'kalite', st: {}, partNo: 'ORN-PRC-8', part: 'ORN burç', rev: 'A', op: 'Op 30 · Son kontrol', machine: 'ORN-KONTROL', target: 10, cycle: 30, due: '2026-12-31', priority: 'normal',
    material: '', note: '', files: [], primary: null, plan: [], steps: [], tmi: { emirId: 9945, isEmriId: 99450, opNo: 30, opTipi, saglam: 0, hatali, aql: { n: 5, ac: 0, re: 1 } },
    seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
  };
}

async function kur(page: Page, id: string, opTipi: 'BM' | 'GM'): Promise<{ govdeler: { adet: number; aciklama?: string }[] }> {
  const k = { govdeler: [] as { adet: number; aciklama?: string }[] };
  let surum = 1, sonuc: object = { id, no: 'UE-ORN-5452', state: 'running', good: 0, scrap: 0, meas: {}, pins: [], at: 1 };
  const paket = () => ({ kimlik: id, surum, govde: paketi(id, opTipi, k.govdeler.reduce((t, g) => t + g.adet, 0)) });
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-KONTROL')); });
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [paket()] } }));
  await page.route(/\/api\/arkon\/belgeler\/pkgs\/[^/?]+(\?.*)?$/, (r) => r.fulfill({ json: { belge: paket() } }));
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: id, surum, govde: sonuc }] } }));
  await page.route(/\/api\/arkon\/belgeler\/results\/[^/?]+(\?.*)?$/, (r) => r.fulfill({ json: { belge: { kimlik: id, surum, govde: sonuc } } }));
  await page.route(/\/api\/arkon\/belgeler\/results\/.*\/yaz$/, (r) => { sonuc = (r.request().postDataJSON() as { govde: object }).govde; return r.fulfill({ json: { sonuc: 'yazildi', surum: ++surum } }); });
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => r.fulfill({ json: { eklenen: 1, reddedilen: [], uyarilar: [] } }));
  await page.route('**/api/adimli-emirler/9945/is-emirleri/*/giren-siniri', (r) => r.fulfill({ json: { giren: null, sayilan: 0, kesin: true } }));
  await page.route(`**${HATALI}-kayitlari/iptal-adayi*`, (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route(`**${HATALI}`, (r) => {
    k.govdeler.push(r.request().postDataJSON() as { adet: number });
    surum++;
    return r.fulfill({ json: { kayitId: 31, hedefEmir: { id: 9946, emirNo: 'UE-ORN-5452/1' }, kolAcildi: true, uyari: null, karantinaLotu: null, saglamLotu: null } });
  });
  return k;
}

const BOYLAR = [['1280x1000', 1280, 1000, 100], ['1280x800', 1280, 800, 100], ['768', 768, 1024, 100], ['360', 360, 780, 100], ['360-130', 360, 780, 130]] as const;
test.describe('muayenede kusurlu bulunan parça', () => {
  test.use({ hesap: 'ornek.kalite' });
  for (const opTipi of ['BM', 'GM'] as const) {
    for (const [ad, en, boy, yazi] of BOYLAR) {
      test(`${opTipi} ${ad}: pencere panelin üstünde açılır, ayrılınca panelin kaydı değişir`, async ({ page, ac }, bilgi) => {
        test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
        await page.setViewportSize({ width: en, height: boy });
        const k = await kur(page, `ekran-5452-${bilgi.testId}-${String(bilgi.repeatEachIndex)}-${String(bilgi.retry)}-${String(process.pid)}`, opTipi);
        const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
        const cek = async (adim: string) => {
          const tasma = await tasmaOlc(page);
          expect(tasma.belge, 'yatay kayma').toBeLessThanOrEqual(0);
          if (!klasor) return;
          const yol = `${klasor}/${ad}-${opTipi === 'BM' ? 'muayene' : 'gorsel'}-${adim}`;
          await page.screenshot({ path: `${yol}.png` });
          if (en === 360) writeFileSync(`${yol}.tasma.json`, JSON.stringify(tasma));
        };
        await ac('/uretim-terminali');
        await page.addStyleTag({ content: `html { font-size: ${String(yazi)}%; }` });
        const panel = page.locator('.tc-ay2-kalite, .tc-ay2-gorsel');
        // Dar ekranda panel iş adımlarındaki "Üretim"den açılır.
        const muayene = en >= 1280 ? page.getByRole('button', { name: /Muayene/ }).first() : page.locator('.tc-ay1-uretim').getByRole('button', { name: 'Üretim', exact: true });
        await expect(panel.or(muayene).first()).toBeVisible({ timeout: 15_000 });
        if (!await panel.isVisible()) await muayene.click();
        await panel.getByRole('button', { name: /^Çizik/ }).click();
        if (opTipi === 'BM') { await cek('1-secim'); await panel.getByRole('button', { name: 'Parça red · kaydet' }).click(); }

        const p = page.getByRole('dialog', { name: 'Hatalı parça' });
        await expect(p.getByLabel('Not')).toHaveValue(opTipi === 'BM' ? 'Muayene 1: Çizik' : 'Görsel kontrol: Çizik');
        await expect(p.getByRole('button', { name: 'Hatalı adedi artır' })).toBeEnabled({ enabled: opTipi === 'GM' });
        const not = await p.getByLabel('Not').evaluate((x) => { const r = x.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === x; });
        expect(not, 'not kutusu ekranda').toBe(true);
        if (opTipi === 'GM') await p.getByRole('button', { name: 'Hatalı adedi artır' }).click();
        const nedenler = p.getByRole('radiogroup', { name: 'Hata nedeni' }), neden = nedenler.getByRole('radio').filter({ visible: true }).first();
        if (await neden.count() === 0) await nedenler.getByRole('group', { name: 'Gruplar' }).getByRole('button').first().click();
        await neden.click();
        await cek('2-pencere');
        await p.getByRole('button', { name: 'Kaliteye ayır' }).click();

        await expect(p).toBeHidden();
        if (opTipi === 'BM') await expect(panel.locator('.tc-ay2-muayeneler > [data-durum="red"]')).toHaveCount(1);
        else await expect(panel).toContainText('kusurlu 2');
        await cek('3-sonuc');
        expect(k.govdeler.map((g) => [g.adet, g.aciklama])).toEqual([opTipi === 'BM' ? [1, 'Muayene 1: Çizik'] : [2, 'Görsel kontrol: Çizik']]);
      });
    }
  }
});
