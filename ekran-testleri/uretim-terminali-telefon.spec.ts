import { expect, test, ustCubukCakisanlar, yazi130 } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4294 (sürüm 3 a): telefon ve dik tablette Üretim Terminali uygulama düzeni. Paketler tarayıcıda uydurulur (ORN- sentetik).
test.use({ hesap: 'ornek.operator1' });

const paket = (n: number) => ({
  id: `ekran-tel-${String(n)}`, no: `ORN-UE-0029${String(n)}`, opType: 'cnc', st: {}, partNo: `ORN-MM-0000${String(n)}`, part: 'ORN FLANŞ', proje: 'ORN-P', rev: 'B',
  op: `Op ${String(n * 10 + 50)} · Tornalama ve delik delme`, machine: 'ORN-TORNA-1', mc: 'ORN-CNC-T1', target: 40, cycle: 30, due: '2026-12-31', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], steps: [], seq: n, status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Ekran',
});

async function ac(page: Page, git: (yol: string) => Promise<void>, buyuk = false): Promise<void> {
  const t = String(Date.now());
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [1, 2].map((n) => ({ kimlik: `${t}-${String(n)}`, surum: 1, govde: { ...paket(n), id: `${t}-${String(n)}` } })) } }));
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  if (buyuk) await yazi130(page);
  await git('/uretim-terminali');
  await expect(page.getByRole('navigation', { name: 'Terminal görünümleri' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Op 60 · Tornalama ve delik delme').first()).toBeVisible({ timeout: 15_000 });
}
const gezinme = (page: Page) => page.getByRole('navigation', { name: 'Terminal görünümleri' });

test.describe('telefon ve dik tablet', () => {
  test.beforeEach(({}, bilgi) => { test.skip(bilgi.project.name === 'g1280', 'geniş ekran düzeni değişmez'); });

  test('terminal şeridi kabuğun üst çubuğunda; tek çubuk, çakışma yok; Kayıt gir dairesi gizli', async ({ page, ac: git }) => {
    await ac(page, git);
    await expect(page.locator('.tc-kabuk-yuva .tc-ay1-mobil-ust')).toBeVisible();
    await expect(page.locator('.tc-ay1-gorunum .tc-ay1-mobil-ust, .tc-ay1-dar:not(.tc-ay1-kabukta) > .tc-ay1-mobil-ust')).toHaveCount(0);
    expect(await ustCubukCakisanlar(page)).toEqual([]);
    // Tek satır: şerit üst çubuğu büyütmez (düğme yüksekliği + kenar payı).
    expect((await page.locator('.tc-kabuk-ust').boundingBox())!.height).toBeLessThanOrEqual(72);
    await expect(page.locator('.tc-kabuk-alt-kayit')).toBeHidden();
  });

  test('başka sayfaya geçince terminal şeridi üst çubuktan kalkar, Kayıt gir dairesi (telefonda) görünür', async ({ page, ac: git }, bilgi) => {
    await ac(page, git);
    await expect(page.locator('.tc-kabuk-alt-kayit')).toBeHidden();
    await page.evaluate(() => { history.pushState(null, '', '/'); dispatchEvent(new PopStateEvent('popstate')); });
    await expect(page.locator('.tc-kabuk-yuva .tc-ay1-mobil-ust')).toHaveCount(0, { timeout: 10_000 });
    if (bilgi.project.name === 'g360') await expect(page.locator('.tc-kabuk-alt-kayit')).toBeVisible();
  });

  test('küçült -> İşler, şimdiki iş çubuğu; Daha > Analiz; çubuğa dokununca aynı iş tam ekranda', async ({ page, ac: git }) => {
    await ac(page, git);
    await page.getByRole('button', { name: 'Küçült, işlere dön' }).click();
    await expect(gezinme(page).getByRole('button', { name: 'İşler' })).toHaveAttribute('aria-current', 'page');
    const mini = page.getByRole('group', { name: 'Şimdiki iş' });
    await expect(mini).toContainText('Op 60');
    await gezinme(page).getByRole('button', { name: 'Daha' }).click();
    await page.getByRole('dialog', { name: 'Diğer görünümler' }).getByRole('button', { name: 'Analiz' }).click();
    await expect(gezinme(page).getByRole('button', { name: 'Daha' })).toHaveText('Analiz');
    await mini.getByRole('button', { name: 'Şimdiki işi aç' }).click();
    await expect(page.getByRole('button', { name: 'Küçült, işlere dön' })).toBeVisible();
    await expect(page.locator('.tc-ay1-is-baslik').first()).toContainText('Op 60');
    await expect(mini).toHaveCount(0);
  });

  for (const buyuk of [false, true]) test(`içerik alt bölgenin üstünde biter (en alta kaydırınca son öğe görünür)${buyuk ? ', %130 yazı' : ''}`, async ({ page, ac: git }) => {
    await ac(page, git, buyuk);
    for (const gorunum of ['tam ekran', 'İşler']) {
      if (gorunum === 'İşler') {
        await page.getByRole('button', { name: 'Küçült, işlere dön' }).click();
        await expect(page.getByRole('group', { name: 'Şimdiki iş' })).toBeVisible();
      }
      await expect(async () => {
      const sonuc = await page.evaluate(() => {
        const g = document.querySelector('.tc-ay1-gorunum');
        const alt = document.querySelector('.tc-ay1-alt');
        if (!g || !alt) return null;
        g.scrollTop = g.scrollHeight;
        const son = [...g.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().height > 0).at(-1);
        return son ? { son: son.getBoundingClientRect().bottom, alt: alt.getBoundingClientRect().top } : null;
      });
        expect(sonuc, gorunum).not.toBeNull();
        expect(sonuc!.son, gorunum).toBeLessThanOrEqual(sonuc!.alt + 1);
      }).toPass({ timeout: 5_000 });
    }
  });

  test('%130 yazıda sekme adları ve şimdiki iş çubuğu kesilmez, taşma yok', async ({ page, ac: git }) => {
    await ac(page, git, true);
    await page.getByRole('button', { name: 'Küçült, işlere dön' }).click();
    const kesik = await page.evaluate(() => [...document.querySelectorAll('.tc-ay1-alt-gezinme button, .tc-ay1-mini-dugme')]
      .filter((e) => e instanceof HTMLElement && e.scrollWidth > e.clientWidth + 1).map((e) => e.getAttribute('aria-label')));
    expect(kesik).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test('dik tablette alt bölge sol menü şeridinin sağından başlar', async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g768', 'yalnız dik tablet');
  await ac(page, git);
  const menu = await page.locator('.tc-kabuk-menu').boundingBox();
  const alt = await page.locator('.tc-ay1-alt').boundingBox();
  expect(alt!.x).toBeGreaterThanOrEqual(Math.round(menu!.x + menu!.width) - 1);
});

test('geniş ekranda uygulama düzeni yok (bugünkü terminal)', async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'yalnız geniş');
  const t = String(Date.now());
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: t, surum: 1, govde: { ...paket(1), id: t } }] } }));
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await git('/uretim-terminali');
  await expect(page.getByText('Op 60 · Tornalama ve delik delme').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.tc-ay1-dar[data-uygulama]')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Şimdiki iş' })).toHaveCount(0);
});
