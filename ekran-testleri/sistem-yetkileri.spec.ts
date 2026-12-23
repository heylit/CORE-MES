import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4100: Sistem yetkileri dar ekranda kullanılır kalır (Arayüz 4100-4): matris ilk ekranda başlar, sabit ilk sütun rol sütunlarını
// yutmaz, süzgeç değeri kırpılmaz.
test.use({ hesap: 'ornek.yonetici' });

const DAR = 479;

async function olc(page: Page) {
  const g = page.viewportSize()!;
  const tablo = page.getByRole('table', { name: 'Sistem yetkileri matrisi' });
  await expect(tablo).toBeVisible();
  const kirpik = await page.evaluate(() => {
    const s = [...document.querySelectorAll('select')].find((e) => e.labels?.[0]?.textContent?.trim() === 'Tür');
    if (!s) return null;
    const yazi = s.options[s.selectedIndex]?.text ?? '';
    const c = document.createElement('canvas').getContext('2d')!;
    const st = getComputedStyle(s);
    c.font = st.font;
    return c.measureText(yazi).width > s.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
  });
  expect(kirpik, `${String(g.width)} px'te Tür seçiminin değeri kırpıldı`).toBe(false);
  if (g.width > DAR) return;
  const ilk = await tablo.locator('thead th').first().boundingBox();
  expect(ilk!.width, `${String(g.width)} px'te ilk sütun çok geniş`).toBeLessThanOrEqual(g.width * 0.3);
  const ust = await tablo.boundingBox();
  expect(ust!.y, `${String(g.width)} px'te matris ilk ekranın dışında başlıyor`).toBeLessThan(g.height);
}

test('Sistem yetkileri: matris dar ekranda ilk ekranda, ilk sütun dar, süzgeç değeri tam', async ({ page, ag, ac }) => {
  await ac('/personel/sistem-yetkileri');
  await olc(page);
  expect(ag.hatalar).toEqual([]);
});

test('Sistem yetkileri: yukarı aşağı yalnız sayfa kayar; rol başlıkları ve iş adı yerinde kalır', async ({ page, ag, ac }) => {
  await ac('/personel/sistem-yetkileri');
  const tablo = page.getByRole('table', { name: 'Sistem yetkileri matrisi' });
  await expect(tablo).toBeVisible();
  const o = await page.locator('main.tc-kabuk-icerik').evaluate((m) => {
    const kap = m.querySelector<HTMLElement>('.tc-sy-kap')!;
    m.scrollTop = m.scrollHeight / 2;
    kap.scrollLeft = 150;
    const kayar = [...m.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && e.checkVisibility()).map((e) => e.className);
    return {
      kayar, sayfa: m.scrollTop, yana: kap.scrollLeft,
      baslik: Math.round(kap.querySelector('thead th:last-child')!.getBoundingClientRect().top - m.getBoundingClientRect().top),
      isAdi: Math.round(kap.querySelector('tbody .tc-sy-ilk')!.getBoundingClientRect().left - kap.getBoundingClientRect().left),
    };
  });
  expect(o.kayar, 'sayfanın içinde ikinci dikey kaydırma').toEqual([]);
  expect(o.sayfa).toBeGreaterThan(500);
  expect(o.yana).toBe(150);
  expect(o.baslik, 'rol başlıkları görünen alanın üstünde değil').toBe(0);
  expect(o.isAdi, 'iş adı sütunu yana kayınca gitti').toBeLessThanOrEqual(1);
  expect(ag.hatalar).toEqual([]);
});
