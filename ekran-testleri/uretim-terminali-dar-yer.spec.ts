import type { Page } from '@playwright/test';
import { expect, test, yazi130 } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';
import { tasmaOlc } from './tasma.ts';

// 5148: yatık telefon ve büyük yazıda kesilen ya da örtülen yer kalmaz. İşler tarayıcıda uydurulur (ORN- sentetik); kayıt sunucuya yazılmaz.
test.use({ hesap: 'ornek.operator1' });
const DOKUNMA = 44;
async function durdur(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Durdur/ }).first().click();
  const pencere = page.getByRole('dialog', { name: /^Neden durdu\?/ });
  const [grup, neden] = [pencere.locator('.tc-dn-grup-tusu').first(), pencere.locator('.tc-dn-karolar .tc-dn-karo:not([data-kilitli]), .tc-dn-grup .tc-dn-karo:not([data-kilitli])').first()];
  // Kilit sürerken dokunuş alınmaz; neden görünene kadar gruba yeniden dokunulur.
  await expect(async () => { if (await grup.isVisible()) await grup.click(); await expect(neden).toBeVisible({ timeout: 1_000 }); }).toPass({ timeout: 15_000 });
  await neden.click();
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

const UZUN = { no: 'ORN.P.UZUNKOD.00097-MM-ORN-00005-26-12-013', part: 'ORN dişli muhafaza kapağı uzun ad', priority: 'urgent' };
for (const buyuk of [false, true]) test(`uzun iş numarası sonuna kadar okunur${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }) => {
  if (buyuk) await yazi130(page);
  await sahteTerminal(page, UZUN);
  await ac('/uretim-terminali');
  const no = page.locator('.tc-ie-kimlik > h2');
  await expect(no).toHaveText(UZUN.no);
  // Kart taşanı gizler: yazının kendisi kartın iç genişliğinde kalmalı.
  expect(await no.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); const k = e.closest('.tc-ie-is')!; return k.getBoundingClientRect().right - parseFloat(getComputedStyle(k).paddingRight) - r.getBoundingClientRect().right; })).toBeGreaterThanOrEqual(-0.5);
});

// Numara uzun, ölçü yatık: iş adına dokunan bilgiyi, operasyona dokunan rotayı açar.
for (const [en, boy, buyuk] of [[568, 320, false], [740, 360, false], [844, 390, true]] as const) test(`yatık telefon ${String(en)}x${String(boy)}${buyuk ? ' (%130 yazı)' : ''}: iş adı ile operasyon üst üste binmez, operasyon okunur`, async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'ölçü testin içinde verilir');
  await page.setViewportSize({ width: en, height: boy });
  if (buyuk) await yazi130(page);
  await sahteTerminal(page, UZUN);
  await ac('/uretim-terminali');
  await page.locator('.tc-ie-bant').waitFor();
  const [ad, op] = await Promise.all(['.tc-ie-ad', '.tc-ie-kimlik > button'].map(async (s) => (await page.locator(s).boundingBox())!));
  expect(Math.min(ad!.height, op!.height)).toBeGreaterThanOrEqual(DOKUNMA);
  expect(ad!.x + ad!.width).toBeLessThanOrEqual(op!.x);
  // Ne numara ne operasyon ne "Acil" kesilir; yazılar birbirinin üstüne düşmez.
  const acil = (await page.locator('.tc-ie-acil').boundingBox())!;
  expect(acil.x + acil.width).toBeLessThanOrEqual(ad!.x + ad!.width + 1);
  for (const e of [page.locator('.tc-ie-kimlik > h2'), page.locator('.tc-ie-kimlik > button')]) expect(await e.evaluate((x) => [getComputedStyle(x).textOverflow === 'ellipsis' && x.scrollWidth > x.clientWidth, x.getBoundingClientRect().right > x.closest('.tc-ie-is')!.getBoundingClientRect().right])).toEqual([false, false]);
  const yazi = await page.locator('.tc-ie-ad > b, .tc-ie-kimlik > button, .tc-ie-kimlik > h2').evaluateAll((l) => l.map((e) => { const r = document.createRange(); r.selectNodeContents(e); const k = r.getBoundingClientRect(); return { ust: k.top, alt: Math.min(k.bottom, e.getBoundingClientRect().bottom) }; }));
  expect(Math.max(yazi[0]!.alt, yazi[2]!.alt)).toBeLessThanOrEqual(yazi[1]!.ust + 1);
  await expect(page.locator('.tc-ie-sayi').first()).toBeInViewport({ ratio: 1 });
  const alt = { x: ad!.x + ad!.width - 4, y: ad!.y + ad!.height - 4 };
  await page.mouse.click(alt.x, alt.y);
  await expect(page.getByRole('dialog', { name: 'İş ayrıntısı' })).toBeVisible();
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
