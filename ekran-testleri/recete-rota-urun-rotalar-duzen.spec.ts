import type { Locator } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4098 c: Urun ve rotalar sayfasinda ust alan, rota sekmeleri ve revizyon cubugu tek yazi boyu ve tek kontrol boyu kullanir;
// ust alan panelle ayni cercevededir, kenarlar hizalidir; dar ekranda gorunum ve eylem dugmeleri tam genisliktir.
test.use({ hesap: 'ornek.yonetici' });

const yaziBoyu = (l: Locator) => l.evaluate((e) => getComputedStyle(e).fontSize);
const kutu = async (l: Locator) => {
  const k = await l.boundingBox();
  if (!k) throw new Error('kutu yok');
  return k;
};

test('urun ve rotalar ust alani tek olcek ve hizali', async ({ page, ac }) => {
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });

  const urun = sema.locator('.tc-rr1-top-sira > .tc-rr1-secim').first();
  const gorunum = sema.getByRole('group', { name: 'Görünüm' }).or(sema.locator('.tc-rr1-seg[aria-label="Görünüm"]')).first();
  const gorunumDugme = gorunum.locator('button').first();
  const rotaSekme = sema.locator('.tc-rr1-rotasekme').first();
  const revSec = sema.locator('.tc-rr1-revsec').first();
  const ust = sema.locator('.tc-rr1-top').first();
  const revbar = sema.locator('.tc-rr1-revbar').first();
  await expect(rotaSekme).toBeVisible();
  await expect(revSec).toBeVisible();

  // Tek yazi boyu: gorunum dugmesi ve rota sekmesi ayni boyda; genis ekranda secimler de ayni boyda. Telefonda secimler
  // ortak alan kuralindaki 16 px'te kalir (odaklaninca sayfa buyumesin), birbirine esittir.
  const dar = (page.viewportSize()?.width ?? 0) < 768;
  const boy = await yaziBoyu(gorunumDugme);
  expect(await yaziBoyu(rotaSekme)).toBe(boy);
  const secimBoyu = await yaziBoyu(urun);
  expect(await yaziBoyu(revSec)).toBe(secimBoyu);
  if (!dar) expect(secimBoyu).toBe(boy);

  // Tek kontrol boyu: ayni olcuyu tasiyan kontroller arasinda 2 px'ten fazla fark yok.
  const yukseklikler = await Promise.all([urun, gorunumDugme, rotaSekme, revSec].map(async (l) => (await kutu(l)).height));
  expect(Math.max(...yukseklikler) - Math.min(...yukseklikler)).toBeLessThanOrEqual(2);

  // Ust alan kart icinde ve sol/sag kenarlari revizyon cubuguyla hizali.
  expect(await ust.evaluate((e) => getComputedStyle(e).borderTopStyle)).toBe('solid');
  const u = await kutu(ust);
  const r = await kutu(revbar);
  expect(Math.abs(u.x - r.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(u.x + u.width - (r.x + r.width))).toBeLessThanOrEqual(1);

  if (dar) {
    // Dar ekranda gorunum secimi ve revizyon secimi ust alanin ic genisligini doldurur.
    const ic = await ust.evaluate((e) => {
      const s = getComputedStyle(e);
      return e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    });
    expect((await kutu(gorunum)).width).toBeGreaterThanOrEqual(ic - 2);
    expect((await kutu(revSec)).width).toBeGreaterThan((await kutu(revbar)).width * 0.8);
  } else if ((page.viewportSize()?.width ?? 0) >= 1280) {
    // Genis ekranda rota sekmesi ve revizyon secimi ayni satirda; 768'de rota sayisina gore alta inebilir.
    const s = await kutu(rotaSekme);
    const v = await kutu(revSec);
    expect(Math.abs(s.y + s.height / 2 - (v.y + v.height / 2))).toBeLessThanOrEqual(s.height);
  }
});
