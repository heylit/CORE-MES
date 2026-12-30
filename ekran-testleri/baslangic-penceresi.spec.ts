import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { ADRES, expect, test, widgetAcik, yazi130 } from './ortak.ts';
import { HESAP_DOSYASI } from './yollar.ts';

// Başlangıç penceresi (5645 D3): widget'ı CORE MES değil bu pencere taşır. Çıkış gerçek oturumu kapattığından test kendi oturumunu açar;
// öteki testlerin çerezine dokunmaz. Her pencere ayrı sayfa olarak listelenir.
test.use({ hesap: 'ornek.mudur' });
test.beforeEach(async ({ context }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'pencere masaüstü tarayıcısındadır; genişlikten bağımsız');
  await context.clearCookies();
  await widgetAcik(context);
});

const parola = () => (JSON.parse(readFileSync(HESAP_DOSYASI, 'utf8')) as { parola: string }).parola;
async function yaz(page: Page, hesap: string, sifre: string): Promise<void> {
  await page.getByRole('button', { name: 'Parola ile gir' }).click();
  await page.locator('input[name="kullaniciAdi"]').fill(hesap);
  await page.locator('input[name="parola"]').fill(sifre);
  await page.getByRole('button', { name: 'Giriş yap' }).click();
}
const widgetVar = (page: Page) => page.evaluate(() => (globalThis as unknown as { documentPictureInPicture: { window: Window | null } }).documentPictureInPicture.window !== null);

// Tek basış iki pencere getirir: biri widget, öteki CORE MES.
async function basla(page: Page): Promise<{ program: Page; widget: Page }> {
  await page.goto(`${ADRES}/baslat`);
  await yaz(page, 'ornek.mudur', parola());
  await expect.poll(() => page.context().pages().length).toBe(3);
  // CORE MES'in penceresi önce boş açılır, adresini hemen ardından alır.
  await expect.poll(() => page.context().pages().filter((s) => s.url().startsWith('http')).length).toBe(2);
  const acilan = page.context().pages().filter((s) => s !== page);
  const program = acilan.find((s) => s.url().startsWith('http'))!;
  const widget = acilan.find((s) => s !== program)!;
  await expect(program.locator('main').first()).toBeVisible();
  await expect(widget.locator('.tc-wg-kutu').first()).toBeVisible();
  return { program, widget };
}

test('tek basış girer, CORE MES’i ve widget’ı açar; CORE MES kapanınca widget sürer ve yenilenir (T7)', async ({ page }) => {
  const { program, widget } = await basla(page);
  await expect(page.getByText(/kapatırsanız widget da kapanır/)).toBeVisible();
  // CORE MES'teki ilk basış widget'ı oraya taşımaz: taşısaydı onunla kapanırdı.
  await program.locator('main').first().click({ position: { x: 2, y: 2 } });
  await program.waitForTimeout(500);
  expect(page.context().pages()).toHaveLength(3);
  await program.close();
  await page.waitForTimeout(500);
  expect(await widgetVar(page)).toBe(true);
  await expect(widget.locator('.tc-wg-tuslar a')).toHaveCount(4);
  // İki dakika sonrası: süresi gelen sayılar bir sonraki nabızda yeniden okunur.
  const istek = page.waitForResponse((c) => c.url().includes('/api/') && !/oturum|widget/.test(c.url()) && c.ok(), { timeout: 15_000 });
  await page.evaluate(() => { const asil = Date.now.bind(Date); Date.now = () => asil() + 2 * 60_000; });
  await istek;
});

test('widget’taki tuş CORE MES’i yeniden yüklemeden o sayfaya götürür; kapalıysa doğru sayfayla yeniden açar (T9, T17)', async ({ page }) => {
  const { program, widget } = await basla(page);
  await program.evaluate(() => { document.documentElement.dataset['yuklenmedi'] = ''; });
  const tus = widget.getByRole('link', { name: /^Talep onayı/ });
  await tus.click();
  await expect(program).toHaveURL(/\/satin-alma\/onaylar/);
  expect(await program.evaluate(() => 'yuklenmedi' in document.documentElement.dataset)).toBe(true);
  expect(page.url()).toBe(`${ADRES}/baslat`);
  // Açıkken "Aç" ikinci pencere getirmez, açık sayfayı da değiştirmez.
  await page.getByRole('button', { name: 'CORE MES’i aç' }).click();
  await page.waitForTimeout(500);
  expect(page.context().pages()).toHaveLength(3);
  await expect(program).toHaveURL(/\/satin-alma\/onaylar/);
  await program.close();
  const yeni = page.context().waitForEvent('page');
  await tus.click();
  await expect(await yeni).toHaveURL(/\/satin-alma\/onaylar/);
  expect(await widgetVar(page)).toBe(true);
});

test('Profilim’deki düğme başlangıç penceresini açar; "Aç" ikinci CORE MES açmaz, widget oraya geçer ve CORE MES kapanınca kalır', async ({ page: baslangic }) => {
  const { program, widget } = await basla(baslangic);
  await widget.close();
  await baslangic.close();
  await program.goto(`${ADRES}/profil#widget-ayari`);
  const yeni = program.context().waitForEvent('page');
  await program.getByRole('button', { name: 'Başlangıç penceresi' }).click();
  const kucuk = await yeni;
  await kucuk.getByRole('button', { name: 'Aç', exact: true }).click();
  await expect.poll(() => widgetVar(kucuk)).toBe(true);
  await expect.poll(() => widgetVar(program)).toBe(false);
  expect(program.context().pages()).toHaveLength(3);
  await expect(program).toHaveURL(/\/profil/);
  await program.close();
  await kucuk.waitForTimeout(500);
  expect(await widgetVar(kucuk)).toBe(true);
});

test('elle açılmış sekmeden gelen başlangıç penceresi de o sekmeyi CORE MES sayar, ikincisini açmaz', async ({ page: sekme }) => {
  await sekme.goto(ADRES);
  await yaz(sekme, 'ornek.mudur', parola());
  await expect(sekme.getByRole('navigation', { name: 'Ana menü' }).first()).toBeVisible();
  await sekme.goto(`${ADRES}/profil#widget-ayari`);
  expect(await sekme.evaluate(() => window.name)).toBe('');
  const dugme = sekme.getByRole('button', { name: 'Başlangıç penceresi' });
  await expect(dugme).toBeVisible();
  await dugme.click();
  const baslangic = () => sekme.context().pages().find((s) => s.url().endsWith('/baslat'));
  await expect.poll(() => baslangic() !== undefined).toBe(true);
  const kucuk = baslangic()!;
  await kucuk.getByRole('button', { name: 'Aç', exact: true }).click();
  await expect.poll(() => widgetVar(kucuk)).toBe(true);
  await kucuk.waitForTimeout(500);
  expect(sekme.context().pages().filter((s) => s.url().startsWith('http'))).toHaveLength(2);
  await expect(sekme).toHaveURL(/\/profil/);
});

test('CORE MES’ten çıkınca widget kapanır, giriş alanı gelir; başlangıçtan çıkınca CORE MES de çıkar (T8)', async ({ page }) => {
  const { program } = await basla(page);
  await program.getByRole('button', { name: /^Hesap/ }).first().click();
  await program.getByRole('menuitem', { name: /Çıkış/ }).or(program.getByRole('button', { name: /Çıkış/ })).first().click();
  await expect(page.getByRole('heading', { name: 'Giriş' })).toBeVisible();
  expect(await widgetVar(page)).toBe(false);
  // Aynı pencerelerle yeniden girilir: CORE MES giriş ekranında kalmaz.
  await yaz(page, 'ornek.mudur', parola());
  await expect.poll(() => widgetVar(page)).toBe(true);
  await expect(program.getByRole('navigation', { name: 'Ana menü' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Çıkış' }).click();
  await expect(program.getByRole('heading', { name: 'Giriş' })).toBeVisible();
  expect(await widgetVar(page)).toBe(false);
});

test('CORE MES’te başka kişi girince öncekinin widget’ı kapanır, yenininki sormadan gelmez (T15)', async ({ page }) => {
  const { program } = await basla(page);
  // Oturumu sunucu bitirmiş, widget henüz istek atmamış.
  await page.context().clearCookies();
  await program.reload();
  await yaz(program, 'ornek.planlama', parola());
  await expect(page.getByText('Örnek Planlama')).toBeVisible();
  expect(await widgetVar(page)).toBe(false);
});

test('yanlış parolada giriş sayfasının iletisi gelir, pencere açılmaz, parola silinir (T31)', async ({ page }) => {
  await page.goto(`${ADRES}/baslat`);
  // Yanlış denemenin bekleme kilidi, aynı anda müdürle giren öteki testleri düşürürdü.
  await yaz(page, 'ornek.vardiya', 'yanlis-parola-1');
  await expect(page.locator('.tc-giris-kart')).toContainText(/hatalı/i);
  await expect(page.locator('input[name="parola"]')).toHaveValue('');
  expect(page.context().pages()).toHaveLength(1);
});

for (const buyuk of [false, true]) {
  test(`küçük pencerede giriş alanı ve "Aç" sayfası yana taşmaz, düğme kaydırmadan görünür (yazı ${buyuk ? '%130' : '%100'})`, async ({ page }) => {
    if (buyuk) await yazi130(page);
    await page.setViewportSize({ width: 380, height: 600 });
    await page.goto(`${ADRES}/baslat`);
    const tasma = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await expect(page.getByRole('button', { name: 'Giriş yap' })).toBeInViewport({ ratio: buyuk ? 0 : 1 });
    expect(await tasma()).toBe(0);
    await yaz(page, 'ornek.mudur', parola());
    await expect(page.getByRole('button', { name: 'CORE MES’i aç' })).toBeInViewport({ ratio: 1 });
    expect(await tasma()).toBe(0);
  });
}
