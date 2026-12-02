import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// Büyük pencere (4149 a): yan pencere (form ve ayrıntı) masaüstünde ve tablette ortadadır, perde kenarında ince boşluk kalır, en
// çok 1200 px'tir; uzun içerikte görüntü boyunca uzanır, kısa içerikte içerik kadardır ve dikeyde ortadadır. Telefonda bütün
// görüntüyü kaplar. Dar yan çekmeceye dönüş bu testi kırar.
const pencereAc = (sayfa: Page, uzun: boolean) => sayfa.evaluate((u) => {
  document.querySelector('#deneme-perde')?.remove();
  const perde = document.createElement('div');
  perde.id = 'deneme-perde';
  perde.className = 'tc-perde';
  perde.innerHTML = `<div class="tc-pencere tc-pencere-yan" role="dialog" aria-label="Deneme">
    <header class="tc-pencere-ust"><h2 class="tc-pencere-baslik">Deneme</h2></header>
    <div class="tc-pencere-govde"><div style="height:${u ? '3000px' : '40px'}">form</div></div></div>`;
  document.body.append(perde);
}, uzun);
const olc = (sayfa: Page) => sayfa.locator('.tc-pencere-yan').evaluate((p) => {
  const r = p.getBoundingClientRect();
  return { x: Math.round(r.x), y: Math.round(r.y), en: Math.round(r.width), boy: Math.round(r.height) };
});

test('yan pencere kısa içerikte içerik kadardır ve dikeyde ortadadır', async ({ page, ac }) => {
  const { width: en, height: boy } = page.viewportSize()!;
  test.skip(en < 768, 'telefonda tam ekran');
  await ac('/');
  await pencereAc(page, false);
  const k = await olc(page);
  expect(k.boy).toBeLessThan(boy / 2);
  expect(Math.abs(k.y - (boy - k.boy) / 2)).toBeLessThanOrEqual(1);
});

test('yan pencere ortada büyük açılır, telefonda tam ekran', async ({ page, ac }) => {
  await ac('/');
  await pencereAc(page, true);
  const { width: en, height: boy } = page.viewportSize()!;
  const k = await olc(page);
  if (en < 768) {
    expect(k).toEqual({ x: 0, y: 0, en, boy });
    return;
  }
  const bosluk = 24;
  const beklenen = Math.min(en - 2 * bosluk, 1200);
  expect(k).toEqual({ x: Math.round((en - beklenen) / 2), y: bosluk, en: beklenen, boy: boy - 2 * bosluk });
});
