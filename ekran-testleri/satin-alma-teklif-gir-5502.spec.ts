import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { tedarikciIslemi } from './teklif-ekrani.ts';
import { sunucuKur, TALEP_ID, talepler, teklifId, zorTalepler } from './satin-alma-karsilastirma-5448.veri.ts';

// 5502: ortak özetli form, ilk ekranı "Teklif gir". Cevaplar sentetiktir (ORN-).
const YOL = `/satin-alma/teklifler?talep=${TALEP_ID}`;
const FIRMA = 'ORN Rulman Ltd.', CUBUK = 'ORN 1.2379 Ø40 çubuk';
const pencere = (page: Page) => page.getByRole('dialog', { name: /^Teklif gir/ });
const fiyatlar = (page: Page) => pencere(page).getByRole('textbox', { name: /: birim fiyat$/ });
const kaydet = (page: Page) => pencere(page).getByRole('button', { name: /^Kaydet/ });
const alanlar = (page: Page) => pencere(page).locator('.tc-ozf-ana');
// Kutusuna ya da ekrana sığmayan yazı: pencere kendi içinde kırptığı için belge ölçüsü bunu göstermez.
const kesilenler = (page: Page) => pencere(page).evaluate((p) => [...p.querySelectorAll<HTMLElement>('input, select, button, b, small, span, h2, h3')].filter((e) => {
  const k = e.getBoundingClientRect();
  return k.width > 1 && ((e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') || k.right > window.innerWidth + 1);
}).map((e) => `${e.tagName}: ${(e instanceof HTMLInputElement ? e.value : e.textContent ?? '').slice(0, 40)}`));
async function acik(page: Page, ac: (yol: string) => Promise<unknown>, liste = talepler()) {
  const s = await sunucuKur(page, liste);
  await ac(YOL);
  await tedarikciIslemi(page, FIRMA, 'Teklif gir');
  await expect(fiyatlar(page)).toHaveCount(5);
  return s;
}

test.describe('5502 Teklif gir', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('masaüstünde beş kalemli form kaydırmadan görünür; Kaydet her genişlikte ekrandadır', async ({ page, ac }) => {
    await acik(page, ac);
    if (page.viewportSize()!.width === 1280) expect(await alanlar(page).evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
    await expect(fiyatlar(page).first()).toBeFocused();
    await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
    await alanlar(page).evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
  });

  for (const buyuk of [false, true]) test(`en uzun değerler kesilmez, form yana taşmaz${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await acik(page, ac);
    await pencere(page).getByRole('radio', { name: /EUR/ }).check();
    await pencere(page).getByRole('textbox', { name: /^Teklif günü kuru/ }).fill('50,1234');
    for (const k of await fiyatlar(page).all()) await k.fill('125.450,75');
    await pencere(page).getByRole('button', { name: `${CUBUK}: genel koşul` }).click();
    await pencere(page).locator('summary').click();
    await pencere(page).getByRole('textbox', { name: 'Tedarikçiye ödenen masraf (EUR)' }).fill('125.450,75');
    // Tutar rakamın ortasından ikinci satıra bölünmez.
    expect(await pencere(page).locator('.tk-tg-tutar > b').evaluateAll((l) => l.map((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((k) => Math.round(k.top))).size; }))).toEqual([1, 1, 1, 1, 1]);
    expect(await kesilenler(page)).toEqual([]);
    expect(await alanlar(page).evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('yirmi kalem ve uzun adlar: talep numarası, bütün satırlar ve Kaydet okunur', async ({ page, ac }) => {
    const uzun = 'ORN Uluslararası Alaşım Pazarlama Ltd. Şti.';
    await sunucuKur(page, zorTalepler().map((t) => (t.id === TALEP_ID ? { ...t, kalemler: (t.kalemler as unknown[]).slice(0, 20), teklifler: (t.teklifler as { id: string }[]).filter((q) => q.id !== teklifId(3)).map((q) => ({ ...q, fiyatlar: (q as unknown as { fiyatlar: { kalemId: string }[] }).fiyatlar.filter((f) => (t.kalemler as { id: string }[]).slice(0, 20).some((k) => k.id === f.kalemId)) })) } : t)));
    await ac(YOL);
    await tedarikciIslemi(page, uzun, 'Teklif gir');
    await expect(fiyatlar(page)).toHaveCount(20);
    await fiyatlar(page).last().fill('1.234.567,89');
    await expect(fiyatlar(page).last()).toBeInViewport({ ratio: 1 });
    await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
    expect(await kesilenler(page)).toEqual([]);
    expect(await pencere(page).locator('.tc-pencere-altbaslik').evaluate((e) => [e.textContent, e.scrollWidth <= e.clientWidth])).toEqual([`${uzun} · ST-ORN-0303`, true]);
  });

  test('yalnız klavyeyle: fiyatlar, termin, vade ve Ctrl+Enter; giden kayıt yazılanla aynıdır', async ({ page, ac }) => {
    const s = await acik(page, ac);
    for (const f of ['90', '250', '70', '140', '55']) { await page.keyboard.type(f); await page.keyboard.press('Enter'); }
    await expect(pencere(page).getByRole('textbox', { name: 'Termin (gün)', exact: true })).toBeFocused();
    await page.keyboard.type('15');
    await page.keyboard.press('Enter');
    await expect(pencere(page).getByRole('textbox', { name: 'Vade (gün)', exact: true })).toBeFocused();
    await page.keyboard.type('30');
    expect(s.yazilan).toEqual([]);
    await page.keyboard.press('Control+Enter');
    await expect(pencere(page)).toHaveCount(0);
    expect(s.yazilan).toHaveLength(1);
    const q = (s.talep().teklifler as { id: string; paraBirimi: string; terminGun: number; vadeGun: number; fiyatlar: { birimFiyat: string; terminGun: number | null; vadeGun: number | null }[] }[]).find((x) => ![1, 2, 3].map(teklifId).includes(x.id))!;
    expect([q.paraBirimi, q.terminGun, q.vadeGun, q.fiyatlar.map((f) => [Number(f.birimFiyat), f.terminGun, f.vadeGun])]).toEqual(['TRY', 15, 30, [90, 250, 70, 140, 55].map((f) => [f, null, null])]);
  });

  test('Excel sütunu tek yapıştırmayla satırlara dağılır; Esc yapıştırılanı sormadan silmez', async ({ page, ac }) => {
    await acik(page, ac);
    await fiyatlar(page).first().evaluate((e) => {
      const d = new DataTransfer();
      d.setData('text/plain', '90,5\t7\r\n250\t10\r\n70\r\n');
      e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    });
    await expect(fiyatlar(page).nth(1)).toHaveValue('250');
    await expect(pencere(page).getByRole('textbox', { name: `${CUBUK}: termin (gün)` })).toHaveValue('7');
    // 120 × 90,5 + 85 × 250 + 240 × 70 = 48.910
    await expect(pencere(page).getByRole('status')).toContainText('48.910 ₺');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Yazdıklarınız kaydedilmedi' })).toBeVisible();
    await page.getByRole('button', { name: 'Yazmaya dön' }).click();
    await expect(fiyatlar(page).nth(2)).toHaveValue('70');
  });

  test('firmanın eski teklifi varken de masaüstünde kaydırma yoktur; düğme koşulları doldurur', async ({ page, ac }) => {
    const liste = talepler(), eski = liste[2] as { teklifler: Record<string, unknown>[] };
    eski.teklifler.push({ ...eski.teklifler[0]!, id: teklifId(77), firmaId: 14, tedarikciAdi: FIRMA, paraBirimi: 'USD', kur: '45', terminGun: 21, vadeGun: 45 });
    await acik(page, ac, liste);
    if (page.viewportSize()!.width === 1280) expect(await alanlar(page).evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
    await pencere(page).getByRole('button', { name: /^Son teklifteki koşullar/ }).click();
    await expect(pencere(page).getByRole('textbox', { name: 'Termin (gün)', exact: true })).toHaveValue('21');
    await expect(pencere(page).getByRole('radio', { name: /TRY/ })).toBeChecked();
    expect(await kesilenler(page)).toEqual([]);
  });

  test('kayıt reddedilince neden telefonda klavye açık boyda da ekrandadır, form yerinde durur', async ({ page, ac }) => {
    const s = await acik(page, ac);
    if (page.viewportSize()!.width < 768) await page.setViewportSize({ width: 360, height: 414 });
    await fiyatlar(page).first().fill('95');
    await pencere(page).getByRole('button', { name: `${CUBUK}: genel koşul` }).click();
    await alanlar(page).evaluate((e) => { e.scrollTop = e.scrollHeight; });
    s.ret = 'surum';
    s.gecikme = 400;
    await kaydet(page).click();
    await expect(pencere(page).getByRole('heading', { name: 'Birim fiyatlar' })).toBeAttached();
    const neden = pencere(page).getByText('Teklif kaydedilemedi.', { exact: false });
    await expect(neden).toBeInViewport({ ratio: 1 });
    await expect(kaydet(page)).toBeEnabled();
    await expect(neden).toBeInViewport({ ratio: 1 });
    await expect(fiyatlar(page).first()).toHaveValue('95');
  });

  test('telefonda klavye açıkken yazılan kutu ve Kaydet birlikte görünür', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width >= 768, 'Telefon düzeni');
    await acik(page, ac);
    for (const [width, height] of [[360, 414], [277, 319]] as const) {
      await page.setViewportSize({ width, height });
      const k = fiyatlar(page).nth(2);
      await k.focus();
      await k.scrollIntoViewIfNeeded();
      await expect(k).toBeInViewport({ ratio: 1 });
      await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
      const [a, b] = [(await k.boundingBox())!, (await kaydet(page).boundingBox())!];
      expect(a.y + a.height).toBeLessThanOrEqual(b.y);
    }
  });
});
