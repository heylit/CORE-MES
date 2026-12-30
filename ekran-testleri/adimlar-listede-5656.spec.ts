import type { Locator, Page, Route } from '@playwright/test';
import type { AdimMatrisiCevabi, HazirlikTopluGovdesi, StatuTopluGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ayrintilariAc, expect, test } from './ortak.ts';

// 5655, 5656: Adım Durumu sayfasının işi emir listesindedir: satırda adım şeridi, adıma basınca penceresi, birçok adıma "Toplu seç" ile yazma,
// emrin ve adımın son durumu. Okuma ve seçim yazmaz; yazma yolu sahte cevapla denenir.
test.use({ hesap: 'ornek.planlama' });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const en = (page: Page): number => page.viewportSize()?.width ?? 0;
const telefonMu = (page: Page): boolean => en(page) < 768;
const tablo = (page: Page) => page.getByRole('table', { name: 'Üretim emirleri' });
const ADIM = /^\S+, OP \d+/;
const sayfaTasmaz = async (page: Page): Promise<void> => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
};
// Telefonda kısa kaydın şeridi "Ayrıntı"dadır.
const listeyiAc = async (page: Page, ac: (yol: string) => Promise<void>, yol = '/uretim-emirleri'): Promise<void> => {
  await ac(yol);
  await expect(tablo(page)).toBeVisible();
  if (telefonMu(page)) await ayrintilariAc(tablo(page));
  await expect(tablo(page).getByRole('button', { name: ADIM }).first()).toBeVisible();
};
// Telefonda "Toplu seç" adıyla "Tablo seçenekleri" menüsündedir.
const topluAc = async (page: Page): Promise<void> => {
  if (telefonMu(page)) await page.locator('summary[aria-label="Tablo seçenekleri"]').click();
  await page.getByRole('button', { name: 'Toplu seç' }).click();
  await expect(serit(page)).toBeVisible();
};
const serit = (page: Page) => page.getByRole('region', { name: 'Toplu durum yazma' });
const adimaBas = async (page: Page, ad: RegExp = ADIM): Promise<void> => {
  const d = tablo(page).getByRole('button', { name: ad }).first();
  await d.evaluate((e) => { e.scrollIntoView({ block: 'center', inline: 'center' }); });
  await d.click();
};
const topluSahte = async (page: Page): Promise<StatuTopluGovdesi[]> => {
  const govdeler: StatuTopluGovdesi[] = [];
  await page.route('**/api/adimli-emirler/statu-toplu', async (r) => {
    const g = r.request().postDataJSON() as StatuTopluGovdesi;
    govdeler.push(g);
    await r.fulfill({ json: { kalemler: g.kalemler.map((k) => ({ emirId: k.emirId, isEmriId: k.isEmriId, sonuc: k.statu === null ? 'kaldirildi' : 'yazildi', neden: null })) } });
  });
  return govdeler;
};
// Örnek emirler çoğaltılır; adımları yazılabilir ("Başlayabilir", elle yok). Liste ve adım okuması aynı emirleri verir.
const emirleriCogalt = async (page: Page, adet: number, no: (i: number) => string): Promise<void> => {
  const kimlik = (i: number) => 900_000 + i;
  await page.route(/\/api\/uretim-emirleri\?/, async (r) => {
    const c = await r.fetch();
    const g = await c.json() as { emirler: object[] };
    await r.fulfill({ response: c, json: { ...g, emirler: Array.from({ length: adet }, (_, i) => ({ ...g.emirler[0], id: kimlik(i), emirNo: no(i) })) } });
  });
  await page.route(/\/api\/adimli-emirler\/adim-matrisi/, async (r: Route) => {
    const c = await r.fetch();
    const g = await c.json() as AdimMatrisiCevabi;
    const kalip = g.emirler.find((e) => e.adimlar.length > 0 && e.durum !== 'bitti' && e.durum !== 'iptal')!;
    await r.fulfill({ response: c, json: { ...g, emirler: Array.from({ length: adet }, (_, i) => ({
      ...kalip, emirId: kimlik(i), emirNo: no(i), adimlar: kalip.adimlar.slice(0, 3).map((a, k) => ({ ...a, isEmriId: 900_000 + i * 100 + k, sistemStatusu: 'baslayabilir', elle: null })),
    })) } });
  });
};

test('eski Adım Durumu adresi listeye gider; adıma basınca penceresi açılır, hazırlık maddeleri ve "Emri aç" görünür; okuma yazmaz', async ({ page, ag, ac }) => {
  await listeyiAc(page, ac, '/adim-durumu');
  await expect(page).toHaveURL(/\/uretim-emirleri(\?|$)/);
  await expect(page.getByRole('tab', { name: 'Adım durumu' })).toHaveCount(0);
  const ilk = tablo(page).getByRole('button', { name: ADIM }).first();
  // Anlam yalnız renkte değildir: adın içinde operasyon ve durum yazar, ipucu aynıdır.
  const ipucu = await ilk.getAttribute('title');
  expect(ipucu).toMatch(/^OP \d+ .+: .+/);
  expect(await ilk.getAttribute('aria-label')).toContain(ipucu);
  await sayfaTasmaz(page);
  await adimaBas(page);
  const pencere = page.getByRole('dialog', { name: /· OP \d+ / });
  await expect(pencere).toBeVisible();
  await expect(pencere.getByRole('link', { name: 'Emri aç' })).toHaveAttribute('href', /^\/uretim-emirleri\/\d+$/);
  const maddeler = pencere.getByRole('region', { name: 'Hazırlık maddeleri' });
  const gerekmeyen = maddeler.getByRole('list', { name: 'Gerekmeyen maddeler' });
  await expect(gerekmeyen).toBeHidden();
  await maddeler.getByText(/^Gerekmeyen \d+ madde$/).click();
  await expect(gerekmeyen.getByText("Bu OP'de gerekmiyor").first()).toBeVisible();
  await sayfaTasmaz(page);
  await pencere.getByRole('button', { name: 'Kapat' }).last().click();
  await expect(pencere).toBeHidden();
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('Toplu seç: emrin adımları seçilir, onayda sayım görünür, Vazgeç ve Bitti yazmaz', async ({ page, ag, ac }) => {
  await listeyiAc(page, ac);
  await topluAc(page);
  const yaz = serit(page).getByRole('button', { name: 'Yaz', exact: true });
  // Telefonda seçim yokken yalnız seçim araçları görünür.
  if (telefonMu(page)) await expect(yaz).toBeHidden(); else await expect(yaz).toBeDisabled();
  await expect(serit(page).getByText('0 adım seçili')).toBeVisible();
  const kutu = tablo(page).getByRole('checkbox', { name: /: bütün adımlarını seç$/ }).first();
  await kutu.click();
  await expect(serit(page).getByText(/^[1-9]\d* adım seçili$/)).toBeVisible();
  if (!telefonMu(page)) await expect(serit(page).getByText(/^Elle durum yalnız görünümdür; otomatik durum değişince kalkar\./)).toBeVisible();
  await sayfaTasmaz(page);
  await serit(page).getByLabel('Elle durum').selectOption('malzeme');
  await serit(page).getByRole('button', { name: /^\d+ adıma yaz$/ }).click();
  const onay = page.getByRole('region', { name: 'Yazma onayı' });
  await expect(onay).toContainText(/^\d+ seçili: \d+ yazılır/);
  await sayfaTasmaz(page);
  await onay.getByRole('button', { name: 'Vazgeç' }).click();
  await serit(page).getByRole('button', { name: 'Seçimi temizle' }).click();
  await expect(serit(page).getByText('0 adım seçili')).toBeVisible();
  await serit(page).getByRole('button', { name: 'Bitti', exact: true }).click();
  await expect(serit(page)).toBeHidden();
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'seçim ve onay sayımı yazmaz').toEqual([]);
});

test('Toplu seç: onaylanan yazım tek istektir, sonuç şeritte kalır, Geri al ikinci istektir', async ({ page, ac }) => {
  const govdeler = await topluSahte(page);
  await emirleriCogalt(page, 2, (i) => `ORN-UE-000${String(i + 1)}`);
  await listeyiAc(page, ac);
  await topluAc(page);
  await tablo(page).getByRole('checkbox', { name: 'ORN-UE-0001: bütün adımlarını seç' }).click();
  await serit(page).getByLabel('Elle durum').selectOption('cizim');
  await serit(page).getByLabel('Not').fill('ORN revizyon soruldu');
  await serit(page).getByRole('button', { name: /^\d+ adıma yaz$/ }).click();
  const yenileme = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes('/adimli-emirler/adim-matrisi'));
  await page.getByRole('region', { name: 'Yazma onayı' }).getByRole('button', { name: /^\d+ adıma yaz$/ }).click();
  await expect(page.getByText(/^Son yazım: \d+ adım yazıldı/)).toBeVisible();
  expect(govdeler).toHaveLength(1);
  expect(govdeler[0]!.kalemler.every((k) => k.statu === 'cizim' && k.not === 'ORN revizyon soruldu')).toBe(true);
  await yenileme;
  await page.getByRole('button', { name: 'Geri al', exact: true }).click();
  await expect(page.getByText('Son yazım geri alındı.')).toBeVisible();
  expect(govdeler).toHaveLength(2);
  await sayfaTasmaz(page);
});

test('Toplu seç: 50 adımdan çoğunda ek onay kutusu işaretlenmeden yazılmaz', async ({ page, ac }) => {
  const govdeler = await topluSahte(page);
  await emirleriCogalt(page, 30, (i) => `ORN-EKONAY-${String(i)}`);
  await listeyiAc(page, ac);
  await topluAc(page);
  await serit(page).getByRole('button', { name: /^Tümünü seç \(\d+\)$/ }).click();
  const sayi = Number(/^\d+/.exec((await serit(page).getByText(/^\d+ adım seçili$/).textContent()) ?? '')?.[0]);
  expect(sayi).toBeGreaterThan(50);
  expect(sayi).toBeLessThanOrEqual(100);
  await serit(page).getByLabel('Elle durum').selectOption('cizim');
  await serit(page).getByRole('button', { name: /^\d+ adıma yaz$/ }).click();
  const onay = page.getByRole('region', { name: 'Yazma onayı' });
  const yaz = onay.getByRole('button', { name: /^\d+ adıma yaz$/ });
  await expect(yaz).toBeDisabled();
  await onay.getByRole('checkbox', { name: /bu 50 adımdan çok/ }).check();
  await yaz.click();
  await expect(page.getByText(/^Son yazım: \d+ adım yazıldı/)).toBeVisible();
  expect(govdeler, 'tek toplu istek').toHaveLength(1);
  expect(govdeler[0]!.kalemler).toHaveLength(sayi);
});

test('Toplu seç, hazırlık maddesi: adıma dokunmak onaylar, Geri al ikinci istektir; durduran maddede gerekçe istenir', async ({ page, ac }) => {
  const govdeler: HazirlikTopluGovdesi[] = [];
  await emirleriCogalt(page, 2, (i) => `ORN-UE-000${String(i + 1)}`);
  // Malzeme uyaran, NC program durduran maddedir; ikisi de eksik verilir.
  await page.route(/\/api\/adimli-emirler\/adim-matrisi/, async (r) => {
    const c = await r.fetch();
    const g = await c.json() as AdimMatrisiCevabi;
    const kalip = g.emirler[0]!;
    await r.fulfill({ response: c, json: { ...g, emirler: [0, 1].map((i) => ({ ...kalip, emirId: 900_000 + i, emirNo: `ORN-UE-000${String(i + 1)}`, adimlar: kalip.adimlar.slice(0, 2).map((a, k) => ({
      ...a, isEmriId: 900_000 + i * 100 + k, sistemStatusu: 'baslayabilir', elle: null, maddeler: a.maddeler.map((m) => (m.madde === 'malzeme' || m.madde === 'cnc' ? { ...m, hal: 'eksik', ham: 'eksik', elle: null } : m)),
    })) })) } });
  });
  await page.route('**/api/adimli-emirler/hazirlik-toplu', async (r) => {
    const g = r.request().postDataJSON() as HazirlikTopluGovdesi;
    govdeler.push(g);
    await r.fulfill({ json: { kalemler: g.kalemler.map((k) => ({ emirId: k.emirId, isEmriId: k.isEmriId, sonuc: k.islem === 'kaldir' ? 'kaldirildi' : 'yazildi', neden: null })) } });
  });
  await listeyiAc(page, ac);
  await topluAc(page);
  await serit(page).getByLabel('Ne yazılacak').selectOption('malzeme');
  if (!telefonMu(page)) await expect(tablo(page).getByRole('columnheader').nth(3), 'dokunulacak sütun malzemenin yanında').toHaveAccessibleName(/^Hazırlık/);
  await adimaBas(page, /^ORN-UE-0001, OP \d+/);
  await expect(page.getByText(/^Son yazım \(Malzeme.*\): 1 adım yazıldı\.$/)).toBeVisible();
  expect(govdeler).toHaveLength(1);
  expect(govdeler[0]).toMatchObject({ madde: 'malzeme', kalemler: [{ islem: 'onayla', gerekce: null }] });
  await page.getByRole('button', { name: 'Geri al', exact: true }).click();
  await expect(page.getByText('Son yazım geri alındı.')).toBeVisible();
  expect(govdeler).toHaveLength(2);
  await serit(page).getByLabel('Ne yazılacak').selectOption('cnc');
  await serit(page).getByRole('button', { name: 'Eksikleri seç' }).click();
  await expect(serit(page).getByRole('button', { name: 'Elle değeri geri al' })).toBeVisible();
  expect(await serit(page).getByRole('button').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)), 'düğme yazısı sığar').toEqual([]);
  await serit(page).getByRole('button', { name: 'Seçimi temizle' }).click();
  await serit(page).getByRole('button', { name: 'Hepsini onayla…' }).click();
  await expect(page.getByLabel(/^Gerekçe/)).toBeVisible();
  await sayfaTasmaz(page);
  expect(govdeler, 'gerekçe yazılmadan istek gitmez').toHaveLength(2);
});

test('Son durum: emir satırındaki hücre pencereyi açar, emri açmaz; kaydet tek istek', async ({ page, ag, ac }) => {
  const govdeler: unknown[] = [];
  await page.route('**/api/uretim-emirleri/*/son-durum', async (r) => {
    if (r.request().method() !== 'POST') { await r.continue(); return; }
    govdeler.push(r.request().postDataJSON());
    await r.fulfill({ json: { kayitlar: [] } });
  });
  await listeyiAc(page, ac);
  if (!telefonMu(page)) await expect(tablo(page).getByRole('columnheader', { name: 'Son durum' })).toHaveCount(1);
  await tablo(page).locator('tbody').getByRole('button', { name: /son durum/i }).first().click();
  const pencere = page.getByRole('dialog', { name: /· Son durum$/ });
  await expect(pencere).toBeVisible();
  await expect(page).toHaveURL(/\/uretim-emirleri(\?|$)/);
  await pencere.getByLabel('Not').fill('ORN malzeme pazartesi');
  await pencere.getByLabel('Neden bekliyor (isteğe bağlı)').selectOption('malzeme');
  await sayfaTasmaz(page);
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pencere).toBeHidden();
  expect(govdeler).toHaveLength(1);
  expect(govdeler[0]).toMatchObject({ metin: 'ORN malzeme pazartesi', etiket: 'malzeme' });
  expect(ag.yazmalar.filter((y) => y.includes('statu')), 'not yazmak durum yazmaz').toEqual([]);
});

test('uzun emir numarası sabit sütunu taşırmaz; kutu ve adım tıklanır', async ({ page, ac }) => {
  await emirleriCogalt(page, 2, (i) => `SS_2026_003-MM-ORN-0000${String(i)}-26-11-006`);
  await listeyiAc(page, ac);
  await topluAc(page);
  await tablo(page).getByRole('checkbox', { name: /0000-26-11-006: bütün adımlarını seç$/ }).click({ timeout: 5000 });
  await expect(serit(page).getByText(/^[1-9]\d* adım seçili$/)).toBeVisible();
  await serit(page).getByRole('button', { name: 'Seçimi temizle' }).click();
  await adimaBas(page);
  await expect(serit(page).getByText('1 adım seçili')).toBeVisible();
  await sayfaTasmaz(page);
});

test('telefonda sayı düğmeleri yan yanadır, kartın adet satırı durumun yanından akmaz', async ({ page, ac }) => {
  test.skip(!telefonMu(page), 'yalnız telefon');
  await page.route('**/api/adimli-emirler/bekleyen-isler', async (r) => {
    const c = await r.fetch();
    await r.fulfill({ response: c, json: { ...(await c.json() as object), isler: Array.from({ length: 12 }, (_, i) => ({ tur: 'telafi', emir: { id: 800_000 + i, emirNo: `ORN-UE-${String(i)}`, parcaNo: 'ORN', parcaAd: 'ORN' }, adet: 1, hurda: 1, red: 0, beklemeAni: null, musteriTermini: null, gecikti: false, rework: null })) } });
  });
  await ac('/uretim-emirleri');
  const ust = async (l: Locator) => Math.round((await l.boundingBox())!.y);
  const bekleyen = page.getByRole('button', { name: 'Bekleyen 12', exact: true });
  await expect(bekleyen).toBeVisible();
  expect(await ust(page.getByRole('button', { name: /^Kapanış \d+$/ }))).toBe(await ust(bekleyen));
  const adet = tablo(page).locator('.tc-kisa-satir', { hasText: 'adet' }).first();
  await expect(adet).toBeVisible();
  const { satir, kart } = await adet.evaluate((e) => {
    const s = e.getBoundingClientRect(); const rozet = e.parentElement!.querySelector('.tc-kisa-rozet')!.getBoundingClientRect();
    return { satir: s.top, kart: rozet.bottom };
  });
  expect(satir, 'durum hücresi satırın yanında yer tutmaz').toBeGreaterThanOrEqual(kart - 1);
});

test('uzun listede yalnız sayfa kayar; toplu yazma şeridi görünür kalır', async ({ page, ac }) => {
  await emirleriCogalt(page, 40, (i) => `ORN-${String(i)}`);
  await listeyiAc(page, ac);
  await topluAc(page);
  await tablo(page).getByRole('checkbox', { name: 'ORN-0: bütün adımlarını seç' }).click();
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.wheel(0, 1500);
  const ana = page.locator('main.tc-kabuk-icerik');
  await expect.poll(() => ana.evaluate((m) => m.scrollTop), 'tekerlek tablonun üstünde sayfayı kaydırır').toBeGreaterThan(1000);
  await expect(page.locator('.tc-am-seritlar')).toBeInViewport();
  expect(await ana.evaluate((m) => [...m.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && e.checkVisibility()).map((e) => e.className)), 'ikinci dikey kaydırma').toEqual([]);
});

// Yoğun ölçü yalnız farededir; parmakla kullanılan ekranda basılan yerler 44 pikseldir.
test.describe('dokunmatik', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('adım, kutu, Filtre paneli ve madde düğmeleri parmak boyunda', async ({ page, ac }) => {
    test.skip(en(page) >= 1024, 'yalnız tablet ve telefon');
    const boyunda = async (l: Locator, ne: string) => {
      for (const d of await l.filter({ visible: true }).all()) expect(Math.round((await d.boundingBox())?.height ?? 0), ne).toBeGreaterThanOrEqual(44);
    };
    await listeyiAc(page, ac);
    await boyunda(tablo(page).getByRole('button', { name: ADIM }), 'adım');
    await page.getByRole('button', { name: 'Filtre', exact: true }).click();
    await boyunda(page.getByRole('group', { name: 'Filtre', exact: true }).getByRole('button'), 'Filtre paneli');
    await sayfaTasmaz(page);
    await page.keyboard.press('Escape');
    await adimaBas(page);
    const pencere = page.getByRole('dialog', { name: /· OP \d+ / });
    await expect(pencere.getByRole('region', { name: 'Hazırlık maddeleri' })).toBeVisible();
    await boyunda(pencere.getByRole('button', { name: /: (onayla|eksik işaretle|elle değeri geri al)$/ }), 'madde düğmesi');
    await pencere.getByRole('button', { name: 'Kapat' }).last().click();
    await topluAc(page);
    await boyunda(tablo(page).getByRole('checkbox').locator('xpath=..'), 'seçim kutusu');
    await sayfaTasmaz(page);
  });
});

test.describe('kalite (yalnız okur)', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('Toplu seç yoktur; adım penceresi yalnız okunur', async ({ page, ag, ac }) => {
    await listeyiAc(page, ac);
    await expect(page.getByRole('button', { name: 'Toplu seç' })).toHaveCount(0);
    await adimaBas(page);
    const pencere = page.getByRole('dialog', { name: /· OP \d+ / });
    await expect(pencere.getByText('Yazma yetkiniz yok.')).toBeVisible();
    for (const d of await pencere.getByRole('button', { name: /: (onayla|eksik işaretle)$/ }).all()) await expect(d).toBeDisabled();
    expect(ag.yazmalar).toEqual([]);
  });
});
