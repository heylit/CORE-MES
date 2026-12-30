import type { Page } from '@playwright/test';
import { expect, test, widgetAcik, yazi130 } from './ortak.ts';

// Masaüstü penceresi (5371 D2, 5644): Chromium'un belge resim-içinde-resim penceresi gerçekten açılır. Başsız tarayıcı pencereyi ekran
// boyunda verir; üstte durma ve istenen ölçü burada denenemez, yerleşim pencere sonradan o ölçüye getirilerek ölçülür. Pencere ayrı
// sekme gibi listelenir: context.pages().
test.use({ hesap: 'ornek.mudur' });
test.beforeEach(async ({ page }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'pencere masaüstü tarayıcısındadır; genişlikten bağımsız');
  if (!bilgi.title.includes('Profilim')) await widgetAcik(page);
});

type Rir = { documentPictureInPicture: { window: Window | null } };
const acikMi = (page: Page) => page.evaluate(() => (globalThis as unknown as Rir).documentPictureInPicture.window !== null);
const pencereyiKapat = (page: Page) => page.evaluate(() => { (globalThis as unknown as Rir).documentPictureInPicture.window?.close(); });
const kapatmaKaydi = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('tmi-widget-kapatildi') ?? 'null') as { kapatildi: number | null } | null)?.kapatildi ?? null);

async function masaustundeAc(page: Page): Promise<Page> {
  await expect(page.locator('main').first()).toBeVisible();
  const gelen = page.context().waitForEvent('page');
  // Ayar açık: sayfadaki ilk olağan basış yeter.
  await page.locator('main').first().click({ position: { x: 2, y: 2 } });
  const pencere = await gelen;
  await expect(pencere.locator('.tc-wg-kutu').first()).toBeVisible();
  await expect(pencere.locator('[aria-busy="true"]')).toHaveCount(0);
  return pencere;
}

test('tek basışla açılır; widget ve tuşlar çizilir, kişi ve firma adı yoktur (T7)', async ({ page, ac }) => {
  await ac('/musteri-tedarikci');
  const once = page.context().pages().length;
  const pencere = await masaustundeAc(page);
  expect(page.context().pages()).toHaveLength(once + 1);
  await expect(pencere.locator('.tc-wg-tuslar a')).toHaveCount(4);
  // Örnek müşterinin ve örnek kişinin adı ana sayfada durur, masaüstünde durmaz.
  await expect(page.getByText(/Ornek Musteri/).first()).toBeAttached();
  await expect(pencere.locator('body')).not.toContainText(/Ornek Musteri|ORN Deneme Tedarik|Örnek Müdür/i);
  await expect(page.getByRole('region', { name: /^Widget/ })).toHaveCount(0);
});

const maddesi = (page: Page, ad: string) => page.getByRole('menuitem', { name: ad }).or(page.getByRole('button', { name: ad })).first();

test('Profilim: varsayılan kapalıdır; menüdeki madde karta götürür, anahtarı açan basış pencereyi getirir, kapatan pencereyi kapatır (5645 T1, T3)', async ({ page, ac }) => {
  await ac('/siparisler');
  await page.locator('main').first().click({ position: { x: 2, y: 2 } });
  await page.keyboard.press('Alt+KeyW');
  await page.getByRole('button', { name: /^Hesap/ }).first().click();
  await maddesi(page, 'Widget ayarı').click();
  await expect(page).toHaveURL(/\/profil#widget-ayari$/);
  const anahtar = page.getByRole('switch', { name: 'Masaüstü widget’ı' });
  await expect(anahtar).toBeFocused();
  await expect(anahtar).toBeInViewport();
  await expect(anahtar).toHaveAttribute('aria-checked', 'false');
  expect(await acikMi(page)).toBe(false);
  await anahtar.click();
  try {
    await expect.poll(() => acikMi(page)).toBe(true);
    await expect(page.getByRole('group', { name: 'Gösterilecekler' })).toBeVisible();
    // Kayıt sunucudadır: yeni sayfada ayar açık gelir, ilk basış pencereyi getirir.
    await page.reload();
    await expect(anahtar).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('heading', { name: 'Görünüm' }).click();
    await expect.poll(() => acikMi(page)).toBe(true);
  } finally {
    if (await anahtar.getAttribute('aria-checked') === 'true') await anahtar.click();
    await expect(anahtar).toHaveAttribute('aria-checked', 'false');
  }
  await expect.poll(() => acikMi(page)).toBe(false);
  await page.reload();
  await expect(anahtar).toHaveAttribute('aria-checked', 'false');
});

test('yenilenince ilk basışta geri gelir; basış işini yapar, yazılan kaybolmaz (T8, T18)', async ({ page, ac }) => {
  await ac('/siparisler');
  await masaustundeAc(page);
  await page.reload();
  const alan = page.locator('main input[type="search"], main [role="searchbox"]').first();
  await expect(alan).toBeVisible();
  expect(await acikMi(page)).toBe(false);
  await alan.click();
  await expect.poll(() => acikMi(page)).toBe(true);
  await page.keyboard.type('ORN');
  await expect(alan).toHaveValue('ORN');
});

test('kişi kapatınca yenilemeden sonra kendiliğinden açılmaz, menüden açar', async ({ page, ac }) => {
  await ac('/siparisler');
  await masaustundeAc(page);
  await pencereyiKapat(page);
  await expect.poll(() => kapatmaKaydi(page)).not.toBeNull();
  await page.reload();
  const alan = page.locator('main input[type="search"], main [role="searchbox"]').first();
  await alan.click();
  await alan.fill('ORN');
  expect(await acikMi(page)).toBe(false);
  await page.getByRole('button', { name: /^Hesap/ }).first().click();
  await maddesi(page, 'Masaüstü widget’ını aç').click();
  await expect.poll(() => acikMi(page)).toBe(true);
});

test('penceredeki tuş ana sayfada açılır, pencere yerinde kalır (P4)', async ({ page, ac }) => {
  await ac('/siparisler');
  const pencere = await masaustundeAc(page);
  await pencere.getByRole('link', { name: /^Talep onayı/ }).click();
  await expect(page).toHaveURL(/\/satin-alma\/onaylar/);
  expect(await acikMi(page)).toBe(true);
  await expect(pencere.locator('.tc-wg-tuslar a')).toHaveCount(4);
});

// Kaydırma çubuğu, kesilen yazı ve yana taşma: pencere hangi biçimde olursa olsun yoktur.
const duzen = (pencere: Page) => pencere.evaluate(() => {
  const kok = document.scrollingElement!;
  const kap = document.querySelector('.tc-wg-masa-kap');
  const gorunen = [...document.querySelectorAll<HTMLElement>('.tc-wg-masa .tc-wg-kutu, .tc-wg-masa .tc-mp-kutu, .tc-wg-masa-oge, .tc-wg-masa .tc-wg-arac')].filter((e) => getComputedStyle(e).visibility !== 'hidden');
  return {
    kayar: kok.scrollHeight > kok.clientHeight || kok.scrollWidth > kok.clientWidth || innerWidth !== kok.clientWidth,
    yanaTasan: gorunen.filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1).map((e) => (e.textContent ?? '').slice(0, 40)),
    // Sayfaya sığan widget bütün görünür; sığmayan satır arasından bölünür, satırı yarım kalmaz.
    kesilen: [...document.querySelectorAll('.tc-wg-masa .tc-wg-kutu, .tc-wg-masa .tc-wg-isler li')].filter((e) => {
      if (kap === null || getComputedStyle(e).visibility === 'hidden') return false;
      const [k, yer] = [e.getBoundingClientRect(), kap.getBoundingClientRect()];
      return k.height <= yer.height && (k.bottom > yer.bottom + 1 || k.top < yer.top - 1);
    }).length,
    alttaKalan: gorunen.filter((e) => !e.classList.contains('tc-wg-kutu') && e.getBoundingClientRect().bottom > innerHeight + 0.5).length,
  };
});
const DUZGUN = { kayar: false, yanaTasan: [], kesilen: 0, alttaKalan: 0 };

for (const buyuk of [false, true]) {
  test(`yazı ${buyuk ? '%130' : '%100'}: büyük ve küçük biçimde kaydırma çubuğu, taşma ve kesilen widget yok (T3, T4, T5, T17)`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await ac('/siparisler');
    const pencere = await masaustundeAc(page);
    for (const [width, height] of [[420, 640], [420, 360], [320, 400], [700, 500]] as const) {
      await pencere.setViewportSize({ width, height });
      await expect.poll(() => duzen(pencere), { message: `${String(width)}x${String(height)}` }).toEqual(DUZGUN);
    }
    // Sayfa sayfa gezilince her widget bir kez görünür.
    await pencere.setViewportSize({ width: 420, height: 360 });
    const sonraki = pencere.getByRole('button', { name: 'Sonraki' });
    await expect(sonraki).toBeVisible();
    const gorulen = new Set<string>();
    const topla = async () => { for (const ad of await pencere.locator('.tc-wg-kutu').evaluateAll((l) => l.filter((e) => getComputedStyle(e).visibility !== 'hidden').map((e) => e.getAttribute('aria-label') ?? ''))) gorulen.add(ad); };
    await topla();
    while (await sonraki.isEnabled()) { await sonraki.click(); await expect.poll(() => duzen(pencere)).toEqual(DUZGUN); await topla(); }
    // Son sayfada düğme kapanır ama odağı bırakmaz.
    await expect(sonraki).toBeFocused();
    expect(gorulen.size).toBe(await pencere.locator('.tc-wg-kutu').count());
    for (const width of [420, 320, 240]) {
      await pencere.setViewportSize({ width, height: 76 });
      await expect(pencere.getByRole('button', { name: 'Büyüt' })).toBeVisible();
      await expect.poll(() => duzen(pencere), { message: `küçük ${String(width)}` }).toEqual(DUZGUN);
    }
  });
}

type Okuma = { okuma: { suren: number; dursun: boolean } };
const DORT_IS = ['ORN bir', 'ORN iki', 'ORN üç', 'ORN dört'];
for (const [en, boy, buyuk] of [[420, 328, true], [420, 260, false], [240, 320, false], [420, 200, false]] as const) {
  test(`pencereden uzun "Bugün dikkat" kesilmez, son satıra ulaşılır: ${String(en)}x${String(boy)}, yazı ${buyuk ? '%130' : '%100'} (T3, T17)`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await widgetAcik(page, { secim: ['bugun-dikkat'], tuslar: [], genis: ['bugun-dikkat'] });
    // page.route değil: ağ araya girince Playwright pencerenin stil dosyalarını yüklemiyor, pencere biçimsiz ölçülür.
    await page.addInitScript(() => {
      const asil = window.fetch.bind(window);
      const w = Object.assign(window, { okuma: { suren: 0, dursun: false } }).okuma;
      window.fetch = async (adres, secenek) => {
        if (w.dursun) return new Promise<Response>(() => { /* okuma durduruldu */ });
        w.suren += 1;
        try {
          const cevap = await asil(adres, secenek);
          await cevap.clone().arrayBuffer();
          return cevap;
        } finally { setTimeout(() => { w.suren -= 1; }, 100); }
      };
    });
    await ac('/siparisler');
    const pencere = await masaustundeAc(page);
    // Satırlar aşağıda elle değiştirilir: sonradan gelen okuma listeyi yeniden çizerse React bulamadığı satırda çöker ve pencere kapanır.
    await expect(pencere.locator('.tc-wg-isler li').first()).toBeVisible();
    await page.evaluate(() => { (window as unknown as Okuma).okuma.dursun = true; });
    await expect.poll(() => page.evaluate(() => (window as unknown as Okuma).okuma.suren)).toBe(0);
    // Örnek veride işlerin sayısı güne göre değişir; ölçü dört satırla alınır.
    await pencere.locator('.tc-wg-isler').evaluate((l, adlar) => {
      const ornek = l.querySelector('li')!;
      l.replaceChildren(...adlar.map((ad) => { const s = ornek.cloneNode(true) as HTMLElement; s.querySelector('b')!.textContent = `${ad} onay bekliyor`; return s; }));
    }, DORT_IS);
    // Boy satırlardan sonra verilir: sayfa sınırı yeniden çizimle uygulanır, onu da boyun değişmesi başlatır.
    await pencere.setViewportSize({ width: en, height: boy });
    const gorulen = new Set<string>();
    const topla = async () => {
      await expect.poll(() => duzen(pencere)).toEqual(DUZGUN);
      for (const ad of await pencere.locator('.tc-wg-isler li').evaluateAll((l) => l.filter((e) => getComputedStyle(e).visibility !== 'hidden').map((e) => e.querySelector('b')!.textContent ?? ''))) gorulen.add(ad);
    };
    await topla();
    const sonraki = pencere.getByRole('button', { name: 'Sonraki' });
    while (await sonraki.count() > 0 && await sonraki.isEnabled()) { await sonraki.click(); await topla(); }
    expect([...gorulen]).toEqual(DORT_IS.map((ad) => `${ad} onay bekliyor`));
  });
}

test('son sayfadayken pencere büyürse olmayan sayfada kalınmaz (T18)', async ({ page, ac }) => {
  await ac('/siparisler');
  const pencere = await masaustundeAc(page);
  await pencere.setViewportSize({ width: 420, height: 320 });
  const sonraki = pencere.getByRole('button', { name: 'Sonraki' });
  await expect(sonraki).toBeVisible();
  while (await sonraki.isEnabled()) await sonraki.click();
  await pencere.setViewportSize({ width: 420, height: 640 });
  const sayfa = pencere.getByRole('group', { name: 'Widget sayfaları' });
  await expect.poll(async () => (await sayfa.count()) === 0 || await sayfa.innerText().then((y) => { const [n, m] = y.trim().split('/').map(Number); return n! <= m!; })).toBe(true);
  await expect.poll(() => duzen(pencere)).toEqual(DUZGUN);
  await expect(pencere.locator('.tc-wg-kutu').filter({ visible: true }).first()).toBeInViewport();
});

test('pencerede klavyeyle düzenlenir, odak pencerede kalır, Esc düzenlemeyi kapatır (T9, T16)', async ({ page, ac }) => {
  await ac('/siparisler');
  const pencere = await masaustundeAc(page);
  await pencere.setViewportSize({ width: 420, height: 640 });
  await pencere.getByRole('button', { name: 'Düzenle', exact: true }).focus();
  await pencere.keyboard.press('Enter');
  await expect(pencere.getByRole('group', { name: 'Eklenebilir widget’lar' })).toBeVisible();
  await pencere.keyboard.press('Tab');
  await pencere.keyboard.press('Tab');
  expect(await pencere.evaluate(() => document.activeElement?.closest('.tc-wg-masa') !== null)).toBe(true);
  await pencere.keyboard.press('Escape');
  await expect(pencere.getByRole('group', { name: 'Eklenebilir widget’lar' })).toHaveCount(0);
  expect(await acikMi(page)).toBe(true);
});

test('ikinci sekmedeki olağan basış pencereyi elinden almaz; orada istenince oraya geçer, iki pencere kalmaz (T14)', async ({ page, ac }) => {
  await ac('/siparisler');
  await masaustundeAc(page);
  const ikinci = await page.context().newPage();
  await widgetAcik(ikinci);
  await ikinci.goto('/siparisler');
  await expect(ikinci.locator('main').first()).toBeVisible();
  await ikinci.getByRole('button', { name: /^Hesap/ }).first().click();
  await ikinci.waitForTimeout(300);
  expect(await acikMi(page)).toBe(true);
  expect(await acikMi(ikinci)).toBe(false);
  await maddesi(ikinci, 'Masaüstü widget’ını aç').click();
  await expect.poll(() => acikMi(ikinci)).toBe(true);
  await expect.poll(() => acikMi(page)).toBe(false);
  expect(await acikMi(ikinci)).toBe(true);
});

for (const genis of [true, false]) {
  test(`${genis ? 'geniş' : 'daraltılmış'} üretim, planlama ve satın alma panosunda yazı kutucuktan taşmaz (5645)`, async ({ page, ac }) => {
    const secim = ['mini-uretim', 'mini-planlama', 'mini-satin-alma'];
    await yazi130(page);
    await widgetAcik(page, { secim, tuslar: [], genis: genis ? secim : [] });
    await ac('/siparisler');
    const pencere = await masaustundeAc(page);
    await expect(pencere.locator('.tc-mp-kutu').first()).toBeAttached();
    for (const [width, height] of [[420, 900], [700, 640]] as const) {
      await pencere.setViewportSize({ width, height });
      await expect.poll(() => duzen(pencere), { message: `${String(width)}x${String(height)}` }).toEqual(DUZGUN);
    }
  });
}

for (const buyuk of [false, true]) {
  test.describe(`operatör, yazı ${buyuk ? '%130' : '%100'}`, () => {
    test.use({ hesap: 'ornek.operator1' });
    test('iki çalışan işin sayacı büyük ve küçük biçimde taşmaz (5645)', async ({ page, ac }) => {
      if (buyuk) await yazi130(page);
      await page.addInitScript(() => {
        const asil = window.fetch.bind(window);
        const is = (emirId: number, mc: string) => ({
          emirId, emirNo: `ORN-UE-2026-000${String(emirId)}`, isEmriId: emirId, opNo: 120, istasyon: 'ORN-FREZE', istasyonAd: 'ORN Freze', mc, makineAd: mc,
          giris: '2026-03-04T07:00:00.000Z', hedef: 12400, yapilan: 11236, bolunmus: false,
        });
        window.fetch = (adres, secenek) => (typeof adres === 'string' && adres.endsWith('/arkon/islerim')
          ? Promise.resolve(Response.json({ isler: [is(1, 'ORN-CNC-UZUN-1'), is(2, 'ORN-CNC-UZUN-2')] })) : asil(adres, secenek));
      });
      await ac('/');
      const pencere = await masaustundeAc(page);
      await expect(pencere.locator('.tc-tmp li')).toHaveCount(2);
      for (const [width, height] of [[420, 400], [700, 400], [420, 76], [320, 76], [240, 76]] as const) {
        await pencere.setViewportSize({ width, height });
        await expect.poll(() => duzen(pencere), { message: `${String(width)}x${String(height)}` }).toEqual(DUZGUN);
      }
      // Küçük biçimde ya iki sayaç ya da iş adedi durur, ikisi birden durmaz.
      await expect(pencere.locator('.tc-tmp-dar:visible, .tc-tmp-ikili:visible')).toHaveCount(1);
    });
  });
}

for (const hesap of ['ornek.planlama', 'ornek.satinalma', 'ornek.satis', 'ornek.depo', 'ornek.kalite', 'ornek.vardiya', 'ornek.operator1'] as const) {
  test.describe(hesap, () => {
    test.use({ hesap });
    test('rolün hazır dizilimi büyük ve küçük biçimde sığar (T3)', async ({ page, ac }) => {
      await ac('/');
      const pencere = await masaustundeAc(page);
      for (const height of [560, 76]) {
        await pencere.setViewportSize({ width: 420, height });
        await expect.poll(() => duzen(pencere), { message: String(height) }).toEqual(DUZGUN);
      }
    });
  });
}
