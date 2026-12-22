import { expect, test, yazi130 } from './ortak.ts';

// 4234: yazı değişkenleri rem; tarayıcının yazı boyu ayarı (kökte %130) bütün yazı ölçülerini aynı oranda büyütür.
// Değişkenler px'e dönerse yazi130 kullanan öbür testler taşma aramaya devam eder ama yazı büyümez; bu test kırmızı olur.
const BEKLENEN: Record<string, number> = { '--yazi-xs': 12, '--yazi-s': 14, '--yazi-m': 16, '--yazi-l': 18, '--yazi-xl': 24, '--yazi-baslik': 28 };

test('kökte %130 yazı boyunda yazı değişkenleri ve ortak düğme yazısı 1,3 kat büyür', async ({ page, ag, ac }) => {
  await yazi130(page);
  await ac('/malzemeler');
  const dugme = page.getByRole('button', { name: 'Diğer', exact: true });
  await expect(dugme).toBeVisible();
  const olcu = await page.evaluate((adlar) => {
    const kok = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const yazilar: Record<string, number> = {};
    for (const ad of adlar) {
      const d = document.createElement('span');
      d.style.fontSize = `var(${ad})`;
      document.body.append(d);
      yazilar[ad] = Number.parseFloat(getComputedStyle(d).fontSize);
      d.remove();
    }
    return { kok, yazilar };
  }, Object.keys(BEKLENEN));
  expect(olcu.kok).toBeCloseTo(16 * 1.3, 1);
  for (const [ad, px] of Object.entries(BEKLENEN)) expect(olcu.yazilar[ad], ad).toBeCloseTo(px * 1.3, 1);
  const dugmeYazisi = await dugme.evaluate((d) => Number.parseFloat(getComputedStyle(d).fontSize));
  expect([14 * 1.3, 16 * 1.3].some((b) => Math.abs(dugmeYazisi - b) < 0.1), `düğme yazısı ${String(dugmeYazisi)} px`).toBe(true);
  expect(ag.hatalar).toEqual([]);
});
