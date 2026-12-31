import type { Locator, Page } from '@playwright/test';
import { HESAPLAR } from './hesaplar.ts';
import { expect, malzemeKartiAc, tasmaOlc, test } from './ortak.ts';

// Kart özetli açılır: başlıkta ad, resim bilgisi ve sayılar, Özet'te onların açılımı ve künye; oklar katalog sırasında gezer.
// Yalnız okuma adımları.
const HAMMADDE = 'ORNEK Yuvarlak çubuk Ø50';
const MAMUL = 'ORNEK Flanş';
const kartSayfasi = (page: Page): Locator => page.getByRole('region', { name: 'Malzeme sayfası' });
async function kartAc(page: Page, ac: (yol: string) => Promise<void>, ara: string, ad: string): Promise<Locator> {
  await ac('/malzemeler');
  await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill(ara);
  await malzemeKartiAc(page, ad);
  const s = kartSayfasi(page);
  await expect(s).toBeVisible();
  await expect(s.getByText('Yükleniyor', { exact: true })).toHaveCount(0);
  return s;
}

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('hammadde kartı sayılarla açılır; sayıya basınca o bilginin bölümüne iner, sayfa taşmaz', async ({ page, ag, ac }) => {
    const s = await kartAc(page, ac, 'ORNEK Yuvarlak', HAMMADDE);
    const sayilar = s.getByRole('group', { name: 'Kısa durum' }).getByRole('link');
    await expect(sayilar).toHaveCount(3);
    // Sayılar ve künye kaydırmadan başlar: tablette ve masaüstünde ilk ekranda yalnız başlık kalmasın.
    await expect(sayilar.last()).toBeInViewport({ ratio: 1 });
    if (page.viewportSize()!.width >= 768) {
      const ustler = await sayilar.evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(ustler).size, 'üç sayı aynı satırda').toBe(1);
      await expect(s.getByRole('region', { name: 'Nerede duruyor' })).toBeInViewport({ ratio: 1 });
    }
    for (const ad of ['Nerede duruyor', 'Hangi işe ayrıldı', 'Ne zaman geliyor', 'Son hareketler', 'Fiyat']) await expect(s.getByRole('region', { name: ad, exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await sayilar.filter({ hasText: 'İşlere ayrılan' }).click();
    await expect(page).toHaveURL(/\?sekme=stok#ayrilan$/);
    await expect(s.getByRole('heading', { name: 'Gidecek' })).toBeInViewport();
    await expect(s.getByRole('heading', { name: 'Lotlar ve yerleri', exact: true })).toBeVisible();
    // Ayrılan, Gidecek tablosunun sütunudur; ikinci kez çizilmez.
    await expect(s.getByRole('heading', { name: 'İşlere ayrılan', exact: true })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'sekmede yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('mamul kartında iş emirleri ve siparişler; her sekme taşmadan açılır', async ({ page, ag, ac }) => {
    const s = await kartAc(page, ac, MAMUL, MAMUL);
    for (const ad of ['Hangi iş emrinde', 'Kime söz verildi']) await expect(s.getByRole('region', { name: ad, exact: true })).toBeVisible();
    for (const ad of ['Özet', 'Stok ve ihtiyaç', 'Üretim ve satış', 'Teknik ve alternatifler', 'Dosyalar', 'Geçmiş']) {
      await s.getByRole('tab', { name: ad, exact: true }).click();
      await expect(s.getByRole('tabpanel', { name: ad })).toBeVisible();
      await expect(s.getByText('Yükleniyor', { exact: true })).toHaveCount(0);
      expect((await tasmaOlc(page)).belge, `${ad}: yatay taşma`).toBeLessThanOrEqual(0);
    }
    expect(ag.hatalar).toEqual([]);
  });

  test('oklar katalogdaki sırada gezer, geri tuşu kataloğa döner; adresle açılan kartta ok yoktur', async ({ page, ag, ac }) => {
    const s = await kartAc(page, ac, 'ORNEK Yuvarlak', HAMMADDE);
    const ilk = page.url();
    // Telefonda oklar menüdedir.
    if (page.viewportSize()!.width < 768) {
      await s.getByRole('button', { name: /diğer işlemler$/ }).click();
      await page.getByRole('menuitem', { name: /^(Sonraki|Önceki) kart$/ }).first().click();
      await expect(page).not.toHaveURL(ilk);
      await expect(s.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
      await page.goBack();
      await expect(page.getByRole('searchbox', { name: 'Katalogda ara' })).toBeVisible();
      expect(ag.hatalar).toEqual([]);
      return;
    }
    const [sira, toplam] = ((await s.getByText(/^\d+ \/ \d+$/).textContent()) ?? '').split(' / ').map(Number);
    expect(toplam, 'örnek veride en az iki kart').toBeGreaterThan(1);
    const ileri = sira! < toplam!;
    await s.getByRole('button', { name: ileri ? 'Sonraki kart' : 'Önceki kart' }).click();
    await expect(s.getByText(`${String(ileri ? sira! + 1 : sira! - 1)} / ${String(toplam)}`, { exact: true })).toBeVisible();
    expect(page.url()).not.toBe(ilk);
    await page.goBack();
    await expect(page.getByRole('searchbox', { name: 'Katalogda ara' })).toBeVisible();
    await ac(new URL(ilk).pathname);
    await expect(kartSayfasi(page).getByRole('heading', { level: 2 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sonraki kart' })).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('kaydırılmış listeden açılan kart başından görünür, listeye dönünce basılan satır ekrandadır; odak basılan okta kalır', async ({ page, ag, ac }) => {
    await ac('/malzemeler');
    const satirlar = page.locator('tr[data-satir]');
    await expect(satirlar.nth(15)).toBeVisible();
    const satir = page.locator(`tr[data-satir="${(await satirlar.nth(15).getAttribute('data-satir')) ?? ''}"]`);
    await satir.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
    await satir.getByText(/^ORNEK /).first().click();
    if (page.viewportSize()!.width >= 1200) await page.getByRole('complementary', { name: 'Kart özeti' }).getByRole('button', { name: 'Kartı aç' }).click();
    const s = kartSayfasi(page);
    await expect(s.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
    await expect(s.getByRole('group', { name: 'Kısa durum' })).toBeInViewport({ ratio: 1 });
    const adres = page.url();
    if (page.viewportSize()!.width >= 768) {
      await s.getByRole('button', { name: 'Sonraki kart' }).focus();
      await page.keyboard.press('Enter');
      await expect(page).not.toHaveURL(adres);
      await expect(s.getByRole('button', { name: 'Sonraki kart' })).toBeFocused();
      await expect(s.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
    }
    await page.goBack();
    await expect(satir).toBeInViewport();
    expect(ag.hatalar).toEqual([]);
  });
});

// Görmediği bilginin isteği atılmaz: hiçbir hesapta kart açılışı ve görünen sekmeler yetki reddi almaz.
for (const hesap of HESAPLAR) {
  test.describe(`yetki · ${hesap}`, () => {
    test.use({ hesap });
    test('hammadde ve mamul kartı ret almadan açılır', async ({ page, ag, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'görünürlük genişliğe bağlı değil');
      await ac('/malzemeler');
      const ara = page.getByRole('searchbox', { name: 'Katalogda ara' });
      await expect(ara.or(page.getByRole('heading', { name: 'Yetkiniz yok' })).first()).toBeVisible({ timeout: 15_000 });
      test.skip(await ara.count() === 0, `${hesap} katalogu görmüyor`);
      for (const [metin, ad] of [['ORNEK Yuvarlak', HAMMADDE], [MAMUL, MAMUL]] as const) {
        ag.sifirla();
        const s = await kartAc(page, ac, metin, ad);
        for (const sekme of await s.getByRole('tab').allTextContents()) {
          await s.getByRole('tab', { name: sekme.trim(), exact: true }).click();
          await expect(s.getByRole('tabpanel', { name: sekme.trim() })).toBeVisible();
          await page.waitForLoadState('networkidle');
        }
        expect(ag.hatalar.filter((h) => /^(401|403|404|5\d\d) /.test(h)), ad).toEqual([]);
      }
    });
  });
}
