import type { Page } from '@playwright/test';
import { expect, kontrolKutusu, kontroluOnayla, test, yazi130 } from './ortak.ts';
import { oncekinde, parca, sahteTerminal, type SahteHal } from './sahte-terminal.ts';

// 5114: işin dört adımı en alttaki şerittedir (Teslim al, Hazırlık, Üretim, Teslim et). Şerit yalnız görünüm değiştirir; yeri ve boyu hiçbir
// hâlde oynamaz, üstündeki tuşlara yanlışlıkla basılmayacak kadar uzaktır.
const akis = (page: Page) => page.locator('nav.tc-akis');
type Adim = 'al' | 'hazirlik' | 'uretim' | 'et';
const adim = (page: Page, id: Adim) => akis(page).locator(`[data-adim="${id}"]`);
const madde = { id: 1, sira: 1, ad: 'ORN aparatı bağla', aciklama: null, asama: 'on_hazirlik', zorunlu: true, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null };

async function ac(page: Page, git: (yol: string) => Promise<void>, hal: SahteHal = {}) {
  const kayit = await sahteTerminal(page, {}, hal);
  await git('/uretim-terminali');
  await expect(adim(page, 'uretim')).toContainText(hal.durum === 'queued' ? 'Başlamadı' : 'kaldı', { timeout: 20_000 });
  await expect(akis(page)).not.toContainText('Okunuyor');
  return kayit;
}
const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const yer = async (page: Page, secici: string) => {
  const k = await page.locator(secici).filter({ visible: true }).first().boundingBox();
  return k && [k.x, k.y, k.width, k.height].map(Math.round);
};
// Şeridin kesik yazısı, ekrandan taşan düğmesi ve üstündeki düğmelere en az 8 piksel kalmayan yeri.
const seritKusurlari = (page: Page) => page.evaluate(() => {
  const serit = document.querySelector('nav.tc-akis')!, s = serit.getBoundingClientRect(), kusur: string[] = [];
  for (const d of serit.querySelectorAll<HTMLElement>('button')) {
    const r = d.getBoundingClientRect(), orta = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5 || r.height < 44 || !d.contains(orta)) kusur.push(`düğme bütün değil: ${d.textContent ?? ''}`);
    for (const y of d.querySelectorAll<HTMLElement>('b, small')) if (y.scrollWidth > y.clientWidth + 1) kusur.push(`kesik: ${y.textContent ?? ''}`);
  }
  for (const d of document.querySelectorAll<HTMLElement>('.tc-ay1 button')) {
    if (serit.contains(d) || d.offsetParent === null) continue;
    const r = d.getBoundingClientRect(), orta = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (r.height === 0 || !orta || !(d.contains(orta) || orta.contains(d)) || r.right <= s.left || r.left >= s.right || r.top >= s.bottom) continue;
    if (s.top - r.bottom < 8) kusur.push(`şeride ${String(Math.round(s.top - r.bottom))} px: ${(d.getAttribute('aria-label') ?? d.textContent ?? '').trim()}`);
  }
  return kusur;
});

test.describe('iş akışı şeridi', () => {
  test.use({ hesap: 'ornek.operator1' });

  const HALLER: { ad: string; hal: SahteHal; yazi: Partial<Record<Adim, string>> }[] = [
    { ad: 'gelen var', hal: {}, yazi: { al: 'geldi', et: '4 hazır' } },
    { ad: 'eksik', hal: { gelen: false, cikan: [] }, yazi: { al: '22 eksik', et: 'Parça yok' } },
    // Önceki istasyonda bekleyen parça, eldeki kalan işe yetiyorsa "geldi" değildir.
    { ad: 'elde tam', hal: { gelen: false, cikan: [], eksik: false, bekleyen: [oncekinde] }, yazi: { al: 'Elde 30' } },
    { ad: 'önceki istasyonda', hal: { gelen: false, cikan: [], bekleyen: [oncekinde] }, yazi: { al: '5 geldi' } },
    { ad: 'hazırlık eksik', hal: { gelen: false, eksik: false, maddeler: [madde] }, yazi: { hazirlik: '1 madde' } },
    { ad: 'kalitede', hal: { gelen: false, eksik: false, cikan: [{ ...parca, kaliteDurumu: 'karantina' }] }, yazi: { et: '4 kalitede' } },
    { ad: 'okunamadı', hal: { stokBozuk: true }, yazi: { al: 'Okunmadı', et: 'Okunmadı' } },
  ];
  // Pencere boyları testin kendisindedir; her boy kendi düzeninin projesinde bir kez koşar.
  const BOYLAR = [['g360', 360, 640, false], ['g360', 360, 780, false], ['g360', 360, 780, true], ['g768', 768, 1024, false], ['g1280', 1280, 800, false], ['g1280', 1280, 800, true], ['g1280', 1706, 960, false]] as const;
  for (const [proje, en, boy, buyuk] of BOYLAR) for (const durum of ['queued', 'running'] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''} ${durum === 'queued' ? 'başlamamış' : 'süren'} iş: yedi malzeme hâlinde şeridin ve ana tuşun yeri aynı`, async ({ page, ac: git }, bilgi) => {
      test.skip(bilgi.project.name !== proje, 'pencere boyu testin kendisinde');
      test.slow();
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      const olcum: { ad: string; serit: unknown; tus: unknown }[] = [];
      for (const { ad, hal, yazi } of HALLER) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await ac(page, git, { ...hal, durum });
        for (const [id, y] of Object.entries(yazi)) await expect(adim(page, id as Adim), ad).toContainText(y);
        const tus = page.getByRole('button', { name: durum === 'queued' ? /^İşi Başlat/ : /^İyi( parça)? \+1/ }).filter({ visible: true }).first();
        await expect(tus, `${ad}: ana tuş kaydırmadan görünür`).toBeInViewport({ ratio: 1 });
        olcum.push({ ad, serit: await yer(page, 'nav.tc-akis'), tus: Object.values((await tus.boundingBox())!).map(Math.round) });
        expect(await seritKusurlari(page), ad).toEqual([]);
        expect(await tasma(page), ad).toBeLessThanOrEqual(0);
      }
      for (const o of olcum) expect(o, 'yer değişti').toEqual({ ...olcum[0], ad: o.ad });
    });
  }

  for (const [proje, en, boy] of [['g360', 360, 780], ['g768', 768, 1024], ['g1280', 1100, 800], ['g1280', 1280, 800]] as const) {
    test(`${String(en)}x${String(boy)}: başlamamış işte dört adıma çift dokunma işi başlatmaz; şerit her görünümde aynı yerdedir`, async ({ page, ac: git }, bilgi) => {
      test.skip(bilgi.project.name !== proje, 'pencere boyu testin kendisinde');
      test.slow();
      await page.setViewportSize({ width: en, height: boy });
      const kayit = await ac(page, git, { durum: 'queued', maddeler: [madde] });
      const yeri = await yer(page, 'nav.tc-akis');
      const sekmeler = page.getByRole('navigation', { name: /^(Terminal görünümleri|Açılır sekmeler)$/ }).filter({ visible: true }).getByRole('button');
      const kapat = async () => { for (let n = 0; n < 3 && await page.getByRole('dialog').filter({ visible: true }).count() > 0; n += 1) await page.keyboard.press('Escape'); };
      const n = await sekmeler.count();
      expect(n).toBeGreaterThanOrEqual(3);
      for (let i = 0; i < n; i += 1) for (const id of ['al', 'hazirlik', 'uretim', 'et'] as const) {
        await sekmeler.nth(i).click();
        await kapat();
        const k = (await adim(page, id).boundingBox())!;
        await page.mouse.click(k.x + k.width / 2, k.y + k.height / 2);
        await page.mouse.dblclick(k.x + k.width / 2, k.y + k.height / 2);
        await kapat();
        expect(await yer(page, 'nav.tc-akis'), `sekme ${String(i)}, ${id}`).toEqual(yeri);
        await expect(adim(page, 'uretim')).toContainText('Başlamadı');
      }
      expect(kayit.olaylar).toEqual([]);
      expect(kayit.yazilan).toEqual([]);
    });
  }

  test('hedef dolunca Teslim et, teslimden sonra İşi bitir; iş bitince şimdiki adım kalmaz', async ({ page, ac: git, ag }) => {
    const kayit = await ac(page, git, { gelen: false, eksik: false, iyi: 29 });
    const simdiki = akis(page).locator('[aria-current="step"]');
    await expect(simdiki).toHaveAttribute('data-adim', 'uretim');
    await page.getByRole('button', { name: /^İyi( parça)? \+1/ }).filter({ visible: true }).first().click();
    await expect(simdiki).toHaveAttribute('data-adim', 'et');
    await adim(page, 'et').click();
    await page.locator('.tc-ay1-malzeme').getByRole('button', { name: /^Teslim et: ORN burç/ }).click();
    await expect(kontrolKutusu(page)).toBeVisible();
    expect(kayit.yazilan).toEqual([]);
    await kontroluOnayla(page);
    await expect.poll(() => kayit.yazilan).toEqual(['teslimler/gonder']);
    await expect(simdiki).toHaveAttribute('data-adim', 'uretim');
    await expect(adim(page, 'uretim')).toContainText('Bitirin');
    await adim(page, 'uretim').click();
    expect(kayit.olaylar.filter((x) => x.state === 'done')).toEqual([]);
    await page.getByRole('button', { name: /işi bitir/i }).filter({ visible: true }).first().click({ delay: 1_600 });
    await expect.poll(() => kayit.olaylar.filter((x) => x.state === 'done').length).toBe(1);
    await expect(simdiki).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('iş yokken şeridin yerine dokunulur, iş o anda gelirse kayıt yazılmaz', async ({ page, ac: git }) => {
    const kayit = await sahteTerminal(page, {}, { durum: 'queued' });
    let gelsin = (): void => {};
    const bekle = new Promise<void>((tamam) => { gelsin = tamam; });
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, async (r) => { await bekle; return r.fallback(); });
    await git('/uretim-terminali');
    const bos = page.locator('.tc-akis');
    await expect(bos).toBeVisible({ timeout: 20_000 });
    const k = (await bos.boundingBox())!;
    const dokun = async () => { for (const x of [0.12, 0.38, 0.62, 0.88]) await page.mouse.click(k.x + k.width * x, k.y + k.height / 2); };
    await dokun();
    gelsin();
    await dokun();
    await expect(adim(page, 'uretim')).toContainText('Başlamadı', { timeout: 20_000 });
    await dokun();
    // Yer tutucu ile şerit aynı kutudadır: gelen iş hiçbir tuşu itmez.
    const s = (await akis(page).boundingBox())!;
    expect([s.x, s.y, s.width, s.height].map(Math.round)).toEqual([k.x, k.y, k.width, k.height].map(Math.round));
    expect(kayit.olaylar).toEqual([]);
    expect(kayit.yazilan).toEqual([]);
  });

  for (const [en, boy] of [[740, 360], [844, 390], [568, 320]] as const) {
    test(`${String(en)}x${String(boy)} yatık telefon: şerit sağ sütunda, sekmeler solun üstünde, taşma yok`, async ({ page, ac: git }, bilgi) => {
      test.skip(bilgi.project.name !== 'g360', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      await ac(page, git);
      const [serit, sekme, sayac] = await Promise.all(['nav.tc-akis', '.tc-ay1-alt-gezinme', '.tc-ie-sayi > b'].map((x) => page.locator(x).filter({ visible: true }).first().boundingBox()));
      expect(serit!.x).toBeGreaterThanOrEqual(sekme!.x + sekme!.width - 1);
      expect(sekme!.y + sekme!.height).toBeLessThanOrEqual(sayac!.y + 1);
      await expect(page.getByRole('button', { name: /^İyi( parça)? \+1/ }).filter({ visible: true }).first()).toBeInViewport({ ratio: 1 });
      expect(await seritKusurlari(page)).toEqual([]);
      expect(await tasma(page)).toBeLessThanOrEqual(0);
    });
  }
});
