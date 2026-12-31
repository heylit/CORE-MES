import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 5660, 5661: emir sayfasının iş emirleri tablosunda durum, hazırlık ve kontrol sütundur; hazırlık hücresi yalnız gereken maddeleri sayar ve
// iş emri penceresini Hazırlık konusunda açar. Örnek emir ORN tohumundandır.
test.use({ hesap: 'ornek.planlama' });

const emirAc = async (page: Page, ac: (yol: string) => Promise<void>): Promise<void> => {
  await ac('/uretim-emirleri');
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-00002/ }).first().click();
  await expect(page.getByRole('region', { name: 'İş emirleri' })).toBeVisible();
};
// Tohumda kayıtlı plan yok: emir sayfası plan yerleşimini sorar, sunucu 409 verir (bu işten bağımsız, sayfa planı olmadan çizer).
const beklenmeyen = (hatalar: readonly string[]) => hatalar.filter((h) => !h.includes('409 GET /api/plan/motor-yerlesimi') && !h.includes('status of 409'));
const satir = (page: Page, op: number) => page.locator(`.tc-iet tr[data-satir="${String(op)}"]`);

test('satırda gereken madde sayısı ve ilk eksik; makine her ölçüde görünür; sayfa yatay taşmaz', async ({ page, ag, ac }) => {
  // cnc-kurulum-yeni aynı örnek emrin NC hazırlığını kalıcı başlatır; o dosya önce koşarsa OP 20'nin sayısı değişir.
  // Ölçü örnek verinin kendi maddeleriyle alınır: NC maddesi cevapta "gerekmez" yapılır (veritabanı değişmez).
  await page.route(/\/api\/adimli-emirler\/\d+\/adim-durumu(\?|$)/, async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { adimlar?: { maddeler: { madde: string; hal: string; ham: string }[] }[] };
    for (const m of (g.adimlar ?? []).flatMap((a) => a.maddeler)) if (m.madde === 'cnc') m.hal = m.ham = 'gerekmez';
    await r.fulfill({ response: c, json: g });
  });
  await emirAc(page, ac);
  const tablo = page.getByRole('table', { name: 'İş emirleri' });
  await expect(tablo.locator('tr[data-satir]').first()).toBeVisible();
  await expect(tablo.getByRole('button', { name: /^Aç: / })).toHaveCount(0);
  await expect(satir(page, 10).getByRole('button', { name: /: durum Bitti/ })).toBeVisible();
  const hazirlik = satir(page, 20).getByRole('button', { name: /^OP 20 hazırlık: \d+ \/ \d+$/ });
  await expect(hazirlik).toBeVisible();
  await expect(satir(page, 20).getByRole('button', { name: /^OP 20 kontrol listesi: / })).toBeVisible();
  // Seçilen makine geniş tabloda kendi sütununda, telefonda kartın satırındadır.
  await expect(satir(page, 20).getByText('Örnek Dik İşlem 1', { exact: false }).filter({ visible: true }).first()).toBeVisible();
  // 4678: geniş ekranda durum ve hazırlık kaydırmadan tam okunur (sağa sabit işlem sütununun altında da kalmaz).
  if ((page.viewportSize()?.width ?? 0) >= 1280) {
    const { sag, sinir } = await tablo.evaluate((t) => {
      const kap = t.closest('.tc-tablo-kap')?.getBoundingClientRect().right ?? 0;
      return { sag: t.querySelector('th[data-sutun="hazirlik"]')?.getBoundingClientRect().right ?? Infinity, sinir: t.querySelector('th[data-sutun="islem"]')?.getBoundingClientRect().left ?? kap };
    });
    expect(sag, 'Hazırlık sütunu ilk ekrana sığar').toBeLessThanOrEqual(sinir + 1);
  }
  // Parmakla basılan yerde (telefon kartı, dokunmatik tablet) hücre 44 px; farelide sıkışık tablo küçültür.
  if ((page.viewportSize()?.width ?? 1280) < 768 || (await page.evaluate(() => matchMedia('(pointer: coarse)').matches))) expect((await hazirlik.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  expect(beklenmeyen(ag.hatalar)).toEqual([]);
  expect(ag.yazmalar, 'okuma yazmaz').toEqual([]);
});

test.describe('muafiyet yetkisiyle', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('hazırlık penceresinde düğmeler maddenin yazısına ve bağlantısına binmez, iki düğmeli satırda da', async ({ page, ac }) => {
    // Eksik NC maddesinde "Elle değiştir" ile "Gerekçeyle muaf tut" yan yanadır; dar tablet penceresinde binen satır buydu.
    await page.route(/\/api\/adimli-emirler\/\d+\/adim-durumu(\?|$)/, async (r) => {
      const c = await r.fetch();
      const g = (await c.json()) as { adimlar?: { opNo: number; durum: string; sistemStatusu: string; maddeler: { madde: string; hal: string; ham: string }[] }[] };
      for (const x of g.adimlar ?? []) if (x.opNo === 20) {
        x.durum = 'bekliyor';
        x.sistemStatusu = 'program';
        for (const m of x.maddeler) if (m.madde === 'cnc') m.hal = m.ham = 'eksik';
      }
      await r.fulfill({ response: c, json: g });
    });
    await emirAc(page, ac);
    await page.goto(`${page.url().split('?')[0]!}?op=20`);
    const maddeler = page.locator('.tc-at-madde').filter({ has: page.getByRole('button', { name: /^Elle değiştir… / }) }).filter({ visible: true });
    await expect(maddeler.filter({ has: page.getByRole('button', { name: /^Gerekçeyle muaf tut/ }) }).first()).toBeVisible();
    const binen = await maddeler.evaluateAll((l) => l.filter((m) => {
      const e = m.querySelector('.tc-at-madde-eylem')!.getBoundingClientRect();
      return [...m.querySelectorAll('.tc-at-madde-detay > *')].some((x) => {
        const r = x.getBoundingClientRect();
        return r.right > e.left + 1 && r.left < e.right - 1 && r.bottom > e.top + 1 && r.top < e.bottom - 1;
      });
    }).map((m) => m.textContent));
    expect(binen).toEqual([]);
  });
});

test('telefonda künye ekrana sığar, ilk iş emri ilk ekrandan sonra gecikmeden gelir; satır menüsü adın üstüne binmez', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 1280) > 480, 'yalnız telefon');
  await emirAc(page, ac);
  const kutular = await page.locator('.tc-emir-kunye > div').evaluateAll((l) => l.map((d) => { const r = d.getBoundingClientRect(); return { sol: r.left, sag: r.right }; }));
  expect(kutular.length).toBeGreaterThanOrEqual(5);
  const genislik = page.viewportSize()?.width ?? 0;
  for (const k of kutular) expect([k.sol >= 0, k.sag <= genislik], 'künye kalemi ekranda').toEqual([true, true]);
  // Eskiden ilk iş emri 1385. pikseldeydi.
  expect((await satir(page, 10).boundingBox())?.y ?? Infinity, 'ilk iş emrinin yeri').toBeLessThanOrEqual(1000);
  // Süzgeç tek satırda yana kayar; hazırlık ile kontrol kartta yan yanadır; emir işlemleri düğme satırı açmaz, menüdedir.
  const suzgecler = await page.locator('.tc-iet-suzgec').evaluate((l) => {
    for (const x of [...l.children]) l.append(x.cloneNode(true), x.cloneNode(true)); // Örnekte az durum var; satır dolunca da alta inmemeli.
    return [...l.children].map((x) => Math.round(x.getBoundingClientRect().top));
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'süzgeç sayfayı genişletmez').toBeLessThanOrEqual(0);
  expect(new Set(suzgecler).size, 'süzgeç tek satır').toBe(1);
  const [h, k] = await Promise.all(['hazirlik', 'kontrol'].map((s) => satir(page, 20).locator(`td[data-sutun="${s}"] > .tc-iet-konu`).boundingBox()));
  expect(Math.abs(h!.y - k!.y), 'hazırlık ve kontrol aynı satırda').toBeLessThanOrEqual(1);
  expect(h!.x + h!.width, 'hazırlık kontrole binmez').toBeLessThanOrEqual(k!.x + 1);
  const [yer, kart] = await Promise.all([satir(page, 20).locator('td[data-sutun="yer"]').boundingBox(), satir(page, 20).boundingBox()]);
  expect(yer!.width, 'öteki satırlar kartın bütün enini kullanır').toBeGreaterThan(kart!.width * 0.8);
  await expect(page.locator('.tc-iet').getByRole('button', { name: /^(Hazırlık projesi|Adım ekle)$/ })).toHaveCount(0);
  const menu = satir(page, 20).getByRole('button', { name: /^OP 20 .* işlemleri$/ });
  await menu.scrollIntoViewIfNeeded();
  const [d, ad] = await Promise.all([menu.boundingBox(), satir(page, 20).locator('.tc-iet-ad').first().boundingBox()]);
  const kesisir = d!.x < ad!.x + ad!.width && ad!.x < d!.x + d!.width && d!.y < ad!.y + ad!.height && ad!.y < d!.y + d!.height;
  expect(kesisir, 'menü düğmesi adın üstüne binmez').toBe(false);
  expect(beklenmeyen(ag.hatalar)).toEqual([]);
});

test('tablette emir numarası tek satırdadır; Düzenle ve İşlemler kimliğin altına iner', async ({ page, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) !== 768, 'yalnız 768');
  await emirAc(page, ac);
  const olcu = await page.locator('.tc-emir-bas').evaluate((b) => {
    const no = [...b.querySelectorAll('h1, h2, h3, b, strong')].find((x) => /^MM-ORN-/.test(x.textContent ?? ''))!;
    const aralik = document.createRange();
    aralik.selectNodeContents(no);
    const dugme = [...b.querySelectorAll('button')].find((x) => x.textContent?.includes('İşlemler'))!;
    return { satir: new Set([...aralik.getClientRects()].map((r) => Math.round(r.top))).size, noAlt: no.getBoundingClientRect().bottom, dugmeUst: dugme.getBoundingClientRect().top };
  });
  expect(olcu.satir, 'emir numarası bölünmez').toBe(1);
  expect(olcu.dugmeUst, 'işlemler altta').toBeGreaterThanOrEqual(olcu.noAlt);
});
