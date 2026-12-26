import type { Page } from '@playwright/test';
import { expect, test, yazi130 } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';
import { tasmaOlc } from './tasma.ts';

// 5148: yatık telefon ve büyük yazıda kesilen ya da örtülen yer kalmaz. İşler tarayıcıda uydurulur (ORN- sentetik); kayıt sunucuya yazılmaz.
test.use({ hesap: 'ornek.operator1' });
const DOKUNMA = 44;
async function durdur(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Durdur/ }).first().click();
  await page.getByRole('dialog').locator('.tc-ay1-neden, .tc-ie-neden, button').filter({ hasNotText: /Vazgeç|Kapat/ }).nth(1).click();
}
const ISLER = [{ ek: { no: 'UE-ORN-IKI', part: 'ORN dişli muhafaza kapağı uzun ad', proje: 'ORN-PROJE-7' } }, ...['UC', 'DORT', 'BES', 'ALTI', 'YEDI', 'SEKIZ', 'DOKUZ'].map((n) => ({ ek: { no: `UE-ORN-${n}`, part: 'ORN mil' } }))];

for (const [en, boy, buyuk] of [[568, 320, false], [844, 390, true]] as const) test(`yatık telefon ${String(en)}x${String(boy)}${buyuk ? ' (%130 yazı)' : ''}: sayılan adet kaydırmadan görünür`, async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'ölçü testin içinde verilir');
  await page.setViewportSize({ width: en, height: boy });
  if (buyuk) await yazi130(page);
  await sahteTerminal(page);
  await ac('/uretim-terminali');
  const sayac = page.locator('.tc-ie-sayi').first();
  await expect(sayac).toBeInViewport({ ratio: 1 });
  // Sayı alttaki tuşların altında kalmaz.
  expect(await sayac.evaluate((e) => { const k = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(k.x + k.width / 2, k.y + k.height / 2)); })).toBe(true);
  for (const x of await page.locator('.tc-ie-kimlik > button').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().height))) expect(x).toBeGreaterThanOrEqual(DOKUNMA);
  expect(await tasmaOlc(page)).toMatchObject({ belgeFazla: 0, anaFazla: 0 });

  // Duran işte de sayı ve "Geri al" ilk ekrandadır; duruş nedeni kesilmeden yazar.
  await durdur(page);
  const hal = page.locator('.tc-ie-hal small').first();
  await expect(hal).toContainText('·');
  expect(await hal.evaluate((e) => [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight].filter((x) => x > 1))).toEqual([]);
  for (const x of [sayac, page.locator('.tc-ie-geri')]) await expect(x).toBeInViewport({ ratio: 1 });
});

for (const buyuk of [false, true]) test(`durdurunca "Geri al" kesilmeden okunur${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }) => {
  if (buyuk) await yazi130(page);
  await sahteTerminal(page);
  await ac('/uretim-terminali');
  await durdur(page);
  const geri = page.locator('.tc-ie-geri');
  await expect(geri).toBeVisible();
  expect(await geri.locator(':is(b, small, small > span):visible').evaluateAll((l) => l.flatMap((e) => [e.scrollWidth - e.clientWidth, getComputedStyle(e).display === 'inline' ? 0 : e.scrollHeight - e.clientHeight]).filter((x) => x > 1))).toEqual([]);
});

test('uzun kart kaydırılınca düğmenin yazısı görünen parçada kalır', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g768', 'düğme kartın yanında durur; 360 genişlikte altına iner');
  await sahteTerminal(page, {}, { digerleri: ISLER });
  await ac('/uretim-terminali');
  await page.locator('.tc-ie-bant').waitFor();
  await page.getByRole('button', { name: /^Sıradaki/ }).first().click();
  const tus = page.getByRole('button', { name: 'UE-ORN-IKI · başlat' });
  await expect(tus).toBeVisible();
  // Kart, yarıdan çoğu kesilene kadar kaydırılır.
  const fark = await tus.evaluate((e) => {
    let k = e.parentElement!;
    while (!(/auto|scroll/.test(getComputedStyle(k).overflowY) && k.scrollHeight > k.clientHeight)) k = k.parentElement!;
    const kutu = k.getBoundingClientRect(), b = e.getBoundingClientRect();
    k.scrollTop += b.top - kutu.top + b.height * 0.6;
    const y = e.querySelector('span')!.getBoundingClientRect(), s = e.getBoundingClientRect();
    return { kesik: kutu.top - s.top, ust: y.top - kutu.top, alt: s.bottom - y.bottom };
  });
  expect(fark.kesik).toBeGreaterThan(80);
  expect(fark.ust).toBeGreaterThanOrEqual(0);
  expect(fark.alt).toBeGreaterThanOrEqual(0);
});

// Büyük yazıda saat kutusunun boyu değişmez: vardiya satırı altında yarım görünmez.
for (const buyuk of [false, true]) test(`1280'de saatin altındaki vardiya satırı tam görünür${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'saat kutusu geniş düzendedir');
  if (buyuk) await yazi130(page);
  await sahteTerminal(page);
  await ac('/uretim-terminali');
  const olcu = await page.locator('.tc-ay1-saat-buyuk').evaluate((k) => {
    const [kutu, saat, satir] = [k, k.querySelector('b')!, k.querySelector('small')!].map((e) => e.getBoundingClientRect());
    return { ust: saat!.top - kutu!.top, ara: satir!.top - saat!.bottom, alt: kutu!.bottom - satir!.bottom, kesik: k.querySelector('small')!.scrollHeight - k.querySelector('small')!.clientHeight };
  });
  expect(olcu.kesik, JSON.stringify(olcu)).toBeLessThanOrEqual(0);
  for (const x of [olcu.ust, olcu.ara, olcu.alt]) expect(x, JSON.stringify(olcu)).toBeGreaterThanOrEqual(-1);
});
