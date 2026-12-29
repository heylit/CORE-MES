import type { Locator, Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';
import { tedarikciIslemi } from './teklif-ekrani.ts';
import { sunucuKur, TALEP_ID, talepler, teklifId, zorTalepler } from './satin-alma-karsilastirma-5448.veri.ts';

// 5497: fiyat girilen iki form kaydırmadan görünür, kutular içeriği kadar geniştir; onay sayfasında geri düğmesi kesilmez. Cevaplar sentetiktir (ORN-).
const YOL = `/satin-alma/teklifler?talep=${TALEP_ID}`;
const pencere = (page: Page) => page.getByRole('dialog');
const govdeTasmasi = (page: Page) => pencere(page).locator('.tc-pencere-govde').evaluate((g) => g.scrollHeight - g.clientHeight);
const en = async (l: Locator) => (await l.boundingBox())!.width;
const fiyatlar = (page: Page) => pencere(page).getByRole('textbox', { name: /: birim fiyat$/ });

test.describe('5497 fiyat formları', () => {
  test.use({ hesap: 'ornek.satinalma' });

  for (const [w, h] of [[1664, 928], [1280, 800]] as const) test(`${String(w)}x${String(h)}: kalem formu ve teklif penceresi kaymaz, sayı kutuları dardır`, async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 1280, 'Ölçüyü deneme kendi koyar');
    await page.setViewportSize({ width: w, height: h });
    await sunucuKur(page);
    await ac(YOL);
    await tedarikciIslemi(page, 'ORN Rulman Ltd.', 'Teklif gir');
    await expect(fiyatlar(page)).toHaveCount(5);
    expect(await govdeTasmasi(page)).toBeLessThanOrEqual(0);
    for (const ad of ['Vade (gün)', 'Termin (gün)']) expect(await en(pencere(page).getByRole('textbox', { name: ad, exact: true }))).toBeLessThan(130);
    expect(await en(fiyatlar(page).first())).toBeLessThan(170);
    // Genel koşullar tek satırdadır.
    const [ilk, son] = [pencere(page).getByRole('combobox', { name: 'Para birimi' }), pencere(page).getByLabel('Geçerlilik')];
    expect(Math.abs((await ilk.boundingBox())!.y - (await son.boundingBox())!.y)).toBeLessThan(2);
    await pencere(page).getByRole('button', { name: 'Vazgeç' }).click();

    // En kalabalık hâl: altı teklif, uzun firma ve malzeme adı.
    await sunucuKur(page, zorTalepler());
    await ac(YOL);
    await page.getByRole('button', { name: /teklifi aç$/ }).first().click();
    await expect(pencere(page).getByRole('region', { name: 'Bu kalemin teklifleri' })).toBeVisible();
    expect(await govdeTasmasi(page)).toBeLessThanOrEqual(0);
    expect(await en(pencere(page).getByLabel(/^Birim fiyat/))).toBeLessThan(230);
  });

  test('teklif penceresi ilk fiyatta açılır; Enter alttaki fiyata iner; satır koşulu kaleminde, genel koşul ötekilerde; taşma yok', async ({ page, ac }) => {
    const s = await sunucuKur(page);
    await ac(YOL);
    await tedarikciIslemi(page, 'ORN Rulman Ltd.', 'Teklif gir');
    await expect(fiyatlar(page).first()).toBeFocused();
    await expect(fiyatlar(page).first()).toBeInViewport({ ratio: 1 });
    await page.keyboard.type('90');
    await page.keyboard.press('Enter');
    await page.keyboard.type('250');
    await expect(fiyatlar(page).nth(1)).toHaveValue('250');
    await pencere(page).getByRole('textbox', { name: 'ORN 1.2379 Ø40 çubuk: vade (gün)' }).fill('60');
    await pencere(page).getByRole('textbox', { name: 'Vade (gün)', exact: true }).fill('30');
    // 120 × 90 + 85 × 250 = 32.050: ödenecek tutar yazarken görünür.
    await expect(pencere(page).getByRole('status').filter({ hasText: 'kalem' })).toContainText('32.050 ₺');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    const diger = pencere(page).locator('summary', { hasText: 'Diğer koşullar' });
    await diger.click();
    await pencere(page).getByRole('textbox', { name: 'Avans %' }).fill('20');
    await diger.click();
    await expect(diger).toContainText('Avans %20');
    await expect(pencere(page).getByRole('textbox', { name: 'Avans %' })).toBeHidden();
    await pencere(page).getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(pencere(page)).toHaveCount(0);
    const q = (s.talep().teklifler as { id: string; vadeGun: number; avansYuzdesi: string; fiyatlar: { birimFiyat: string; vadeGun: number | null }[] }[]).find((x) => ![1, 2, 3].map(teklifId).includes(x.id))!;
    expect([q.vadeGun, Number(q.avansYuzdesi), q.fiyatlar.map((f) => [Number(f.birimFiyat), f.vadeGun])]).toEqual([30, 20, [[90, 60], [250, null]]]);
  });

  test('kapalı bölümdeki hatalı kutu Kaydet ile açılır; iletisi alt çubuğun arkasında kalmaz', async ({ page, ac }) => {
    if (page.viewportSize()!.width === 1280) await page.setViewportSize({ width: 1280, height: 800 });
    await sunucuKur(page);
    await ac(YOL);
    await tedarikciIslemi(page, 'ORN Rulman Ltd.', 'Teklif gir');
    await fiyatlar(page).first().fill('90');
    await pencere(page).getByRole('combobox', { name: 'Para birimi' }).selectOption('EUR');
    await pencere(page).getByRole('textbox', { name: /^Teklif günü kuru/ }).fill('40');
    const diger = pencere(page).locator('summary', { hasText: 'Diğer koşullar' }), iskonto = pencere(page).getByRole('textbox', { name: 'Genel iskonto %' });
    await diger.click();
    await iskonto.fill('yuz');
    await diger.click();
    await expect(iskonto).toBeHidden();
    await pencere(page).getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(iskonto).toBeFocused();
    const ileti = pencere(page).locator('.tc-alan', { has: page.getByRole('textbox', { name: 'Genel iskonto %' }) }).getByText('Sayı yazın');
    await expect.poll(() => ileti.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + 4, r.bottom - 2)); })).toBe(true);
  });

  test('telefonda kalem alanları alt alta, kutular ekrana sığar', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width >= 768, 'Telefon düzeni');
    await sunucuKur(page);
    await ac(YOL);
    await tedarikciIslemi(page, 'ORN Rulman Ltd.', 'Teklif gir');
    const [a, b] = [(await fiyatlar(page).first().boundingBox())!, (await fiyatlar(page).nth(1).boundingBox())!];
    expect(b.y).toBeGreaterThan(a.y + a.height);
    const vade = (await pencere(page).getByRole('textbox', { name: 'ORN 1.2379 Ø40 çubuk: vade (gün)' }).boundingBox())!;
    expect(vade.y).toBeGreaterThan(a.y + a.height);
    expect(vade.x + vade.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
});

// Yapışık çubuk ancak üstündeki sekmeler kayıp gidince düğmeye gelir: her kaydırma adımında bakılır.
const geriyiOrtenler = (geri: Locator) => geri.evaluate((b) => {
  const orten = new Set<string>(), kap = b.closest('.tc-kabuk-icerik')!, ust = kap.getBoundingClientRect().top;
  for (let y = 0; y <= 160; y += 4) {
    kap.scrollTop = y;
    const r = b.getBoundingClientRect();
    for (const nokta of [r.top + 2, r.bottom - 2]) {
      const x = nokta < ust ? null : document.elementFromPoint(r.x + r.width / 2, nokta);
      if (x && !b.contains(x)) orten.add(`${String(y)}: ${x.className || x.tagName}`);
    }
  }
  return [...orten];
});
test.describe('5497 geri düğmesi: satın almacı', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test('teklif sayfasında kaydırırken düğmeyi hiçbir şey örtmez', async ({ page, ac }) => {
    await sunucuKur(page);
    await ac(YOL);
    await expect(page.getByRole('button', { name: 'Önerileri seç' })).toBeVisible({ timeout: 15_000 });
    expect(await geriyiOrtenler(page.getByRole('button', { name: 'Tekliflere dön' }))).toEqual([]);
  });
});
test.describe('5497 geri düğmesi: onaylayan', () => {
  test.use({ hesap: 'ornek.mudur' });
  test('onay sayfasında kaydırırken düğmeyi hiçbir şey örtmez', async ({ page, ac }) => {
    await sunucuKur(page, talepler({ onayda: true }));
    await ac(`/satin-alma/onaylar?talep=${TALEP_ID}`);
    await expect(page.getByRole('region', { name: 'Onay', exact: true })).toBeVisible({ timeout: 15_000 });
    expect(await geriyiOrtenler(page.getByRole('button', { name: 'Onay bekleyenlere dön' }))).toEqual([]);
  });
});
