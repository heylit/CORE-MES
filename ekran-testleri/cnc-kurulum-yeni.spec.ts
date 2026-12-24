import { mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ADRES, expect, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';
import type { Locator, Page } from '@playwright/test';

// CNC Kurulum TS ekranı (soru 199 b, 209 a). Ölçüt bugünkü çerçevedir (208 a): her görünümün testi parçasıyla gelir ve
// eski ekranda bugün çalışan davranışı yeni yolda sınar. İskelet yalnız kabuğu sınar.
test.use({ hesap: 'ornek.yonetici' });

// Kurulum kaydı atölyede tek kayıttır (kişiye bağlı değil) ve sürüm denetimlidir: açılışta okunan sürümü başka sekme eskitirse
// yazma haklı olarak 409 alır ve durur (yeni/kayit.ts). Genişlik projeleri ve işçiler paralel koştuğu için kaydı değiştiren
// testler süreçler arası bir kilitle sırayla koşar; kilit, sayfanın bekleyen yazması (800 ms bekleme) ve yoldaki istek bitince bırakılır.
const KILIT = join(tmpdir(), 'tmiv2-ekran-cnc-kurulum-kaydi.kilit');
// Çöken koşudan kalan kilit bu süreden sonra alınır.
const ESKI_KILIT_MS = 180_000;
const bekle = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
async function kilitAl(): Promise<void> {
  for (;;) {
    try { mkdirSync(KILIT); return; } catch (h) {
      if ((h as NodeJS.ErrnoException).code !== 'EEXIST') throw h;
    }
    try { if (Date.now() - statSync(KILIT).mtimeMs > ESKI_KILIT_MS) rmSync(KILIT, { recursive: true, force: true }); } catch { /* kilit o arada bırakıldı */ }
    await bekle(100);
  }
}
const kayitYazan = test.extend<{ kayitSirasi: undefined }>({
  kayitSirasi: [async ({ page }, kullan, bilgi) => {
    // Sıra beklemesi testin süresine eklenir.
    bilgi.setTimeout(bilgi.timeout + 150_000);
    let yolda = 0;
    const kayitMi = (u: string): boolean => u.includes('/api/cnc-kurulum/');
    page.on('request', (r) => { if (r.method() !== 'GET' && kayitMi(r.url())) yolda++; });
    const bitti = (r: { method: () => string; url: () => string }): void => { if (r.method() !== 'GET' && kayitMi(r.url())) yolda--; };
    page.on('requestfinished', bitti);
    page.on('requestfailed', bitti);
    await kilitAl();
    try {
      await kullan(undefined);
      await bekle(1000);
      for (let i = 0; yolda > 0 && i < 100; i++) await bekle(100);
    } finally {
      rmSync(KILIT, { recursive: true, force: true });
    }
  }, { auto: true }],
});

// Kayıt kalıcıdır: önceki genişlik ya da yeniden deneme ilk adımları onaylamış olabilir. Onaylı satırda yazacak bir şey yoktur;
// yine yalnız Enter ile ilk onaysız adıma gelinir.
async function ilkOnaysizAdim(page: Page): Promise<{ aktifNo: Locator; ilk: number }> {
  const aktifNo = page.locator('.tc-cy-ka-satir[data-aktif] .tc-cy-ka-no');
  const ilk = await page.locator('.tc-cy-ka-satir').evaluateAll((l) => l.findIndex((x) => !x.hasAttribute('data-secildi'))) + 1;
  expect(ilk, 'onaysız adım kalmış').toBeGreaterThan(0);
  for (let no = Number(await aktifNo.textContent()); no < ilk; no += 1) {
    await page.keyboard.press('Enter');
    await expect(aktifNo).toHaveText(String(no + 1).padStart(2, '0'));
  }
  await expect(aktifNo).toHaveText(String(ilk).padStart(2, '0'));
  return { aktifNo, ilk };
}

const GORUNUMLER = ['Pano', 'Kurulum', 'Hazırlık', 'Kütüphane', 'Ham Malzeme', 'Takım Ömrü'];

test.describe('iskelet', () => {
  test('görünüm şeridi tam, her görünüm adresiyle açılır, sayfa yatay taşmaz', async ({ page, ac }) => {
    await ac('/cnc-kurulum/yeni');
    await expect(page).toHaveURL(/\/cnc-kurulum\/yeni\/ana-sayfa$/);
    const serit = page.getByRole('tablist', { name: 'CNC Kurulum görünümleri' });
    await expect(serit.getByRole('tab')).toHaveText(GORUNUMLER);
    await serit.getByRole('tab', { name: 'Takım Ömrü' }).click();
    await expect(page).toHaveURL(/\/cnc-kurulum\/yeni\/takim-omru$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  // Görünüm alanı kendi kaydırıcısıyla kaydığı için belge taşmaz; kabuğun ve görünüm alanının ayrıca kendi eninde kaldığı ölçülür.
  test('kabuk ve görünüm alanı ekran eninde kalır', async ({ page, ac }) => {
    for (const yol of ['ana-sayfa', 'kurulum', 'hazirlik', 'kutuphane', 'hammadde', 'takim-omru']) {
      await ac(`/cnc-kurulum/yeni/${yol}`);
      await expect(page.locator('.tc-cy-gorunum')).toBeVisible();
      const olcu = await page.evaluate(() => {
        const kabuk = document.querySelector('.tc-cy'), alan = document.querySelector('.tc-cy-gorunum');
        if (kabuk === null || alan === null) return null;
        return { kabuk: kabuk.scrollWidth - kabuk.clientWidth, alan: alan.scrollWidth - alan.clientWidth };
      });
      expect(olcu, yol).toEqual({ kabuk: 0, alan: 0 });
    }
  });
});

test.describe('P1 Kurulum ve Hazırlık', () => {
  // Bugünkü akış (prototip 17512-17882, 20916-21793): çark adım adım iner, Hazırlık seçili kurulumun adımlarını sırayla açar.
  // Bakmak ve gezinmek sunucuya yazmaz (kayıt ilk kullanıcı eyleminden sonra ve yalnız değişince yazılır).
  // Varsayılan 2B'dir ve gezinme kartlı akıştır (1843, 1921 a); 3D çark 3b dosyasında sınanır.
  test('Kurulum: kartlı akış ok tuşlarıyla adım değiştirir, kurulum kartı ve önizleme açıktır', async ({ page, ac, ag }) => {
    await ac('/cnc-kurulum/yeni/kurulum');
    const aktifNo = page.locator('.tc-cy-ka-satir[data-aktif] .tc-cy-ka-no');
    await expect(aktifNo).toHaveText('01');
    await page.keyboard.press('ArrowDown');
    await expect(aktifNo).toHaveText('02');
    await page.keyboard.press('ArrowUp');
    await expect(aktifNo).toHaveText('01');
    await page.getByRole('button', { name: 'Modeli göster' }).click();
    await expect(page.getByRole('tab', { name: 'Magazin' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: /Üretim emri/ })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
  });

  // 4957: iş emri seçilince ekran yeniden kurulur ve odak sayfa gövdesine düşer; farede dokunmadan verilen onaylar kaybolmaz.
  kayitYazan('Kurulum: iş emri değişince yalnız Enter ile geçilen adımlar kaydolur, yenilenince durur', async ({ page, ac }) => {
    await ac('/cnc-kurulum/yeni/kurulum');
    const alan = page.getByRole('combobox', { name: /Üretim emri/ });
    const secenek = page.locator('#tc-ck-emirler option');
    await expect(secenek.nth(1)).toBeAttached();
    const secili = await alan.inputValue();
    const degerler = await secenek.evaluateAll((l) => l.map((o) => (o as HTMLOptionElement).value));
    const hedef = degerler.find((d) => d !== secili)!;
    const acildi = page.waitForResponse((r) => r.url().endsWith('/cnc-kurulum/emir-sec') && r.ok());
    await alan.fill(hedef);
    await acildi;
    await expect(alan).toHaveValue(hedef);
    await expect(alan).toBeEnabled();
    const { aktifNo, ilk } = await ilkOnaysizAdim(page);
    const yazildi = page.waitForResponse((r) => r.url().endsWith('/cnc-kurulum/kayitlar/yaz') && r.ok());
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(aktifNo).toHaveText(String(ilk + 2).padStart(2, '0'));
    await yazildi;
    await page.reload();
    await expect(page.locator('.tc-cy-ka-satir[data-secildi]')).not.toHaveCount(0);
    for (const i of [ilk - 1, ilk]) await expect(page.locator(`.tc-cy-ka-satir[data-satir="${String(i)}"]`)).toHaveAttribute('data-secildi', '1');
  });

  // 4957: seçili iş emri kişiye göredir; biri iş emri değiştirince öteki kendi işinde kalır ve yazmaya devam eder.
  kayitYazan('Kurulum: iki kişi ayrı iş emrinde çalışır, birinin seçimi ötekinin ekranını ve kaydını bozmaz', async ({ page, ac, browser }) => {
    const alani = (p: Page) => p.getByRole('combobox', { name: /Üretim emri/ });
    const emirSec = async (p: Page, deger: string): Promise<void> => {
      if (await alani(p).inputValue() === deger) return;
      const acildi = p.waitForResponse((r) => r.url().endsWith('/cnc-kurulum/emir-sec') && r.ok());
      await alani(p).fill(deger);
      await acildi;
      await expect(alani(p)).toHaveValue(deger);
      await expect(alani(p)).toBeEnabled();
    };
    await ac('/cnc-kurulum/yeni/kurulum');
    const secenek = page.locator('#tc-ck-emirler option');
    await expect(secenek.nth(1)).toBeAttached();
    const [birinci, ikinci] = await secenek.evaluateAll((l) => l.map((o) => (o as HTMLOptionElement).value));
    await emirSec(page, birinci!);

    const oteki = await browser.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.mudur') });
    try {
      const sayfa = await oteki.newPage();
      await sayfa.goto('/cnc-kurulum/yeni/kurulum');
      await expect(alani(sayfa)).toBeEnabled();
      await emirSec(sayfa, ikinci!);

      const { ilk } = await ilkOnaysizAdim(page);
      const satir = (p: Page) => p.locator(`.tc-cy-ka-satir[data-satir="${String(ilk - 1)}"]`);
      const otekinde = await satir(sayfa).getAttribute('data-secildi');
      const yazildi = page.waitForResponse((r) => r.url().endsWith('/cnc-kurulum/kayitlar/yaz'));
      await page.keyboard.press('Enter');
      expect((await yazildi).status()).toBe(200);
      await bekle(1000);
      await page.reload();
      await expect(alani(page)).toHaveValue(birinci!);
      await expect(satir(page)).toHaveAttribute('data-secildi', '1');
      await sayfa.reload();
      await expect(alani(sayfa)).toHaveValue(ikinci!);
      expect(await satir(sayfa).getAttribute('data-secildi'), 'onay ötekinin iş emrine geçmez').toBe(otekinde);
    } finally { await oteki.close(); }
  });

  test('Hazırlık: adımlar sırayla açılır, rayda gruplar vardır, son adım denemedir', async ({ page, ac, ag }) => {
    await ac('/cnc-kurulum/yeni/hazirlik');
    // Hazırlık son açık adımı kayda yazar ve kayıt ortaktır: başka genişlikteki koşu adımı ilerletmiş olabilir. Önce raydan ilk adıma gidilir.
    // Kabuğun da Geri düğmesi var; adım düğmeleri Hazırlık'ın eylem çubuğunda aranır.
    const eylem = page.locator('.tc-ck-hz-eylem'), ray = page.locator('.tc-ck-hz-ray');
    await expect(page.getByText(/^HAZIRLIK · ADIM \d+ \//)).toBeVisible();
    await ray.getByRole('button', { name: /^Tezgâh/ }).click();
    await expect(page.getByText(/^HAZIRLIK · ADIM 1 \//)).toBeVisible();
    await expect(eylem.getByRole('button', { name: 'Geri' })).toBeDisabled();
    await eylem.getByRole('button', { name: 'İleri' }).click();
    await expect(page.getByText(/^HAZIRLIK · ADIM 2 \//)).toBeVisible();
    await ray.getByRole('button', { name: /Deneme/ }).click();
    await expect(page.getByText('Kesim ve takım ömrü denemesi').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hazırlık formu' }).or(page.getByText('Onay kaydı')).first()).toBeVisible();
    expect(ag.hatalar).toEqual([]);
  });

  // 4957: panelin seçili satırı göstermesi ekranı kaydırmaz; iş emri, düğme ve uyarı açılışta birlikte görünür.
  kayitYazan('Kurulum: iş emri satırı ve tezgâh uyarısı 360, 768 ve 1280 genişlikte ekranda kalır', async ({ page, ac }) => {
    await page.route('**/api/cnc-kurulum/hazirlik', async (r) => {
      const c = await r.fetch();
      await r.fulfill({ response: c, json: { ...await c.json() as object, istasyon: { id: 987_654, ad: 'ORN-CNC-05' } } });
    });
    await ac('/cnc-kurulum/yeni/kurulum');
    const alan = page.getByRole('combobox', { name: /Üretim emri/ });
    const secenek = page.locator('#tc-ck-emirler option');
    await expect(secenek.first()).toBeAttached();
    if (await alan.inputValue() === '') {
      const acildi = page.waitForResponse((r) => r.url().endsWith('/cnc-kurulum/emir-sec') && r.ok());
      await alan.fill(await secenek.first().evaluate((o) => (o as HTMLOptionElement).value));
      await acildi;
    }
    for (const genislik of [360, 768, 1280]) {
      await page.setViewportSize({ width: genislik, height: 800 });
      await page.reload();
      await expect(page.locator('.tc-ck-yan-kaydir [aria-current="step"]')).toBeAttached();
      await bekle(500);
      await expect(alan).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.tc-ck-tamam')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.tc-ck-emir-uyari')).toContainText('ORN-CNC-05');
      await expect(page.locator('.tc-ck-emir-uyari')).toBeInViewport({ ratio: 1 });
      expect(await page.locator('.tc-ck-kurulum').evaluate((e) => e.scrollTop)).toBe(0);
    }
  });

  for (const genislik of [360, 768, 1280]) {
    test(`Kurulum ve Hazırlık ${String(genislik)} genişlikte taşmaz, panel erişilir`, async ({ page, ac }) => {
      await page.setViewportSize({ width: genislik, height: 800 });
      for (const yol of ['kurulum', 'hazirlik']) {
        await ac(`/cnc-kurulum/yeni/${yol}`);
        await expect(page.locator('.tc-ck-yan')).toBeAttached();
        // Çekmece prototipteki gibi 860 ve altında; 768 penceresinde de panel alttan açılır.
        if (genislik <= 860) await expect(page.locator('.tc-ck-cekmece')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      }
    });
  }
});

test.describe('P3 Ham Malzeme', () => {
  const tasmaz = async (page: Page) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  };

  kayitYazan('Ham Malzeme: örnek parça hesaplanır', async ({ page, ac }) => {
    await ac('/cnc-kurulum/yeni/hammadde');
    await expect(page.getByText('Model yok', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Örnek parça' }).click();
    await expect(page.getByText('Örnek: flanşlı mil (Ø80 × 120)').first()).toBeVisible();
    await expect(page.getByText(/Hammadde ölçüsü · Yuvarlak çubuk/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'CSV' })).toBeVisible();
  });

  // Projeler her testi 360, 768 ve 1280 genişlikte koşar.
  kayitYazan('yatay taşmaz', async ({ page, ac }) => {
    await ac('/cnc-kurulum/yeni/hammadde');
    await page.getByRole('button', { name: 'Örnek parça' }).click();
    await expect(page.getByRole('button', { name: 'CSV' })).toBeVisible();
    await tasmaz(page);
  });
});

// P2: kütüphane, Tanımlar ve Ana Sayfa (prototip 17883-18432, 21794-21896). Eklenen kalem ve tezgâh test sonunda silinir.
test.describe('P2 Kütüphane, Tanımlar, Ana Sayfa', () => {
  kayitYazan('Kütüphane: yeni kalem, liste görünümünde adet, Stok CSV ve silme', async ({ page, ac }) => {
    const ad = `Deneme kalem ${String(Date.now())}`;
    await ac('/cnc-kurulum/yeni/kutuphane');
    await expect(page.getByText('Hangi tezgâhta aktif')).toBeVisible();
    await page.getByRole('button', { name: 'Yeni kalem' }).click();
    await page.getByLabel('Ad', { exact: true }).fill(ad);
    await page.getByLabel('Başlangıç stok adedi').fill('4');
    await page.getByRole('button', { name: 'Kaydet' }).click();
    await expect(page.getByRole('heading', { name: ad })).toBeVisible();
    await expect(page.getByLabel('Toplam adet')).toHaveValue('4');

    await page.getByRole('button', { name: 'Artır', exact: true }).click();
    await expect(page.getByLabel('Toplam adet')).toHaveValue('5');

    await page.getByRole('searchbox', { name: 'Kütüphanede ara' }).fill(ad);
    await page.getByRole('button', { name: 'Liste' }).click();
    const adet = page.getByLabel(`${ad}: adet`);
    await expect(adet).toHaveValue('5');
    await adet.fill('2');
    await adet.press('Enter');
    await expect(adet).toHaveValue('2');

    const indirme = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Stok CSV' }).click();
    expect((await indirme).suggestedFilename()).toMatch(/^CNC_Stok_\d{4}-\d{2}-\d{2}\.csv$/);

    await page.getByRole('button', { name: new RegExp(ad) }).first().click();
    await page.getByRole('button', { name: 'Sil', exact: true }).click();
    const onay = page.getByRole('dialog', { name: 'Kalemi sil' });
    await expect(onay).toContainText(`“${ad}” kütüphaneden silinsin mi?`);
    await onay.getByRole('button', { name: 'Sil' }).click();
    await expect(page.getByText('Filtreye uyan malzeme yok').first()).toBeVisible();
  });

  // 1276 a: Kütüphane tezgâhlara göre açılır; her tezgâh cepleriyle ya da magazini girilmedi notuyla görünür.
  test('Kütüphane: tezgâhlara göre cepler ve elimizdekiler', async ({ page, ac }) => {
    await ac('/cnc-kurulum/yeni/kutuphane');
    await expect(page.getByRole('button', { name: 'Tezgâhlara göre' })).toHaveAttribute('aria-pressed', 'true');
    const tezgahlar = page.locator('.tc-cl-tz');
    await expect(tezgahlar.first()).toBeVisible();
    const n = await tezgahlar.count();
    for (let i = 0; i < n; i++) await expect(tezgahlar.nth(i).locator('.tc-cl-cep, .tc-cl-not').first()).toBeVisible();
    await page.getByRole('button', { name: 'Elimizdekiler' }).click();
    await expect(page.getByRole('searchbox', { name: 'Kütüphanede ara' })).toBeVisible();
  });

  // 1091 a, 1137 a, CNC-6: tezgâhlar İstasyonlar'ın makineleridir, ekleme yoktur; gömülü liste yoktur. Örnek veride bir makinenin
  // ayarı bilerek eksiktir. Ayar yazılmaz (ortak örnek veride öteki testlerin tezgâh listesini değiştirirdi); yazma birim ve sunucu testlerindedir.
  test('Tanımlar: makineler İstasyonlar\'dan gelir, ayarı eksik olan işaretlenir, yeni tezgâh eklenmez', async ({ page, ac }) => {
    await ac('/cnc-kurulum/yeni/kutuphane');
    // Ana menüde de "Tanımlar" adlı grup başlığı vardır (2951); sayfanın düğmesi içerik alanındadır.
    await page.getByRole('main').getByRole('button', { name: 'Tanımlar' }).click();
    const pencere = page.getByRole('dialog', { name: 'Tanımlar' });
    await expect(pencere.getByRole('button', { name: 'Yeni tezgâh' })).toHaveCount(0);
    await expect(pencere.locator('tr').filter({ hasText: 'ORN-CNC-T1' }).getByText('ayarı eksik')).toHaveCount(0);
    const satir = pencere.locator('tr').filter({ hasText: 'ORN-CNC-T2' });
    await expect(satir.getByText('ayarı eksik')).toBeVisible();
    await expect(pencere.getByText(/gömülü tezgâh listesi/)).toHaveCount(0);
    await satir.getByRole('button', { name: 'Düzenle' }).click();
    await expect(pencere.getByLabel('Ad', { exact: true })).toHaveCount(0);
    await expect(pencere.getByLabel('Magazin cep sayısı')).toBeVisible();
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await pencere.getByRole('tab', { name: 'İş Malzemeleri' }).click();
    await expect(pencere.getByRole('button', { name: 'Yeni malzeme' })).toBeVisible();
  });

  test('Ana Sayfa: sayı kartları, tezgâh kartları ve görünümlere geçiş', async ({ page, ac }) => {
    await ac('/cnc-kurulum/yeni/ana-sayfa');
    await expect(page.getByRole('heading', { name: 'Pano' })).toBeVisible();
    for (const baslik of ['Tezgâhlar', 'Ömrü dolan takım', 'Yakında değişecek', 'Depo uyarısı', 'Bugünkü üretim']) {
      await expect(page.getByText(baslik, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Hazırla' }).first()).toBeVisible();
    await page.getByRole('link', { name: /Depo uyarısı/ }).click();
    await expect(page).toHaveURL(/\/cnc-kurulum\/yeni\/kutuphane$/);
  });

  for (const genislik of [360, 768, 1280]) {
    test(`${String(genislik)} genişlikte Kütüphane ve Ana Sayfa yatay taşmaz`, async ({ page, ac }) => {
      await page.setViewportSize({ width: genislik, height: 900 });
      for (const yol of ['kutuphane', 'ana-sayfa']) {
        await ac(`/cnc-kurulum/yeni/${yol}`);
        await expect(page.getByRole('tablist', { name: 'CNC Kurulum görünümleri' })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      }
    });
  }
});

test.describe('P5 Takım Ömrü', () => {
  kayitYazan('Takım Ömrü: üç kip açılır, bakmak yazmaz, 360/768/1280 taşmaz', async ({ page, ac, ag }) => {
    await ac('/cnc-kurulum/yeni/takim-omru');
    // 860 ve altında panel alttan çekmecedir (prototipteki gibi); kip sekmeleri çekmece açılınca erişilir.
    const cekmece = page.locator('.tc-co-cekmece');
    if (await cekmece.isVisible()) await cekmece.click();
    const kipler = page.getByRole('tablist', { name: 'Takım ömrü' });
    await expect(kipler.getByRole('tab')).toHaveText(['Magazin takibi', 'Takım analizi', 'Ömür yenileme']);
    // Kip ortak kayda yazılır; başka genişlikteki koşu son kipi bırakmış olabilir.
    await kipler.getByRole('tab', { name: 'Magazin takibi' }).click();
    await expect(page.getByText('Tüm tezgâhlar')).toBeVisible();
    // Örnek veri kendiliğinden yazılmaz (210.1); yalnız bakmak sunucuya yazmaz.
    expect(ag.yazmalar).toEqual([]);
    await kipler.getByRole('tab', { name: 'Takım analizi' }).click();
    await expect(page.getByRole('button', { name: 'Magazin takibine dön' })).toBeVisible();
    await expect(page.getByText('Gerçek ömürle kalibre et')).toBeVisible();
    await page.getByRole('button', { name: 'Magazin takibine dön' }).click();
    await expect(kipler.getByRole('tab', { name: 'Magazin takibi' })).toHaveAttribute('aria-selected', 'true');
    await kipler.getByRole('tab', { name: 'Ömür yenileme' }).click();
    await expect(page.getByText('Takım ömrü yenileme')).toBeVisible();
    for (const genislik of [360, 768, 1280]) {
      await page.setViewportSize({ width: genislik, height: 800 });
      await expect(kipler).toBeVisible();
      if (genislik <= 860) await expect(page.locator('.tc-co-cekmece')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('3B sahne', () => {
  // Sahnenin yazılım çizicisinde zorla çizildiği testler cnc-kurulum-yeni-3b.spec.ts'dedir (ayrı tarayıcıda koşar, 1324).
  // 3B açılamayan bilgisayarda (yazılım çizicisi, WebGL yok) görünümler sahnesiz çalışır: tuval gizli, görünüm ve gezinme tam.
  // Takım Ömrü'nün kartlı akışı kayıttaki kipe bağlıdır (analiz kipinde çizilmez) ve kipi P5 yazar; test kayıt sırasına girer ki
  // P5 analiz kipindeyken kaydı okumasın.
  kayitYazan('3B yokken görünümler sahnesiz açılır ve gezilir', async ({ page, ac, ag }) => {
    await page.addInitScript(() => { (globalThis as { tmiv2Sahne3B?: string }).tmiv2Sahne3B = 'kapat'; });
    for (const yol of ['kurulum', 'hazirlik', 'kutuphane', 'hammadde', 'takim-omru']) {
      await ac(`/cnc-kurulum/yeni/${yol}`);
      await expect(page.locator('.tc-cy-gorunum'), yol).toBeVisible();
      // 3D/2B seçimi modülün tek anahtarıdır (1920): üst şeritte bir kez durur, görünümlerin içinde yoktur.
      await expect(page.locator('.tc-cy-ust').getByRole('group', { name: 'Çizim modu' }), yol).toHaveCount(1);
      await expect(page.locator('.tc-cy-gorunum').getByRole('group', { name: 'Çizim modu' }), yol).toHaveCount(0);
      // 2B modda Kütüphane sahne kullanmaz: cepler ve takım çizimi düz öğedir.
      // Kurulum ve Takım Ömrü kartlı akışla açılır, sürekli sahne yoktur (1843).
      if (yol === 'kurulum' || yol === 'takim-omru') await expect(page.locator('.tc-cy-ka'), yol).toBeVisible();
      else if (yol !== 'kutuphane') await expect(page.locator('.tc-cy-sahne').first(), yol).toBeAttached();
      expect(await page.locator('.tc-cy-sahne-tuval:visible').count(), yol).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), yol).toBeLessThanOrEqual(0);
    }
    const serit = page.getByRole('tablist', { name: 'CNC Kurulum görünümleri' });
    await serit.getByRole('tab', { name: 'Kurulum' }).click();
    await expect(page).toHaveURL(/\/cnc-kurulum\/yeni\/kurulum$/);
    await expect(page.locator('.tc-cy-gorunum')).toBeVisible();
    // 3D açılamayan bilgisayarda Ham Malzeme 2B çizilir; 3D seçilemez (1271).
    for (const yol of ['hammadde']) {
      await ac(`/cnc-kurulum/yeni/${yol}`);
      await expect(page.locator('.tc-cy-sahne-2b'), yol).toBeVisible();
      await expect(page.getByRole('group', { name: 'Çizim modu' }).getByRole('button', { name: '3D' }), yol).toBeDisabled();
    }
    expect(ag.hatalar).toEqual([]);
  });
});

// 4957: hazırlığı yalnız onaylayan kişi program yükleyemez; ekran ona dosya penceresi açmaz, kimin yükleyeceğini söyler.
test.describe('Yalnız hazırlığı onaylayan kişi', () => {
  test.use({ hesap: 'ornek.vardiya' });
  for (const genislik of [360, 1280]) {
    test(`program girilmemişken Enter dosya penceresi açmaz (${String(genislik)})`, async ({ page, ac }) => {
      await page.setViewportSize({ width: genislik, height: 800 });
      await page.route('**/api/cnc-kurulum/kayitlar', (r) => r.fulfill({ json: { kayitlar: [] } }));
      await page.route('**/api/cnc-kurulum/kayitlar/yaz', (r) => r.abort());
      let pencere = 0;
      page.on('filechooser', () => { pencere += 1; });
      await ac('/cnc-kurulum/yeni/hazirlik');
      await page.locator('.tc-ck-hz-ray').getByRole('button', { name: /^Program/ }).click();
      await page.keyboard.press('Enter');
      await expect(page.getByText(/Program girilmedi; kurulumu yapan kişi yüklemeli/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Dosya seç' })).toHaveCount(0);
      expect(pencere).toBe(0);
    });
  }
});

test.describe('Pano düzeni ve işin adedi (4957)', () => {
  test('sayı kartlarının sıraları dolu, sayfa kenara yapışmaz; parti adedi seçili işten gelir', async ({ page, ac }) => {
    const emir = { id: 990001, uretimEmriId: 990001, emirNo: 'ORN-UE-90001', opNo: 10, ad: 'Frezeleme', parcaNo: 'ORN-P-1', parcaAd: 'Örnek parça', adet: 30, istasyon: 'ORN-CNC-01' };
    await page.route('**/api/cnc-kurulum/kayitlar', (r) => r.fulfill({ json: { kayitlar: [{ anahtar: 'cnc-kurulum-motoru.emir', bicim: 'json', deger: emir, surum: 1 }] } }));
    await page.route('**/api/cnc-kurulum/kayitlar/yaz', (r) => r.fulfill({ json: { kayit: { ...r.request().postDataJSON() as object, surum: 1 }, baskasi: [] } }));
    await ac('/cnc-kurulum/yeni/ana-sayfa');
    const kpi = page.locator('.tc-cl-kpi');
    await expect(kpi).toBeVisible();
    const olcu = await kpi.evaluate((k) => {
      const satir = new Map<number, number>();
      for (const c of k.children) { const y = Math.round(c.getBoundingClientRect().top); satir.set(y, (satir.get(y) ?? 0) + 1); }
      const ana = k.closest('.tc-cy-gorunum')!.getBoundingClientRect();
      return { satirlar: [...satir.values()], sol: k.getBoundingClientRect().left - ana.left, sag: ana.right - k.getBoundingClientRect().right };
    });
    expect(new Set(olcu.satirlar).size, JSON.stringify(olcu)).toBe(1);
    expect(Math.min(olcu.sol, olcu.sag)).toBeGreaterThanOrEqual(8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await ac('/cnc-kurulum/yeni/hazirlik');
    await page.getByRole('button', { name: /^Program/ }).last().click();
    const panel = page.getByRole('button', { name: 'Hazırlık paneli' });
    if (await panel.isVisible()) await panel.click();
    const parti = page.getByLabel('Parti adedi');
    await expect(parti).toHaveValue('30');
    await expect(page.getByText('Adet işten geldi: ORN-UE-90001, 30 adet.')).toBeVisible();
    await parti.fill('12');
    await parti.blur();
    await expect(page.getByText(/parti elle 12 yazıldı/)).toBeVisible();
    await parti.fill('');
    await parti.blur();
    await expect(parti).toHaveValue('30');
  });
});
