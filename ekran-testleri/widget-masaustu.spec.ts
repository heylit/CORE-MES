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

// bolum: pencere canlı akışla açılsa da sınanacak bölüme geçilir. Verilmezse kişinin ilk gördüğü hâl kalır.
async function masaustundeAc(page: Page, bolum?: 'Sayılarım' | 'Üretim' | 'Planlama'): Promise<Page> {
  await expect(page.locator('main').first()).toBeVisible();
  const gelen = page.context().waitForEvent('page');
  // Ayar açık: sayfadaki ilk olağan basış yeter.
  await page.locator('main').first().click({ position: { x: 2, y: 2 } });
  const pencere = await gelen;
  await expect(pencere.locator('.tc-wg-kutu, .tc-wg-ms-kart, .tc-wg-akis').first()).toBeVisible();
  if (bolum !== undefined) await pencere.getByRole('group', { name: 'Bölümler' }).getByRole('button', { name: bolum, exact: true }).click();
  await expect(pencere.locator('.tc-wg-akis').getByText('Okunuyor…')).toHaveCount(0);
  await expect(pencere.getByText('İşleriniz okunuyor…')).toHaveCount(0);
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
  const gorunen = [...document.querySelectorAll<HTMLElement>('.tc-wg-masa .tc-wg-kutu, .tc-wg-masa .tc-mp-kutu, .tc-wg-masa-oge, .tc-wg-masa .tc-wg-arac, .tc-wg-ms-yuz, .tc-wg-ms-ana, .tc-wg-ms-iki, .tc-wg-ms-gez, .tc-wg-ms-halka, .tc-wg-ms-kucuk, .tc-wg-ak-satir, .tc-wg-ak-bolumler, .tc-wg-tuslar > *')].filter((e) => getComputedStyle(e).visibility !== 'hidden');
  return {
    kayar: kok.scrollHeight > kok.clientHeight || kok.scrollWidth > kok.clientWidth || innerWidth !== kok.clientWidth,
    yanaTasan: gorunen.filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1).map((e) => (e.textContent ?? '').slice(0, 40)),
    // Sayfaya sığan widget bütün görünür; sığmayan satır arasından bölünür, satırı yarım kalmaz.
    kesilen: [...document.querySelectorAll('.tc-wg-masa .tc-wg-kutu, .tc-wg-ms-kart, .tc-wg-masa .tc-wg-isler li, .tc-wg-ak-satir')].filter((e) => {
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
    const pencere = await masaustundeAc(page, 'Sayılarım');
    for (const [width, height] of [[420, 640], [420, 360], [320, 400], [700, 500]] as const) {
      await pencere.setViewportSize({ width, height });
      await expect.poll(() => duzen(pencere), { message: `${String(width)}x${String(height)}` }).toEqual(DUZGUN);
    }
    // Sayfa sayfa gezilince her widget bir kez görünür.
    await pencere.setViewportSize({ width: 420, height: 360 });
    const sonraki = pencere.getByRole('button', { name: 'Sonraki', exact: true });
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

// Sıradaki iş kartı örnek veride güne göre değişir; ölçü sabit işlerle alınır. page.route değil: ağ araya girince Playwright pencerenin
// stil dosyalarını yüklemiyor, pencere biçimsiz ölçülür.
const UZUN = 'ORN-SIP-2026-00012 için uzun adlı onay adımı bekliyor';
async function siparisIsleri(page: Page, adet: number): Promise<void> {
  await page.addInitScript(([n, ad]) => {
    const asil = window.fetch.bind(window);
    window.fetch = (adres, secenek) => {
      const yol = typeof adres === 'string' ? adres.replace(/^.*\/api/, '').split('?')[0] : '';
      if (yol !== '/siparisler') return asil(adres, secenek);
      return Promise.resolve(Response.json({ satirlar: Array.from({ length: n }, (_, i) => ({ id: i + 1, no: `${ad.slice(0, 16)}${String(i)}`, firmaId: 1, firmaAd: 'ORN', termin: null, olusturma: '2026-03-02T08:00:00Z' })) }));
    };
  }, [adet, UZUN] as const);
}

for (const buyuk of [false, true]) {
  test(`sıradaki iş kartı her boyda bütün görünür, düğmeleri kesilmez: yazı ${buyuk ? '%130' : '%100'} (5699 K14, T12)`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await siparisIsleri(page, 3);
    await ac('/musteri-tedarikci');
    const pencere = await masaustundeAc(page);
    const kart = pencere.getByRole('region', { name: 'Sıradaki iş' });
    for (const [width, height] of [[420, 720], [420, 320], [320, 320], [260, 360]] as const) {
      await pencere.setViewportSize({ width, height });
      await expect.poll(() => duzen(pencere), { message: `${String(width)}x${String(height)}` }).toEqual(DUZGUN);
      for (const dugme of [kart.getByRole('link'), kart.getByRole('button', { name: 'Sonra', exact: true }), kart.getByRole('button', { name: 'Sonraki iş' })]) await expect(dugme).toBeInViewport({ ratio: 1 });
    }
    for (const width of [420, 320, 240]) {
      await pencere.setViewportSize({ width, height: 76 });
      await expect(kart.getByRole('link')).toBeInViewport({ ratio: 1 });
      await expect.poll(() => duzen(pencere), { message: `küçük ${String(width)}` }).toEqual(DUZGUN);
    }
  });
}

test('Sonra işi çeker, sayfa yenilenince de çekili kalır; klavyeyle odak kartta kalır (5699 K4, K16)', async ({ page, ac }) => {
  await siparisIsleri(page, 2);
  await ac('/musteri-tedarikci');
  let pencere = await masaustundeAc(page);
  await pencere.setViewportSize({ width: 420, height: 640 });
  let kart = pencere.getByRole('region', { name: 'Sıradaki iş' });
  // Kaynaklar art arda gelir; hepsi gelince sıra oturur.
  await expect.poll(async () => { const once = await kart.innerText(); await pencere.waitForTimeout(700); return once === await kart.innerText(); }).toBe(true);
  const ilk = await kart.getByRole('heading').innerText();
  await kart.getByRole('button', { name: 'Sonra', exact: true }).focus();
  await pencere.keyboard.press('Enter');
  await expect(kart.getByRole('heading')).not.toHaveText(ilk);
  expect(await pencere.evaluate(() => document.activeElement?.closest('.tc-wg-ms-kart') !== null)).toBe(true);
  const kalan = await kart.getByRole('heading').innerText();
  await page.reload();
  pencere = await masaustundeAc(page);
  kart = pencere.getByRole('region', { name: 'Sıradaki iş' });
  await expect(kart.getByRole('heading')).toHaveText(kalan);
});

// Resim: tek renk ya da ince ızgara; en açık ve en koyu masaüstü.
const resimYaz = (page: Page, renkler: readonly string[]) => page.evaluate((r) => {
  const t = document.createElement('canvas');
  [t.width, t.height] = [320, 200];
  const c = t.getContext('2d')!;
  for (let x = 0; x < 320; x += 40) for (let y = 0; y < 200; y += 40) { c.fillStyle = r[(x + y) / 40 % r.length]!; c.fillRect(x, y, 40, 40); }
  for (const k of Object.keys(localStorage).filter((a) => a.startsWith('tmi-widget-paneli-'))) localStorage.setItem(k.replace('paneli', 'cam'), JSON.stringify({ saydam: 100, resim: { adres: t.toDataURL('image/jpeg'), en: 320, boy: 200 } }));
}, renkler);

// Yazının durduğu yerin gerçek pikselleri: yazı saydamken çekilen görüntüden, yazının rengine en yakın noktayla ölçülür.
async function enAzKarsitlik(page: Page, pencere: Page): Promise<{ oran: number; yazi: string }> {
  // Kutular yerine oturmadan ölçülürse yazının altına başka kutunun pikseli düşer.
  const yerler = () => pencere.evaluate(() => [...document.querySelectorAll('.tc-wg-masa *')].map((e) => { const k = e.getBoundingClientRect(); return `${String(k.x)},${String(k.y)},${String(k.width)}`; }).join());
  await expect(async () => { const once = await yerler(); await pencere.waitForTimeout(400); expect(await yerler() === once).toBe(true); }).toPass();
  const yazilar = await pencere.evaluate(() => {
    const gezgin = document.createTreeWalker(document.querySelector('.tc-wg-masa')!, NodeFilter.SHOW_TEXT);
    const l: { x: number; y: number; w: number; h: number; renk: string; yazi: string }[] = [];
    for (let d = gezgin.nextNode(); d !== null; d = gezgin.nextNode()) {
      const e = d.parentElement!;
      if ((d.textContent ?? '').trim() === '' || !e.checkVisibility({ visibilityProperty: true }) || e.closest('.tc-wg-okunur, [hidden]') !== null) continue;
      const a = document.createRange(); a.selectNodeContents(d);
      const k = a.getBoundingClientRect();
      if (k.width > 1 && k.bottom <= innerHeight) l.push({ x: k.x, y: k.y, w: k.width, h: k.height, renk: getComputedStyle(e).color, yazi: d.textContent!.trim() });
    }
    const st = document.createElement('style'); st.id = 'yazisiz'; st.textContent = '*, ::before, ::after { transition: none !important; animation: none !important; } * { color: transparent !important; } svg { opacity: 0 !important; }'; document.head.append(st);
    return l;
  });
  const cekim = (await pencere.screenshot({ scale: 'css' })).toString('base64');
  await pencere.evaluate(() => { document.getElementById('yazisiz')?.remove(); });
  return page.evaluate(async ([adres, l]) => {
    const r = new Image(); r.src = `data:image/png;base64,${adres}`; await r.decode();
    const t = document.createElement('canvas'); [t.width, t.height] = [r.width, r.height];
    const c = t.getContext('2d')!; c.drawImage(r, 0, 0);
    const parlaklik = (p: readonly number[]) => { const [a, b, d] = p.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * a! + 0.7152 * b! + 0.0722 * d!; };
    let en = { oran: 99, yazi: '' };
    for (const y of l) {
      const renk = parlaklik(y.renk.match(/[\d.]+/g)!.map(Number));
      const { data } = c.getImageData(Math.floor(y.x), Math.floor(y.y), Math.max(1, Math.floor(y.w)), Math.max(1, Math.floor(y.h)));
      for (let i = 0; i < data.length; i += 4) {
        const z = parlaklik([data[i]!, data[i + 1]!, data[i + 2]!]);
        const oran = (Math.max(renk, z) + 0.05) / (Math.min(renk, z) + 0.05);
        if (oran < en.oran) en = { oran: Math.round(oran * 100) / 100, yazi: y.yazi };
      }
    }
    return en;
  }, [cekim, yazilar] as const);
}

for (const tema of ['dark', 'light'] as const) {
  test(`en saydam ayarda, en açık ve en koyu masaüstünde yazılar okunur: ${tema} (5699 K13)`, async ({ page, ac }) => {
    test.slow();
    await ac('/siparisler');
    const ilk = await masaustundeAc(page);
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((a) => a.startsWith('tmi-widget-paneli-')))).toBe(true);
    await ilk.close();
    for (const renkler of [['white'], ['black'], ['white', 'black', 'yellow']]) {
      await resimYaz(page, renkler);
      await page.evaluate(() => { localStorage.removeItem('tmi-widget-kapatildi'); });
      await page.reload();
      const pencere = await masaustundeAc(page);
      await pencere.evaluate((t) => { document.documentElement.setAttribute('data-theme', t); }, tema);
      await expect(pencere.locator('.tc-wg-ms-cam[data-resimli]')).toHaveCSS('background-image', /^url\("data:image\/jpeg/);
      // Saklı katman ölçülürse sınama boşa geçer.
      await expect(pencere.locator('.tc-wg-ms-cam')).toHaveCSS('display', 'block');
      for (const [bolum, height] of [['Üretim', 720], ['Planlama', 720], ['Sayılarım', 720], [null, 76]] as const) {
        if (bolum !== null) await pencere.getByRole('button', { name: bolum, exact: true }).click();
        await expect(pencere.getByText('Okunuyor…')).toHaveCount(0);
        await pencere.setViewportSize({ width: 420, height });
        await expect.poll(() => duzen(pencere)).toEqual(DUZGUN);
        const { oran, yazi } = await enAzKarsitlik(page, pencere);
        expect(oran, `${renkler.join()} ${bolum ?? 'küçük'}: ${yazi}`).toBeGreaterThanOrEqual(4.5);
      }
      await pencere.close();
    }
  });
}

test('son sayfadayken pencere büyürse olmayan sayfada kalınmaz (T18)', async ({ page, ac }) => {
  await ac('/siparisler');
  const pencere = await masaustundeAc(page, 'Sayılarım');
  await pencere.setViewportSize({ width: 420, height: 320 });
  const sonraki = pencere.getByRole('button', { name: 'Sonraki', exact: true });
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
  const pencere = await masaustundeAc(page, 'Sayılarım');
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
    const pencere = await masaustundeAc(page, 'Sayılarım');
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
    test('iki çalışan işin satırı büyük ve küçük biçimde taşmaz (5645, 5699 T18)', async ({ page, ac }) => {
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
      await expect(pencere.locator('.tc-wg-ak-satir')).toHaveCount(2);
      for (const [width, height] of [[420, 400], [700, 400], [420, 76], [320, 76], [240, 76]] as const) {
        await pencere.setViewportSize({ width, height });
        await expect.poll(() => duzen(pencere), { message: `${String(width)}x${String(height)}` }).toEqual(DUZGUN);
      }
      await expect(pencere.getByRole('region', { name: 'Üretim Terminali' })).toContainText('1 satır daha');
    });
  });
}

// Makine sayısı ve durumları örnek veride azdır; ölçü sabit ve kalabalık bir atölyeyle alınır.
async function makinelerYaz(page: Page, adet: number): Promise<void> {
  await page.addInitScript((n) => {
    const asil = window.fetch.bind(window);
    const HALLER = ['calisiyor', 'durdu', 'calisiyor', 'is-yok', 'kayitsiz', 'vardiya-disi', 'ariza'];
    window.fetch = (adres, secenek) => {
      if (typeof adres !== 'string' || !adres.endsWith('/arkon/uretim-panosu')) return asil(adres, secenek);
      // saat-serbest: çubuklar gerçek ana göre çizilir, beklenen ölçüler saatten bağımsız
      const z = (dk: number) => new Date(Date.now() + dk * 60_000).toISOString();
      const nolar = Array.from({ length: n }, (_, i) => i + 1);
      return Promise.resolve(Response.json({
        an: z(0), istasyonlar: [],
        isler: nolar.map((i) => ({ isEmriId: i, emirNo: `ORN-UE-2026-${String(i).padStart(4, '0')}`, opNo: 10 * i, makineler: [i], durum: 'calisiyor', baslar: z(-60), biter: z(40 * i), gecikecek: i % 4 === 1, adet: 12_400, biten: 700 * i })),
        makineler: nolar.map((i) => ({ id: i, kod: `ORN-CNC-UZUN-${String(i)}`, isler: [i] })),
        makine: { durumlar: nolar.map((i) => ({ makineId: i, durum: HALLER[i % HALLER.length], isEmriId: i, neden: null, beri: z(-95 * i), planliDurus: null })) },
      }));
    };
  }, adet);
}
for (const buyuk of [false, true]) {
  test(`canlı akış: satırlar sığar, sığmayan sayfalanır, basılan satır karta geçer ve geri döner: yazı ${buyuk ? '%130' : '%100'} (5699 D2)`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await makinelerYaz(page, 14);
    await ac('/siparisler');
    const pencere = await masaustundeAc(page, 'Üretim');
    await expect(pencere.locator('.tc-wg-ak-satir')).toHaveCount(14);
    for (const [width, height] of [[420, 720], [420, 420], [320, 480], [260, 480], [700, 560]] as const) {
      await pencere.setViewportSize({ width, height });
      await expect.poll(() => duzen(pencere), { message: `${String(width)}x${String(height)}` }).toEqual(DUZGUN);
      // Beş bölümü olan kişide de kart ilk sayfada bütündür.
      await expect(pencere.getByRole('region', { name: 'Sıradaki iş' })).toBeInViewport({ ratio: 1 });
    }
    // Sayfa sayfa gezilince her satır görünür.
    await pencere.setViewportSize({ width: 420, height: 480 });
    const sonraki = pencere.getByRole('button', { name: 'Sonraki', exact: true });
    const gorulen = new Set<string>();
    // Saatler her sayfada bir kez okunur: ya listenin başında ya da sayfanın altında.
    const saatler = () => pencere.evaluate(() => { const kap = document.querySelector('.tc-wg-masa-kap')!.getBoundingClientRect(); return [...document.querySelectorAll('.tc-wg-ak-saatler')].filter((e) => { const y = e.getBoundingClientRect(); return getComputedStyle(e).visibility !== 'hidden' && (e.closest('.tc-wg-masa-kap') === null || (y.top >= kap.top - 1 && y.bottom <= kap.bottom + 1)); }).length; });
    const topla = async () => { await expect.poll(() => duzen(pencere)).toEqual(DUZGUN); if (await pencere.locator('.tc-wg-ak-satir').filter({ visible: true }).count() > 0) await expect.poll(saatler).toBe(1); for (const ad of await pencere.locator('.tc-wg-ak-satir').filter({ visible: true }).locator('b').allInnerTexts()) gorulen.add(ad); };
    await topla();
    while (await sonraki.isEnabled()) { await sonraki.click(); await topla(); }
    expect(gorulen.size).toBe(14);
    // Son sayfada basılan satırın kartı da görünür, dönünce odak o satırdadır.
    const son = pencere.locator('.tc-wg-ak-satir').last();
    await son.focus();
    await pencere.keyboard.press('Enter');
    await expect(pencere.getByRole('region', { name: 'Seçili satır' }).getByRole('link')).toBeInViewport({ ratio: 1 });
    await pencere.getByRole('button', { name: 'İşe dön' }).click();
    await expect(son).toBeFocused();
    const onceki = pencere.getByRole('button', { name: 'Önceki', exact: true });
    while (await onceki.isEnabled()) await onceki.click();
    await pencere.setViewportSize({ width: 420, height: 720 });
    const satir = pencere.locator('.tc-wg-ak-satir').first();
    await satir.focus();
    await pencere.keyboard.press('Enter');
    await expect(pencere.getByRole('region', { name: 'Seçili satır' })).toContainText('ORN-UE-');
    await expect.poll(() => duzen(pencere)).toEqual(DUZGUN);
    await pencere.getByRole('button', { name: 'İşe dön' }).click();
    await expect(pencere.getByRole('region', { name: 'Sıradaki iş' })).toBeVisible();
    await expect(satir).toBeFocused();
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

test('seçilen masaüstü resmi pencerenin zeminine iner; yüksek kontrastta düz zemin kalır (5699 K10, K12)', async ({ page, ac }) => {
  await ac('/siparisler');
  const pencere = await masaustundeAc(page);
  await pencere.setViewportSize({ width: 420, height: 640 });
  await page.goto('/profil');
  const resim = await page.evaluate(() => { const t = document.createElement('canvas'); [t.width, t.height] = [1600, 900]; const c = t.getContext('2d')!; c.fillStyle = 'orange'; c.fillRect(0, 0, 1600, 900); return t.toDataURL('image/png').split(',')[1]!; });
  await expect(page.getByRole('switch', { name: 'Masaüstü widget’ı' })).toHaveAttribute('aria-checked', 'true');
  await page.getByLabel('Masaüstü resmi', { exact: true }).setInputFiles({ name: 'masaustu.png', mimeType: 'image/png', buffer: Buffer.from(resim, 'base64') });
  await expect(page.getByAltText('Seçili masaüstü resmi')).toBeVisible();
  const yeni = page.context().waitForEvent('page');
  await page.getByRole('heading', { name: 'Görünüm' }).click();
  const zemin = (await yeni).locator('.tc-wg-ms-cam');
  await expect(zemin).toHaveCSS('background-image', /^url\("data:image\/jpeg/);
  await expect(zemin).toHaveCSS('display', 'block');
  await page.evaluate(() => { document.documentElement.setAttribute('data-kontrast', ''); });
  await expect(zemin).toHaveCSS('display', 'none');
});
