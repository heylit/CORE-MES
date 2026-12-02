import { expect, test } from './ortak.ts';

// Büyük pencere (4149 a): yan pencere (form ve ayrıntı) masaüstünde ve tablette ortadadır, perde kenarında ince boşluk kalır, en
// çok 1200 px'tir ve görüntü boyunca uzanır; telefonda bütün görüntüyü kaplar. Dar yan çekmeceye dönüş bu testi kırar.
test('yan pencere ortada büyük açılır, telefonda tam ekran', async ({ page, ac }) => {
  await ac('/');
  await page.evaluate(() => {
    const perde = document.createElement('div');
    perde.className = 'tc-perde';
    perde.innerHTML = `<div class="tc-pencere tc-pencere-yan" role="dialog" aria-label="Deneme">
      <header class="tc-pencere-ust"><h2 class="tc-pencere-baslik">Deneme</h2></header><div class="tc-pencere-govde">form</div></div>`;
    document.body.append(perde);
  });
  const { width: en, height: boy } = page.viewportSize()!;
  const k = await page.locator('.tc-pencere-yan').evaluate((p) => {
    const r = p.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), en: Math.round(r.width), boy: Math.round(r.height) };
  });
  if (en < 768) {
    expect(k).toEqual({ x: 0, y: 0, en, boy });
    return;
  }
  const bosluk = 24;
  const beklenen = Math.min(en - 2 * bosluk, 1200);
  expect(k).toEqual({ x: Math.round((en - beklenen) / 2), y: bosluk, en: beklenen, boy: boy - 2 * bosluk });
});
