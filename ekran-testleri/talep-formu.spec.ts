import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4088, 5502: Yeni talep formu özetli form düzeninde. Özet her genişlikte alt çubuktadır, telefonda %130 yazıda da alanı örtmez;
// 4439: kalemler ortak kalem tablosunda, dar kapta iki sütunlu kart. Yazma gitmez.
test.use({ hesap: 'ornek.satinalma' });

test.describe('4088 Yeni talep formu', () => {
  test('eksik gönderim: hata alanın altında, özet eksikleri sayar, alt çubuk kısa; kalem kartı düzeni', async ({ page, ag, ac }) => {
    await ac('/satin-alma/talepler?bolum=yeni');
    const genislik = page.viewportSize()?.width ?? 1280;
    // Telefonda %130 yazı: en kötü durumda çubuk yüksekliği ölçülür.
    if (genislik < 768) await page.evaluate(() => { document.documentElement.style.zoom = '1.3'; });
    const gonder = page.getByRole('button', { name: 'Talebi gönder' });
    await expect(gonder).toBeVisible({ timeout: 15_000 });
    // Kategoriler gelmeden basılırsa odak ilk düğmede değil kategori alanının kendisinde kalır.
    await expect(page.getByRole('button', { name: 'URT · Üretim' })).toBeVisible({ timeout: 15_000 });
    await gonder.click();
    const cubuk = page.getByRole('complementary', { name: 'Özet' });
    await expect(cubuk.getByText('Gönderilmedi: kategori, proje, kalemler')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'URT · Üretim' })).toBeFocused();
    await expect(page.getByText('Miktarı girin.', { exact: true })).toBeVisible();
    expect((await cubuk.boundingBox())?.height ?? 999).toBeLessThanOrEqual(genislik < 768 ? 160 : 90);

    // 4439: kalemler ortak kalem tablosunda. Geniş kapta tek satır, dar kapta iki sütunlu kart; kalem seçimi satırın hücresinde.
    await expect(page.locator('.sa-talep .tc-fbolum')).toHaveCount(0);
    const kalem = page.getByRole('listitem', { name: 'Kalem 1' });
    const hucre = (ad: string) => kalem.locator(`.tc-kt-hucre[data-baslik^="${ad}"]`);
    await expect(hucre('Malzeme adı').getByRole('combobox', { name: 'Malzeme', exact: true })).toBeVisible();
    const ust = async (ad: string) => (await hucre(ad).boundingBox())?.y ?? -1;
    const tablo = (await page.locator('.sa-talep-kalemler .tc-kt').boundingBox())?.width ?? 0;
    if (tablo >= 720) {
      await expect(page.locator('.sa-talep-kalemler .tc-kt-baslik')).toBeVisible();
      expect(await ust('Miktar')).toBe(await ust('Malzeme adı'));
      expect(await ust('Üretim emri')).toBe(await ust('Malzeme adı'));
    } else {
      await expect(page.locator('.sa-talep-kalemler .tc-kt-baslik')).toBeHidden();
      expect(await ust('Miktar')).toBeGreaterThan(await ust('Malzeme adı'));
      expect(await ust('Birim')).toBe(await ust('Miktar'));
    }
    // Eylem düğmeleri dokunmaya yeter (44 px dar ekranda).
    const ayrinti = kalem.getByRole('button', { name: /^Kalem 1 ayrıntı/ });
    if (genislik < 1024) expect((await ayrinti.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);
    // "Adıyla yazın" arama listesinin altında; ayrıntı tablonun içinde satırın altında açılır.
    await hucre('Malzeme adı').getByRole('combobox', { name: 'Malzeme', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Adıyla yazın' })).toBeVisible();
    // Liste kaydırılırken seçenek kendi içeriğinden kısa olmaz; olursa uzun ad alttaki seçenekle çakışır.
    const secenekler = page.getByRole('listbox', { name: /kartları$/ }).getByRole('option');
    await expect(secenekler.first()).toBeVisible();
    const ezilen = await secenekler.evaluateAll((l) => l.filter((o) => o.scrollHeight > o.clientHeight + 1).length);
    expect(ezilen).toBe(0);
    // 4540 (2): liste gövdede geniş açılır ve formun üstünü örtebilir; Escape ile kapanır.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox', { name: /kartları$/ })).toBeHidden();
    await ayrinti.click();
    await expect(kalem.locator('.tc-kt-ayrinti').getByLabel('Kalem açıklaması')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  // 5450: kategori düğmeyle seçilir; türü, sıradaki numarayı ve sorumluyu belirler.
  test('Kategori düğmeleri taşmaz; seçilen kategori türü belirler, açıklaması ve sıradaki no altında yazar', async ({ page, ag, ac }) => {
    await ac('/satin-alma/talepler?bolum=yeni');
    const grup = page.getByRole('group', { name: 'Kategori' });
    await expect(grup.getByRole('button')).toHaveText(['URT · Üretim', 'KLT · Kalite', 'SUB · Dış üretim', 'DOP · Hizmet', 'SRF · Sarf', 'TKM · Takımhane', 'IDR · İdari işler'], { timeout: 15_000 });
    const tur = page.getByRole('textbox', { name: 'Talep türü' });
    await expect(tur).toHaveValue('');
    const yazi = page.locator('#talep-kategori-yazi');
    for (const [ad, beklenen, aciklama] of [['SUB · Dış üretim', 'Hizmet', 'alt yüklenici'], ['TKM · Takımhane', 'Malzeme', 'Kesici takım']] as const) {
      await grup.getByRole('button', { name: ad }).click();
      await expect(grup.getByRole('button', { name: ad })).toHaveAttribute('aria-pressed', 'true');
      await expect(tur).toHaveValue(beklenen);
      await expect(yazi).toContainText(aciklama);
      await expect(yazi).toContainText(new RegExp(`Sıradaki no ${ad.slice(0, 3)}-\\d{4}-\\d{3}`));
    }
    await grup.getByRole('button', { name: 'IDR · İdari işler' }).click();
    await expect(page.getByRole('group', { name: 'Talep türü' }).getByRole('button')).toHaveText(['Malzeme', 'Hizmet']);
    const kenar = (await grup.boundingBox())!;
    for (const d of await grup.getByRole('button').all()) {
      const k = (await d.boundingBox())!;
      expect(k.x + k.width).toBeLessThanOrEqual(kenar.x + kenar.width + 1);
      if ((page.viewportSize()?.width ?? 1280) < 1024) expect(k.height).toBeGreaterThanOrEqual(44);
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});

// 5441: üretim emri ve proje aranarak seçilir, liste kutunun enine sığmak zorunda değildir; kod ve ad ayrı alandır.
test.describe('5441 talepte arayarak seçme', () => {
  const ac5441 = async (page: Page, ac: (yol: string) => Promise<unknown>) => {
    if ((page.viewportSize()?.width ?? 1280) < 768) await yazi130(page);
    await ac('/satin-alma/talepler?bolum=yeni');
  };

  test('üretim emri: liste kutudan geniş, satırlar kesilmez, ekrandan taşmaz; malzeme adıyla aranıp Enter ile seçilir', async ({ page, ag, ac }) => {
    await ac5441(page, ac);
    for (const ad of ['Üretim emri', 'Kalemin üretim emri']) {
      const dugme = page.getByRole('button', { name: ad, exact: true });
      await dugme.click();
      const katman = page.locator('.tc-ksecici-acilir');
      const secenekler = page.getByRole('listbox', { name: ad, exact: true }).getByRole('option');
      await expect(secenekler.nth(1)).toBeVisible();
      const [k, d] = [(await katman.boundingBox())!, (await dugme.boundingBox())!];
      expect(k.width).toBeGreaterThan(Math.min(d.width, 300));
      expect(k.x).toBeGreaterThanOrEqual(0);
      expect(k.x + k.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
      expect(await secenekler.evaluateAll((l) => l.filter((o) => [o, ...o.children].some((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== 'inline')).length)).toBe(0);
      const satir = (await secenekler.nth(1).locator('small').textContent())!;
      const [no, parca] = [(await secenekler.nth(1).locator('span').first().textContent())!, satir.split(' ')[0]!];
      const ara = page.getByRole('combobox', { name: `${ad} ara`, exact: true });
      await ara.pressSequentially(`${parca} ${no}`, { delay: 8 });
      await ara.press('Enter');
      await expect(dugme).toHaveText(no);
      await expect(dugme).toBeFocused();
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('malzeme kodu: yapıştırılan kod kartı seçer ve imleci miktara geçirir; olmayan kod alanın altında yazar', async ({ page, ag, ac }) => {
    await ac5441(page, ac);
    await page.getByRole('combobox', { name: 'Malzeme', exact: true }).click();
    const ilk = page.locator('.sa-talep-secenek').first();
    const [kod, ad] = [(await ilk.locator('.sa-talep-no').textContent())!, (await ilk.locator('.sa-talep-secenek-ad').textContent())!];
    await page.keyboard.press('Escape');
    const kutu = page.getByRole('combobox', { name: 'Malzeme kodu' });
    // Panoya izin istemeden gerçek yapıştırma olayı.
    const yapistir = (metin: string) => kutu.evaluate((e, m) => {
      const veri = new DataTransfer(); veri.setData('text/plain', m);
      (e as HTMLInputElement).focus(); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: veri, bubbles: true, cancelable: true }));
    }, metin);
    await yapistir('ORN-YOK-1');
    await expect(page.getByText('Bu kodla malzeme kartı yok.')).toBeVisible();
    await yapistir(` ${kod.toLowerCase()}\r\n`);
    await expect(page.locator('.sa-talep-kod')).toHaveText(kod);
    await expect(page.locator('.sa-talep-secili-metin')).toHaveText(ad);
    await expect(page.getByLabel(/^Miktar/)).toBeFocused();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
